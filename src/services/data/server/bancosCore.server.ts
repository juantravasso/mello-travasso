import "server-only";
import { prisma } from "@/lib/prisma";
import { saldoDaConta, type LinhaExtrato } from "@/lib/erp/bancos";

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
