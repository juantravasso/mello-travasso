import assert from "node:assert/strict";
import { test } from "node:test";
import { cnpjValido, cpfValido, tipoPessoaDoDocumento } from "./documento";

test("CPF: aceita o válido (com ou sem máscara) e recusa dígito errado, tamanho errado e repetido", () => {
  assert.equal(cpfValido("529.982.247-25"), true);
  assert.equal(cpfValido("52998224725"), true);
  assert.equal(cpfValido("529.982.247-24"), false);
  assert.equal(cpfValido("111.111.111-11"), false);
  assert.equal(cpfValido("5299822472"), false);
  assert.equal(cpfValido(undefined), false);
});

test("CNPJ: aceita o válido e recusa dígito errado, tamanho errado e repetido", () => {
  assert.equal(cnpjValido("17.114.271/0001-70"), true);
  assert.equal(cnpjValido("48765115000101"), true);
  assert.equal(cnpjValido("17.114.271/0001-71"), false);
  assert.equal(cnpjValido("00000000000000"), false);
  assert.equal(cnpjValido("1711427100017"), false);
});

test("tipoPessoaDoDocumento deduz pf ou pj, e null para o que não é nenhum dos dois", () => {
  assert.equal(tipoPessoaDoDocumento("529.982.247-25"), "pf");
  assert.equal(tipoPessoaDoDocumento("17.114.271/0001-70"), "pj");
  assert.equal(tipoPessoaDoDocumento("123"), null);
});
