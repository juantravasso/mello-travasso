"use client";

import { createPortal } from "react-dom";
import { Button } from "@/components/ui/Button";
import { totaisDoOrcamento, totalDaLinha } from "@/lib/erp/orcamento";
import { formatarCpfCnpj } from "@/lib/documento";
import { formatarData, formatarMoeda } from "@/lib/formatadores";
import type { OrcamentoDetalhado } from "@/types/orcamento";

/** A folha que vai para o cliente: imprime ou salva em PDF pelo navegador (mesma regra de impressão dos relatórios). */
export function FolhaOrcamento({ orcamento: o, onFechar }: { orcamento: OrcamentoDetalhado; onFechar: () => void }) {
  const totais = totaisDoOrcamento(o.itens, o.desconto);
  const grupos = (["servico", "material"] as const).map((tipo) => ({ tipo, itens: o.itens.filter((i) => i.tipo === tipo) })).filter((g) => g.itens.length > 0);

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={`Orçamento ${o.numero}`} className="folha-relatorio fixed inset-0 z-[70] overflow-auto bg-background p-4 text-foreground">
      <div className="mx-auto flex max-w-3xl flex-col gap-4 text-sm">
        <div className="flex gap-2 print:hidden">
          <Button onClick={() => window.print()}>Imprimir ou salvar PDF</Button>
          <Button variante="outline" onClick={onFechar}>
            Fechar
          </Button>
        </div>

        <header className="flex flex-wrap items-start justify-between gap-3 border-b-2 border-foreground pb-3">
          <div>
            <p className="text-lg font-bold">{o.empresa.nome}</p>
            <p>{formatarCpfCnpj(o.empresa.documento)}</p>
            {o.empresa.endereco && <p>{o.empresa.endereco}</p>}
            <p>{[o.empresa.telefone, o.empresa.email].filter(Boolean).join(" · ")}</p>
          </div>
          <div className="text-right">
            <h1 className="text-lg font-bold">Orçamento nº {o.numero}</h1>
            <p>Data: {formatarData(o.data)}</p>
            <p>Válido até: {formatarData(o.validadeAte)}</p>
          </div>
        </header>

        <section>
          <p>
            <strong>Cliente:</strong> {o.clienteNome} · {formatarCpfCnpj(o.clienteDocumento)}
          </p>
          <p>
            <strong>Serviço:</strong> {o.titulo}
          </p>
          {o.endereco && (
            <p>
              <strong>Local:</strong> {o.endereco}
            </p>
          )}
        </section>

        {grupos.map((g) => (
          <table key={g.tipo} className="w-full table-fixed border-collapse">
            <thead>
              <tr className="border-b border-border text-left">
                <th className="py-1">{g.tipo === "servico" ? "Serviços" : "Materiais"}</th>
                <th className="w-24 py-1 text-right">Qtde</th>
                <th className="w-32 py-1 text-right">Valor unitário</th>
                <th className="w-32 py-1 text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {g.itens.map((i, indice) => (
                <tr key={indice} className="border-b border-border align-top">
                  <td className="py-1 pr-2">{i.descricao}</td>
                  <td className="whitespace-nowrap py-1 text-right tabular-nums">
                    {i.quantidade.toLocaleString("pt-BR")} {i.unidade ?? ""}
                  </td>
                  <td className="whitespace-nowrap py-1 text-right tabular-nums">{formatarMoeda(i.valorUnitario)}</td>
                  <td className="whitespace-nowrap py-1 text-right tabular-nums">{formatarMoeda(totalDaLinha(i))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ))}

        <div className="ml-auto flex w-64 flex-col gap-1 tabular-nums">
          {o.desconto > 0 && (
            <>
              <p className="flex justify-between">
                <span>Subtotal</span>
                <span>{formatarMoeda(totais.subtotal)}</span>
              </p>
              <p className="flex justify-between">
                <span>Desconto</span>
                <span>− {formatarMoeda(o.desconto)}</span>
              </p>
            </>
          )}
          <p className="flex justify-between border-t border-foreground pt-1 text-base font-bold">
            <span>Total</span>
            <span>{formatarMoeda(o.total)}</span>
          </p>
        </div>

        <section className="flex flex-col gap-1">
          {o.condicoes && (
            <p>
              <strong>Condições de pagamento:</strong> {o.condicoes}
            </p>
          )}
          {o.prazo && (
            <p>
              <strong>Prazo:</strong> {o.prazo}
            </p>
          )}
          {o.observacao && <p className="whitespace-pre-wrap">{o.observacao}</p>}
        </section>

        <div className="mt-12 grid grid-cols-2 gap-8 text-center">
          <p className="border-t border-foreground pt-1">{o.empresa.nome}</p>
          <p className="border-t border-foreground pt-1">De acordo: {o.clienteNome}</p>
        </div>
      </div>
    </div>,
    document.body,
  );
}
