-- CreateTable
CREATE TABLE "Cliente" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "codigo" INTEGER NOT NULL,
    "dataCadastro" TEXT NOT NULL,
    "tipoPessoa" TEXT NOT NULL,
    "documento" TEXT NOT NULL,
    "razaoSocial" TEXT NOT NULL,
    "nomeFantasia" TEXT,
    "aniversario" TEXT,
    "indicativoIE" TEXT,
    "inscricaoEstadual" TEXT,
    "inscricaoMunicipal" TEXT,
    "unidadeNegocio" TEXT,
    "moeda" TEXT NOT NULL DEFAULT 'BRL',
    "contato" TEXT,
    "grupo" TEXT,
    "conceito" TEXT,
    "cep" TEXT,
    "logradouro" TEXT,
    "numero" TEXT,
    "complemento" TEXT,
    "bairro" TEXT,
    "cidade" TEXT,
    "estado" TEXT,
    "referencia" TEXT,
    "telefone" TEXT,
    "fax" TEXT,
    "email" TEXT,
    "tipoEmail" TEXT,
    "recebeEmailAutomatico" BOOLEAN NOT NULL DEFAULT true,
    "observacao" TEXT,
    "criadoEm" TEXT NOT NULL,
    "atualizadoEm" TEXT NOT NULL,

    CONSTRAINT "Cliente_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Cliente_empresaId_razaoSocial_idx" ON "Cliente"("empresaId", "razaoSocial");

-- CreateIndex
CREATE UNIQUE INDEX "Cliente_empresaId_codigo_key" ON "Cliente"("empresaId", "codigo");

-- CreateIndex
CREATE UNIQUE INDEX "Cliente_empresaId_documento_key" ON "Cliente"("empresaId", "documento");

-- AddForeignKey
ALTER TABLE "Cliente" ADD CONSTRAINT "Cliente_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

