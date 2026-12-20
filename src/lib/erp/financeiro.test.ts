import assert from "node:assert/strict";
import { test } from "node:test";
import { lancamentosDaConta, montarDre, montarFluxo, type ContaDoResultado } from "./financeiro";

const conta = (extra: Partial<ContaDoResultado>): ContaDoResultado => ({
  id: "1", tipo: "pagar", centavos: 10000, juros: 0, multa: 0, desconto: 0, dataLancamento: "2026-12-01", dataBaixa: null,
  baixada: false, categoria: "aluguel", descricao: "x", mercadoria: false, fatiaDeProjeto: 0, ...extra,
});
const linha = (_t: string, c: string) => ({ aluguel: "desp_infraestrutura", servicos: "receita_servicos" })[c] ?? null;

test("juros e desconto saem do principal e vão para o resultado financeiro", () => {
  const l = lancamentosDaConta(conta({ centavos: 10300, juros: 500, desconto: 200 }), "competencia", linha);
  assert.deepEqual(l.map((x) => [x.linha, x.centavos]), [["desp_infraestrutura", -10000], ["juros_pagos", -500], ["descontos_obtidos", 200]]);
});

test("compra de mercadoria: só a parte de projeto é custo; devolução do fornecedor não é receita", () => {
  assert.deepEqual(lancamentosDaConta(conta({ mercadoria: true, fatiaDeProjeto: 0.4 }), "competencia", linha).map((x) => [x.linha, x.centavos]), [["csp", -4000]]);
  assert.deepEqual(lancamentosDaConta(conta({ mercadoria: true }), "competencia", linha), []);
  assert.deepEqual(lancamentosDaConta(conta({ tipo: "receber", categoria: "Devolução de compra" }), "competencia", linha), []);
  assert.equal(lancamentosDaConta(conta({ tipo: "receber", categoria: "Serviços" }), "competencia", linha)[0]?.linha, "receita_servicos");
});

test("caixa usa a data da baixa e ignora o que está em aberto", () => {
  assert.deepEqual(lancamentosDaConta(conta({}), "caixa", linha), []);
  assert.equal(lancamentosDaConta(conta({ baixada: true, dataBaixa: "2027-01-05" }), "caixa", linha)[0]?.data, "2027-01-05");
});

test("DRE: subtotais, margem e o que está fora do resultado", () => {
  const d = montarDre([
    { data: "", linha: "receita_servicos", centavos: 100000, descricao: "" },
    { data: "", linha: "impostos_vendas", centavos: -6000, descricao: "" },
    { data: "", linha: "csp", centavos: -30000, descricao: "" },
    { data: "", linha: "desp_pessoal", centavos: -20000, descricao: "" },
    { data: "", linha: null, centavos: -4000, descricao: "" },
    { data: "", linha: "emprestimos", centavos: 500000, descricao: "" },
  ]);
  assert.equal(d.receitaLiquida, 94000);
  assert.equal(d.lucro, 40000);
  assert.equal(d.margem, 42.6);
  assert.equal(d.semClassificacao, -4000);
  assert.equal(d.linhas.at(-1)?.chave, "emprestimos");
});

test("fluxo: saldo projetado parte de hoje e deixa o vencido de fora", () => {
  const f = montarFluxo({
    de: "2026-12-01", ate: "2027-01-31", hoje: "2026-12-19", por: "mes", saldoHoje: 1000,
    realizados: [{ data: "2026-12-10", tipo: "receber", centavos: 700 }],
    abertos: [
      { data: "2026-12-05", tipo: "receber", centavos: 9999 },
      { data: "2026-12-20", tipo: "pagar", centavos: 300 },
      { data: "2027-01-10", tipo: "receber", centavos: 500 },
    ],
  });
  assert.deepEqual(f.map((x) => [x.chave, x.entrou, x.aReceber, x.aPagar, x.saldo]), [["2026-12", 700, 0, 300, 700], ["2027-01", 0, 500, 0, 1200]]);
});
