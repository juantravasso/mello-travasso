-- CreateTable
CREATE TABLE "NotaServico" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "ambiente" TEXT NOT NULL,
    "serie" INTEGER NOT NULL,
    "numeroDps" INTEGER NOT NULL,
    "status" TEXT NOT NULL,
    "mensagem" TEXT,
    "numero" TEXT,
    "codigoVerificacao" TEXT,
    "urlPortal" TEXT,
    "urlPdf" TEXT,
    "urlXml" TEXT,
    "clienteId" TEXT NOT NULL,
    "orcamentoId" TEXT,
    "dataCompetencia" TEXT NOT NULL,
    "descricao" TEXT NOT NULL,
    "codigoServico" TEXT NOT NULL,
    "valorCentavos" BIGINT NOT NULL,
    "issRetido" BOOLEAN NOT NULL DEFAULT false,
    "percentualTributos" DOUBLE PRECISION,
    "cepServico" TEXT,
    "criadoPorNome" TEXT NOT NULL,
    "criadoEm" TEXT NOT NULL,
    "atualizadoEm" TEXT NOT NULL,
    "justificativa" TEXT,
    "canceladaEm" TEXT,

    CONSTRAINT "NotaServico_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "NotaServico_clienteId_idx" ON "NotaServico"("clienteId");

-- CreateIndex
CREATE UNIQUE INDEX "NotaServico_empresaId_ambiente_serie_numeroDps_key" ON "NotaServico"("empresaId", "ambiente", "serie", "numeroDps");

-- AddForeignKey
ALTER TABLE "NotaServico" ADD CONSTRAINT "NotaServico_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotaServico" ADD CONSTRAINT "NotaServico_clienteId_fkey" FOREIGN KEY ("clienteId") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

