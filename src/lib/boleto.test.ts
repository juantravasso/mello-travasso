import { test } from "node:test";
import assert from "node:assert/strict";
import { lerBoleto, modulo10, modulo11Bancario, pareceBoleto, vencimentoDoFator, type BoletoLido } from "./boleto";

const HOJE = "2026-11-28";

/** Monta um código de barras bancário válido (calcula o DV geral) a partir das partes. */
function codigoBancario(banco: string, fator: number, centavos: number, campoLivre: string): string {
  const semDv = `${banco}9${String(fator).padStart(4, "0")}${String(centavos).padStart(10, "0")}${campoLivre}`;
  return semDv.slice(0, 4) + modulo11Bancario(semDv) + semDv.slice(4);
}

function lido(r: ReturnType<typeof lerBoleto>): BoletoLido {
  assert.equal(typeof r, "object", `esperava boleto lido, veio ${String(r)}`);
  return r as BoletoLido;
}

test("exemplo público do Banco do Brasil: linha digitável e código de barras dão o mesmo boleto", () => {
  const linha = lido(lerBoleto("00190.50095 40144.816069 06809.350314 3 37370000000100", HOJE));
  const barras = lido(lerBoleto("00193373700000001000500940144816060680935031", HOJE));
  assert.equal(linha.codigoBarras, "00193373700000001000500940144816060680935031");
  assert.deepEqual(linha, barras);
  assert.equal(linha.tipo, "bancario");
  assert.equal(linha.banco, "001");
  assert.equal(linha.valor, 1);
  assert.equal(linha.linhaDigitavel, "00190.50095 40144.816069 06809.350314 3 37370000000100");
});

test("um algarismo trocado é recusado pelo dígito verificador", () => {
  assert.equal(lerBoleto("00190.50095 40144.816069 06809.350314 3 37370000000200", HOJE), "digito");
  assert.equal(lerBoleto("00190.50095 40144.816069 06809.350324 3 37370000000100", HOJE), "digito");
  assert.equal(lerBoleto("00193373700000001000500940144816060680935032", HOJE), "digito");
});

test("tamanho errado é formato inválido", () => {
  assert.equal(lerBoleto("123", HOJE), "formato");
  assert.equal(lerBoleto("0019050095401448160690680935031433737000000010", HOJE), "formato");
});

test("fator de vencimento: recomeça em 1000 em 22/02/2025 e fica a data mais próxima de hoje", () => {
  assert.equal(vencimentoDoFator(1000, HOJE), "2025-02-22");
  assert.equal(vencimentoDoFator(1001, HOJE), "2025-02-23");
  // 9999 no ciclo antigo = 21/02/2025 (último dia antes do recomeço); no novo seria 2049.
  assert.equal(vencimentoDoFator(9999, HOJE), "2025-02-21");
  assert.equal(vencimentoDoFator(9999, "2049-01-01"), "2049-10-13");
  assert.equal(vencimentoDoFator(0, HOJE), null);
});

test("boleto com vencimento perto de hoje, valor e linha formatada montada a partir do código", () => {
  // 10/12/2026 = 22/02/2025 + 656 dias → fator 1656.
  const codigo = codigoBancario("341", 1656, 123456, "1091234567890123456789012");
  const b = lido(lerBoleto(codigo, HOJE));
  assert.equal(b.vencimento, "2026-12-10");
  assert.equal(b.valor, 1234.56);
  assert.equal(b.banco, "341");
  // A linha formatada lida de volta dá o mesmo código.
  assert.equal(lido(lerBoleto(b.linhaDigitavel, HOJE)).codigoBarras, codigo);
});

test("valor zero e fator zero: sem valor e sem vencimento no código", () => {
  const b = lido(lerBoleto(codigoBancario("237", 0, 0, "0000000000000000000000000"), HOJE));
  assert.equal(b.valor, null);
  assert.equal(b.vencimento, null);
});

test("arrecadação (conta de consumo): DV de cada bloco, valor e sem vencimento", () => {
  // Monta um código de arrecadação válido em módulo 10 (terceiro dígito 6), valor R$ 89,90.
  const semDv = `836${"00000008990"}${"0048".padEnd(29, "7")}`;
  const codigo = semDv.slice(0, 3) + modulo10(semDv) + semDv.slice(3);
  const b = lido(lerBoleto(codigo, HOJE));
  assert.equal(b.tipo, "arrecadacao");
  assert.equal(b.valor, 89.9);
  assert.equal(b.vencimento, null);
  const daLinha = lido(lerBoleto(b.linhaDigitavel, HOJE));
  assert.equal(daLinha.codigoBarras, codigo);
  const trocado = b.linhaDigitavel.replace(/(\d)-(\d)/, (_m, a, dv) => `${a}-${(Number(dv) + 1) % 10}`);
  assert.equal(lerBoleto(trocado, HOJE), "digito");
});

test("pareceBoleto: acha a linha no meio da mensagem e ignora números curtos", () => {
  assert.ok(pareceBoleto("paga esse: 00190.50095 40144.816069 06809.350314 3 37370000000100 por favor"));
  assert.equal(pareceBoleto("paguei 150 reais dia 10"), null);
});
