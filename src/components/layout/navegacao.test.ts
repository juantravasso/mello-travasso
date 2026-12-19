import assert from "node:assert/strict";
import { test } from "node:test";
import { agruparPorSecao, CATEGORIAS_GESTAO, ITENS_NAVEGACAO } from "./navegacao";

test("todo módulo de gestão tem categoria e o menu segue a ordem das categorias", () => {
  const gestao = ITENS_NAVEGACAO.filter((i) => i.grupo === "gestao");
  assert.ok(gestao.every((i) => i.categoria));
  assert.deepEqual(agruparPorSecao(gestao).map((s) => s.titulo), [...CATEGORIAS_GESTAO]);
});
