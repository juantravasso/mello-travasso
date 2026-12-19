"use server";

import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { exigirGestaoAction, exigirGestaoEscritaAction } from "@/lib/auth/dal";
import { ACESSO } from "@/lib/auth/modulos";
import { deCentavos, paraCentavos } from "@/lib/centavos";
import { configuracaoPadrao } from "@/lib/formaPagamento";
import { montarExtrato, saldoDaConta, TIPOS_CONTA_BANCARIA, type LinhaExtrato, type TipoContaBancaria } from "@/lib/erp/bancos";
import type {
  ExtratoBancario,
  MovimentoBancarioInput,
  OpcoesDeContaBancaria,
  PainelBancos,
  ResultadoAction,
  SalvarContaBancariaInput,
  TransferenciaInput,
} from "@/types";
import { planoDaEmpresa } from "./planoContas.server";
import { ErroDeNegocio, executar } from "./resultado.server";

const dia = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida.");
const valor = z.number().positive("Informe o valor.").max(100_000_000);
const hojeNoBrasil = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });

const contaSchema = z
  .object({
    id: z.string().uuid().optional(),
    nome: z.string().trim().min(2, "Dê um nome à conta.").max(60),
    tipo: z.enum(TIPOS_CONTA_BANCARIA.map((t) => t.chave) as [TipoContaBancaria, ...TipoContaBancaria[]]),
    banco: z.string().trim().max(60).optional(),
    agencia: z.string().trim().max(20).optional(),
    numero: z.string().trim().max(30).optional(),
    saldoInicial: z.number().min(-100_000_000).max(100_000_000),
    dataSaldoInicial: dia,
    ativa: z.boolean().optional(),
    formas: z.array(z.string().trim().min(1).max(100)).max(50),
  })
  .strict();

const movimentoSchema = z
  .object({
    tipo: z.enum(["entrada", "saida"]),
    contaBancariaId: z.string().uuid("Escolha a conta."),
    valor,
    data: dia,
    descricao: z.string().trim().min(3, "Descreva o lançamento.").max(200),
    pessoa: z.string().trim().max(120).optional(),
    categoria: z.string().trim().min(1, "Escolha a conta do plano de contas.").max(100),
    obraId: z.string().uuid().optional(),
  })
  .strict();

const transferenciaSchema = z
  .object({ origemId: z.string().uuid("Escolha de onde sai."), destinoId: z.string().uuid("Escolha para onde vai."), valor, data: dia, descricao: z.string().trim().max(200).optional() })
  .strict();

function validar<T>(schema: z.ZodType<T>, entrada: unknown): T {
  const r = schema.safeParse(entrada);
  if (!r.success) throw new ErroDeNegocio(r.error.issues[0]?.message ?? "Dados inválidos.");
  return r.data;
}

const ver = () => exigirGestaoAction("bancos");
const mexer = () => exigirGestaoEscritaAction("bancos");

/** Conta ativa da empresa, para receber um lançamento na data. */
async function contaAtiva(empresaId: string, id: string, data: string) {
  const conta = await prisma.contaBancaria.findFirst({ where: { id, empresaId, ativa: true } });
  if (!conta) throw new ErroDeNegocio("Conta bancária não encontrada ou desativada.");
  if (data < conta.dataSaldoInicial) throw new ErroDeNegocio(`A data é anterior ao saldo inicial da conta ${conta.nome}.`);
  if (data > hojeNoBrasil()) throw new ErroDeNegocio("A data não pode ser no futuro. Para o que vai acontecer, lance uma conta a pagar ou a receber.");
  return conta;
}

/** Tudo que se moveu nas contas da empresa (ou numa só), em centavos com sinal. */
async function linhasPorConta(empresaId: string, contaId?: string): Promise<Map<string, LinhaExtrato[]>> {
  const filtro = contaId ? contaId : { not: null };
  const [baixadas, transferencias] = await Promise.all([
    prisma.contaFinanceira.findMany({
      where: { empresaId, status: "baixada", contaBancariaId: filtro, dataBaixa: { not: null } },
      select: { id: true, tipo: true, movimentoAvulso: true, contaBancariaId: true, dataBaixa: true, valorCentavos: true, descricao: true, favorecidoOuCliente: true, criadoEm: true },
    }),
    prisma.transferenciaBancaria.findMany({
      where: { empresaId, canceladaEm: null, ...(contaId ? { OR: [{ origemId: contaId }, { destinoId: contaId }] } : {}) },
      include: { origem: { select: { nome: true } }, destino: { select: { nome: true } } },
    }),
  ]);
  const porConta = new Map<string, LinhaExtrato[]>();
  const somar = (conta: string, linha: LinhaExtrato) => {
    const lista = porConta.get(conta);
    if (lista) lista.push(linha);
    else porConta.set(conta, [linha]);
  };
  for (const b of baixadas) {
    const entra = b.tipo === "receber";
    somar(b.contaBancariaId!, {
      id: b.id,
      data: b.dataBaixa!,
      criadoEm: b.criadoEm,
      tipo: b.movimentoAvulso ? (entra ? "entrada" : "saida") : entra ? "recebimento" : "pagamento",
      descricao: b.descricao,
      pessoa: b.favorecidoOuCliente,
      centavos: Number(b.valorCentavos) * (entra ? 1 : -1),
    });
  }
  for (const t of transferencias) {
    const base = { id: t.id, data: t.data, criadoEm: t.criadoEm, tipo: "transferencia" as const, descricao: t.descricao || "Transferência" };
    if (!contaId || t.origemId === contaId) somar(t.origemId, { ...base, pessoa: `para ${t.destino.nome}`, centavos: -Number(t.valorCentavos) });
    if (!contaId || t.destinoId === contaId) somar(t.destinoId, { ...base, pessoa: `de ${t.origem.nome}`, centavos: Number(t.valorCentavos) });
  }
  return porConta;
}

export async function carregarPainelBancos(): Promise<PainelBancos> {
  const sessao = await ver();
  const empresaId = sessao.empresaId;
  const [contas, linhas] = await Promise.all([
    prisma.contaBancaria.findMany({ where: { empresaId }, orderBy: [{ ativa: "desc" }, { nome: "asc" }], include: { formas: { select: { chave: true } } } }),
    linhasPorConta(empresaId),
  ]);
  const inicio = contas.filter((c) => c.ativa).map((c) => c.dataSaldoInicial).sort()[0];
  const semConta = inicio
    ? await prisma.contaFinanceira.findMany({
        where: { empresaId, status: "baixada", contaBancariaId: null, dataBaixa: { gte: inicio } },
        orderBy: { dataBaixa: "desc" },
        take: 100,
        select: { id: true, tipo: true, dataBaixa: true, descricao: true, favorecidoOuCliente: true, valorCentavos: true },
      })
    : [];
  return {
    dono: sessao.papel === "dono",
    contas: contas.map((c) => ({
      id: c.id,
      nome: c.nome,
      tipo: c.tipo as TipoContaBancaria,
      banco: c.banco,
      agencia: c.agencia,
      numero: c.numero,
      saldoInicial: deCentavos(c.saldoInicialCentavos),
      dataSaldoInicial: c.dataSaldoInicial,
      saldo: saldoDaConta(Number(c.saldoInicialCentavos), c.dataSaldoInicial, linhas.get(c.id) ?? []) / 100,
      ativa: c.ativa,
      formas: c.formas.map((f) => f.chave),
    })),
    semConta: semConta.map((s) => ({ id: s.id, tipo: s.tipo, data: s.dataBaixa!, descricao: s.descricao, pessoa: s.favorecidoOuCliente, valor: deCentavos(s.valorCentavos) })),
  };
}

export async function carregarExtrato(contaBancariaId: string, de: string, ate: string): Promise<ResultadoAction<ExtratoBancario>> {
  return executar(async () => {
    const sessao = await ver();
    validar(dia, de);
    validar(dia, ate);
    if (de > ate) throw new ErroDeNegocio("A data inicial é depois da final.");
    const conta = await prisma.contaBancaria.findFirst({ where: { id: contaBancariaId, empresaId: sessao.empresaId } });
    if (!conta) throw new ErroDeNegocio("Conta bancária não encontrada.");
    const linhas = (await linhasPorConta(sessao.empresaId, conta.id)).get(conta.id) ?? [];
    return montarExtrato(Number(conta.saldoInicialCentavos), conta.dataSaldoInicial, linhas, de, ate);
  });
}

/** Cria ou altera uma conta. Só o dono: o saldo inicial muda o caixa da empresa. */
export async function salvarContaBancaria(entrada: SalvarContaBancariaInput): Promise<ResultadoAction<{ id: string }>> {
  return executar(async () => {
    const sessao = await mexer();
    if (sessao.papel !== "dono") throw new ErroDeNegocio("Só o dono da empresa cria ou altera contas bancárias.");
    const d = validar(contaSchema, entrada);
    const empresaId = sessao.empresaId;
    if (d.dataSaldoInicial > hojeNoBrasil()) throw new ErroDeNegocio("A data do saldo inicial não pode ser no futuro.");
    const outras = await prisma.contaBancaria.findMany({ where: { empresaId }, select: { id: true, nome: true } });
    if (d.id && !outras.some((c) => c.id === d.id)) throw new ErroDeNegocio("Conta bancária não encontrada.");
    if (outras.some((c) => c.id !== d.id && c.nome.toLowerCase() === d.nome.toLowerCase())) throw new ErroDeNegocio("Já existe uma conta com esse nome.");

    const campos = {
      nome: d.nome,
      tipo: d.tipo,
      banco: d.banco ?? "",
      agencia: d.agencia ?? "",
      numero: d.numero ?? "",
      saldoInicialCentavos: paraCentavos(d.saldoInicial),
      dataSaldoInicial: d.dataSaldoInicial,
      ativa: d.ativa ?? true,
    };
    const agora = new Date().toISOString();
    const formas = campos.ativa ? [...new Set(d.formas)] : [];
    const id = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const contaId = d.id ?? (await tx.contaBancaria.create({ data: { ...campos, empresaId, criadoEm: agora } })).id;
      if (d.id) await tx.contaBancaria.updateMany({ where: { id: d.id, empresaId }, data: campos });
      await tx.configuracaoFormaPagamento.updateMany({ where: { empresaId, contaBancariaId: contaId, chave: { notIn: formas } }, data: { contaBancariaId: null, atualizadoEm: agora } });
      for (const chave of formas) {
        const padrao = configuracaoPadrao(chave);
        await tx.configuracaoFormaPagamento.upsert({
          where: { empresaId_chave: { empresaId, chave } },
          create: { empresaId, chave, baixaAutomatica: padrao.baixaAutomatica, diaVencimento: padrao.diaVencimento, contaBancariaId: contaId, atualizadoEm: agora },
          update: { contaBancariaId: contaId, atualizadoEm: agora },
        });
      }
      return contaId;
    });
    return { id };
  });
}

/** Entrada ou saída direto no banco: nasce como lançamento já baixado, e assim entra no DRE e no custo do projeto. */
export async function lancarMovimentoBancario(entrada: MovimentoBancarioInput): Promise<ResultadoAction<null>> {
  return executar(async () => {
    const sessao = await mexer();
    const d = validar(movimentoSchema, entrada);
    const empresaId = sessao.empresaId;
    const tipo = d.tipo === "entrada" ? "receber" : "pagar";
    const conta = await contaAtiva(empresaId, d.contaBancariaId, d.data);
    const plano = await planoDaEmpresa(empresaId, tipo);
    if (!plano.some((c) => c.chave === d.categoria && c.ativo)) throw new ErroDeNegocio("Conta do plano de contas não encontrada ou desativada.");
    if (d.obraId) {
      const obra = await prisma.obra.findFirst({ where: { id: d.obraId, empresaId }, select: { ehDeposito: true } });
      if (!obra || (obra.ehDeposito && tipo === "receber")) throw new ErroDeNegocio("Projeto não encontrado.");
    }
    const agora = new Date().toISOString();
    await prisma.contaFinanceira.create({
      data: {
        empresaId,
        tipo,
        obraId: d.obraId ?? null,
        valorCentavos: paraCentavos(d.valor),
        dataLancamento: hojeNoBrasil(),
        dataVencimento: d.data,
        dataBaixa: d.data,
        status: "baixada",
        favorecidoOuCliente: d.pessoa || d.descricao,
        descricao: d.descricao,
        categoria: d.categoria,
        comprovanteUrl: "",
        contaBancariaId: conta.id,
        movimentoAvulso: true,
        historico: [{ id: crypto.randomUUID(), tipo: "baixa", usuario: sessao.nome, data: agora, detalhes: `Lançado direto na conta ${conta.nome}` }],
        criadoEm: agora,
        atualizadoEm: agora,
      },
    });
    return null;
  });
}

export async function transferirEntreContas(entrada: TransferenciaInput): Promise<ResultadoAction<null>> {
  return executar(async () => {
    const sessao = await mexer();
    const d = validar(transferenciaSchema, entrada);
    if (d.origemId === d.destinoId) throw new ErroDeNegocio("Escolha contas diferentes.");
    await contaAtiva(sessao.empresaId, d.origemId, d.data);
    await contaAtiva(sessao.empresaId, d.destinoId, d.data);
    await prisma.transferenciaBancaria.create({
      data: {
        empresaId: sessao.empresaId,
        origemId: d.origemId,
        destinoId: d.destinoId,
        valorCentavos: paraCentavos(d.valor),
        data: d.data,
        descricao: d.descricao ?? "",
        criadoPorNome: sessao.nome,
        criadoEm: new Date().toISOString(),
      },
    });
    return null;
  });
}

/** Desfaz uma entrada, saída ou transferência lançada aqui. Nada é apagado: fica cancelada no histórico. */
export async function estornarMovimentoBancario(id: string, tipo: "entrada" | "saida" | "transferencia"): Promise<ResultadoAction<null>> {
  return executar(async () => {
    const sessao = await mexer();
    validar(z.string().uuid(), id);
    const empresaId = sessao.empresaId;
    const agora = new Date().toISOString();
    if (tipo === "transferencia") {
      const r = await prisma.transferenciaBancaria.updateMany({ where: { id, empresaId, canceladaEm: null }, data: { canceladaEm: agora, canceladaPor: sessao.nome } });
      if (r.count === 0) throw new ErroDeNegocio("Essa transferência já foi estornada.");
      return null;
    }
    const conta = await prisma.contaFinanceira.findFirst({ where: { id, empresaId, movimentoAvulso: true, status: "baixada" } });
    if (!conta) throw new ErroDeNegocio("Lançamento não encontrado ou já estornado.");
    const historico = (conta.historico as unknown as Prisma.JsonArray) ?? [];
    await prisma.contaFinanceira.updateMany({
      where: { id, empresaId, status: "baixada" },
      data: {
        status: "cancelada",
        motivoCancelamento: "Estornado no banco",
        historico: [...historico, { id: crypto.randomUUID(), tipo: "cancelamento", usuario: sessao.nome, data: agora, detalhes: "Estornado no banco" }],
        atualizadoEm: agora,
      },
    });
    return null;
  });
}

/** Coloca numa conta uma baixa que ficou sem ela. */
export async function definirContaDaBaixa(contaFinanceiraId: string, contaBancariaId: string): Promise<ResultadoAction<null>> {
  return executar(async () => {
    const sessao = await mexer();
    validar(z.string().uuid(), contaFinanceiraId);
    validar(z.string().uuid(), contaBancariaId);
    const empresaId = sessao.empresaId;
    const lancamento = await prisma.contaFinanceira.findFirst({ where: { id: contaFinanceiraId, empresaId, status: "baixada", contaBancariaId: null }, select: { dataBaixa: true } });
    if (!lancamento?.dataBaixa) throw new ErroDeNegocio("Lançamento não encontrado ou já com conta.");
    const conta = await contaAtiva(empresaId, contaBancariaId, lancamento.dataBaixa);
    await prisma.contaFinanceira.updateMany({ where: { id: contaFinanceiraId, empresaId, contaBancariaId: null }, data: { contaBancariaId: conta.id, atualizadoEm: new Date().toISOString() } });
    return null;
  });
}

/** Nomes das contas (sem saldo) para quem dá baixa escolher. */
export async function listarContasParaBaixa(): Promise<OpcoesDeContaBancaria> {
  const sessao = await exigirGestaoAction(...ACESSO.contasPagarEscrever, ...ACESSO.contasReceberEscrever, "bancos");
  const contas = await prisma.contaBancaria.findMany({
    where: { empresaId: sessao.empresaId, ativa: true },
    orderBy: { nome: "asc" },
    select: { id: true, nome: true, formas: { select: { chave: true } } },
  });
  return {
    contas: contas.map((c) => ({ id: c.id, nome: c.nome })),
    padraoPorForma: Object.fromEntries(contas.flatMap((c) => c.formas.map((f) => [f.chave, c.id]))),
  };
}
