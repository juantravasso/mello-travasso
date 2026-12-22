import "server-only";
import { prisma } from "@/lib/prisma";
import { paraCentavos } from "@/lib/centavos";
import { saldoDaConta, type LinhaExtrato } from "@/lib/erp/bancos";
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
