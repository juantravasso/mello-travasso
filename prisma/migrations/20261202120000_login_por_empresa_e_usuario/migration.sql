-- Login por empresa + usuário: e-mail passa a ser opcional e cada pessoa ganha um nome de entrada único na empresa.
ALTER TABLE "Usuario" ALTER COLUMN "email" DROP NOT NULL;
ALTER TABLE "Usuario" ADD COLUMN "usuarioLogin" TEXT;

-- Preenche quem já existe: primeiro nome sem acento nem símbolos; repetido na mesma empresa ganha número (joao, joao2…).
WITH base AS (
  SELECT id, "empresaId", "criadoEm",
         COALESCE(NULLIF(regexp_replace(lower(translate(split_part(btrim("nome"), ' ', 1),
           'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑáàâãäéèêëíìîïóòôõöúùûüçñ',
           'AAAAAEEEEIIIIOOOOOUUUUCNaaaaaeeeeiiiiooooouuuucn')), '[^a-z0-9]', '', 'g'), ''), 'usuario') AS b
  FROM "Usuario"
), numerada AS (
  SELECT id, b, row_number() OVER (PARTITION BY "empresaId", b ORDER BY "criadoEm", id) AS n FROM base
)
UPDATE "Usuario" u
SET "usuarioLogin" = CASE WHEN numerada.n = 1 THEN numerada.b ELSE numerada.b || numerada.n::text END
FROM numerada WHERE u.id = numerada.id;

CREATE UNIQUE INDEX "Usuario_empresaId_usuarioLogin_key" ON "Usuario"("empresaId", "usuarioLogin");
