import assert from "node:assert/strict";
import { test } from "node:test";
import { abaVizinha, abrirTela, fecharAba, MAXIMO_ABAS, SEM_ABAS, type Abas, type Tela } from "./abas";

let relogio = 0;
const tela = (caminho: string): Tela => ({ caminho, modulo: `/${caminho.split("/")[1]}`, usadaEm: ++relogio });
const abrir = (estado: Abas<Tela>, ...caminhos: string[]) => caminhos.reduce((e, c) => abrirTela(e, tela(c)), estado);

test("limite de abas: a sétima espera até fechar uma", () => {
  const cheio = abrir(SEM_ABAS, ...Array.from({ length: MAXIMO_ABAS }, (_, i) => `/m${i}`));
  const tentou = abrir(cheio, "/extra");
  assert.equal(tentou.abas.length, MAXIMO_ABAS);
  assert.equal(tentou.pendente?.caminho, "/extra");
  const depois = fecharAba(tentou, "/m0");
  assert.ok(depois.abas.includes("/extra"));
  assert.equal(depois.pendente, null);
});

test("guarda só as últimas três telas do módulo e lembra onde a pessoa parou", () => {
  const e = abrir(SEM_ABAS, "/compras", "/compras/1", "/compras/2", "/compras/3");
  assert.deepEqual(e.telas.map((t) => t.caminho), ["/compras/1", "/compras/2", "/compras/3"]);
  assert.equal(e.ultimo["/compras"], "/compras/3");
});

test("formulário concluído sai da memória; aba sem tela fecha", () => {
  const e = abrir(SEM_ABAS, "/obras", "/capturar");
  const depois = abrirTela(e, tela("/obras"), new Set(["/capturar"]));
  assert.deepEqual(depois.abas, ["/obras"]);
  assert.equal(depois.ultimo["/capturar"], undefined);
});

test("vizinha ao fechar", () => {
  assert.equal(abaVizinha(["/a", "/b", "/c"], "/b"), "/a");
  assert.equal(abaVizinha(["/a", "/b"], "/a"), "/b");
  assert.equal(abaVizinha(["/a"], "/a"), null);
});
