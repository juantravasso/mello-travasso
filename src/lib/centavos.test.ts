import assert from "node:assert/strict";
import { test } from "node:test";
import { comCentavos, deCentavos, deCentavosOpcional, paraCentavos, paraCentavosOpcional } from "./centavos";

test("converte sem o erro do ponto flutuante, inclusive meio centavo e negativos", () => {
  assert.equal(paraCentavos(1.005), 101);
  assert.equal(paraCentavos(0.1 + 0.2), 30);
  assert.equal(paraCentavos(4127.09), 412709);
  assert.equal(paraCentavos(-1.005), -101);
  assert.equal(paraCentavos(30_000_000), 3_000_000_000);
  assert.equal(deCentavos(BigInt(412709)), 4127.09);
});

test("opcionais preservam o vazio e valor inválido é recusado", () => {
  assert.equal(paraCentavosOpcional(undefined), undefined);
  assert.equal(paraCentavosOpcional(null), null);
  assert.equal(deCentavosOpcional(null), undefined);
  assert.throws(() => paraCentavos(Number.NaN));
});

test("troca o campo pela coluna em centavos e não inventa campo ausente", () => {
  assert.deepEqual(comCentavos({ nome: "Ana", salario: 1500.5 }, "salario"), { nome: "Ana", salarioCentavos: 150050 });
  assert.deepEqual(comCentavos({ nome: "Ana" }, "salario"), { nome: "Ana" });
});
