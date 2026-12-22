import "server-only";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";
import { paraCentavos } from "@/lib/centavos";
import { configuracaoPadrao } from "@/lib/formaPagamento";
import { saldoDaConta, type LinhaExtrato } from "@/lib/erp/bancos";
import { planoDaEmpresa } from "./planoContas.server";
import { ErroDeNegocio } from "./resultado.server";

// Saldos e movimentos das contas, sem depender da sessão: quem chama (site ou assistente) já conferiu o acesso.

/** Tudo que se moveu nas contas da empresa (ou numa só), em centavos com sinal. */
export async function linhasPorConta(empresaId: string, contaId?: string): Promise<Map<string, LinhaExtrato[]>> {
  const filtro = contaId ? contaId : { not: null };
  const [baixadas, partes, transferencias] = await Promise.all([
    prisma.contaFinanceira.findMany({
      where: { empresaId, status: "baixada", contaBancariaId: filtro, dataBaixa: { not: null } },
      select: { id: true, tipo: true, movimentoAvulso: true, contaBancariaId: true, dataBaixa: true, valorCentavos: true, descricao: true, favorecidoOuCliente: true, criadoEm: true },
    }),
    prisma.parteBaixa.findMany({
      where: { empresaId, contaBancariaId: filtro, conta: { status: "baixada" } },
      select: { id: true, contaBancariaId: true, valorCentavos: true, conta: { select: { tipo: true, dataBaixa: true, descricao: true, favorecidoOuCliente: true, criadoEm: true } } },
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
  for (const p of partes) {
    const entra = p.conta.tipo === "receber";
    somar(p.contaBancariaId!, {
      id: p.id,
      data: p.conta.dataBaixa!,
      criadoEm: p.conta.criadoEm,
      tipo: entra ? "recebimento" : "pagamento",
      descricao: p.conta.descricao,
      pessoa: p.conta.favorecidoOuCliente,
      centavos: Number(p.valorCentavos) * (entra ? 1 : -1),
    });
  }
  for (const t of transferencias) {
    const base = { id: t.id, data: t.data, criadoEm: t.criadoEm, tipo: "transferencia" as const, descricao: t.descricao || "Transferência" };
    if (!contaId || t.origemId === contaId) somar(t.origemId, { ...base, pessoa: `para ${t.destino.nome}`, centavos: -Number(t.valorCentavos) });
    if (!contaId || t.destinoId === contaId) somar(t.destinoId, { ...base, pessoa: `de ${t.origem.nome}`, centavos: Number(t.valorCentavos) });
  }
  return porConta;
}

/** Saldo de hoje de cada conta ativa da empresa, em centavos. */
export async function saldosDasContas(empresaId: string): Promise<{ nome: string; centavos: number }[]> {
  const [contas, linhas] = await Promise.all([
    prisma.contaBancaria.findMany({ where: { empresaId, ativa: true }, orderBy: { nome: "asc" } }),
    linhasPorConta(empresaId),
  ]);
  return contas.map((c) => ({ nome: c.nome, centavos: saldoDaConta(Number(c.saldoInicialCentavos), c.dataSaldoInicial, linhas.get(c.id) ?? []) }));
}

const hojeNoBrasil = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });

/** Conta ativa da empresa, para receber um lançamento na data. */
export async function contaAtiva(empresaId: string, id: string, data: string) {
  const conta = await prisma.contaBancaria.findFirst({ where: { id, empresaId, ativa: true } });
  if (!conta) throw new ErroDeNegocio("Conta bancária não encontrada ou desativada.");
  if (data < conta.dataSaldoInicial) throw new ErroDeNegocio(`A data é anterior ao saldo inicial da conta ${conta.nome}.`);
  if (data > hojeNoBrasil()) throw new ErroDeNegocio("A data não pode ser no futuro. Para o que vai acontecer, lance uma conta a pagar ou a receber.");
  return conta;
}

/** Transferência entre duas contas da empresa (dados já validados). Ninguém vê saldo negativo apagado: só se estorna depois. */
export async function transferirEntreContasDaEmpresa(ctx: { empresaId: string; nome: string }, d: { origemId: string; destinoId: string; valor: number; data: string; descricao?: string }): Promise<{ origem: string; destino: string }> {
  if (d.origemId === d.destinoId) throw new ErroDeNegocio("Escolha contas diferentes.");
  const origem = await contaAtiva(ctx.empresaId, d.origemId, d.data);
  const destino = await contaAtiva(ctx.empresaId, d.destinoId, d.data);
  await prisma.transferenciaBancaria.create({
    data: {
      empresaId: ctx.empresaId,
      origemId: d.origemId,
      destinoId: d.destinoId,
      valorCentavos: paraCentavos(d.valor),
      data: d.data,
      descricao: d.descricao ?? "",
      criadoPorNome: ctx.nome,
      criadoEm: new Date().toISOString(),
    },
  });
  return { origem: origem.nome, destino: destino.nome };
}

export interface ContaBancariaInput {
  id?: string;
  nome: string;
  tipo: string;
  banco?: string;
  agencia?: string;
  numero?: string;
  saldoInicial: number;
  dataSaldoInicial: string;
  ativa?: boolean;
  formas: string[];
}

/** Cria ou altera uma conta (dados já validados). Quem chama confere que é o dono: o saldo inicial muda o caixa. */
export async function salvarContaBancariaDaEmpresa(empresaId: string, d: ContaBancariaInput): Promise<{ id: string }> {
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
}

export interface MovimentoInput {
  tipo: "entrada" | "saida";
  contaBancariaId: string;
  valor: number;
  data: string;
  descricao: string;
  pessoa?: string;
  categoria: string;
  obraId?: string;
}

/** Entrada ou saída direto no banco: nasce como lançamento já baixado, e assim entra no DRE e no custo do projeto. */
export async function lancarMovimentoBancarioDaEmpresa(ctx: { empresaId: string; nome: string }, d: MovimentoInput): Promise<{ conta: string }> {
  const empresaId = ctx.empresaId;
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
      historico: [{ id: crypto.randomUUID(), tipo: "baixa", usuario: ctx.nome, data: agora, detalhes: `Lançado direto na conta ${conta.nome}` }],
      criadoEm: agora,
      atualizadoEm: agora,
    },
  });
  return { conta: conta.nome };
}

/** Desfaz uma entrada, saída ou transferência lançada pelo banco. Nada é apagado: fica cancelada no histórico. */
export async function estornarMovimentoBancarioDaEmpresa(ctx: { empresaId: string; nome: string }, id: string, tipo: "entrada" | "saida" | "transferencia"): Promise<void> {
  const empresaId = ctx.empresaId;
  const agora = new Date().toISOString();
  if (tipo === "transferencia") {
    const r = await prisma.transferenciaBancaria.updateMany({ where: { id, empresaId, canceladaEm: null }, data: { canceladaEm: agora, canceladaPor: ctx.nome } });
    if (r.count === 0) throw new ErroDeNegocio("Essa transferência já foi estornada.");
    return;
  }
  const conta = await prisma.contaFinanceira.findFirst({ where: { id, empresaId, movimentoAvulso: true, status: "baixada" } });
  if (!conta) throw new ErroDeNegocio("Lançamento não encontrado ou já estornado.");
  const historico = (conta.historico as unknown as Prisma.JsonArray) ?? [];
  await prisma.contaFinanceira.updateMany({
    where: { id, empresaId, status: "baixada" },
    data: {
      status: "cancelada",
      motivoCancelamento: "Estornado no banco",
      historico: [...historico, { id: crypto.randomUUID(), tipo: "cancelamento", usuario: ctx.nome, data: agora, detalhes: "Estornado no banco" }],
      atualizadoEm: agora,
    },
  });
}
