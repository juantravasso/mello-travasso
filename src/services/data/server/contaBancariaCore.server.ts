import "server-only";
import type { Prisma } from "@prisma/client";
import type { prisma } from "@/lib/prisma";

type Db = Prisma.TransactionClient | typeof prisma;

/** Conta bancária que já vem escolhida para a forma de pagamento (nula se não houver ou estiver desativada). */
export async function contaPadraoDaForma(db: Db, empresaId: string, forma: string | null | undefined): Promise<{ id: string; nome: string } | null> {
  if (!forma) return null;
  const linha = await db.configuracaoFormaPagamento.findUnique({
    where: { empresaId_chave: { empresaId, chave: forma } },
    select: { contaBancaria: { select: { id: true, nome: true, ativa: true } } },
  });
  const conta = linha?.contaBancaria;
  return conta?.ativa ? { id: conta.id, nome: conta.nome } : null;
}
