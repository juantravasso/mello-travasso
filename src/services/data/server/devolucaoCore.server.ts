import "server-only";
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { deCentavos, paraCentavos } from "@/lib/centavos";
import { formatarNumeroCompra } from "@/lib/compras";
import { abaterParcelas, reduzirRateio } from "@/lib/erp/compra";
import { formatarMoeda } from "@/lib/formatadores";
import { lerChaveNfe } from "@/lib/nfe/chaveAcesso";
import { devolucaoSchema, efetivarDevolucaoSchema, idCompraSchema } from "@/lib/validacao/compra";
import type { DevolucaoDetalhe, DevolucaoResumo, ItemDevolucao, ItemDevolvivel, StatusDevolucao } from "@/types/devolucao";
import type { ContextoCompra } from "./comprasCore.server";
import { registrarMovimentoComTx, SaldoInsuficienteError } from "./estoqueCore.server";
import { ErroDeNegocio } from "./resultado.server";

// Devolução ao fornecedor: nasce rascunho a partir de uma compra efetivada; efetivar tira a mercadoria do depósito e
// acerta o dinheiro (abate parcelas em aberto ou cria a conta a receber). Recebe o contexto da SESSÃO.

const arredondar = (v: number) => Math.round(v * 1_000_000) / 1_000_000;

function lerItens(json: Prisma.JsonValue): ItemDevolucao[] {
  return Array.isArray(json) ? (json as unknown as ItemDevolucao[]) : [];
}

/** O que a compra trouxe e quanto ainda não está em outra devolução (só a cancelada libera a quantidade). */
export async function devolviveis(empresaId: string, compraId: string, ignorar?: string): Promise<ItemDevolvivel[]> {
  const [itens, outras] = await Promise.all([
    prisma.compraItem.findMany({ where: { compraId, compra: { empresaId } }, orderBy: { ordem: "asc" }, include: { produto: { select: { nome: true, unidade: true } } } }),
    prisma.devolucaoCompra.findMany({ where: { empresaId, compraId, status: { not: "cancelada" }, ...(ignorar ? { NOT: { id: ignorar } } : {}) }, select: { itens: true } }),
  ]);
  const jaDevolvido = new Map<string, number>();
  for (const d of outras) for (const i of lerItens(d.itens)) jaDevolvido.set(i.compraItemId, (jaDevolvido.get(i.compraItemId) ?? 0) + i.quantidade);
  return itens.flatMap((i) => {
    if (!i.produtoId) return [];
    const comprado = arredondar(i.quantidade * i.fatorConversao);
    return [
      {
        compraItemId: i.id,
        produtoId: i.produtoId,
        descricao: i.produto?.nome ?? i.descricao,
        unidade: i.produto?.unidade ?? i.unidade ?? undefined,
        comprado,
        disponivel: Math.max(0, arredondar(comprado - (jaDevolvido.get(i.id) ?? 0))),
        // O valor que o fornecedor devolve é o do item (já com o desconto); a pessoa pode ajustar.
        valorUnitario: comprado > 0 ? arredondar(deCentavos(i.valorTotalCentavos) / comprado) : 0,
      },
    ];
  });
}

/** As contas que a compra gerou (parcelas e restos de baixa parcial). */
async function contasDaCompra(db: Prisma.TransactionClient, empresaId: string, contaPrincipalId: string | null) {
  if (!contaPrincipalId) return [];
  const principal = await db.contaFinanceira.findFirst({ where: { id: contaPrincipalId, empresaId }, select: { id: true, parcelamentoId: true } });
  if (!principal) return [];
  return db.contaFinanceira.findMany({
    where: { empresaId, tipo: "pagar", OR: [{ id: principal.id }, { origemParcialId: principal.id }, ...(principal.parcelamentoId ? [{ parcelamentoId: principal.parcelamentoId }] : [])] },
    include: { rateios: true },
  });
}

export async function listarDevolucoes(ctx: ContextoCompra): Promise<DevolucaoResumo[]> {
  const linhas = await prisma.devolucaoCompra.findMany({
    where: { empresaId: ctx.empresaId },
    orderBy: { numero: "desc" },
    take: 300,
    include: { compra: { select: { numero: true, numeroNf: true, fornecedorNome: true } } },
  });
  return linhas.map(resumo);
}

type Linha = Prisma.DevolucaoCompraGetPayload<{ include: { compra: { select: { numero: true; numeroNf: true; fornecedorNome: true } } } }>;

const notaDe = (chave: string | null) => {
  const n = chave ? lerChaveNfe(chave) : null;
  return n ? { chave: n.chave, numero: n.numero, serie: n.serie } : undefined;
};

function resumo(d: Linha): DevolucaoResumo {
  return {
    id: d.id,
    numero: d.numero,
    status: d.status as StatusDevolucao,
    compraId: d.compraId,
    compraNumero: d.compra.numero,
    numeroNf: d.compra.numeroNf ?? undefined,
    fornecedorNome: d.compra.fornecedorNome,
    motivo: d.motivo,
    nfDevolucao: notaDe(d.nfChave),
    total: deCentavos(d.totalCentavos),
    criadoEm: d.criadoEm,
  };
}

async function achar(empresaId: string, id: string) {
  const d = idCompraSchema.safeParse(id).success
    ? await prisma.devolucaoCompra.findFirst({ where: { id, empresaId }, include: { compra: { select: { numero: true, numeroNf: true, fornecedorNome: true, contaFinanceiraId: true } } } })
    : null;
  if (!d) throw new ErroDeNegocio("Devolução não encontrada.");
  return d;
}

export async function obterDevolucao(ctx: ContextoCompra, id: string): Promise<DevolucaoDetalhe> {
  const d = await achar(ctx.empresaId, id);
  const [possiveis, deposito, contas] = await Promise.all([
    devolviveis(ctx.empresaId, d.compraId, d.id),
    prisma.obra.findFirst({ where: { id: d.depositoId, empresaId: ctx.empresaId }, select: { nome: true } }),
    contasDaCompra(prisma, ctx.empresaId, d.compra.contaFinanceiraId),
  ]);
  return {
    ...resumo(d),
    retorno: d.retorno ?? undefined,
    depositoId: d.depositoId,
    depositoNome: deposito?.nome ?? "Depósito",
    financeiro: d.financeiro === "abater" || d.financeiro === "receber" ? d.financeiro : undefined,
    itens: lerItens(d.itens),
    devolviveis: possiveis,
    emAberto: deCentavos(contas.filter((c) => c.status === "em_aberto").reduce((s, c) => s + Number(c.valorCentavos), 0)),
    criadoPorNome: d.criadoPorNome,
    efetivadoPorNome: d.efetivadoPorNome ?? undefined,
    efetivadoEm: d.efetivadoEm ?? undefined,
    ajustes: Array.isArray(d.ajustes) ? d.ajustes.filter((a): a is string => typeof a === "string") : [],
  };
}

/** Abre o rascunho (ou devolve o que já existe) de uma compra efetivada. */
export async function criarDevolucao(ctx: ContextoCompra, compraId: string): Promise<{ id: string }> {
  const compra = idCompraSchema.safeParse(compraId).success
    ? await prisma.compra.findFirst({ where: { id: compraId, empresaId: ctx.empresaId }, select: { id: true, status: true, obraId: true } })
    : null;
  if (!compra) throw new ErroDeNegocio("Compra não encontrada.");
  if (compra.status !== "efetivada") throw new ErroDeNegocio("Só dá para devolver de uma compra efetivada.");
  const rascunho = await prisma.devolucaoCompra.findFirst({ where: { empresaId: ctx.empresaId, compraId, status: "rascunho" }, select: { id: true } });
  if (rascunho) return rascunho;
  if (!(await devolviveis(ctx.empresaId, compraId)).some((i) => i.disponivel > 0)) throw new ErroDeNegocio("Tudo desta compra já foi devolvido.");

  const depositos = await prisma.obra.findMany({ where: { empresaId: ctx.empresaId, ehDeposito: true }, select: { id: true, depositoPadrao: true } });
  const depositoId = depositos.find((d) => d.id === compra.obraId)?.id ?? depositos.find((d) => d.depositoPadrao)?.id ?? depositos[0]?.id;
  if (!depositoId) throw new ErroDeNegocio("Cadastre um depósito em Estoque antes de devolver.");

  const agora = new Date().toISOString();
  const ultimo = await prisma.devolucaoCompra.aggregate({ where: { empresaId: ctx.empresaId }, _max: { numero: true } });
  return prisma.devolucaoCompra.create({
    data: { empresaId: ctx.empresaId, numero: (ultimo._max.numero ?? 0) + 1, compraId, depositoId, motivo: "", criadoPorNome: ctx.nome, criadoEm: agora, atualizadoEm: agora },
    select: { id: true },
  });
}

export async function salvarDevolucao(ctx: ContextoCompra, id: string, entrada: unknown): Promise<DevolucaoDetalhe> {
  const parsed = devolucaoSchema.safeParse(entrada);
  if (!parsed.success) throw new ErroDeNegocio(parsed.error.issues[0]?.message ?? "Dados inválidos.");
  const dados = parsed.data;
  const atual = await achar(ctx.empresaId, id);
  if (atual.status !== "rascunho") throw new ErroDeNegocio("Só dá para editar uma devolução em rascunho.");
  const deposito = await prisma.obra.findFirst({ where: { id: dados.depositoId, empresaId: ctx.empresaId, ehDeposito: true }, select: { id: true } });
  if (!deposito) throw new ErroDeNegocio("Depósito não encontrado.");

  const possiveis = new Map((await devolviveis(ctx.empresaId, atual.compraId, id)).map((i) => [i.compraItemId, i]));
  const itens: ItemDevolucao[] = dados.itens.map((i) => {
    const origem = possiveis.get(i.compraItemId);
    if (!origem) throw new ErroDeNegocio("Item não pertence a esta compra.");
    if (i.quantidade > origem.disponivel + 1e-9) throw new ErroDeNegocio(`Só restam ${origem.disponivel.toLocaleString("pt-BR")} de "${origem.descricao}" para devolver.`);
    return {
      compraItemId: i.compraItemId,
      produtoId: origem.produtoId,
      descricao: origem.descricao,
      unidade: origem.unidade,
      quantidade: i.quantidade,
      valorUnitario: i.valorUnitario,
      valorTotal: deCentavos(paraCentavos(i.quantidade * i.valorUnitario)),
    };
  });
  await prisma.devolucaoCompra.updateMany({
    where: { id, empresaId: ctx.empresaId, status: "rascunho" },
    data: {
      depositoId: dados.depositoId,
      motivo: dados.motivo,
      retorno: dados.retorno || null,
      itens: itens as unknown as Prisma.InputJsonValue,
      totalCentavos: paraCentavos(itens.reduce((s, i) => s + i.valorTotal, 0)),
      atualizadoEm: new Date().toISOString(),
    },
  });
  return obterDevolucao(ctx, id);
}

export async function cancelarDevolucao(ctx: ContextoCompra, id: string): Promise<DevolucaoDetalhe> {
  await achar(ctx.empresaId, id);
  const r = await prisma.devolucaoCompra.updateMany({ where: { id, empresaId: ctx.empresaId, status: "rascunho" }, data: { status: "cancelada", atualizadoEm: new Date().toISOString() } });
  if (r.count === 0) throw new ErroDeNegocio("Só dá para cancelar uma devolução em rascunho.");
  return obterDevolucao(ctx, id);
}

export async function efetivarDevolucao(ctx: ContextoCompra, entrada: unknown): Promise<DevolucaoDetalhe> {
  const parsed = efetivarDevolucaoSchema.safeParse(entrada);
  if (!parsed.success) throw new ErroDeNegocio("Dados inválidos.");
  const { id, financeiro, vencimento } = parsed.data;
  const d = await achar(ctx.empresaId, id);
  if (d.status !== "rascunho") throw new ErroDeNegocio("Esta devolução já foi efetivada ou cancelada.");
  const itens = lerItens(d.itens);
  if (itens.length === 0) throw new ErroDeNegocio("Informe o que vai ser devolvido e salve.");

  const agora = new Date().toISOString();
  const numeroCompra = formatarNumeroCompra(d.compra.numero);
  const referencia = `Devolução nº ${d.numero} · Compra ${numeroCompra}`;
  try {
    await prisma.$transaction(
      async (tx) => {
        // Marca primeiro: duas pessoas efetivando juntas, só uma passa daqui.
        const marcada = await tx.devolucaoCompra.updateMany({ where: { id, empresaId: ctx.empresaId, status: "rascunho" }, data: { status: "efetivada" } });
        if (marcada.count === 0) throw new ErroDeNegocio("Esta devolução já foi efetivada.");

        for (const i of itens) {
          await registrarMovimentoComTx(tx, ctx.empresaId, {
            produtoId: i.produtoId,
            obraId: d.depositoId,
            tipo: "saida",
            quantidadeInformada: i.quantidade,
            valorUnitario: i.valorUnitario,
            origem: "devolucao_compra",
            lancadoPor: ctx.nome,
            observacao: referencia,
          });
        }

        const ajustes: string[] = [];
        let aReceber = Number(d.totalCentavos);
        if (financeiro === "abater") {
          const contas = await contasDaCompra(tx, ctx.empresaId, d.compra.contaFinanceiraId);
          const depositos = new Set((await tx.obra.findMany({ where: { empresaId: ctx.empresaId, ehDeposito: true }, select: { id: true } })).map((o) => o.id));
          const abertas = contas.filter((c) => c.status === "em_aberto").map((c) => ({ id: c.id, centavos: Number(c.valorCentavos), vencimento: c.dataVencimento }));
          const { mudancas, sobra } = abaterParcelas(abertas, aReceber);
          aReceber = sobra;
          for (const m of mudancas) {
            const conta = contas.find((c) => c.id === m.id)!;
            const detalhes = `${referencia}: ${formatarMoeda(deCentavos(m.antes))} → ${formatarMoeda(deCentavos(m.depois))}`;
            const historico = [...(Array.isArray(conta.historico) ? conta.historico : []), { id: randomUUID(), tipo: m.depois === 0 ? "cancelamento" : "edicao", usuario: ctx.nome, data: agora, detalhes }];
            await tx.contaFinanceira.update({
              where: { id: m.id },
              data: {
                ...(m.depois === 0 ? { status: "cancelada" as const, motivoCancelamento: referencia } : { valorCentavos: m.depois }),
                historico: historico as unknown as Prisma.InputJsonValue,
                atualizadoEm: agora,
              },
            });
            if (m.depois > 0 && conta.rateios.length > 0) {
              const novos = reduzirRateio(conta.rateios.map((r) => ({ obraId: r.obraId, centavos: Number(r.valorCentavos) })), m.depois, depositos);
              await tx.rateioConta.deleteMany({ where: { contaFinanceiraId: m.id } });
              await tx.rateioConta.createMany({ data: novos.map((r) => ({ contaFinanceiraId: m.id, obraId: r.obraId, valorCentavos: r.centavos })) });
            }
            ajustes.push(`Parcela que vence em ${conta.dataVencimento.split("-").reverse().join("/")}: ${formatarMoeda(deCentavos(m.antes))} → ${formatarMoeda(deCentavos(m.depois))}`);
          }
        }
        if (aReceber > 0) {
          await tx.contaFinanceira.create({
            data: {
              empresaId: ctx.empresaId,
              tipo: "receber",
              obraId: d.depositoId,
              valorCentavos: aReceber,
              dataLancamento: agora.slice(0, 10),
              dataVencimento: vencimento,
              status: "em_aberto",
              favorecidoOuCliente: d.compra.fornecedorNome,
              descricao: referencia,
              categoria: "Devolução de compra",
              comprovanteUrl: "",
              historico: [{ id: randomUUID(), tipo: "criacao", usuario: ctx.nome, data: agora }],
              criadoEm: agora,
              atualizadoEm: agora,
            },
          });
          ajustes.push(`Conta a receber de ${formatarMoeda(deCentavos(aReceber))} com vencimento em ${vencimento.split("-").reverse().join("/")}`);
        }

        await tx.devolucaoCompra.update({
          where: { id },
          data: { financeiro, ajustes: ajustes as unknown as Prisma.InputJsonValue, efetivadoPorNome: ctx.nome, efetivadoEm: agora, atualizadoEm: agora },
        });
      },
      { timeout: 60_000, maxWait: 10_000 },
    );
  } catch (erro) {
    if (erro instanceof SaldoInsuficienteError) {
      throw new ErroDeNegocio("Falta saldo no depósito escolhido. Se o material foi para um projeto, traga-o de volta em Estoque > Devolver antes.");
    }
    throw erro;
  }
  return obterDevolucao(ctx, id);
}

/** Anota a NF-e de devolução emitida fora do Elo. Chave vazia apaga a anotação (para corrigir engano). */
export async function registrarNfeDevolucao(ctx: ContextoCompra, id: string, texto: unknown): Promise<DevolucaoDetalhe> {
  const d = await achar(ctx.empresaId, id);
  if (d.status !== "efetivada") throw new ErroDeNegocio("Efetive a devolução antes de registrar a nota.");
  const digitado = typeof texto === "string" ? texto.trim() : "";
  let chave: string | null = null;
  if (digitado) {
    const lida = lerChaveNfe(digitado);
    if (!lida) throw new ErroDeNegocio("Chave de acesso inválida. Confira os 44 números do DANFE.");
    const empresa = await prisma.empresa.findUniqueOrThrow({ where: { id: ctx.empresaId }, select: { documento: true } });
    if (empresa.documento.length === 14 && lida.cnpjEmitente !== empresa.documento) throw new ErroDeNegocio("Essa nota não foi emitida pela sua empresa (o CNPJ da chave é outro).");
    if (await prisma.devolucaoCompra.findFirst({ where: { empresaId: ctx.empresaId, nfChave: lida.chave, NOT: { id } }, select: { id: true } })) throw new ErroDeNegocio("Essa nota já está em outra devolução.");
    chave = lida.chave;
  }
  await prisma.devolucaoCompra.updateMany({ where: { id, empresaId: ctx.empresaId, status: "efetivada" }, data: { nfChave: chave, atualizadoEm: new Date().toISOString() } });
  return obterDevolucao(ctx, id);
}
