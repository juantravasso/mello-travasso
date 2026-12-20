import "server-only";

import { prisma } from "@/lib/prisma";
import type { NotaRecebida, NotasRecebidas } from "@/types/notaRecebida";
import { chamarFocus, configuracaoFocus } from "./focus.server";
import { ErroDeNegocio } from "./resultado.server";

/** Notas de compra que a SEFAZ tem contra o CNPJ da empresa (distribuição DF-e, pela Focus). */

async function liberada(empresaId: string) {
  const empresa = await prisma.empresa.findUniqueOrThrow({ where: { id: empresaId }, select: { documento: true } });
  const cfg = configuracaoFocus();
  return cfg && empresa.documento === cfg.cnpj ? cfg : null;
}

async function exigir(empresaId: string) {
  const cfg = await liberada(empresaId);
  if (!cfg) throw new ErroDeNegocio("A busca na SEFAZ ainda não foi ativada para esta empresa.");
  return cfg;
}

function chaveValida(chave: string) {
  const d = chave.replace(/\D/g, "");
  if (d.length !== 44) throw new ErroDeNegocio("A chave de acesso tem 44 números.");
  return d;
}

const falha = (http: number, corpo: Record<string, unknown> | null) =>
  new ErroDeNegocio(
    http === 0 || http >= 500 ? "A Focus não respondeu. Tente de novo em alguns minutos." : http === 401 ? "A Focus recusou o token. Confira a configuração." : String(corpo?.mensagem ?? corpo?.mensagem_sefaz ?? "A Focus recusou o pedido."),
  );

/** No máximo 5 páginas de 100: o bastante para o volume de uma empresa pequena sem travar a tela. */
const PAGINAS = 5;

export async function listarRecebidas(empresaId: string): Promise<NotasRecebidas> {
  const cfg = await liberada(empresaId);
  if (!cfg) return { ativa: false, teste: false, incompleta: false, notas: [] };

  const porChave = new Map<string, Record<string, unknown>>();
  let versao = 0;
  let incompleta = false;
  for (let pagina = 0; pagina < PAGINAS; pagina++) {
    const r = await chamarFocus(cfg, "GET", `nfes_recebidas?cnpj=${cfg.cnpj}&versao=${versao}`);
    if (r.http !== 200 || !Array.isArray(r.corpo)) throw falha(r.http, r.corpo);
    const lote = r.corpo as unknown as Record<string, unknown>[];
    for (const n of lote) porChave.set(String(n.chave_nfe), n);
    if (lote.length < 100 || r.maiorVersao <= versao) break;
    versao = r.maiorVersao;
    incompleta = pagina === PAGINAS - 1;
  }

  const compras = await prisma.compra.findMany({ where: { empresaId, chaveAcesso: { in: [...porChave.keys()] }, status: { not: "cancelada" } }, select: { id: true, numero: true, chaveAcesso: true } });
  const lancadas = new Map(compras.map((c) => [c.chaveAcesso, c]));
  const notas: NotaRecebida[] = [...porChave.entries()].map(([chave, n]) => ({
    chave,
    emitente: String(n.nome_emitente ?? ""),
    documento: String(n.documento_emitente ?? ""),
    valor: Number(n.valor_total) || 0,
    data: String(n.data_emissao ?? "").slice(0, 10),
    cancelada: n.situacao === "cancelada" || n.situacao === "denegada",
    semCiencia: !n.manifestacao_destinatario || n.manifestacao_destinatario === "nulo",
    compra: lancadas.has(chave) ? { id: lancadas.get(chave)!.id, numero: lancadas.get(chave)!.numero } : undefined,
  }));
  return { ativa: true, teste: cfg.ambiente !== "producao", incompleta, notas: notas.sort((a, b) => b.data.localeCompare(a.data)) };
}

/** "Ciência da operação": avisa a SEFAZ que a empresa sabe da nota, o que libera o XML completo. Não confirma a compra. */
export async function darCiencia(empresaId: string, chave: string): Promise<null> {
  const cfg = await exigir(empresaId);
  const r = await chamarFocus(cfg, "POST", `nfes_recebidas/${chaveValida(chave)}/manifesto`, { tipo: "ciencia" });
  // 573 = esse aviso já tinha sido registrado.
  if (r.http !== 200 || (r.corpo?.status === "erro" && String(r.corpo?.status_sefaz) !== "573")) throw falha(r.http, r.corpo);
  return null;
}

export async function xmlDaRecebida(empresaId: string, chave: string): Promise<string> {
  const cfg = await exigir(empresaId);
  const r = await chamarFocus(cfg, "GET", `nfes_recebidas/${chaveValida(chave)}.xml`);
  if (r.http === 404) throw new ErroDeNegocio("Essa nota ainda não chegou da SEFAZ. Confira a chave ou tente mais tarde.");
  if (r.http !== 200) throw falha(r.http, r.corpo);
  if (!r.texto.includes("<nfeProc") && !r.texto.includes("<NFe")) throw new ErroDeNegocio("A SEFAZ ainda não liberou os itens desta nota. Dê ciência e tente de novo em alguns minutos.");
  return r.texto;
}
