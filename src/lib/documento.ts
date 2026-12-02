/** Normaliza CPF/CNPJ para dígitos apenas — é essa forma que fica salva no banco e usada como chave de busca. */
export function normalizarDocumento(valor?: string): string | undefined {
  const digitos = valor?.replace(/\D/g, "") ?? "";
  return digitos.length > 0 ? digitos : undefined;
}

/** Formata dígitos de CPF (11) ou CNPJ (14) para exibição; qualquer outro tamanho volta como veio. */
export function formatarCpfCnpj(valor?: string): string {
  const digitos = normalizarDocumento(valor);
  if (!digitos) return "";
  if (digitos.length === 11) {
    return digitos.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, "$1.$2.$3-$4");
  }
  if (digitos.length === 14) {
    return digitos.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5");
  }
  return digitos;
}

function todosIguais(d: string): boolean {
  return /^(\d)\1+$/.test(d);
}

/** CPF com 11 dígitos e os dois dígitos verificadores certos (rejeita 111.111.111-11 e parecidos). */
export function cpfValido(valor?: string): boolean {
  const d = normalizarDocumento(valor);
  if (!d || d.length !== 11 || todosIguais(d)) return false;
  for (const tamanho of [9, 10]) {
    let soma = 0;
    for (let i = 0; i < tamanho; i++) soma += Number(d[i]) * (tamanho + 1 - i);
    const dv = ((soma * 10) % 11) % 10;
    if (dv !== Number(d[tamanho])) return false;
  }
  return true;
}

/** CNPJ com 14 dígitos e os dois dígitos verificadores certos. */
export function cnpjValido(valor?: string): boolean {
  const d = normalizarDocumento(valor);
  if (!d || d.length !== 14 || todosIguais(d)) return false;
  for (const tamanho of [12, 13]) {
    const pesos = tamanho === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    let soma = 0;
    for (let i = 0; i < tamanho; i++) soma += Number(d[i]) * pesos[i];
    const resto = soma % 11;
    const dv = resto < 2 ? 0 : 11 - resto;
    if (dv !== Number(d[tamanho])) return false;
  }
  return true;
}

/** "pf" (CPF válido), "pj" (CNPJ válido) ou null. */
export function tipoPessoaDoDocumento(valor?: string): "pf" | "pj" | null {
  if (cpfValido(valor)) return "pf";
  if (cnpjValido(valor)) return "pj";
  return null;
}
