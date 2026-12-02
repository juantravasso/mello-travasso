import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizarNomeDeEmpresa, normalizarUsuarioLogin, pareceEmail, sugerirUsuarioLogin } from "./usuarioLogin";

test("usuário: minúsculas, sem acento, sem espaço nem símbolo", () => {
  assert.equal(normalizarUsuarioLogin("João"), "joao");
  assert.equal(normalizarUsuarioLogin("  Ana-Paula "), "anapaula");
  assert.equal(normalizarUsuarioLogin("João S."), "joaos");
  assert.equal(normalizarUsuarioLogin("..."), "");
});

test("o usuário sugerido é o primeiro nome", () => {
  assert.equal(sugerirUsuarioLogin("Maria da Silva"), "maria");
  assert.equal(sugerirUsuarioLogin("  Ézio Auditore"), "ezio");
  assert.equal(sugerirUsuarioLogin(""), "");
});

test("nome de empresa compara sem acento, pontuação, caixa e espaços repetidos", () => {
  assert.equal(normalizarNomeDeEmpresa("Mello & Travasso  Construções Ltda."), "mello travasso construcoes");
  assert.equal(normalizarNomeDeEmpresa("MELLO  E  TRAVASSO"), normalizarNomeDeEmpresa("mello e travasso"));
});

test("Ltda, ME, EIRELI e S.A. no fim do nome não atrapalham", () => {
  assert.equal(normalizarNomeDeEmpresa("E2E Login Alfa Ltda"), normalizarNomeDeEmpresa("e2e login alfa"));
  assert.equal(normalizarNomeDeEmpresa("Silva Obras ME"), "silva obras");
  assert.equal(normalizarNomeDeEmpresa("Construtora Beta S.A."), "construtora beta");
  assert.equal(normalizarNomeDeEmpresa("Construtora Beta S/A"), "construtora beta");
  assert.equal(normalizarNomeDeEmpresa("Ltda"), "ltda", "nome só com o sufixo não vira vazio");
  assert.equal(normalizarNomeDeEmpresa("Mesa Ltda Móveis"), "mesa ltda moveis", "só tira do fim");
});

test("e-mail no campo de usuário", () => {
  assert.equal(pareceEmail("a@b.com"), true);
  assert.equal(pareceEmail("maria"), false);
});
