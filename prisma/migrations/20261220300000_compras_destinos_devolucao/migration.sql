-- AlterTable
ALTER TABLE "CompraItem" ADD COLUMN     "destinos" JSONB NOT NULL DEFAULT '[]';

-- CreateTable
CREATE TABLE "DevolucaoCompra" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "numero" INTEGER NOT NULL,
    "compraId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'rascunho',
    "motivo" TEXT NOT NULL,
    "retorno" TEXT,
    "depositoId" TEXT NOT NULL,
    "itens" JSONB NOT NULL DEFAULT '[]',
    "totalCentavos" BIGINT NOT NULL DEFAULT 0,
    "financeiro" TEXT,
    "ajustes" JSONB NOT NULL DEFAULT '[]',
    "criadoPorNome" TEXT NOT NULL,
    "criadoEm" TEXT NOT NULL,
    "atualizadoEm" TEXT NOT NULL,
    "efetivadoPorNome" TEXT,
    "efetivadoEm" TEXT,

    CONSTRAINT "DevolucaoCompra_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DevolucaoCompra_compraId_idx" ON "DevolucaoCompra"("compraId");

-- CreateIndex
CREATE UNIQUE INDEX "DevolucaoCompra_empresaId_numero_key" ON "DevolucaoCompra"("empresaId", "numero");

-- AddForeignKey
ALTER TABLE "DevolucaoCompra" ADD CONSTRAINT "DevolucaoCompra_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DevolucaoCompra" ADD CONSTRAINT "DevolucaoCompra_compraId_fkey" FOREIGN KEY ("compraId") REFERENCES "Compra"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

