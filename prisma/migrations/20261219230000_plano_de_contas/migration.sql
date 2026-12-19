-- Só acrescenta; o código já publicado continua funcionando.
CREATE TABLE "ContaDoPlano" (
  "id" TEXT NOT NULL,
  "empresaId" TEXT NOT NULL,
  "tipoConta" "TipoContaDb" NOT NULL,
  "chave" TEXT NOT NULL,
  "codigo" TEXT,
  "nome" TEXT,
  "grupo" TEXT,
  "linhaDre" TEXT,
  "ativo" BOOLEAN NOT NULL DEFAULT true,
  "atualizadoEm" TEXT NOT NULL,
  CONSTRAINT "ContaDoPlano_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ContaDoPlano_empresaId_tipoConta_chave_key" ON "ContaDoPlano"("empresaId", "tipoConta", "chave");
ALTER TABLE "ContaDoPlano" ADD CONSTRAINT "ContaDoPlano_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ConfiguracaoFormaPagamento"
  ADD COLUMN "nome" TEXT,
  ADD COLUMN "ativo" BOOLEAN NOT NULL DEFAULT true;
