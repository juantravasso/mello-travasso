import assert from "node:assert/strict";
import { test } from "node:test";
import { abaterParcelas, distribuirCompra, excessoDosDestinos, partesDoItem, reduzirRateio } from "./compra";

test("item sem separação vai inteiro para o destino dele", () => {
  assert.deepEqual(partesDoItem({ quantidade: 10, obraId: "dep" }), [{ obraId: "dep", quantidade: 10 }]);
});

test("separa parte para o projeto e a sobra fica no estoque", () => {
  assert.deepEqual(partesDoItem({ quantidade: 10, obraId: "dep", destinos: [{ obraId: "p1", quantidade: 4 }] }), [
    { obraId: "p1", quantidade: 4 },
    { obraId: "dep", quantidade: 6 },
  ]);
  assert.equal(excessoDosDestinos({ quantidade: 10, destinos: [{ obraId: "p1", quantidade: 12 }] }), 2);
});

test("o frete é rateado e a soma das partes fecha com o total da compra", () => {
  const partes = distribuirCompra(
    [
      { quantidade: 10, fatorConversao: 1, valorTotal: 100, obraId: "dep", destinos: [{ obraId: "p1", quantidade: 5 }] },
      { quantidade: 1, fatorConversao: 12, valorTotal: 24, obraId: "dep" },
    ],
    136.4, // 124 de itens + 12,40 de frete
  );
  assert.equal(Math.round(partes.reduce((s, p) => s + p.valorTotal, 0) * 100), 13640);
  assert.deepEqual(partes.map((p) => [p.indice, p.obraId, p.quantidade, p.valorTotal]), [
    [0, "p1", 5, 55],
    [0, "dep", 5, 55],
    [1, "dep", 12, 26.4],
  ]);
  assert.equal(partes[2]!.valorUnitario, 2.2);
});

test("abate começando pela parcela que vence por último e devolve a sobra", () => {
  const abertas = [
    { id: "a", centavos: 10000, vencimento: "2026-01-10" },
    { id: "b", centavos: 10000, vencimento: "2026-02-10" },
  ];
  assert.deepEqual(abaterParcelas(abertas, 15000), {
    mudancas: [
      { id: "b", antes: 10000, depois: 0 },
      { id: "a", antes: 10000, depois: 5000 },
    ],
    sobra: 0,
  });
  assert.equal(abaterParcelas(abertas, 25000).sobra, 5000);
});

test("o rateio reduzido sai primeiro do depósito e depois dos projetos", () => {
  const rateios = [
    { obraId: "dep", centavos: 6000 },
    { obraId: "p1", centavos: 4000 },
  ];
  assert.deepEqual(reduzirRateio(rateios, 7000, new Set(["dep"])), [
    { obraId: "dep", centavos: 3000 },
    { obraId: "p1", centavos: 4000 },
  ]);
  assert.deepEqual(reduzirRateio(rateios, 2000, new Set(["dep"])), [{ obraId: "p1", centavos: 2000 }]);
});
