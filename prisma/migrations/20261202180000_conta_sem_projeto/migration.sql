-- Despesa geral (sem projeto): so a conta a pagar pode ficar sem projeto; a regra fica no codigo.
ALTER TABLE "ContaFinanceira" ALTER COLUMN "obraId" DROP NOT NULL;
