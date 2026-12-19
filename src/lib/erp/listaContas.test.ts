import assert from "node:assert/strict";
import { test } from "node:test";
import type { ContaFinanceira } from "@/types";
import { filtrarEOrdenar, filtrosIniciais, origemDaConta, totalEmAberto, type NomesDaLista } from "./listaContas";

const HOJE = "2026-12-19";
const conta = (o: Partial<ContaFinanceira> & { id: string }): ContaFinanceira =>
  ({ tipo: "pagar", valor: 10, dataLancamento: HOJE, dataVencimento: "2026-12-20", status: "em_aberto", favorecidoOuCliente: "Vivo", descricao: "Internet", comprovanteUrl: "", origemNotaFiscal: false, precisaCompletarCadastro: false, historico: [], criadoEm: "2026-12-01T10:00:00Z", atualizadoEm: "", ...o }) as ContaFinanceira;
const nomes: NomesDaLista = { projeto: (c) => c.obraId ?? "", categoria: (c) => c.categoria ?? "", forma: (c) => c.formaPagamento ?? "" };

const CONTAS = [
  conta({ id: "a", valor: 0.1, favorecidoOuCliente: "Zé" }),
  conta({ id: "b", valor: 0.2, dataVencimento: "2026-12-05", favorecidoOuCliente: "Ana", obraId: "p1" }),
  conta({ id: "c", status: "baixada", dataBaixa: "2026-12-10", valor: 50 }),
  conta({ id: "d", dataVencimento: "2027-01-05" }),
];

test("abre em aberto com os vencimentos do mês, do mais antigo ao mais novo", () => {
  const f = filtrosIniciais(HOJE);
  assert.equal(f.vencimentoDe, "2026-12-01");
  assert.equal(f.vencimentoAte, "2026-12-31");
  assert.deepEqual(filtrarEOrdenar(CONTAS, f, nomes, HOJE).map((c) => c.id), ["b", "a"]);
});

test("vencidas, pagas, por projeto, sem projeto, por texto e por valor decrescente", () => {
  const tudo = { ...filtrosIniciais(HOJE), situacao: "todas" as const, vencimentoDe: "", vencimentoAte: "" };
  const ids = (f: Partial<typeof tudo>) => filtrarEOrdenar(CONTAS, { ...tudo, ...f }, nomes, HOJE).map((c) => c.id);
  assert.deepEqual(ids({ situacao: "vencidas" as never }), ["b"]);
  assert.deepEqual(ids({ baixaDe: "2026-12-01" }), ["c"]);
  assert.deepEqual(ids({ projeto: "p1" }), ["b"]);
  assert.ok(!ids({ projeto: "sem" }).includes("b"));
  assert.deepEqual(ids({ texto: "zé" }), ["a"]);
  assert.equal(ids({ ordem: "valor", direcao: "desc" })[0], "c");
});

test("total em aberto soma em centavos e a origem sai do lançamento", () => {
  assert.equal(totalEmAberto(CONTAS.slice(0, 3)), 0.3);
  assert.equal(origemDaConta({ origemNotaFiscal: true }), "Compra");
  assert.equal(origemDaConta({ origemNotaFiscal: false, observacao: "Lançada pelo assistente do WhatsApp." }), "WhatsApp");
  assert.equal(origemDaConta({ origemNotaFiscal: false }), "Manual");
});
