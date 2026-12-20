import assert from "node:assert/strict";
import { test } from "node:test";
import { ajustarParcelas, compraDaNfe, textoDaCompra, totalDaEntrada } from "./compraConversa";
import type { DadosNfe } from "@/lib/nfe/lerNfe";

const nfe = {
  chaveAcesso: "1".repeat(44),
  numeroNf: "123",
  serie: "1",
  dataEmissao: "2026-12-01",
  fornecedorNome: "Comercial de Materiais Ltda",
  fornecedorFantasia: "Casa do Construtor",
  itens: [{ codigoFornecedor: "A1", codigoBarras: "", descricao: "CIMENTO CP II", ncm: "25232910", unidade: "SC", quantidade: 10, valorUnitario: 40, desconto: 0, valorTotal: 400 }],
  frete: 20,
  seguro: 0,
  outrasDespesas: 5,
  parcelas: [{ valor: 425, dataVencimento: "2027-01-10" }],
} as unknown as DadosNfe;

test("XML da nota vira a entrada da compra, com o total da nota", () => {
  const e = compraDaNfe(nfe, { destinoId: "dep", hoje: "2026-12-20" });
  assert.equal(e.origem, "xml");
  assert.equal(e.fornecedorNome, "Casa do Construtor");
  assert.equal(e.dataCompra, "2026-12-01");
  assert.equal(totalDaEntrada(e), 425);
  assert.deepEqual(e.parcelas, nfe.parcelas);
});

test("parcelas: mantém quando o total não muda, redivide quando muda e refaz a pedido", () => {
  const duas = [{ valor: 50, dataVencimento: "2027-01-05" }, { valor: 50, dataVencimento: "2027-02-20" }];
  assert.equal(ajustarParcelas([], 100, "2026-12-20", {}), undefined);
  assert.deepEqual(ajustarParcelas(duas, 100, "2026-12-20", {}), duas);
  assert.deepEqual(ajustarParcelas(duas, 101, "2026-12-20", {})!.map((p) => p.valor), [50.5, 50.5]);
  assert.deepEqual(ajustarParcelas([], 100, "2026-12-20", { quantas: 3, primeiroVencimento: "2027-01-10" })!.map((p) => [p.valor, p.dataVencimento]), [
    [33.34, "2027-01-10"],
    [33.33, "2027-02-10"],
    [33.33, "2027-03-10"],
  ]);
  assert.deepEqual(ajustarParcelas([], 80, "2026-12-20", { primeiroVencimento: "2027-01-10" }), [{ valor: 80, dataVencimento: "2027-01-10" }]);
});

test("o texto mostra item novo, conversão, divisão por projeto e parcelas", () => {
  const t = textoDaCompra(
    {
      numero: 7,
      fornecedorNome: "Casa do Construtor",
      numeroNf: "123",
      dataCompra: "2026-12-01",
      obraId: "dep",
      frete: 0,
      seguro: 0,
      outrasDespesas: 0,
      valorTotal: 400,
      parcelas: [{ valor: 200, dataVencimento: "2027-01-10" }, { valor: 200, dataVencimento: "2027-02-10" }],
      itens: [{ descricao: "PARAFUSO CX", unidade: "CX", quantidade: 2, fatorConversao: 12, valorUnitario: 200, desconto: 0, valorTotal: 400, obraId: "dep", destinos: [{ obraId: "barra", quantidade: 1 }] }],
    } as unknown as Parameters<typeof textoDaCompra>[0],
    { produtos: new Map(), locais: new Map([["dep", "Depósito"], ["barra", "Casa Barra"]]) },
  );
  assert.match(t, /Compra .*7/);
  assert.match(t, /1\. PARAFUSO CX — 2 CX/);
  assert.match(t, /produto novo/);
  assert.match(t, /1 CX = 12 no estoque \(24\)/);
  assert.match(t, /1 para Casa Barra/);
  assert.match(t, /2x: R\$\s?200,00 em 10\/01\/2027/);
});
