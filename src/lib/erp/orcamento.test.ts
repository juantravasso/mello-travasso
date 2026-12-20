import assert from "node:assert/strict";
import { test } from "node:test";
import { estaVencido, parcelasSugeridas, somarMeses, totaisDoOrcamento } from "./orcamento";

test("separa serviços de materiais e tira o desconto", () => {
  const t = totaisDoOrcamento(
    [
      { tipo: "servico", quantidade: 2.5, valorUnitario: 19.99 },
      { tipo: "material", quantidade: 3, valorUnitario: 10 },
    ],
    5,
  );
  assert.deepEqual(t, { servicos: 49.98, materiais: 30, subtotal: 79.98, total: 74.98 });
});

test("parcelas fecham o total e respeitam o fim do mês", () => {
  const p = parcelasSugeridas(100, 3, "2027-01-31");
  assert.deepEqual(p.map((x) => x.valor), [33.34, 33.33, 33.33]);
  assert.deepEqual(p.map((x) => x.dataVencimento), ["2027-01-31", "2027-02-28", "2027-03-31"]);
  assert.equal(somarMeses("2026-12-10", 1), "2027-01-10");
});

test("vencido só enquanto não há resposta", () => {
  assert.equal(estaVencido({ status: "enviado", validadeAte: "2026-12-01" }, "2026-12-19"), true);
  assert.equal(estaVencido({ status: "aprovado", validadeAte: "2026-12-01" }, "2026-12-19"), false);
});
