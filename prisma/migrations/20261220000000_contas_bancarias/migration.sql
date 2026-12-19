-- AlterTable
ALTER TABLE "ContaFinanceira" ADD COLUMN     "contaBancariaId" TEXT,
ADD COLUMN     "movimentoAvulso" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "ConfiguracaoFormaPagamento" ADD COLUMN     "contaBancariaId" TEXT;

-- CreateTable
CREATE TABLE "ContaBancaria" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "banco" TEXT NOT NULL DEFAULT '',
    "agencia" TEXT NOT NULL DEFAULT '',
    "numero" TEXT NOT NULL DEFAULT '',
    "saldoInicialCentavos" BIGINT NOT NULL,
    "dataSaldoInicial" TEXT NOT NULL,
    "ativa" BOOLEAN NOT NULL DEFAULT true,
    "criadoEm" TEXT NOT NULL,

    CONSTRAINT "ContaBancaria_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TransferenciaBancaria" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "origemId" TEXT NOT NULL,
    "destinoId" TEXT NOT NULL,
    "valorCentavos" BIGINT NOT NULL,
    "data" TEXT NOT NULL,
    "descricao" TEXT NOT NULL DEFAULT '',
    "criadoPorNome" TEXT NOT NULL,
    "criadoEm" TEXT NOT NULL,
    "canceladaEm" TEXT,
    "canceladaPor" TEXT,

    CONSTRAINT "TransferenciaBancaria_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ContaBancaria_empresaId_nome_key" ON "ContaBancaria"("empresaId", "nome");

-- CreateIndex
CREATE INDEX "TransferenciaBancaria_empresaId_data_idx" ON "TransferenciaBancaria"("empresaId", "data");

-- CreateIndex
CREATE INDEX "ContaFinanceira_contaBancariaId_idx" ON "ContaFinanceira"("contaBancariaId");

-- AddForeignKey
ALTER TABLE "ContaFinanceira" ADD CONSTRAINT "ContaFinanceira_contaBancariaId_fkey" FOREIGN KEY ("contaBancariaId") REFERENCES "ContaBancaria"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConfiguracaoFormaPagamento" ADD CONSTRAINT "ConfiguracaoFormaPagamento_contaBancariaId_fkey" FOREIGN KEY ("contaBancariaId") REFERENCES "ContaBancaria"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContaBancaria" ADD CONSTRAINT "ContaBancaria_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TransferenciaBancaria" ADD CONSTRAINT "TransferenciaBancaria_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TransferenciaBancaria" ADD CONSTRAINT "TransferenciaBancaria_origemId_fkey" FOREIGN KEY ("origemId") REFERENCES "ContaBancaria"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TransferenciaBancaria" ADD CONSTRAINT "TransferenciaBancaria_destinoId_fkey" FOREIGN KEY ("destinoId") REFERENCES "ContaBancaria"("id") ON DELETE CASCADE ON UPDATE CASCADE;

