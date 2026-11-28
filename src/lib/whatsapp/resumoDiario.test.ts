import { test } from "node:test";
import assert from "node:assert/strict";
import { textoResumoDiario, type DadosResumoDiario } from "./resumoDiario";

const base: DadosResumoDiario = {
  nome: "Juan Travasso",
  hoje: "2026-11-28",
  pagarHoje: { total: 0, quantidade: 0, itens: [] },
  receberHoje: { total: 0, quantidade: 0, itens: [] },
  pagarAtrasado: { total: 0, quantidade: 0 },
  receberAtrasado: { total: 0, quantidade: 0 },
  agenda: [],
  link: "https://exemplo.test/dashboard",
};

test("dia sem nada: nenhuma mensagem", () => {
  assert.equal(textoResumoDiario(base), null);
});

test("monta os blocos com valores em reais, até 3 itens e o restante contado", () => {
  const t = textoResumoDiario({
    ...base,
    pagarHoje: {
      total: 1650,
      quantidade: 4,
      itens: [
        { nome: "Aluguel", valor: 1200 },
        { nome: "Vivo", valor: 150 },
        { nome: "Energia", valor: 200 },
        { nome: "Água", valor: 100 },
      ],
    },
    receberAtrasado: { total: 3000, quantidade: 1 },
    agenda: [{ hora: "15:00", titulo: "Reunião com o Souza" }, { hora: null, titulo: "Entrega de material" }],
  })!;
  assert.match(t, /^Bom dia, Juan! Seu resumo de 28\/11:/);
  assert.match(t, /\*A pagar hoje:\* R\$\s1\.650,00 \(4 contas\)/);
  assert.match(t, /• Aluguel · R\$\s1\.200,00/);
  assert.match(t, /• e mais 1/);
  assert.doesNotMatch(t, /Água/);
  assert.match(t, /\*Atrasadas:\* R\$\s3\.000,00 a receber \(1 conta\)/);
  assert.doesNotMatch(t, /a pagar \(0/);
  assert.match(t, /• 15:00 · Reunião com o Souza/);
  assert.match(t, /• Dia todo · Entrega de material/);
  assert.match(t, /parar resumo diário/);
});

test("bloco sem acesso (null) não aparece nem quebra", () => {
  const t = textoResumoDiario({ ...base, pagarHoje: null, receberHoje: null, pagarAtrasado: null, receberAtrasado: null, agenda: [{ hora: "09:00", titulo: "Visita" }] })!;
  assert.doesNotMatch(t, /A pagar|A receber|Atrasadas/);
  assert.match(t, /Visita/);
});
