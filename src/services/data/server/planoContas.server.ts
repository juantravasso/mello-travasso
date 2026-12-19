import "server-only";
import { prisma } from "@/lib/prisma";
import { montarPlano } from "@/lib/erp/planoDeContas";
import type { ContaPlano, TipoConta } from "@/types";

/** Plano de contas de um lado (pagar ou receber) da empresa. */
export async function planoDaEmpresa(empresaId: string, tipo: TipoConta): Promise<ContaPlano[]> {
  const [criadas, ajustes] = await Promise.all([
    prisma.categoriaPersonalizada.findMany({ where: { empresaId, tipoConta: tipo }, orderBy: { criadoEm: "asc" }, select: { id: true, rotulo: true } }),
    prisma.contaDoPlano.findMany({ where: { empresaId, tipoConta: tipo } }),
  ]);
  return montarPlano(tipo, criadas, ajustes);
}

/** Função que dá o nome da conta a partir do valor gravado no lançamento. */
export async function nomesDasContas(empresaId: string, tipo: TipoConta): Promise<(chave: string) => string> {
  const nomes = new Map((await planoDaEmpresa(empresaId, tipo)).map((c) => [c.chave, c.nome]));
  return (chave) => nomes.get(chave) ?? chave;
}
