import assert from "node:assert/strict";
import { test } from "node:test";
import { codigoDaEtiqueta, copiasDaCompra, ean13Modules, paginar, POSICOES, FOLHA, ETIQUETA } from "./etiqueta";

test("EAN-13 válido tem 95 módulos; sem ele vai o Code 128 do SKU; sem código, nada", () => {
  assert.equal(ean13Modules("7891234567895").length, 95);
  assert.equal(codigoDaEtiqueta("7891234567895", "X1")?.texto, "7891234567895");
  assert.equal(codigoDaEtiqueta("7891234567890", "X1")?.texto, "7891234567890"); // dígito errado: imprime como Code 128
  assert.equal(codigoDaEtiqueta(undefined, "CIM-50")?.texto, "CIM-50");
  assert.equal(codigoDaEtiqueta("", "ção"), null);
  assert.equal(codigoDaEtiqueta(), null);
});

test("as 15 posições cabem na folha A4 sem se sobrepor", () => {
  const caixas = POSICOES.map((p) => ({ x: p.x, y: p.y, l: p.deitada ? ETIQUETA.altura : ETIQUETA.largura, a: p.deitada ? ETIQUETA.largura : ETIQUETA.altura }));
  assert.equal(caixas.length, 15);
  for (const [i, a] of caixas.entries()) {
    assert.ok(a.x + a.l <= FOLHA.largura && a.y + a.a <= FOLHA.altura, `posição ${i} sai da folha`);
    for (const b of caixas.slice(i + 1)) assert.ok(a.x + a.l <= b.x || b.x + b.l <= a.x || a.y + a.a <= b.y || b.y + b.a <= a.y, `posição ${i} sobrepõe outra`);
  }
});

test("folha já usada empurra o começo", () => {
  const folhas = paginar(Array.from({ length: 16 }, (_, i) => i), 2);
  assert.equal(folhas.length, 2);
  assert.deepEqual(folhas[0]!.slice(0, 3), [null, null, 0]);
  assert.deepEqual(paginar([], 5), []);
});

test("compra: uma etiqueta por unidade convertida; a granel, uma só", () => {
  const c = copiasDaCompra([
    { produtoId: "a", quantidade: 2, fatorConversao: 12 },
    { produtoId: "a", quantidade: 1 },
    { produtoId: "b", quantidade: 12.5 },
    { quantidade: 3 },
  ]);
  assert.deepEqual([...c], [["a", 25], ["b", 1]]);
});
