-- Vários depósitos, balanço e projetos sem saldo de estoque.
ALTER TABLE "Obra" ADD COLUMN "depositoPadrao" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "depositoInativo" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "sigla" TEXT;

UPDATE "Obra" SET "depositoPadrao" = true WHERE "ehDeposito" = true;

DROP INDEX IF EXISTS "Obra_deposito_unico";
CREATE UNIQUE INDEX "Obra_deposito_padrao_unico" ON "Obra"("empresaId") WHERE "depositoPadrao" = true;

CREATE TABLE "Balanco" (
    "id" TEXT NOT NULL,
    "empresaId" TEXT NOT NULL,
    "numero" INTEGER NOT NULL,
    "depositoId" TEXT NOT NULL,
    "titulo" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'rascunho',
    "itens" JSONB NOT NULL DEFAULT '[]',
    "criadoPorNome" TEXT NOT NULL,
    "criadoEm" TEXT NOT NULL,
    "atualizadoPorNome" TEXT NOT NULL,
    "atualizadoEm" TEXT NOT NULL,
    "efetivadoPorNome" TEXT,
    "efetivadoEm" TEXT,

    CONSTRAINT "Balanco_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Balanco_empresaId_numero_key" ON "Balanco"("empresaId", "numero");

ALTER TABLE "Balanco" ADD CONSTRAINT "Balanco_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "Empresa"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- O material que estava parado dentro de projetos passa a contar como consumido: o custo já registrado continua,
-- o saldo zera e fica uma linha no histórico (decisão do dono do produto).
INSERT INTO "MovimentoEstoque" ("id", "empresaId", "produtoId", "obraId", "tipo", "quantidade", "origem", "lancadoPor", "observacao", "criadoEm")
SELECT gen_random_uuid()::text, s."empresaId", s."produtoId", s."obraId", 'ajuste', 0, 'manual', 'Sistema',
       'Consumido no projeto (saldo de ' || s."quantidade"::text || '): destinar ao projeto passou a dar baixa no estoque.',
       to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM "SaldoEstoque" s JOIN "Obra" o ON o."id" = s."obraId"
WHERE o."ehDeposito" = false AND s."quantidade" <> 0;

UPDATE "SaldoEstoque" s SET "quantidade" = 0, "atualizadoEm" = to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM "Obra" o
WHERE o."id" = s."obraId" AND o."ehDeposito" = false AND s."quantidade" <> 0;
