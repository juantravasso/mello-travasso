import type { ContaFinanceira } from "@/types";

// Filtros e ordenação das listas financeiras, no mesmo desenho do ERP de referência. Puro: recebe as contas já lidas.

export type SituacaoFiltro = "em_aberto" | "vencidas" | "baixada" | "cancelada" | "todas";
export type ChaveOrdem = "vencimento" | "lancamento" | "baixa" | "titular" | "descricao" | "projeto" | "categoria" | "forma" | "parcela" | "origem" | "valor";

export interface FiltrosLista {
  situacao: SituacaoFiltro;
  titular: string;
  categoria: string;
  forma: string;
  projeto: string;
  texto: string;
  lancamentoDe: string;
  lancamentoAte: string;
  vencimentoDe: string;
  vencimentoAte: string;
  baixaDe: string;
  baixaAte: string;
  ordem: ChaveOrdem;
  direcao: "asc" | "desc";
}

/** Ao abrir: em aberto, vencimentos do mês atual ("Limpar filtros" volta para isto). */
export function filtrosIniciais(hoje: string): FiltrosLista {
  const [ano, mes] = hoje.split("-").map(Number);
  const ultimo = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
  const prefixo = hoje.slice(0, 7);
  return {
    situacao: "em_aberto", titular: "", categoria: "", forma: "", projeto: "", texto: "",
    lancamentoDe: "", lancamentoAte: "", vencimentoDe: `${prefixo}-01`, vencimentoAte: `${prefixo}-${String(ultimo).padStart(2, "0")}`,
    baixaDe: "", baixaAte: "", ordem: "vencimento", direcao: "asc",
  };
}

export function estaVencida(c: Pick<ContaFinanceira, "status" | "dataVencimento">, hoje: string): boolean {
  return c.status === "em_aberto" && c.dataVencimento < hoje;
}

export function origemDaConta(c: Pick<ContaFinanceira, "origemNotaFiscal" | "observacao">): "Compra" | "WhatsApp" | "Manual" {
  if (c.origemNotaFiscal) return "Compra";
  return /whatsapp/i.test(c.observacao ?? "") ? "WhatsApp" : "Manual";
}

const semAcento = (t: string) =>
  t
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();

/** Fora do período só se o limite foi preenchido; sem a data (ex.: não paga) não passa num filtro que a exige. */
function noPeriodo(data: string | undefined, de: string, ate: string): boolean {
  if (!de && !ate) return true;
  if (!data) return false;
  const dia = data.slice(0, 10);
  return (!de || dia >= de) && (!ate || dia <= ate);
}

/** O nome do projeto e o rótulo da categoria vêm de quem chama (a regra não lê cadastros). */
export interface NomesDaLista {
  projeto: (c: ContaFinanceira) => string;
  categoria: (c: ContaFinanceira) => string;
  forma: (c: ContaFinanceira) => string;
}

function valorDaColuna(c: ContaFinanceira, chave: ChaveOrdem, nomes: NomesDaLista): string | number {
  switch (chave) {
    case "vencimento": return c.dataVencimento;
    case "lancamento": return c.criadoEm;
    case "baixa": return c.dataBaixa ?? "";
    case "titular": return semAcento(c.favorecidoOuCliente);
    case "descricao": return semAcento(c.descricao);
    case "projeto": return semAcento(nomes.projeto(c));
    case "categoria": return semAcento(nomes.categoria(c));
    case "forma": return semAcento(nomes.forma(c));
    case "parcela": return c.parcela?.numero ?? 0;
    case "origem": return origemDaConta(c);
    case "valor": return c.valor;
  }
}

export function filtrarEOrdenar(contas: readonly ContaFinanceira[], f: FiltrosLista, nomes: NomesDaLista, hoje: string): ContaFinanceira[] {
  const texto = semAcento(f.texto);
  const filtradas = contas.filter((c) => {
    if (f.situacao === "vencidas" ? !estaVencida(c, hoje) : f.situacao !== "todas" && c.status !== f.situacao) return false;
    if (f.titular && c.favorecidoOuCliente !== f.titular) return false;
    if (f.categoria && c.categoria !== f.categoria) return false;
    if (f.forma && c.formaPagamento !== f.forma) return false;
    if (f.projeto && !(f.projeto === "sem" ? !c.obraId : c.obraId === f.projeto || c.rateios?.some((r) => r.obraId === f.projeto))) return false;
    if (texto && !semAcento(`${c.descricao} ${c.favorecidoOuCliente} ${c.observacao ?? ""}`).includes(texto)) return false;
    return (
      noPeriodo(c.criadoEm, f.lancamentoDe, f.lancamentoAte) &&
      noPeriodo(c.dataVencimento, f.vencimentoDe, f.vencimentoAte) &&
      noPeriodo(c.dataBaixa, f.baixaDe, f.baixaAte)
    );
  });
  const sinal = f.direcao === "asc" ? 1 : -1;
  return filtradas.sort((x, y) => {
    const a = valorDaColuna(x, f.ordem, nomes);
    const b = valorDaColuna(y, f.ordem, nomes);
    const r = typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b), "pt-BR");
    return r !== 0 ? r * sinal : x.dataVencimento.localeCompare(y.dataVencimento);
  });
}

/** Soma em centavos para não acumular erro de ponto flutuante. */
export function totalEmAberto(contas: readonly ContaFinanceira[]): number {
  return contas.filter((c) => c.status === "em_aberto").reduce((s, c) => s + Math.round(c.valor * 100), 0) / 100;
}
