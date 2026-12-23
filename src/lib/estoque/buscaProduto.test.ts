import assert from "node:assert/strict";
import { test } from "node:test";
import { buscarProdutos, opcoesDeProduto, rotuloDoProduto } from "./buscaProduto";

const P = [
  { id: "1", nome: "Cimento CP-II 50kg", marca: "Votoran" },
  { id: "2", nome: "Cimento CP-II 25kg", marca: "Votoran" },
  { id: "3", nome: "Cimento CP-III 50kg", marca: "Mauá", sku: "CIM3" },
  { id: "4", nome: "Areia média" },
  { id: "5", nome: "Tijolo 8 furos" },
  { id: "6", nome: "Saco de lixo 100L" },
  { id: "7", nome: "Argamassa AC-I", marca: "Quartzolit", codigoBarras: "789" },
];
const busca = (t: string) => { const r = buscarProdutos(t, P); return [r.tipo, r.achados.map((p) => p.id).join("")]; };

test("parte do nome traz todos os que contêm, sem ligar para embalagem, plural, acento e ordem", () => {
  assert.deepEqual(busca("cimento"), ["contem", "213"]);
  assert.deepEqual(busca("sacos de cimento"), ["contem", "213"]);
  assert.deepEqual(busca("50kg cimento"), ["contem", "13"]);
  assert.deepEqual(busca("cimento maua"), ["contem", "3"]);
  assert.deepEqual(busca("AREIA MEDIA"), ["exato", "4"]);
  assert.deepEqual(busca("tijolos"), ["contem", "5"]);
  assert.deepEqual(busca("saco"), ["contem", "6"]);
});

test("nome inteiro, código ou nome com a marca é exato; sem tudo, oferece os parciais; sem nada, nenhum", () => {
  assert.deepEqual(busca("cimento cp ii 50kg"), ["exato", "1"]);
  assert.deepEqual(busca("Cimento CP-II 50kg · Votoran"), ["exato", "1"]);
  assert.deepEqual(busca("cim3"), ["exato", "3"]);
  assert.deepEqual(busca("789"), ["exato", "7"]);
  assert.deepEqual(busca("cimento branco"), ["parcial", "213"]);
  assert.deepEqual(busca("vergalhão 10mm"), ["nenhum", ""]);
  assert.deepEqual(busca("!!"), ["nenhum", ""]);
});

test("opções em letras, com cadastrar novo no fim e aviso quando há demais", () => {
  assert.deepEqual(opcoesDeProduto(P.slice(0, 2).map(rotuloDoProduto)), ["a) Cimento CP-II 50kg · Votoran", "b) Cimento CP-II 25kg · Votoran", "c) Cadastrar produto novo"]);
  assert.deepEqual(opcoesDeProduto(["X"], { novo: false }), ["a) X"]);
  assert.match(opcoesDeProduto(Array.from({ length: 11 }, (_, i) => `P${i}`)).at(-1)!, /mais 3/);
});
