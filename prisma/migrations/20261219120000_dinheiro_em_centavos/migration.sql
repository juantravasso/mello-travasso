-- Dinheiro em centavos inteiros (BIGINT). As colunas antigas em reais continuam e são mantidas iguais por gatilho,
-- nos dois sentidos: o código anterior segue funcionando durante a publicação e é possível voltar atrás.

-- Obra.orcamentoPrevisto
ALTER TABLE "Obra" ADD COLUMN "orcamentoPrevistoCentavos" BIGINT;
UPDATE "Obra" SET "orcamentoPrevistoCentavos" = round("orcamentoPrevisto"::numeric * 100) WHERE "orcamentoPrevisto" IS NOT NULL;
ALTER TABLE "Obra" ALTER COLUMN "orcamentoPrevisto" DROP NOT NULL, ALTER COLUMN "orcamentoPrevisto" DROP DEFAULT;

-- ContaFinanceira.valor
ALTER TABLE "ContaFinanceira" ADD COLUMN "valorCentavos" BIGINT;
UPDATE "ContaFinanceira" SET "valorCentavos" = round("valor"::numeric * 100) WHERE "valor" IS NOT NULL;
ALTER TABLE "ContaFinanceira" ALTER COLUMN "valorCentavos" SET NOT NULL;
ALTER TABLE "ContaFinanceira" ALTER COLUMN "valor" DROP NOT NULL, ALTER COLUMN "valor" DROP DEFAULT;

-- ItemProduto.valorTotal
ALTER TABLE "ItemProduto" ADD COLUMN "valorTotalCentavos" BIGINT;
UPDATE "ItemProduto" SET "valorTotalCentavos" = round("valorTotal"::numeric * 100) WHERE "valorTotal" IS NOT NULL;
ALTER TABLE "ItemProduto" ALTER COLUMN "valorTotalCentavos" SET NOT NULL;
ALTER TABLE "ItemProduto" ALTER COLUMN "valorTotal" DROP NOT NULL, ALTER COLUMN "valorTotal" DROP DEFAULT;

-- Funcionario.salario
ALTER TABLE "Funcionario" ADD COLUMN "salarioCentavos" BIGINT;
UPDATE "Funcionario" SET "salarioCentavos" = round("salario"::numeric * 100) WHERE "salario" IS NOT NULL;
ALTER TABLE "Funcionario" ALTER COLUMN "salario" DROP NOT NULL, ALTER COLUMN "salario" DROP DEFAULT;

-- RateioConta.valor
ALTER TABLE "RateioConta" ADD COLUMN "valorCentavos" BIGINT;
UPDATE "RateioConta" SET "valorCentavos" = round("valor"::numeric * 100) WHERE "valor" IS NOT NULL;
ALTER TABLE "RateioConta" ALTER COLUMN "valorCentavos" SET NOT NULL;
ALTER TABLE "RateioConta" ALTER COLUMN "valor" DROP NOT NULL, ALTER COLUMN "valor" DROP DEFAULT;

-- Compra.frete
ALTER TABLE "Compra" ADD COLUMN "freteCentavos" BIGINT DEFAULT 0;
UPDATE "Compra" SET "freteCentavos" = round("frete"::numeric * 100) WHERE "frete" IS NOT NULL;
ALTER TABLE "Compra" ALTER COLUMN "freteCentavos" SET NOT NULL;
ALTER TABLE "Compra" ALTER COLUMN "frete" DROP NOT NULL, ALTER COLUMN "frete" DROP DEFAULT;

-- Compra.seguro
ALTER TABLE "Compra" ADD COLUMN "seguroCentavos" BIGINT DEFAULT 0;
UPDATE "Compra" SET "seguroCentavos" = round("seguro"::numeric * 100) WHERE "seguro" IS NOT NULL;
ALTER TABLE "Compra" ALTER COLUMN "seguroCentavos" SET NOT NULL;
ALTER TABLE "Compra" ALTER COLUMN "seguro" DROP NOT NULL, ALTER COLUMN "seguro" DROP DEFAULT;

-- Compra.outrasDespesas
ALTER TABLE "Compra" ADD COLUMN "outrasDespesasCentavos" BIGINT DEFAULT 0;
UPDATE "Compra" SET "outrasDespesasCentavos" = round("outrasDespesas"::numeric * 100) WHERE "outrasDespesas" IS NOT NULL;
ALTER TABLE "Compra" ALTER COLUMN "outrasDespesasCentavos" SET NOT NULL;
ALTER TABLE "Compra" ALTER COLUMN "outrasDespesas" DROP NOT NULL, ALTER COLUMN "outrasDespesas" DROP DEFAULT;

-- Compra.descontoTotal
ALTER TABLE "Compra" ADD COLUMN "descontoTotalCentavos" BIGINT DEFAULT 0;
UPDATE "Compra" SET "descontoTotalCentavos" = round("descontoTotal"::numeric * 100) WHERE "descontoTotal" IS NOT NULL;
ALTER TABLE "Compra" ALTER COLUMN "descontoTotalCentavos" SET NOT NULL;
ALTER TABLE "Compra" ALTER COLUMN "descontoTotal" DROP NOT NULL, ALTER COLUMN "descontoTotal" DROP DEFAULT;

-- Compra.valorProdutos
ALTER TABLE "Compra" ADD COLUMN "valorProdutosCentavos" BIGINT DEFAULT 0;
UPDATE "Compra" SET "valorProdutosCentavos" = round("valorProdutos"::numeric * 100) WHERE "valorProdutos" IS NOT NULL;
ALTER TABLE "Compra" ALTER COLUMN "valorProdutosCentavos" SET NOT NULL;
ALTER TABLE "Compra" ALTER COLUMN "valorProdutos" DROP NOT NULL, ALTER COLUMN "valorProdutos" DROP DEFAULT;

-- Compra.valorTotal
ALTER TABLE "Compra" ADD COLUMN "valorTotalCentavos" BIGINT DEFAULT 0;
UPDATE "Compra" SET "valorTotalCentavos" = round("valorTotal"::numeric * 100) WHERE "valorTotal" IS NOT NULL;
ALTER TABLE "Compra" ALTER COLUMN "valorTotalCentavos" SET NOT NULL;
ALTER TABLE "Compra" ALTER COLUMN "valorTotal" DROP NOT NULL, ALTER COLUMN "valorTotal" DROP DEFAULT;

-- CompraItem.desconto
ALTER TABLE "CompraItem" ADD COLUMN "descontoCentavos" BIGINT DEFAULT 0;
UPDATE "CompraItem" SET "descontoCentavos" = round("desconto"::numeric * 100) WHERE "desconto" IS NOT NULL;
ALTER TABLE "CompraItem" ALTER COLUMN "descontoCentavos" SET NOT NULL;
ALTER TABLE "CompraItem" ALTER COLUMN "desconto" DROP NOT NULL, ALTER COLUMN "desconto" DROP DEFAULT;

-- CompraItem.valorTotal
ALTER TABLE "CompraItem" ADD COLUMN "valorTotalCentavos" BIGINT;
UPDATE "CompraItem" SET "valorTotalCentavos" = round("valorTotal"::numeric * 100) WHERE "valorTotal" IS NOT NULL;
ALTER TABLE "CompraItem" ALTER COLUMN "valorTotalCentavos" SET NOT NULL;
ALTER TABLE "CompraItem" ALTER COLUMN "valorTotal" DROP NOT NULL, ALTER COLUMN "valorTotal" DROP DEFAULT;

CREATE FUNCTION sincronizar_centavos_obra() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."orcamentoPrevisto" IS NOT NULL THEN NEW."orcamentoPrevistoCentavos" := round(NEW."orcamentoPrevisto"::numeric * 100);
    ELSE NEW."orcamentoPrevisto" := NEW."orcamentoPrevistoCentavos" / 100.0;
    END IF;
  ELSIF NEW."orcamentoPrevisto" IS DISTINCT FROM OLD."orcamentoPrevisto" THEN NEW."orcamentoPrevistoCentavos" := round(NEW."orcamentoPrevisto"::numeric * 100);
  ELSIF NEW."orcamentoPrevistoCentavos" IS DISTINCT FROM OLD."orcamentoPrevistoCentavos" THEN NEW."orcamentoPrevisto" := NEW."orcamentoPrevistoCentavos" / 100.0;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sincronizar_centavos_obra BEFORE INSERT OR UPDATE ON "Obra" FOR EACH ROW EXECUTE FUNCTION sincronizar_centavos_obra();

CREATE FUNCTION sincronizar_centavos_contafinanceira() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."valor" IS NOT NULL THEN NEW."valorCentavos" := round(NEW."valor"::numeric * 100);
    ELSE NEW."valor" := NEW."valorCentavos" / 100.0;
    END IF;
  ELSIF NEW."valor" IS DISTINCT FROM OLD."valor" THEN NEW."valorCentavos" := round(NEW."valor"::numeric * 100);
  ELSIF NEW."valorCentavos" IS DISTINCT FROM OLD."valorCentavos" THEN NEW."valor" := NEW."valorCentavos" / 100.0;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sincronizar_centavos_contafinanceira BEFORE INSERT OR UPDATE ON "ContaFinanceira" FOR EACH ROW EXECUTE FUNCTION sincronizar_centavos_contafinanceira();

CREATE FUNCTION sincronizar_centavos_itemproduto() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."valorTotal" IS NOT NULL THEN NEW."valorTotalCentavos" := round(NEW."valorTotal"::numeric * 100);
    ELSE NEW."valorTotal" := NEW."valorTotalCentavos" / 100.0;
    END IF;
  ELSIF NEW."valorTotal" IS DISTINCT FROM OLD."valorTotal" THEN NEW."valorTotalCentavos" := round(NEW."valorTotal"::numeric * 100);
  ELSIF NEW."valorTotalCentavos" IS DISTINCT FROM OLD."valorTotalCentavos" THEN NEW."valorTotal" := NEW."valorTotalCentavos" / 100.0;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sincronizar_centavos_itemproduto BEFORE INSERT OR UPDATE ON "ItemProduto" FOR EACH ROW EXECUTE FUNCTION sincronizar_centavos_itemproduto();

CREATE FUNCTION sincronizar_centavos_funcionario() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."salario" IS NOT NULL THEN NEW."salarioCentavos" := round(NEW."salario"::numeric * 100);
    ELSE NEW."salario" := NEW."salarioCentavos" / 100.0;
    END IF;
  ELSIF NEW."salario" IS DISTINCT FROM OLD."salario" THEN NEW."salarioCentavos" := round(NEW."salario"::numeric * 100);
  ELSIF NEW."salarioCentavos" IS DISTINCT FROM OLD."salarioCentavos" THEN NEW."salario" := NEW."salarioCentavos" / 100.0;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sincronizar_centavos_funcionario BEFORE INSERT OR UPDATE ON "Funcionario" FOR EACH ROW EXECUTE FUNCTION sincronizar_centavos_funcionario();

CREATE FUNCTION sincronizar_centavos_rateioconta() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."valor" IS NOT NULL THEN NEW."valorCentavos" := round(NEW."valor"::numeric * 100);
    ELSE NEW."valor" := NEW."valorCentavos" / 100.0;
    END IF;
  ELSIF NEW."valor" IS DISTINCT FROM OLD."valor" THEN NEW."valorCentavos" := round(NEW."valor"::numeric * 100);
  ELSIF NEW."valorCentavos" IS DISTINCT FROM OLD."valorCentavos" THEN NEW."valor" := NEW."valorCentavos" / 100.0;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sincronizar_centavos_rateioconta BEFORE INSERT OR UPDATE ON "RateioConta" FOR EACH ROW EXECUTE FUNCTION sincronizar_centavos_rateioconta();

CREATE FUNCTION sincronizar_centavos_compra() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."frete" IS NOT NULL THEN NEW."freteCentavos" := round(NEW."frete"::numeric * 100);
    ELSE NEW."frete" := NEW."freteCentavos" / 100.0;
    END IF;
  ELSIF NEW."frete" IS DISTINCT FROM OLD."frete" THEN NEW."freteCentavos" := round(NEW."frete"::numeric * 100);
  ELSIF NEW."freteCentavos" IS DISTINCT FROM OLD."freteCentavos" THEN NEW."frete" := NEW."freteCentavos" / 100.0;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."seguro" IS NOT NULL THEN NEW."seguroCentavos" := round(NEW."seguro"::numeric * 100);
    ELSE NEW."seguro" := NEW."seguroCentavos" / 100.0;
    END IF;
  ELSIF NEW."seguro" IS DISTINCT FROM OLD."seguro" THEN NEW."seguroCentavos" := round(NEW."seguro"::numeric * 100);
  ELSIF NEW."seguroCentavos" IS DISTINCT FROM OLD."seguroCentavos" THEN NEW."seguro" := NEW."seguroCentavos" / 100.0;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."outrasDespesas" IS NOT NULL THEN NEW."outrasDespesasCentavos" := round(NEW."outrasDespesas"::numeric * 100);
    ELSE NEW."outrasDespesas" := NEW."outrasDespesasCentavos" / 100.0;
    END IF;
  ELSIF NEW."outrasDespesas" IS DISTINCT FROM OLD."outrasDespesas" THEN NEW."outrasDespesasCentavos" := round(NEW."outrasDespesas"::numeric * 100);
  ELSIF NEW."outrasDespesasCentavos" IS DISTINCT FROM OLD."outrasDespesasCentavos" THEN NEW."outrasDespesas" := NEW."outrasDespesasCentavos" / 100.0;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."descontoTotal" IS NOT NULL THEN NEW."descontoTotalCentavos" := round(NEW."descontoTotal"::numeric * 100);
    ELSE NEW."descontoTotal" := NEW."descontoTotalCentavos" / 100.0;
    END IF;
  ELSIF NEW."descontoTotal" IS DISTINCT FROM OLD."descontoTotal" THEN NEW."descontoTotalCentavos" := round(NEW."descontoTotal"::numeric * 100);
  ELSIF NEW."descontoTotalCentavos" IS DISTINCT FROM OLD."descontoTotalCentavos" THEN NEW."descontoTotal" := NEW."descontoTotalCentavos" / 100.0;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."valorProdutos" IS NOT NULL THEN NEW."valorProdutosCentavos" := round(NEW."valorProdutos"::numeric * 100);
    ELSE NEW."valorProdutos" := NEW."valorProdutosCentavos" / 100.0;
    END IF;
  ELSIF NEW."valorProdutos" IS DISTINCT FROM OLD."valorProdutos" THEN NEW."valorProdutosCentavos" := round(NEW."valorProdutos"::numeric * 100);
  ELSIF NEW."valorProdutosCentavos" IS DISTINCT FROM OLD."valorProdutosCentavos" THEN NEW."valorProdutos" := NEW."valorProdutosCentavos" / 100.0;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."valorTotal" IS NOT NULL THEN NEW."valorTotalCentavos" := round(NEW."valorTotal"::numeric * 100);
    ELSE NEW."valorTotal" := NEW."valorTotalCentavos" / 100.0;
    END IF;
  ELSIF NEW."valorTotal" IS DISTINCT FROM OLD."valorTotal" THEN NEW."valorTotalCentavos" := round(NEW."valorTotal"::numeric * 100);
  ELSIF NEW."valorTotalCentavos" IS DISTINCT FROM OLD."valorTotalCentavos" THEN NEW."valorTotal" := NEW."valorTotalCentavos" / 100.0;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sincronizar_centavos_compra BEFORE INSERT OR UPDATE ON "Compra" FOR EACH ROW EXECUTE FUNCTION sincronizar_centavos_compra();

CREATE FUNCTION sincronizar_centavos_compraitem() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."desconto" IS NOT NULL THEN NEW."descontoCentavos" := round(NEW."desconto"::numeric * 100);
    ELSE NEW."desconto" := NEW."descontoCentavos" / 100.0;
    END IF;
  ELSIF NEW."desconto" IS DISTINCT FROM OLD."desconto" THEN NEW."descontoCentavos" := round(NEW."desconto"::numeric * 100);
  ELSIF NEW."descontoCentavos" IS DISTINCT FROM OLD."descontoCentavos" THEN NEW."desconto" := NEW."descontoCentavos" / 100.0;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."valorTotal" IS NOT NULL THEN NEW."valorTotalCentavos" := round(NEW."valorTotal"::numeric * 100);
    ELSE NEW."valorTotal" := NEW."valorTotalCentavos" / 100.0;
    END IF;
  ELSIF NEW."valorTotal" IS DISTINCT FROM OLD."valorTotal" THEN NEW."valorTotalCentavos" := round(NEW."valorTotal"::numeric * 100);
  ELSIF NEW."valorTotalCentavos" IS DISTINCT FROM OLD."valorTotalCentavos" THEN NEW."valorTotal" := NEW."valorTotalCentavos" / 100.0;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sincronizar_centavos_compraitem BEFORE INSERT OR UPDATE ON "CompraItem" FOR EACH ROW EXECUTE FUNCTION sincronizar_centavos_compraitem();
