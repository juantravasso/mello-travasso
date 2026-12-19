import test from "node:test";
import assert from "node:assert/strict";
import { montarPlano, proximoCodigo } from "./planoDeContas";
import { LINHAS_DRE } from "./dre";
import { categoriasPagar, categoriasReceber } from "@/lib/categorias";

test("toda categoria padrão tem código único, grupo e linha do DRE que existe", () => {
  const contas = [...montarPlano("pagar", [], []), ...montarPlano("receber", [], [])];
  assert.equal(contas.length, categoriasPagar.length + categoriasReceber.length);
  assert.equal(new Set(contas.map((c) => c.codigo)).size, contas.length);
  const linhas = new Set<string>(LINHAS_DRE.map((l) => l.chave));
  for (const c of contas) assert.ok(c.grupo && linhas.has(c.linhaDre), c.chave);
});

test("ajuste muda a conta padrão; conta criada ganha o próximo código e mantém o próprio nome", () => {
  const ajuste = { chave: "aluguel", codigo: null, nome: "Aluguel do galpão", grupo: null, linhaDre: null, ativo: false };
  const plano = montarPlano("pagar", [{ id: "u1", rotulo: "Uniformes" }], [ajuste, { ...ajuste, chave: "u1", nome: "ignorado", ativo: true }]);
  assert.deepEqual([plano.find((c) => c.chave === "aluguel")?.nome, plano.find((c) => c.chave === "aluguel")?.ativo], ["Aluguel do galpão", false]);
  const criada = plano.find((c) => c.chave === "u1");
  assert.deepEqual([criada?.nome, criada?.codigo, criada?.padrao], ["Uniformes", "2.74", false]);
  assert.equal(proximoCodigo("receber", []), "1.01");
});
