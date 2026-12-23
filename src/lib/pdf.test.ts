import assert from "node:assert/strict";
import { test } from "node:test";
import { orcamentoEmPdf } from "./erp/orcamentoPdf";
import { larguraDoTexto, Pdf, quebrarTexto, textoSeguro } from "./pdf";
import type { OrcamentoDetalhado } from "../types/orcamento";

const orcamento = (linhas: number): OrcamentoDetalhado => ({
  id: "x", numero: 2, status: "rascunho", clienteId: "c", clienteNome: "Maria Souza", clienteDocumento: "52998224725", titulo: "Pintura do apartamento 302", data: "2026-12-22", validadeAte: "2027-01-06",
  total: 3000 * linhas - 200, versao: "v", desconto: 200, condicoes: "50% na entrada e 50% na entrega (PIX)", prazo: "10 dias úteis", observacao: "Não inclui móveis planejados.\nInclui limpeza.", criadoPorNome: "J",
  itens: Array.from({ length: linhas }, (_, i) => ({ tipo: i % 3 === 2 ? "material" : "servico", descricao: i === 0 ? "Mão de obra de pintura com lixamento, massa corrida, selador e duas demãos de tinta acrílica em todas as paredes e tetos" : `Item ${i + 1}`, unidade: "un", quantidade: 1, valorUnitario: 3000 })),
  empresa: { nome: "Construção & Cia (Ltda)", documento: "11222333000181", telefone: "21 99999-0000", endereco: "Rua das Flores, 120, Duque de Caxias, RJ" },
});

/** Confere a tabela de posições: cada entrada precisa apontar para o começo do objeto. */
function conferirEstrutura(pdf: Buffer) {
  const t = pdf.toString("latin1");
  const xref = Number(/startxref\n(\d+)/.exec(t)![1]);
  assert.equal(t.slice(xref, xref + 4), "xref");
  [...t.slice(xref).matchAll(/^(\d{10}) 00000 n $/gm)].forEach((m, i) => assert.ok(t.startsWith(`${i + 1} 0 obj`, Number(m[1]))));
  for (const m of t.matchAll(/<< \/Length (\d+) >>\nstream\n/g)) assert.equal(t.slice(m.index + m[0].length + Number(m[1]), m.index + m[0].length + Number(m[1]) + 10), "\nendstream");
  return t;
}

test("pdf: acentos, parênteses e emoji não quebram o arquivo", () => {
  const p = new Pdf();
  p.texto("Orçamento (nº 1) \\ 🎨 – ok", 40, 40);
  const t = conferirEstrutura(p.gerar("Título (x)"));
  assert.ok(t.includes("Orçamento \\(nº 1\\) \\\\ ? - ok"));
  assert.equal(textoSeguro("R$\u00a010"), "R$ 10");
});

test("pdf: quebra o texto na largura e corta palavra gigante", () => {
  const linhas = quebrarTexto("Pintura completa ".repeat(10) + "x".repeat(200), 10, 150);
  assert.ok(linhas.length > 5 && linhas.every((l) => larguraDoTexto(l, 10) <= 150));
});

test("orçamento em PDF: tem cliente, itens, desconto e total; muitos itens abrem mais páginas", () => {
  const t = conferirEstrutura(orcamentoEmPdf(orcamento(1)));
  for (const s of ["Orçamento nº 2", "Maria Souza", "529.982.247-25", "- R$ 200,00", "R$ 2.800,00", "Construção & Cia \\(Ltda\\)", "06/01/2027"]) assert.ok(t.includes(s), s);
  assert.ok(t.includes("/Count 1 "));
  assert.match(conferirEstrutura(orcamentoEmPdf(orcamento(90))), /\/Count [3-6] /);
});
