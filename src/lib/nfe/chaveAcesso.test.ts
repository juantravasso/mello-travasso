import assert from "node:assert/strict";
import { test } from "node:test";
import { lerChaveNfe } from "./chaveAcesso";

// 43 dígitos + verificador calculado à mão: RJ, 12/2026, CNPJ 11222333000181, modelo 55, série 1, número 1234.
const base = "3326121122233300018155001000001234100000001";
const dv = () => {
  let s = 0;
  [...base].reverse().forEach((d, i) => (s += Number(d) * ((i % 8) + 2)));
  return s % 11 < 2 ? 0 : 11 - (s % 11);
};

test("chave válida devolve emitente, número e série", () => {
  const r = lerChaveNfe(`${base.slice(0, 4)} ${base.slice(4)}${dv()}`);
  assert.deepEqual(r && [r.cnpjEmitente, r.numero, r.serie], ["11222333000181", "1234", "1"]);
});

test("recusa dígito errado, tamanho errado e modelo que não é NF-e", () => {
  assert.equal(lerChaveNfe(`${base}${(dv() + 1) % 10}`), null);
  assert.equal(lerChaveNfe(base), null);
  assert.equal(lerChaveNfe(`${base.slice(0, 20)}65${base.slice(22)}${dv()}`), null);
});
