import assert from "node:assert/strict";
import { test } from "node:test";
import { textoResumoFinal, type ResumoFinalProjeto } from "./resumoProjeto";

const base: ResumoFinalProjeto = {
  nome: "Galpão",
  cliente: "Sr. Souza",
  dataInicio: "2026-11-01",
  dataFim: "2026-12-07",
  orcamento: 10000,
  recebido: 8000,
  aReceber: 0,
  pago: 3000,
  aPagar: 0,
  materiais: 500,
  custoRealizado: 3500,
  lucroRealizado: 4500,
  lucroPrevisto: 4500,
  margemPrevistaPercentual: 56.25,
  categorias: [{ nome: "Custo com produtos", valor: 2000 }],
  produtos: [{ nome: "Cimento", quantidade: 20, unidade: "saco", custo: 500 }],
  incompleto: false,
};

test("resumo com lucro: período, entradas, gastos, orçamento, margem, categorias e materiais", () => {
  const t = textoResumoFinal(base);
  assert.match(t, /Projeto Galpão encerrado/);
  assert.match(t, /01\/11\/2026 a 07\/12\/2026 \(36 dias\)/);
  assert.match(t, /Total gasto: R\$\s3\.500,00/);
  assert.match(t, /usou 35%/);
  assert.match(t, /\*Lucro até agora: R\$\s4\.500,00\*/);
  assert.match(t, /Margem: 56,3%/);
  assert.match(t, /Custo com produtos: R\$\s2\.000,00/);
  assert.match(t, /Cimento: 20 saco/);
  assert.doesNotMatch(t, /Ainda a/);
});

test("prejuízo e pendências aparecem como tal; acesso parcial avisa", () => {
  const t = textoResumoFinal({ ...base, recebido: 1000, aReceber: 2000, aPagar: 900, lucroRealizado: -2500, lucroPrevisto: -1400, margemPrevistaPercentual: -46.7, incompleto: true });
  assert.match(t, /\*Prejuízo até agora: R\$\s2\.500,00\*/);
  assert.match(t, /Ainda a receber: R\$\s2\.000,00/);
  assert.match(t, /Ainda a pagar: R\$\s900,00/);
  assert.match(t, /prejuízo de R\$\s1\.400,00/);
  assert.match(t, /incompletos/);
});
