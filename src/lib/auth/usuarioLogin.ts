// Nome de entrada da pessoa ("usuário"): o primeiro nome, em minúsculas, sem acento, espaço nem símbolo. É único dentro
// da empresa. Quem entra digita empresa + usuário + senha; o que digitar é normalizado do mesmo jeito que o gravado.

export const TAMANHO_MINIMO_USUARIO = 2;
export const TAMANHO_MAXIMO_USUARIO = 30;

const semAcento = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "");

/** "João S." → "joaos"; "  Ana-Paula " → "anapaula". Vazio quando não sobra nenhuma letra ou número. */
export function normalizarUsuarioLogin(texto: string): string {
  return semAcento(texto).toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, TAMANHO_MAXIMO_USUARIO);
}

/** O primeiro nome de "Maria da Silva" vira o usuário sugerido: "maria". */
export function sugerirUsuarioLogin(nomeCompleto: string): string {
  return normalizarUsuarioLogin(nomeCompleto.trim().split(/\s+/)[0] ?? "");
}

// Sufixos de tipo societário: ninguém digita "Ltda." ao dizer o nome da própria empresa.
const SUFIXOS_SOCIETARIOS = new Set(["ltda", "me", "epp", "eireli", "mei", "slu", "ss", "sa"]);

/** Nome de empresa para comparar no login: sem acento, pontuação, caixa, espaços repetidos nem "Ltda"/"S.A." no fim. */
export function normalizarNomeDeEmpresa(texto: string): string {
  const palavras = semAcento(texto)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
  // "S.A." e "S/A" viram as palavras soltas "s" e "a" depois de tirar a pontuação.
  const n = palavras.length;
  if (n > 2 && palavras[n - 2] === "s" && palavras[n - 1] === "a") palavras.splice(n - 2, 2, "sa");
  while (palavras.length > 1 && SUFIXOS_SOCIETARIOS.has(palavras[palavras.length - 1])) palavras.pop();
  return palavras.join(" ");
}

/** "joao@x.com" ou "Maria" — quem digita um e-mail no campo de usuário entra pelo e-mail (contas antigas). */
export function pareceEmail(texto: string): boolean {
  return texto.includes("@");
}
