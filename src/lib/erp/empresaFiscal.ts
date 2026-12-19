/** Dados fiscais da própria empresa (os que a nota exige), no modelo de "Dados da loja" do ERP de referência. */
import type { EmpresaAtual } from "@/types";

export const REGIMES_TRIBUTARIOS = [
  { valor: "1", rotulo: "Simples Nacional" },
  { valor: "2", rotulo: "Simples Nacional (excesso de sublimite)" },
  { valor: "3", rotulo: "Regime normal (Presumido ou Real)" },
  { valor: "4", rotulo: "MEI" },
] as const;

const EXIGIDOS: readonly [keyof EmpresaAtual, string][] = [
  ["razaoSocial", "razão social"],
  ["inscricaoMunicipal", "inscrição municipal"],
  ["regimeTributario", "regime tributário"],
  ["cep", "CEP"],
  ["logradouro", "endereço"],
  ["numero", "número"],
  ["bairro", "bairro"],
  ["cidade", "cidade"],
  ["estado", "UF"],
];

/** O que ainda falta para emitir nota de serviço. Salvar incompleto é permitido. */
export function faltaParaNota(empresa: Partial<EmpresaAtual>): string[] {
  return EXIGIDOS.filter(([campo]) => !String(empresa[campo] ?? "").trim()).map(([, rotulo]) => rotulo);
}
