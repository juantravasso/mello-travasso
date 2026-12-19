-- Só acrescenta colunas; o código já publicado continua funcionando.
ALTER TABLE "Fornecedor"
  ADD COLUMN "codigo" INTEGER,
  ADD COLUMN "nomeFantasia" TEXT,
  ADD COLUMN "situacaoReceita" TEXT,
  ADD COLUMN "ativo" BOOLEAN NOT NULL DEFAULT true;

-- Numera os que já existem, na ordem em que foram cadastrados.
UPDATE "Fornecedor" f SET "codigo" = n.n
FROM (SELECT "id", row_number() OVER (PARTITION BY "empresaId" ORDER BY "criadoEm", "id") AS n FROM "Fornecedor") n
WHERE n."id" = f."id";

CREATE UNIQUE INDEX "Fornecedor_empresaId_codigo_key" ON "Fornecedor"("empresaId", "codigo");

-- O banco dá o próximo código, por qualquer caminho de cadastro. A trava evita dois iguais ao mesmo tempo.
CREATE FUNCTION numerar_fornecedor() RETURNS trigger AS $$
BEGIN
  IF NEW."codigo" IS NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('fornecedor:' || NEW."empresaId"));
    SELECT coalesce(max("codigo"), 0) + 1 INTO NEW."codigo" FROM "Fornecedor" WHERE "empresaId" = NEW."empresaId";
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER numerar_fornecedor BEFORE INSERT ON "Fornecedor" FOR EACH ROW EXECUTE FUNCTION numerar_fornecedor();
