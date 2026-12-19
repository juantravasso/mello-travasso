import test from "node:test";
import assert from "node:assert/strict";
import { FILTROS_PRODUTO, filtrarProdutos, lerNumero, margemDoPreco, precoPelaMargem } from "./produto";
import type { ProdutoDoCatalogo } from "@/types";

const produto = (p: Partial<ProdutoDoCatalogo>): ProdutoDoCatalogo => ({ id: p.nome ?? "x", nome: "x", ativo: true, codigosBarrasExtras: [], saldoTotal: 0, criadoEm: "", atualizadoEm: "", ...p });

test("preço e margem sobre o custo vão e voltam", () => {
  assert.equal(precoPelaMargem(10, 35), 13.5);
  assert.equal(margemDoPreco(10, 13.5), 35);
  assert.equal(precoPelaMargem(undefined, 35), undefined);
  assert.equal(margemDoPreco(0, 10), undefined);
});

test("lê número no formato brasileiro", () => {
  assert.equal(lerNumero("1.234,56"), 1234.56);
  assert.equal(lerNumero("12.5"), 12.5);
  assert.equal(lerNumero("  "), undefined);
  assert.equal(lerNumero("abc"), undefined);
});

test("filtra por situação e texto sem acento, e ordena por estoque", () => {
  const lista = [produto({ nome: "Cimento Ação", saldoTotal: 2 }), produto({ nome: "Areia", saldoTotal: 9, codigosBarrasExtras: ["789"] }), produto({ nome: "Velho", ativo: false })];
  assert.deepEqual(filtrarProdutos(lista, FILTROS_PRODUTO).map((p) => p.nome), ["Areia", "Cimento Ação"]);
  assert.deepEqual(filtrarProdutos(lista, { ...FILTROS_PRODUTO, texto: "acao" }).map((p) => p.nome), ["Cimento Ação"]);
  assert.deepEqual(filtrarProdutos(lista, { ...FILTROS_PRODUTO, texto: "789" }).map((p) => p.nome), ["Areia"]);
  assert.deepEqual(filtrarProdutos(lista, { ...FILTROS_PRODUTO, ordem: "estoque", direcao: "desc", situacao: "todos" }).map((p) => p.nome), ["Areia", "Cimento Ação", "Velho"]);
});
