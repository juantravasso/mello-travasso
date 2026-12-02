import assert from "node:assert/strict";
import { test } from "node:test";
import {
  candidatasDeBaixa,
  descricaoDaConta,
  ehCancelar,
  lerEscolha,
  mesmoFavorecido,
  OPCOES_CATEGORIA,
  textoBaixaFeita,
  textoContaLancada,
  textoPerguntaBaixa,
  textoPerguntaCategoria,
  textoPerguntaProjeto,
  type ContaCandidata,
} from "./comprovante";

test("lerEscolha aceita só um número dentro das opções", () => {
  assert.equal(lerEscolha("2", 5), 2);
  assert.equal(lerEscolha(" 3. ", 5), 3);
  assert.equal(lerEscolha("opção 1", 5), 1);
  assert.equal(lerEscolha("4)", 5), 4);
  assert.equal(lerEscolha("0", 5), null);
  assert.equal(lerEscolha("6", 5), null);
  assert.equal(lerEscolha("paguei o pedreiro", 5), null);
  assert.equal(lerEscolha("2 e 3", 5), null);
  assert.equal(lerEscolha("", 5), null);
});

test("ehCancelar reconhece só o pedido de cancelar", () => {
  assert.equal(ehCancelar("CANCELAR"), true);
  assert.equal(ehCancelar(" cancela! "), true);
  assert.equal(ehCancelar("quero cancelar minha assinatura"), false);
});

test("a pergunta da categoria mostra valor, favorecido, data e as opções numeradas", () => {
  const t = textoPerguntaCategoria({ valor: 350, data: "2026-11-20", favorecido: "José da Silva" });
  assert.match(t, /R\$\s?350,00 para José da Silva, de 20\/11\/2026/);
  for (const [i, o] of OPCOES_CATEGORIA.entries()) assert.ok(t.includes(`${i + 1}. ${o.rotulo}`));
  assert.match(t, /Pagamento de funcionário/);
  assert.match(t, /CANCELAR/);
});

test("a pergunta do projeto numera os projetos", () => {
  assert.match(textoPerguntaProjeto([{ nome: "Casa Barra" }, { nome: "Reforma Tijuca" }]), /1\. Casa Barra\n2\. Reforma Tijuca/);
});

test("o resultado diz se a conta entrou paga ou em aberto e traz o link", () => {
  const base = { valor: 350, data: "2026-11-20", favorecido: "José", rotuloCategoria: "Pagamento de funcionário", projeto: "Casa Barra", link: "https://x/contas-a-pagar/1" };
  assert.match(textoContaLancada({ ...base, baixada: true }), /Pagamento de funcionário de R\$\s?350,00 para José, no projeto Casa Barra/);
  assert.match(textoContaLancada({ ...base, baixada: true }), /já entrou como paga/);
  assert.match(textoContaLancada({ ...base, baixada: false }), /em aberto/);
  assert.equal(descricaoDaConta({ valor: 1, data: "2026-11-20", favorecido: "José", rotuloCategoria: "Frete ou transporte" }), "Frete ou transporte · José");
  assert.equal(descricaoDaConta({ valor: 1, data: "2026-11-20", favorecido: "José", descricao: "Pix ref. diária" }), "Pix ref. diária");
});

const conta = (o: Partial<ContaCandidata> & { id: string }): ContaCandidata => ({ favorecido: "José da Silva ME", descricao: "Diária", valor: 350, vencimento: "2026-11-26", ...o });
const PIX = { valor: 350, data: "2026-11-24", favorecido: "José da Silva" };

test("mesmoFavorecido: palavra de 4+ letras em comum, sem acento; nome não lido nunca combina", () => {
  assert.equal(mesmoFavorecido("Imobiliária Lar", "LAR IMOBILIARIA LTDA"), true);
  assert.equal(mesmoFavorecido("José da Silva", "Maria da Costa"), false, "'da' é curto demais para valer");
  assert.equal(mesmoFavorecido("Fornecedor não identificado", "Fornecedor não identificado"), false);
});

test("candidatasDeBaixa: valor igual e nome parecido ou vencimento perto; nome parecido primeiro; no máximo 3", () => {
  const r = candidatasDeBaixa(
    [
      conta({ id: "perto-sem-nome", favorecido: "Padaria", vencimento: "2026-11-25" }),
      conta({ id: "nome-longe", vencimento: "2026-08-01" }),
      conta({ id: "longe-sem-nome", favorecido: "Padaria", vencimento: "2026-08-01" }),
      conta({ id: "valor-diferente", valor: 351 }),
      conta({ id: "nome-perto", vencimento: "2026-11-24" }),
      conta({ id: "nome-perto-2", vencimento: "2026-11-30" }),
    ],
    PIX,
  );
  assert.deepEqual(r.map((c) => c.id), ["nome-perto", "nome-perto-2", "nome-longe"]);
  assert.deepEqual(candidatasDeBaixa([conta({ id: "x", favorecido: "Padaria", vencimento: "2026-08-01" })], PIX), []);
});

test("a pergunta da baixa numera as contas e termina com 'Nenhuma'; a confirmação traz o link", () => {
  const um = textoPerguntaBaixa(PIX, [conta({ id: "a", descricao: "Diária do pedreiro" })]);
  assert.match(um, /parece pagar esta conta/);
  assert.match(um, /1\. Diária do pedreiro · José da Silva ME · vence 26\/11\/2026\n2\. Nenhuma: lançar como um gasto novo/);
  assert.match(textoPerguntaBaixa(PIX, [conta({ id: "a" }), conta({ id: "b" })]), /uma destas contas/);
  const ok = textoBaixaFeita({ ...PIX, conta: conta({ id: "a", descricao: "Diária do pedreiro" }), link: "https://x/contas-a-pagar/a" });
  assert.match(ok, /Dei baixa em Diária do pedreiro \(José da Silva ME, R\$\s?350,00\), paga em 24\/11\/2026/);
  assert.match(ok, /https:\/\/x\/contas-a-pagar\/a/);
});
