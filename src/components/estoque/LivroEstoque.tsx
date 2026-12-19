"use client";

import { formatarMoeda } from "@/lib/formatadores";
import type { LancamentoDeEstoque } from "@/types";

export const quantidade = (q: number, unidade?: string) => `${q.toLocaleString("pt-BR", { maximumFractionDigits: 3 })}${unidade ? ` ${unidade}` : ""}`;

export const quando = (iso: string) => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });

/** O que aconteceu, em palavras: o mesmo registro muda de nome conforme seja no depósito ou no projeto. */
export function descreverLancamento(l: LancamentoDeEstoque): string {
  if (l.tipo === "ajuste") return l.ehDeposito ? "Ajuste" : "Registro";
  const entra = l.tipo === "entrada";
  if (l.origem === "transferencia") {
    if (l.ehDeposito) return entra ? "Volta de projeto" : "Destinado a projeto";
    return entra ? "Consumo no projeto" : "Devolvido ao estoque";
  }
  if (l.origem === "entre_depositos") return entra ? "Transferência (entrada)" : "Transferência (saída)";
  if (l.origem === "balanco") return entra ? "Balanço (sobra)" : "Balanço (falta)";
  if (l.origem === "item_produto") return l.ehDeposito ? "Compra" : "Compra para o projeto";
  if (l.origem === "estorno") return "Estorno de compra";
  if (l.origem === "devolucao_compra") return "Devolução ao fornecedor";
  return entra ? "Entrada avulsa" : "Saída avulsa";
}

export const sinal = (l: LancamentoDeEstoque) => (l.tipo === "ajuste" ? "=" : l.tipo === "entrada" ? "+" : "−");

/** Lista de movimentações (tela e histórico de um produto). */
export function LivroEstoque({ linhas, semProduto }: { linhas: LancamentoDeEstoque[]; semProduto?: boolean }) {
  if (linhas.length === 0) return <p className="py-3 text-sm text-muted">Nenhuma movimentação no período.</p>;
  return (
    <ul className="divide-y divide-border text-sm">
      {linhas.map((l) => (
        <li key={l.id} className="flex items-start gap-3 py-2">
          <div className="min-w-0 flex-1">
            {!semProduto && <p className="truncate font-medium">{l.produtoNome}</p>}
            <p className={semProduto ? "font-medium" : "text-muted"}>
              {descreverLancamento(l)} · {l.local}
            </p>
            <p className="text-xs text-muted">
              {quando(l.criadoEm)} · {l.lancadoPor}
              {l.observacao ? ` · ${l.observacao}` : ""}
            </p>
          </div>
          <div className="shrink-0 text-right tabular-nums">
            <p className="font-semibold">
              {sinal(l)} {quantidade(l.quantidade, l.unidade)}
            </p>
            {l.valorUnitario !== undefined && <p className="text-xs text-muted">{formatarMoeda(l.valorUnitario)} cada</p>}
          </div>
        </li>
      ))}
    </ul>
  );
}
