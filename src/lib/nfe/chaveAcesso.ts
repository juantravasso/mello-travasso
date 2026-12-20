/** Chave de acesso da NF-e: cUF(2) AAMM(4) CNPJ(14) modelo(2) série(3) número(9) emissão(1) código(8) dígito(1). */
export function lerChaveNfe(texto: string): { chave: string; cnpjEmitente: string; numero: string; serie: string } | null {
  const chave = texto.replace(/\s/g, "");
  if (!/^\d{44}$/.test(chave) || chave.slice(20, 22) !== "55") return null;
  // Módulo 11, pesos de 2 a 9 da direita para a esquerda.
  let soma = 0;
  for (let i = 42, peso = 2; i >= 0; i--, peso = peso === 9 ? 2 : peso + 1) soma += Number(chave[i]) * peso;
  const resto = soma % 11;
  if (Number(chave[43]) !== (resto < 2 ? 0 : 11 - resto)) return null;
  return { chave, cnpjEmitente: chave.slice(6, 20), numero: String(Number(chave.slice(25, 34))), serie: String(Number(chave.slice(22, 25))) };
}
