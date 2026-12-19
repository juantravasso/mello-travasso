import assert from "node:assert/strict";
import { test } from "node:test";
import { montarExtrato, saldoDaConta, type LinhaExtrato } from "./bancos";

const linha = (id: string, data: string, centavos: number): LinhaExtrato => ({ id, data, criadoEm: data + id, tipo: "entrada", descricao: id, pessoa: "", centavos });

test("o que veio antes do saldo inicial não conta de novo", () => {
  assert.equal(saldoDaConta(10_000, "2026-03-10", [linha("a", "2026-03-09", 500), linha("b", "2026-03-10", -300)]), 9_700);
});

test("extrato traz o saldo anterior ao período e o saldo depois de cada linha", () => {
  const e = montarExtrato(1_000, "2026-01-01", [linha("c", "2026-02-20", -200), linha("a", "2026-01-15", 500), linha("b", "2026-02-05", 300), linha("d", "2026-03-01", 900)], "2026-02-01", "2026-02-28");
  assert.equal(e.saldoAnterior, 1_500);
  assert.deepEqual(e.linhas.map((l) => [l.id, l.saldo]), [["b", 1_800], ["c", 1_600]]);
  assert.deepEqual([e.entradas, e.saidas, e.saldoFinal], [300, 200, 1_600]);
});
