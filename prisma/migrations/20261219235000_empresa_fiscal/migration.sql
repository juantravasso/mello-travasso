-- Só acrescenta colunas opcionais.
ALTER TABLE "Empresa"
  ADD COLUMN "inscricaoEstadual" TEXT,
  ADD COLUMN "inscricaoMunicipal" TEXT,
  ADD COLUMN "regimeTributario" TEXT,
  ADD COLUMN "cnae" TEXT;
