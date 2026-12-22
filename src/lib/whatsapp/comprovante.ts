// Comprovante (Pix, transferência) pelo WhatsApp: o sistema pergunta do que se trata e, se houver mais de um, para qual
// projeto vai; com as respostas, lança a conta a pagar. Puro e testável: opções, leitura da resposta e textos.

import { FORNECEDOR_NAO_LIDO } from "./compraPorFoto";

export const VALIDADE_PENDENCIA_HORAS = 24;
export const MAX_PROJETOS_NA_LISTA = 9;

export interface OpcaoCategoria {
  rotulo: string;
  /** Chave de categoria de conta a pagar (src/lib/categorias.ts). */
  categoria: string;
}

export const OPCOES_CATEGORIA: readonly OpcaoCategoria[] = [
  { rotulo: "Compra de material", categoria: "custo_produtos" },
  { rotulo: "Pagamento de funcionário", categoria: "custo_funcionario" },
  { rotulo: "Aluguel de equipamento", categoria: "aluguel_equipamentos" },
  { rotulo: "Frete ou transporte", categoria: "fretes" },
  { rotulo: "Outro gasto", categoria: "outros_custos_despesas" },
];

/** Conta a pagar em aberto que o comprovante talvez esteja pagando. */
export interface ContaCandidata {
  id: string;
  favorecido: string;
  descricao: string;
  valor: number;
  /** AAAA-MM-DD */
  vencimento: string;
}

export const MAX_CANDIDATAS_BAIXA = 3;
/** Sem o favorecido batendo, a conta só entra se vencer perto da data do comprovante. */
const JANELA_SEM_NOME_DIAS = 10;

export interface DadosComprovante {
  valor: number;
  /** AAAA-MM-DD */
  data: string;
  favorecido: string;
  descricao?: string;
  categoria?: string;
  rotuloCategoria?: string;
  projetos?: { id: string; nome: string }[];
  /** A pessoa pode cadastrar um projeto ali mesmo (tem o módulo Projetos). */
  podeCriarProjeto?: boolean;
  /** Contas em aberto de mesmo valor, oferecidas para dar baixa antes de lançar uma nova. */
  candidatas?: ContaCandidata[];
}

const semAcento = (t: string) =>
  t
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
const palavras = (t: string) => semAcento(t).split(/[^a-z0-9]+/).filter((p) => p.length >= 4);
const diasEntre = (de: string, ate: string) => Math.abs(Math.round((Date.parse(`${ate}T12:00:00Z`) - Date.parse(`${de}T12:00:00Z`)) / 86_400_000));

/** O nome do comprovante e o da conta têm alguma palavra de 4+ letras em comum ("Imobiliária Lar" × "LAR IMOVEIS LTDA"). */
export function mesmoFavorecido(a: string, b: string): boolean {
  if (a.trim() === FORNECEDOR_NAO_LIDO || b.trim() === FORNECEDOR_NAO_LIDO) return false;
  const pa = new Set(palavras(a));
  return palavras(b).some((p) => pa.has(p));
}

/**
 * Entre as contas a pagar em aberto (já filtradas pelo MESMO valor do comprovante), as que ele provavelmente paga:
 * favorecido parecido, ou vencimento a até 10 dias da data do comprovante. Primeiro as de nome parecido, depois as de
 * vencimento mais perto. Nunca baixa sozinho: o resultado vira uma pergunta.
 */
export function candidatasDeBaixa(contas: readonly ContaCandidata[], d: Pick<DadosComprovante, "valor" | "data" | "favorecido">): ContaCandidata[] {
  return contas
    .filter((c) => Math.abs(c.valor - d.valor) < 0.005)
    .map((c) => ({ c, nome: mesmoFavorecido(c.favorecido, d.favorecido), dias: diasEntre(c.vencimento, d.data) }))
    .filter((x) => x.nome || x.dias <= JANELA_SEM_NOME_DIAS)
    .sort((x, y) => Number(y.nome) - Number(x.nome) || x.dias - y.dias)
    .slice(0, MAX_CANDIDATAS_BAIXA)
    .map((x) => x.c);
}

/** "2", "2.", " opção 2 ", "2)" → 2. Fora de 1..max, ou qualquer outra coisa, devolve null. */
export function lerEscolha(texto: string | null | undefined, max: number): number | null {
  if (!texto || texto.length > 30) return null;
  const m = /^\s*(?:op[cç][aã]o\s*)?(\d{1,2})\s*[.)\-]?\s*$/i.exec(texto);
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 1 && n <= max ? n : null;
}

export function ehCancelar(texto: string | null | undefined): boolean {
  return !!texto && /^\s*(cancelar|cancela|cancel)\s*[.!]?\s*$/i.test(texto);
}

const real = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dataBr = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

function lista(itens: readonly string[]): string {
  return itens.map((t, i) => `${i + 1}. ${t}`).join("\n");
}

export function textoPerguntaCategoria(d: DadosComprovante): string {
  return [
    `Recebi um comprovante de ${real(d.valor)} para ${d.favorecido}, de ${dataBr(d.data)}.`,
    "Do que se trata?",
    "",
    lista(OPCOES_CATEGORIA.map((o) => o.rotulo)),
    "",
    "Responda só com o número, ou CANCELAR.",
  ].join("\n");
}

export function textoPerguntaBaixa(d: DadosComprovante, candidatas: readonly ContaCandidata[]): string {
  return [
    `Recebi um comprovante de ${real(d.valor)} para ${d.favorecido}, de ${dataBr(d.data)}.`,
    candidatas.length === 1 ? "Ele parece pagar esta conta que está em aberto:" : "Ele parece pagar uma destas contas que estão em aberto:",
    "",
    lista([...candidatas.map((c) => `${c.descricao} · ${c.favorecido} · vence ${dataBr(c.vencimento)}`), "Nenhuma: lançar como um gasto novo"]),
    "",
    "Responda só com o número, ou CANCELAR.",
  ].join("\n");
}

export function textoBaixaFeita(d: DadosComprovante & { conta: ContaCandidata }): string {
  return [
    `Dei baixa em ${d.conta.descricao} (${d.conta.favorecido}, ${real(d.valor)}), paga em ${dataBr(d.data)}.`,
    "O comprovante ficou anexado à conta.",
    "Se algo estiver errado, é só me dizer.",
  ].join("\n");
}

/** Última opção da lista de projetos: gasto que não é de projeto nenhum (combustível, escritório…). */
export const ROTULO_SEM_PROJETO = "Nenhum (despesa geral)";

export const ROTULO_NOVO_PROJETO = "Cadastrar um projeto novo";

export function textoPerguntaProjeto(projetos: readonly { nome: string }[], podeCriar = false): string {
  return ["Para qual projeto?", "", lista([...projetos.map((p) => p.nome), ROTULO_SEM_PROJETO, ...(podeCriar ? [ROTULO_NOVO_PROJETO] : [])]), "","Responda só com o número, ou CANCELAR."].join("\n");
}

export function textoEscolhaInvalida(max: number): string {
  return `Não entendi. Responda com um número de 1 a ${max}, ou CANCELAR.`;
}

export function textoContaLancada(d: DadosComprovante & { projeto: string | null; baixada: boolean }): string {
  return [
    `Lançado: ${d.rotuloCategoria ?? "gasto"} de ${real(d.valor)} para ${d.favorecido}, ${d.projeto ? `no projeto ${d.projeto}` : "sem projeto (despesa geral)"}.`,
    d.baixada ? "A conta já entrou como paga, com o comprovante anexado." : "A conta entrou em aberto, com o comprovante anexado. Para dar baixa, responda “paguei essa”.",
    "Se algo estiver errado, é só me dizer.",
  ].join("\n");
}

export const TEXTOS_COMPROVANTE = {
  cancelado: "Cancelado. Nada foi lançado.",
  semProjeto: "Para lançar um comprovante é preciso ter um projeto cadastrado. Me diga o nome do projeto para eu cadastrar e envie o comprovante de novo.",
  semValor: "Não consegui ler o valor deste comprovante. Tente uma foto mais nítida, ou me diga o valor e para quem foi.",
  expirado: "Essa pergunta expirou. Envie o comprovante de novo.",
  contaIndisponivel: "Essa conta já não está em aberto (alguém deu baixa ou cancelou). Nada foi alterado. Se precisar, envie o comprovante de novo.",
} as const;

/** Descrição da conta: o que a IA leu, ou "Rótulo · favorecido". */
export function descricaoDaConta(d: DadosComprovante): string {
  const base = d.descricao?.trim() || `${d.rotuloCategoria ?? "Pagamento"} · ${d.favorecido}`;
  return base.slice(0, 500);
}
