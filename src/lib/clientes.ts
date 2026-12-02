import type { IndicativoIE, MoedaCliente, TipoEmailCliente, TipoPessoaCliente } from "@/types";

export const ROTULO_INDICATIVO_IE: Record<IndicativoIE, string> = {
  contribuinte: "Contribuinte do ICMS",
  isento: "Contribuinte isento",
  nao_contribuinte: "Não contribuinte",
};

export const ROTULO_MOEDA: Record<MoedaCliente, string> = { BRL: "Real", USD: "Dólar", EUR: "Euro" };

export const ROTULO_TIPO_EMAIL: Record<TipoEmailCliente, string> = {
  diversos: "Diversos",
  financeiro: "Financeiro",
  cobranca: "Cobrança",
  nfe: "Nota fiscal",
};

export const ROTULO_TIPO_PESSOA: Record<TipoPessoaCliente, string> = { pf: "Pessoa física", pj: "Pessoa jurídica" };

/** 00000001 — o código como aparece na tela. */
export function formatarCodigoCliente(codigo: number): string {
  return String(codigo).padStart(8, "0");
}

/** "Rua A, 10 - Bairro, Cidade/UF" com o que existir. */
export function resumoDeEndereco(c: { logradouro?: string; numero?: string; bairro?: string; cidade?: string; estado?: string }): string {
  const rua = [c.logradouro, c.numero].filter(Boolean).join(", ");
  const lugar = [c.cidade, c.estado].filter(Boolean).join("/");
  return [rua, c.bairro, lugar].filter(Boolean).join(" - ");
}
