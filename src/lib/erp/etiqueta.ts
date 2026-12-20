// Etiquetas de preço e estoque em folha A4: código de barras sem biblioteca (mesma codificação do ERP de referência),
// posições na folha e quantas etiquetas uma compra pede.


const EAN_L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
const EAN_R = EAN_L.map((pattern) => [...pattern].map((bit) => (bit === "1" ? "0" : "1")).join(""));
const EAN_G = EAN_R.map((pattern) => [...pattern].reverse().join(""));
const EAN_PARITY = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];

/** Dígito verificador de um EAN-13 (dos 12 primeiros dígitos). */
export function ean13CheckDigit(first12: string) {
  const sum = [...first12].reduce((total, digit, index) => total + Number(digit) * (index % 2 === 0 ? 1 : 3), 0);
  return (10 - (sum % 10)) % 10;
}

export function isValidEan13(code: string) {
  return /^\d{13}$/.test(code) && ean13CheckDigit(code.slice(0, 12)) === Number(code[12]);
}

/** Módulos do EAN-13 (95 módulos). */
export function ean13Modules(code: string): boolean[] {
  if (!isValidEan13(code)) throw new Error("EAN-13 inválido");
  const parity = EAN_PARITY[Number(code[0])];
  let bits = "101";
  for (let index = 1; index <= 6; index += 1) bits += (parity[index - 1] === "L" ? EAN_L : EAN_G)[Number(code[index])];
  bits += "01010";
  for (let index = 7; index <= 12; index += 1) bits += EAN_R[Number(code[index])];
  bits += "101";
  return [...bits].map((bit) => bit === "1");
}

/** Larguras (barra, espaço, barra…) dos 107 símbolos do Code 128; 106 = parada. */
export const CODE128_PATTERNS = [
  "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312", "132212", "221213",
  "221312", "231212", "112232", "122132", "122231", "113222", "123122", "123221", "223211", "221132",
  "221231", "213212", "223112", "312131", "311222", "321122", "321221", "312212", "322112", "322211",
  "212123", "212321", "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313",
  "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121", "313121", "211331",
  "231131", "213113", "213311", "213131", "311123", "311321", "331121", "312113", "312311", "332111",
  "314111", "221411", "431111", "111224", "111422", "121124", "121421", "141122", "141221", "112214",
  "112412", "122114", "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111",
  "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112", "421211", "212141",
  "214121", "412121", "111143", "111341", "131141", "114113", "114311", "411113", "411311", "113141",
  "114131", "311141", "411131", "211412", "211214", "211232", "2331112",
];
const START_B = 104;
const START_C = 105;
const STOP = 106;

/** Valores do Code 128 (com início e dígito de controle, sem a parada). Só dígitos em número par usa o conjunto C. */
export function code128Values(text: string): number[] {
  if (!text || [...text].some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) > 126)) throw new Error("Texto inválido para Code 128");
  const values = /^\d+$/.test(text) && text.length % 2 === 0
    ? [START_C, ...(text.match(/\d\d/g) ?? []).map(Number)]
    : [START_B, ...[...text].map((char) => char.charCodeAt(0) - 32)];
  const checksum = values.reduce((sum, value, index) => sum + value * (index === 0 ? 1 : index), 0) % 103;
  return [...values, checksum];
}

/** Módulos do Code 128. */
export function code128Modules(text: string): boolean[] {
  const modules: boolean[] = [];
  for (const value of [...code128Values(text), STOP]) {
    [...CODE128_PATTERNS[value]].forEach((width, index) => {
      for (let count = 0; count < Number(width); count += 1) modules.push(index % 2 === 0);
    });
  }
  return modules;
}

/** EAN-13 quando o produto tem um válido; senão Code 128 do que houver (código de barras curto ou SKU). Sem nada, null. */
export function codigoDaEtiqueta(codigoBarras?: string, sku?: string) {
  const barras = codigoBarras?.trim() ?? "";
  if (isValidEan13(barras)) return { texto: barras, modulos: ean13Modules(barras) };
  const texto = barras || (sku?.trim() ?? "");
  try {
    return texto ? { texto, modulos: code128Modules(texto) } : null;
  } catch {
    return null; // acento ou símbolo que o Code 128 não aceita
  }
}

/** Medidas em mm. Folha 1 mm menor que o A4 para a impressora não soltar uma página em branco. */
export const FOLHA = { largura: 210, altura: 296 };
export const ETIQUETA = { largura: 75, altura: 45 };
const VAO = 2;
const ESQUERDA = 5.5;
const TOPO = 8.5;

/** 15 por folha: 12 em pé (2 × 6) e 3 deitadas na faixa que sobra à direita. */
export const POSICOES: readonly { x: number; y: number; deitada: boolean }[] = [
  ...Array.from({ length: 12 }, (_, i) => ({ x: ESQUERDA + (i % 2) * (ETIQUETA.largura + VAO), y: TOPO + Math.floor(i / 2) * (ETIQUETA.altura + VAO), deitada: false })),
  ...Array.from({ length: 3 }, (_, i) => ({ x: ESQUERDA + 2 * (ETIQUETA.largura + VAO), y: TOPO + i * (ETIQUETA.largura + VAO), deitada: true })),
];

/** `pular` = posições já usadas na primeira folha; null = posição vazia. */
export function paginar<T>(etiquetas: readonly T[], pular = 0): (T | null)[][] {
  if (etiquetas.length === 0) return [];
  const inicio = Math.min(Math.max(0, pular), POSICOES.length - 1);
  const tudo: (T | null)[] = [...Array<null>(inicio).fill(null), ...etiquetas];
  const folhas: (T | null)[][] = [];
  for (let i = 0; i < tudo.length; i += POSICOES.length) folhas.push(tudo.slice(i, i + POSICOES.length));
  return folhas;
}

/**
 * Uma etiqueta por unidade comprada (já convertida para a unidade de venda). Quantidade quebrada (12,5 m²) é material
 * a granel: uma etiqueta só.
 */
export function copiasDaCompra(itens: readonly { produtoId?: string; quantidade: number; fatorConversao?: number }[]): Map<string, number> {
  const copias = new Map<string, number>();
  for (const i of itens) {
    if (!i.produtoId) continue;
    const unidades = Math.round(i.quantidade * (i.fatorConversao || 1) * 1000) / 1000;
    const quantas = Number.isInteger(unidades) ? unidades : 1;
    copias.set(i.produtoId, Math.min(999, (copias.get(i.produtoId) ?? 0) + quantas));
  }
  return copias;
}
