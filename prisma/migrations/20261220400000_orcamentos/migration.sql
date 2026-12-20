-- CreateTable
CREATE TABLE "Orcamento" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "numero" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'rascunho',
    "clienteId" TEXT NOT NULL,
    "data" TEXT NOT NULL,
    "validadeAte" TEXT NOT NULL,
    "titulo" TEXT NOT NULL,
    "endereco" TEXT,
    "itens" JSONB NOT NULL DEFAULT '[]',
    "descontoCentavos" BIGINT NOT NULL DEFAULT 0,
    "totalCentavos" BIGINT NOT NULL DEFAULT 0,
    "condicoes" TEXT,
    "prazo" TEXT,
    "observacao" TEXT,
    "motivoRecusa" TEXT,
    "obraId" TEXT,
    "criadoPorNome" TEXT NOT NULL,
    "criadoEm" TEXT NOT NULL,
    "atualizadoEm" TEXT NOT NULL,
    "respondidoPorNome" TEXT,
    "respondidoEm" TEXT,

    CONSTRAINT "Orcamento_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ServicoCatalogo" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "chave" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "unidade" TEXT,
    "precoCentavos" BIGINT NOT NULL DEFAULT 0,
    "atualizadoEm" TEXT NOT NULL,

    CONSTRAINT "ServicoCatalogo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Orcamento_clienteId_idx" ON "Orcamento"("clienteId");

-- CreateIndex
CREATE UNIQUE INDEX "Orcamento_empresaId_numero_key" ON "Orcamento"("empresaId", "numero");

-- CreateIndex
CREATE UNIQUE INDEX "ServicoCatalogo_empresaId_chave_key" ON "ServicoCatalogo"("empresaId", "chave");

-- AddForeignKey
ALTER TABLE "Orcamento" ADD CONSTRAINT "Orcamento_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Orcamento" ADD CONSTRAINT "Orcamento_clienteId_fkey" FOREIGN KEY ("clienteId") REFERENCES "Cliente"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServicoCatalogo" ADD CONSTRAINT "ServicoCatalogo_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE CASCADE ON UPDATE CASCADE;

