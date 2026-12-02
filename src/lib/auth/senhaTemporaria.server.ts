import "server-only";
import { randomInt } from "node:crypto";

// Senha inicial que o dono da empresa entrega a quem ele cadastra: sempre começa com 1234 e termina com 6 letras e
// números sorteados (sem 0/O/1/l, que se confundem ao ditar). O sufixo existe porque empresa e usuário são públicos:
// com "1234" igual para todos, qualquer um entraria na conta de quem ainda não trocou a senha.
// A pessoa só entra no sistema depois de trocá-la (flag `trocarSenha`), e ela deixa de valer sozinha em alguns dias.
const PREFIXO = "1234";
const ALFABETO = "abcdefghjkmnpqrstuvwxyz23456789";
const TAMANHO_SUFIXO = 6;

export function gerarSenhaTemporaria(): string {
  let sufixo = "";
  for (let i = 0; i < TAMANHO_SUFIXO; i++) sufixo += ALFABETO[randomInt(ALFABETO.length)];
  return `${PREFIXO}${sufixo}`;
}

const DIAS_DE_VALIDADE = 7;

export function fimDaSenhaTemporaria(agora: Date = new Date()): string {
  return new Date(agora.getTime() + DIAS_DE_VALIDADE * 24 * 60 * 60 * 1000).toISOString();
}

export const VALIDADE_SENHA_TEMPORARIA_DIAS = DIAS_DE_VALIDADE;
