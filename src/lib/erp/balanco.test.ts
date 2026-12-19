import assert from "node:assert/strict";
import { test } from "node:test";
import { diferenca, totaisDoBalanco } from "./balanco";

test("diferença ignora o que não foi contado e não acumula erro de ponto flutuante", () => {
  assert.equal(diferenca({ sistema: 10, contado: null }), null);
  assert.equal(diferenca({ sistema: 0.3, contado: 0.1 }), -0.2);
});

test("totais: sobra e falta pelo custo, pendentes e sem custo", () => {
  const t = totaisDoBalanco([
    { sistema: 10, contado: 12, custo: 5 },
    { sistema: 8, contado: 5, custo: 2.5 },
    { sistema: 1, contado: 3, custo: 0 },
    { sistema: 4, contado: 4, custo: 9 },
    { sistema: 4, contado: null, custo: 9 },
  ]);
  assert.deepEqual(t, { itens: 5, contados: 4, pendentes: 1, comDiferenca: 3, semCusto: 1, sobra: 10, falta: 7.5, liquido: 2.5 });
});
