import assert from "node:assert/strict";
import { test } from "node:test";
import { linkWhatsappComMensagem, mensagemDeAcesso } from "./mensagemAcesso";

const dados = { nome: "João Pedreira", empresa: "Alfa Construções", usuario: "joao", senhaTemporaria: "1234abcdef", validadeDias: 7 };

test("a mensagem traz o link de entrada, empresa, usuário, senha e o aviso da troca obrigatória", () => {
  const m = mensagemDeAcesso(dados, "https://www.exemplo.com.br/");
  assert.match(m, /^Olá, João!/);
  assert.match(m, /Abra: https:\/\/www\.exemplo\.com\.br\/login\n/);
  assert.match(m, /Empresa: Alfa Construções/);
  assert.match(m, /Usuário: joao/);
  assert.match(m, /Senha: 1234abcdef/);
  assert.match(m, /trocar a senha/);
  assert.match(m, /vale por 7 dias/);
});

test("o link do WhatsApp vai direto ao telefone quando é válido, senão abre a lista de contatos; texto codificado", () => {
  const m = "Olá\nSenha: a&b";
  assert.equal(linkWhatsappComMensagem(m, "(21) 98805-0345"), `https://wa.me/5521988050345?text=${encodeURIComponent(m)}`);
  assert.equal(linkWhatsappComMensagem(m, "123"), `https://wa.me/?text=${encodeURIComponent(m)}`);
  assert.equal(linkWhatsappComMensagem(m), `https://wa.me/?text=${encodeURIComponent(m)}`);
  assert.ok(!linkWhatsappComMensagem(m).includes("a&b"));
});
