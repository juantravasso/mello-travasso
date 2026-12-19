import assert from "node:assert/strict";
import { test } from "node:test";
import { calcularBaixa } from "./baixa";

const base = { aberto: 10_000, principal: 10_000, juros: 0, multa: 0, desconto: 0, partes: [] };

test("baixa total e parcial, com juros, multa e desconto", () => {
  assert.deepEqual(calcularBaixa(base), { ok: true, total: 10_000, restante: 0 });
  assert.deepEqual(calcularBaixa({ ...base, principal: 4_000, juros: 100, multa: 200, desconto: 50 }), { ok: true, total: 4_250, restante: 6_000 });
});

test("recusa passar do aberto, valor zerado e partes que não fecham", () => {
  assert.equal(calcularBaixa({ ...base, principal: 10_001 }).ok, false);
  assert.equal(calcularBaixa({ ...base, principal: 0 }).ok, false);
  assert.equal(calcularBaixa({ ...base, desconto: 10_000 }).ok, false);
  assert.equal(calcularBaixa({ ...base, juros: -1 }).ok, false);
  assert.equal(calcularBaixa({ ...base, partes: [6_000, 3_000] }).ok, false);
  assert.equal(calcularBaixa({ ...base, partes: [6_000, 4_000] }).ok, true);
});
