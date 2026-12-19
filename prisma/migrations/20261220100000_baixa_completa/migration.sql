-- AlterTable
ALTER TABLE "ContaFinanceira" ADD COLUMN     "descontoCentavos" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "jurosCentavos" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "multaCentavos" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "origemParcialId" TEXT;

-- CreateTable
CREATE TABLE "ParteBaixa" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "contaId" TEXT NOT NULL,
    "contaBancariaId" TEXT,
    "formaPagamento" TEXT,
    "valorCentavos" BIGINT NOT NULL,

    CONSTRAINT "ParteBaixa_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ParteBaixa_contaId_idx" ON "ParteBaixa"("contaId");

-- CreateIndex
CREATE INDEX "ParteBaixa_contaBancariaId_idx" ON "ParteBaixa"("contaBancariaId");

-- CreateIndex
CREATE INDEX "ContaFinanceira_origemParcialId_idx" ON "ContaFinanceira"("origemParcialId");

-- AddForeignKey
ALTER TABLE "ParteBaixa" ADD CONSTRAINT "ParteBaixa_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ParteBaixa" ADD CONSTRAINT "ParteBaixa_contaId_fkey" FOREIGN KEY ("contaId") REFERENCES "ContaFinanceira"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ParteBaixa" ADD CONSTRAINT "ParteBaixa_contaBancariaId_fkey" FOREIGN KEY ("contaBancariaId") REFERENCES "ContaBancaria"("id") ON DELETE CASCADE ON UPDATE CASCADE;

