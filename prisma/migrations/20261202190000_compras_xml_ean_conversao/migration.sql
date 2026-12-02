-- Compras por XML: codigo de barras no produto e no item, e conversao de unidade (1 caixa = N unidades do estoque).
ALTER TABLE "Produto" ADD COLUMN "codigoBarras" TEXT;
ALTER TABLE "CompraItem" ADD COLUMN "codigoBarras" TEXT, ADD COLUMN "fatorConversao" DOUBLE PRECISION NOT NULL DEFAULT 1;
ALTER TABLE "VinculoProduto" ADD COLUMN "fatorConversao" DOUBLE PRECISION NOT NULL DEFAULT 1;
CREATE UNIQUE INDEX "Produto_empresaId_codigoBarras_key" ON "Produto"("empresaId", "codigoBarras");
CREATE INDEX "Compra_empresaId_chaveAcesso_idx" ON "Compra"("empresaId", "chaveAcesso");
