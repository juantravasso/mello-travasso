import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ACESSO, temAlgumModulo, type AcessoDaPessoa, type ModuloChave } from "@/lib/auth/modulos";
import {
  novaContaSchema,
  atualizarContaSchema,
  baixarContaSchema,
  baixarEmLoteSchema,
  cancelarContaSchema,
} from "@/lib/validacao/contas";
import type {
  BaixarContaInput,
  BaixarContasEmLoteInput,
  ResultadoAction,
  ResultadoBaixaEmLote,
  CancelarContaInput,
  CompromissoItem,
  ContaFinanceira,
  EventoHistorico,
  FiltrosContaFinanceira,
  NovaContaFinanceiraInput,
  ResultadoCancelamentoConta,
  TipoConta,
} from "@/types";
import { dataDaBaixaAutomatica, deveBaixarSozinha, proximoVencimento } from "@/lib/formaPagamento";
import { reverterEstoqueDaConta } from "./estoqueCore.server";
import { configuracaoDaForma } from "./formaPagamentoCore.server";
import { contaPadraoDaForma } from "./contaBancariaCore.server";
import { ErroDeNegocio, executar } from "./resultado.server";
import { deCentavos, paraCentavos } from "@/lib/centavos";

// Regra de contas a pagar e a receber, sem depender da sessão de cookie: quem chama (a Server Action do site ou o
// assistente do WhatsApp) já conferiu o login, o plano e o somente leitura, e passa aqui QUEM é e de qual empresa.
// O acesso por tipo (pagar/receber) é conferido aqui dentro, para os dois canais.

export interface ContextoContas extends AcessoDaPessoa {
  empresaId: string;
  nome: string;
}

// Toda leitura traz o rateio: notas divididas entre projetos e Depósito precisam dele para os custos fecharem.
const comRateios = { rateios: true, contaBancaria: { select: { nome: true } } } satisfies Prisma.ContaFinanceiraInclude;
type ContaRegistro = Prisma.ContaFinanceiraGetPayload<{ include: typeof comRateios }>;

function paraConta(registro: ContaRegistro): ContaFinanceira {
  return {
    id: registro.id,
    tipo: registro.tipo as ContaFinanceira["tipo"],
    obraId: registro.obraId ?? undefined,
    valor: deCentavos(registro.valorCentavos),
    rateios: registro.rateios.length > 0 ? registro.rateios.map((r) => ({ obraId: r.obraId, valor: deCentavos(r.valorCentavos) })) : undefined,
    dataLancamento: registro.dataLancamento,
    dataVencimento: registro.dataVencimento,
    dataBaixa: registro.dataBaixa ?? undefined,
    status: registro.status as ContaFinanceira["status"],
    favorecidoOuCliente: registro.favorecidoOuCliente,
    fornecedorId: registro.fornecedorId ?? undefined,
    descricao: registro.descricao,
    categoria: registro.categoria ?? undefined,
    formaPagamento: registro.formaPagamento ?? undefined,
    contaBancariaId: registro.contaBancariaId ?? undefined,
    contaBancariaNome: registro.contaBancaria?.nome,
    movimentoAvulso: registro.movimentoAvulso || undefined,
    observacao: registro.observacao ?? undefined,
    comprovanteUrl: registro.comprovanteUrl,
    origemNotaFiscal: registro.origemNotaFiscal,
    notaFiscalId: registro.notaFiscalId ?? undefined,
    precisaCompletarCadastro: registro.precisaCompletarCadastro,
    parcelamentoId: registro.parcelamentoId ?? undefined,
    parcela:
      registro.parcelaNumero != null && registro.parcelaTotal != null
        ? { numero: registro.parcelaNumero, totalParcelas: registro.parcelaTotal }
        : undefined,
    motivoCancelamento: registro.motivoCancelamento ?? undefined,
    historico: (registro.historico as unknown as EventoHistorico[]) ?? [],
    criadoEm: registro.criadoEm,
    atualizadoEm: registro.atualizadoEm,
  };
}

function evento(tipo: EventoHistorico["tipo"], usuario: string, detalhes?: string): EventoHistorico {
  return { id: crypto.randomUUID(), tipo, usuario, data: new Date().toISOString(), detalhes };
}

/** Filtros da lista. `porData: "baixa"` filtra o período pela data do pagamento/recebimento em vez do vencimento. */
export interface FiltrosListaContas extends FiltrosContaFinanceira {
  tipo?: TipoConta;
  porData?: "vencimento" | "baixa";
  limite?: number;
}

function paraWhere(empresaId: string, filtros?: FiltrosListaContas): Prisma.ContaFinanceiraWhereInput {
  const where: Prisma.ContaFinanceiraWhereInput = { empresaId };
  if (!filtros) return where;
  if (filtros.tipo) where.tipo = filtros.tipo;
  // Uma nota dividida aparece em cada projeto que tem parte dela, não só no principal.
  if (filtros.obraId) where.AND = [{ OR: [{ obraId: filtros.obraId }, { rateios: { some: { obraId: filtros.obraId } } }] }];
  if (filtros.status) where.status = filtros.status;
  if (filtros.categoria) where.categoria = filtros.categoria;
  if (filtros.fornecedorId) where.fornecedorId = filtros.fornecedorId;
  if (filtros.precisaCompletarCadastro !== undefined) {
    where.precisaCompletarCadastro = filtros.precisaCompletarCadastro;
  }
  if (filtros.dataInicio || filtros.dataFim) {
    const faixa = { ...(filtros.dataInicio ? { gte: filtros.dataInicio } : {}), ...(filtros.dataFim ? { lte: filtros.dataFim } : {}) };
    if (filtros.porData === "baixa") where.dataBaixa = faixa;
    else where.dataVencimento = faixa;
  }
  if (filtros.busca) {
    where.OR = [
      { favorecidoOuCliente: { contains: filtros.busca, mode: "insensitive" } },
      { descricao: { contains: filtros.busca, mode: "insensitive" } },
    ];
  }
  return where;
}

/** Confere que obraId (e fornecedorId, se informado) pertencem à empresa da sessão antes de gravar. */
async function validarReferencias(empresaId: string, obraId: string | null | undefined, tipo: TipoConta, fornecedorId?: string): Promise<void> {
  if (!obraId) {
    // Despesa geral (combustível, aluguel do escritório…) não pertence a projeto; dinheiro a receber sempre vem de um.
    if (tipo === "receber") throw new Error("Contas a receber precisam de um projeto.");
  } else {
    const obra = await prisma.obra.findFirst({ where: { id: obraId, empresaId } });
    if (!obra) throw new Error("Projeto não encontrado.");
    // O Depósito recebe compras (contas a pagar); não faz sentido receber dinheiro nele.
    if (obra.ehDeposito && tipo === "receber") throw new Error("Contas a receber precisam de um projeto.");
  }
  if (fornecedorId) {
    const fornecedor = await prisma.fornecedor.findFirst({ where: { id: fornecedorId, empresaId } });
    if (!fornecedor) throw new Error("Fornecedor não encontrado.");
  }
}

// Contas a pagar e a receber são módulos separados: quem só tem um não lê nem altera o outro. Quem usa o dado em
// outra tela (dashboard, projetos, captura) lê o que essa tela precisa, mas só lança no módulo certo.
const LEITURA: Record<TipoConta, readonly ModuloChave[]> = { pagar: ACESSO.contasPagarLer, receber: ACESSO.contasReceberLer };
const ESCRITA: Record<TipoConta, readonly ModuloChave[]> = { pagar: ACESSO.contasPagarEscrever, receber: ACESSO.contasReceberEscrever };

function tiposLiberados(pessoa: AcessoDaPessoa): TipoConta[] {
  return (["pagar", "receber"] as const).filter((t) => temAlgumModulo(pessoa, LEITURA[t]));
}

function exigirTipo(pessoa: AcessoDaPessoa, tipo: TipoConta, regra: Record<TipoConta, readonly ModuloChave[]>): void {
  if (!temAlgumModulo(pessoa, regra[tipo])) throw new Error("SEM_ACESSO_MODULO");
}

export async function listarContas(ctx: ContextoContas, filtros?: FiltrosListaContas): Promise<ContaFinanceira[]> {
  const tipos = tiposLiberados(ctx);
  if (filtros?.tipo && !tipos.includes(filtros.tipo)) throw new Error("SEM_ACESSO_MODULO");
  const where = paraWhere(ctx.empresaId, filtros);
  where.tipo = filtros?.tipo ?? { in: tipos };
  const registros = await prisma.contaFinanceira.findMany({
    where,
    orderBy: { dataVencimento: "desc" },
    include: comRateios,
    ...(filtros?.limite ? { take: Math.min(Math.max(1, Math.trunc(filtros.limite)), 500) } : {}),
  });
  return registros.map(paraConta);
}

export interface TotalContas {
  total: number;
  quantidade: number;
}

export interface ResumoFinanceiro {
  de: string;
  ate: string;
  /** null = a pessoa não tem acesso a esse tipo de conta. */
  pago: TotalContas | null;
  recebido: TotalContas | null;
  aPagarNoPeriodo: TotalContas | null;
  aReceberNoPeriodo: TotalContas | null;
  pagarAtrasado: TotalContas | null;
  receberAtrasado: TotalContas | null;
  /** Pago no período por categoria, do maior para o menor (até 10). */
  pagoPorCategoria: { categoria: string; total: number; quantidade: number }[];
}


/**
 * Totais do período para respostas rápidas (painel, assistente): pago e recebido pela data da baixa, o que vence no
 * período e segue em aberto, e o que já está atrasado (vencido antes de `hoje`, em qualquer data). Canceladas não
 * entram. Só os tipos que a pessoa pode ver.
 */
export async function resumoFinanceiro(ctx: ContextoContas, de: string, ate: string, hoje: string): Promise<ResumoFinanceiro> {
  const data = /^\d{4}-\d{2}-\d{2}$/;
  if (!data.test(de) || !data.test(ate) || !data.test(hoje)) throw new Error("Dados inválidos.");
  const tipos = tiposLiberados(ctx);
  if (tipos.length === 0) throw new Error("SEM_ACESSO_MODULO");
  const base = { empresaId: ctx.empresaId, tipo: { in: tipos } };
  const somar = (where: Prisma.ContaFinanceiraWhereInput) =>
    prisma.contaFinanceira.groupBy({ by: ["tipo"], where: { ...base, ...where }, _sum: { valorCentavos: true }, _count: { _all: true } });
  const [baixadas, previstas, atrasadas, categorias] = await Promise.all([
    somar({ status: "baixada", dataBaixa: { gte: de, lte: ate } }),
    somar({ status: "em_aberto", dataVencimento: { gte: de, lte: ate } }),
    somar({ status: "em_aberto", dataVencimento: { lt: hoje } }),
    tipos.includes("pagar")
      ? prisma.contaFinanceira.groupBy({
          by: ["categoria"],
          where: { empresaId: ctx.empresaId, tipo: "pagar", status: "baixada", dataBaixa: { gte: de, lte: ate } },
          _sum: { valorCentavos: true },
          _count: { _all: true },
        })
      : Promise.resolve([]),
  ]);
  const de_ = (linhas: typeof baixadas, tipo: TipoConta): TotalContas | null => {
    if (!tipos.includes(tipo)) return null;
    const l = linhas.find((x) => x.tipo === tipo);
    return { total: deCentavos(l?._sum?.valorCentavos ?? 0), quantidade: l?._count._all ?? 0 };
  };
  return {
    de,
    ate,
    pago: de_(baixadas, "pagar"),
    recebido: de_(baixadas, "receber"),
    aPagarNoPeriodo: de_(previstas, "pagar"),
    aReceberNoPeriodo: de_(previstas, "receber"),
    pagarAtrasado: de_(atrasadas, "pagar"),
    receberAtrasado: de_(atrasadas, "receber"),
    pagoPorCategoria: categorias
      .map((c) => ({ categoria: c.categoria ?? "sem_categoria", total: deCentavos(c._sum.valorCentavos ?? 0), quantidade: c._count._all }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 10),
  };
}

/**
 * Contas em aberto que vencem no período, no formato do calendário. Só as dos tipos que a pessoa pode ver (pagar e/ou
 * receber) e nunca as baixadas ou canceladas: o calendário lembra o que ainda precisa ser pago ou recebido.
 */
export async function listarContasNoCalendario(ctx: ContextoContas, de: string, ate: string): Promise<CompromissoItem[]> {
  const formato = /^\d{4}-\d{2}-\d{2}$/;
  if (!formato.test(de) || !formato.test(ate)) return [];
  const tipos = tiposLiberados(ctx);
  if (tipos.length === 0) return [];
  const registros = await prisma.contaFinanceira.findMany({
    where: { empresaId: ctx.empresaId, status: "em_aberto", tipo: { in: tipos }, dataVencimento: { gte: de, lte: ate } },
    orderBy: [{ dataVencimento: "asc" }, { criadoEm: "asc" }],
    take: 500,
  });
  // "Vencida" pelo dia de hoje no Brasil (o servidor roda em UTC e viraria o dia à noite).
  const hoje = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  const moeda = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  return registros.map((c) => {
    const pagar = c.tipo === "pagar";
    return {
      id: `conta-${c.id}`,
      titulo: `${pagar ? "A pagar" : "A receber"}: ${c.favorecidoOuCliente} · ${moeda(deCentavos(c.valorCentavos))}`,
      descricao: c.descricao,
      categoria: "financeiro" as const,
      status: "agendado" as const,
      data: c.dataVencimento,
      diaInteiro: true,
      criadoPor: { id: "", nome: "" },
      participantes: [],
      souCriador: true,
      conta: { tipo: c.tipo as "pagar" | "receber", href: `/contas-a-${pagar ? "pagar" : "receber"}/${c.id}`, valor: deCentavos(c.valorCentavos), atrasada: c.dataVencimento < hoje },
    };
  });
}

export async function obterContaPorId(ctx: ContextoContas, id: string): Promise<ContaFinanceira | null> {
  const registro = await prisma.contaFinanceira.findFirst({
    where: { id, empresaId: ctx.empresaId, tipo: { in: tiposLiberados(ctx) } },
    include: comRateios,
  });
  return registro ? paraConta(registro) : null;
}

export async function criarConta(ctx: ContextoContas, input: NovaContaFinanceiraInput): Promise<ContaFinanceira> {
  const parsed = novaContaSchema.safeParse(input);
  if (!parsed.success) throw new Error("Dados inválidos.");
  exigirTipo(ctx, parsed.data.tipo, ESCRITA);
  await validarReferencias(ctx.empresaId, parsed.data.obraId, parsed.data.tipo, parsed.data.fornecedorId);

  const agora = new Date().toISOString();
  const { parcela, valor, ...resto } = parsed.data;
  // Forma de pagamento configurada pela empresa: baixa automática (dinheiro, PIX…) ou dia fixo de vencimento (cartão).
  const configuracao = await configuracaoDaForma(prisma, ctx.empresaId, resto.formaPagamento);
  const baixaSozinha = !resto.precisaCompletarCadastro && deveBaixarSozinha({ categoria: resto.categoria, formaPagamento: resto.formaPagamento, parcelada: Boolean(parcela) }, configuracao);
  // Vencimento deixado no padrão (o próprio dia do lançamento) ganha o dia fixo da forma; data escolhida à mão vale.
  const dataVencimento =
    !baixaSozinha && !parcela && configuracao.diaVencimento && resto.dataVencimento === resto.dataLancamento
      ? proximoVencimento(resto.dataLancamento, configuracao.diaVencimento)
      : resto.dataVencimento;
  const banco = baixaSozinha ? await contaPadraoDaForma(prisma, ctx.empresaId, resto.formaPagamento) : null;
  const registro = await prisma.contaFinanceira.create({
    data: {
      ...resto,
      contaBancariaId: banco?.id,
      valorCentavos: paraCentavos(valor),
      dataVencimento,
      empresaId: ctx.empresaId,
      parcelaNumero: parcela?.numero,
      parcelaTotal: parcela?.totalParcelas,
      status: baixaSozinha ? "baixada" : "em_aberto",
      dataBaixa: baixaSozinha ? dataDaBaixaAutomatica(dataVencimento, agora.slice(0, 10)) : undefined,
      historico: [evento("criacao", ctx.nome), ...(baixaSozinha ? [evento("baixa", ctx.nome, "Baixa automática pela forma de pagamento")] : [])] as unknown as Prisma.InputJsonValue,
      criadoEm: agora,
      atualizadoEm: agora,
    },
    include: comRateios,
  });
  return paraConta(registro);
}

export async function atualizarConta(ctx: ContextoContas, id: string,
  input: Partial<NovaContaFinanceiraInput>,
): Promise<ContaFinanceira> {
  const parsed = atualizarContaSchema.safeParse(input);
  if (!parsed.success) throw new Error("Dados inválidos.");

  const existente = await prisma.contaFinanceira.findFirst({ where: { id, empresaId: ctx.empresaId }, include: comRateios });
  if (!existente) throw new Error("Conta não encontrada.");
  exigirTipo(ctx, existente.tipo, ESCRITA);
  if (
    existente.rateios.length > 0 &&
    ((parsed.data.obraId !== undefined && parsed.data.obraId !== existente.obraId) ||
      (parsed.data.valor !== undefined && parsed.data.valor !== deCentavos(existente.valorCentavos)))
  ) {
    throw new Error("Esta nota está dividida entre projetos: para mudar o valor ou o projeto, cancele e lance de novo.");
  }
  if (parsed.data.tipo) exigirTipo(ctx, parsed.data.tipo, ESCRITA);
  if (existente.status !== "em_aberto") {
    throw new Error("Só é possível editar lançamentos em aberto.");
  }
  if (parsed.data.obraId || parsed.data.fornecedorId) {
    await validarReferencias(
      ctx.empresaId,
      parsed.data.obraId ?? existente.obraId,
      (parsed.data.tipo ?? existente.tipo) as TipoConta,
      parsed.data.fornecedorId,
    );
  }

  const { parcela, valor, ...resto } = parsed.data;
  const historicoAtual = (existente.historico as unknown as EventoHistorico[]) ?? [];
  // Ao completar o cadastro de uma conta em aberto com forma de baixa automática (dinheiro, PIX…), ela já é dada como paga.
  const categoriaFinal = resto.categoria ?? existente.categoria;
  const formaFinal = resto.formaPagamento ?? existente.formaPagamento;
  const configuracao = await configuracaoDaForma(prisma, ctx.empresaId, formaFinal);
  const baixaSozinha = deveBaixarSozinha({ categoria: categoriaFinal, formaPagamento: formaFinal, parcelada: existente.parcelaNumero !== null || Boolean(parcela) }, configuracao);
  const agoraIso = new Date().toISOString();
  const banco = baixaSozinha ? await contaPadraoDaForma(prisma, ctx.empresaId, formaFinal) : null;
  const resultado = await prisma.contaFinanceira.updateMany({
    where: { id, empresaId: ctx.empresaId },
    data: {
      ...resto,
      ...(valor !== undefined ? { valorCentavos: paraCentavos(valor) } : {}),
      ...(parcela ? { parcelaNumero: parcela.numero, parcelaTotal: parcela.totalParcelas } : {}),
      ...(baixaSozinha ? { status: "baixada", contaBancariaId: banco?.id, dataBaixa: dataDaBaixaAutomatica(resto.dataVencimento ?? existente.dataVencimento, agoraIso.slice(0, 10)) } : {}),
      historico: [...historicoAtual, evento("edicao", ctx.nome), ...(baixaSozinha ? [evento("baixa", ctx.nome, "Baixa automática pela forma de pagamento")] : [])] as unknown as Prisma.InputJsonValue,
      atualizadoEm: agoraIso,
    },
  });
  if (resultado.count === 0) throw new Error("Conta não encontrada.");

  const registro = await prisma.contaFinanceira.findFirstOrThrow({ where: { id, empresaId: ctx.empresaId }, include: comRateios });
  return paraConta(registro);
}

async function contaBancariaDaEmpresa(empresaId: string, id: string): Promise<{ id: string; nome: string }> {
  const conta = await prisma.contaBancaria.findFirst({ where: { id, empresaId, ativa: true }, select: { id: true, nome: true } });
  if (!conta) throw new ErroDeNegocio("Conta bancária não encontrada ou desativada.");
  return conta;
}

export async function baixarConta(ctx: ContextoContas, input: BaixarContaInput): Promise<ContaFinanceira> {
  const parsed = baixarContaSchema.safeParse(input);
  if (!parsed.success) throw new Error("Dados inválidos.");

  const existente = await prisma.contaFinanceira.findFirst({
    where: { id: parsed.data.contaId, empresaId: ctx.empresaId },
  });
  if (!existente) throw new Error("Conta não encontrada.");
  exigirTipo(ctx, existente.tipo, ESCRITA);

  if (existente.status !== "em_aberto") throw new Error("Só é possível dar baixa em lançamentos em aberto.");
  const banco = parsed.data.contaBancariaId
    ? await contaBancariaDaEmpresa(ctx.empresaId, parsed.data.contaBancariaId)
    : await contaPadraoDaForma(prisma, ctx.empresaId, existente.formaPagamento);

  const historicoAtual = (existente.historico as unknown as EventoHistorico[]) ?? [];
  const resultado = await prisma.contaFinanceira.updateMany({
    where: { id: parsed.data.contaId, empresaId: ctx.empresaId, status: "em_aberto" },
    data: {
      status: "baixada",
      dataBaixa: parsed.data.dataBaixa,
      contaBancariaId: banco?.id ?? null,
      historico: [...historicoAtual, evento("baixa", ctx.nome, banco ? `Conta: ${banco.nome}` : undefined)] as unknown as Prisma.InputJsonValue,
      atualizadoEm: new Date().toISOString(),
    },
  });
  if (resultado.count === 0) throw new Error("Conta não encontrada.");

  const registro = await prisma.contaFinanceira.findFirstOrThrow({
    where: { id: parsed.data.contaId, empresaId: ctx.empresaId },
    include: comRateios,
  });
  return paraConta(registro);
}

/**
 * Dá baixa em várias contas de uma vez, na mesma data. Só baixa o que ainda está em aberto (uma conta já paga ou cancelada
 * fica como está e entra na contagem de ignoradas), confere o acesso ao tipo de cada conta e é tudo-ou-nada: se algo
 * falhar no meio, nenhuma baixa fica pela metade.
 */
export async function baixarContasEmLote(ctx: ContextoContas, input: BaixarContasEmLoteInput): Promise<ResultadoAction<ResultadoBaixaEmLote>> {
  return executar(async () => {
    const parsed = baixarEmLoteSchema.safeParse(input);
    if (!parsed.success) throw new ErroDeNegocio(parsed.error.issues[0]?.message ?? "Dados inválidos.");
    const ids = [...new Set(parsed.data.contaIds)];

    const contas = await prisma.contaFinanceira.findMany({
      where: { id: { in: ids }, empresaId: ctx.empresaId },
      select: { id: true, tipo: true, status: true, historico: true, formaPagamento: true },
    });
    if (contas.length !== ids.length) throw new ErroDeNegocio("Alguma conta não foi encontrada. Recarregue a lista e tente de novo.");
    // Quem não pode escrever num dos tipos não baixa nenhuma: nada de baixa parcial por permissão.
    for (const tipo of new Set(contas.map((c) => c.tipo))) exigirTipo(ctx, tipo, ESCRITA);

    const abertas = contas.filter((c) => c.status === "em_aberto");
    const agora = new Date().toISOString();
    // Sem conta escolhida para o lote, cada lançamento vai para a conta da própria forma.
    const escolhida = parsed.data.contaBancariaId ? await contaBancariaDaEmpresa(ctx.empresaId, parsed.data.contaBancariaId) : null;
    const porForma = new Map<string | null, { id: string; nome: string } | null>();
    if (!escolhida) {
      for (const forma of new Set(abertas.map((c) => c.formaPagamento))) porForma.set(forma, await contaPadraoDaForma(prisma, ctx.empresaId, forma));
    }
    await prisma.$transaction(
      async (tx) => {
        for (const c of abertas) {
          const banco = escolhida ?? porForma.get(c.formaPagamento) ?? null;
          // status "em_aberto" no where: se outra pessoa baixou entre a leitura e aqui, esta conta fica de fora.
          await tx.contaFinanceira.updateMany({
            where: { id: c.id, empresaId: ctx.empresaId, status: "em_aberto" },
            data: {
              status: "baixada",
              dataBaixa: parsed.data.dataBaixa,
              contaBancariaId: banco?.id ?? null,
              historico: [...((c.historico as unknown as EventoHistorico[]) ?? []), evento("baixa", ctx.nome, banco ? `Baixa em lote · Conta: ${banco.nome}` : "Baixa em lote")] as unknown as Prisma.InputJsonValue,
              atualizadoEm: agora,
            },
          });
        }
      },
      { timeout: 30_000, maxWait: 10_000 },
    );
    return { baixadas: abertas.length, ignoradas: contas.length - abertas.length };
  });
}

export async function cancelarConta(ctx: ContextoContas, input: CancelarContaInput): Promise<ResultadoCancelamentoConta> {
  const parsed = cancelarContaSchema.safeParse(input);
  if (!parsed.success) throw new Error("Dados inválidos.");

  const existente = await prisma.contaFinanceira.findFirst({
    where: { id: parsed.data.contaId, empresaId: ctx.empresaId },
  });
  if (!existente) throw new Error("Conta não encontrada.");
  exigirTipo(ctx, existente.tipo, ESCRITA);
  if (existente.status !== "em_aberto") {
    throw new Error("Só é possível cancelar lançamentos em aberto.");
  }

  const historicoAtual = (existente.historico as unknown as EventoHistorico[]) ?? [];
  const resultado = await prisma.contaFinanceira.updateMany({
    // status: "em_aberto" no where (não só no pré-check acima) fecha a
    // corrida de dois cancelamentos concorrentes da mesma conta: sem isso,
    // os dois passariam no pré-check e os dois chamariam
    // reverterEstoqueDaConta, estornando o mesmo estoque duas vezes.
    where: { id: parsed.data.contaId, empresaId: ctx.empresaId, status: "em_aberto" },
    data: {
      status: "cancelada",
      motivoCancelamento: parsed.data.motivo,
      historico: [...historicoAtual, evento("cancelamento", ctx.nome, parsed.data.motivo)] as unknown as Prisma.InputJsonValue,
      atualizadoEm: new Date().toISOString(),
    },
  });
  if (resultado.count === 0) throw new Error("Conta não encontrada ou já não está em aberto.");

  // RF-07 (PRD de estoque): melhor esforço, nunca bloqueia o cancelamento —
  // a conta já foi marcada como cancelada acima; se reverter o estoque falhar
  // por qualquer motivo (não só saldo insuficiente), avisa em vez de deixar o
  // cliente sem resposta com a conta já cancelada no banco.
  let avisoEstoque: string | undefined;
  try {
    const { naoRevertidos } = await reverterEstoqueDaConta(ctx.empresaId, ctx.nome, parsed.data.contaId);
    if (naoRevertidos > 0) {
      avisoEstoque = "Estoque já consumido neste projeto — ajuste manual necessário para os itens desta conta.";
    }
  } catch (erro) {
    console.error("[contasActions] falha ao reverter estoque no cancelamento", parsed.data.contaId, erro);
    avisoEstoque = "Não foi possível conferir o estoque automaticamente — confira manualmente.";
  }

  const registro = await prisma.contaFinanceira.findFirstOrThrow({
    where: { id: parsed.data.contaId, empresaId: ctx.empresaId },
    include: comRateios,
  });
  return {
    conta: paraConta(registro),
    avisoEstoque,
  };
}
