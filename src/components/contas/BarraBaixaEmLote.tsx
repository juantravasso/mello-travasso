"use client";

import { useState } from "react";
import type { TipoConta } from "@/types";
import { Button } from "@/components/ui/Button";
import { formatarMoeda } from "@/lib/formatadores";
import { ModalBaixaEmLote } from "./ModalBaixaEmLote";

interface BarraBaixaEmLoteProps {
  tipo: TipoConta;
  ids: string[];
  total: number;
  onLimpar: () => void;
  /** Depois de baixar: recarrega a lista e limpa a seleção. */
  onConcluir: () => void | Promise<void>;
}

/** Barra fixa que aparece quando há contas marcadas, com a soma e a baixa de todas elas de uma vez. */
export function BarraBaixaEmLote({ tipo, ids, total, onLimpar, onConcluir }: BarraBaixaEmLoteProps) {
  const [aberto, setAberto] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const pagar = tipo === "pagar";
  const quantidade = ids.length;

  return (
    <>
      {aviso && (
        <p role="status" className="mb-3 rounded-lg border border-success bg-success-bg px-3 py-2 text-sm text-success">
          {aviso}
        </p>
      )}

      {quantidade > 0 && (
        <div
          role="region"
          aria-label="Contas selecionadas"
          className="fixed inset-x-3 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30 mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/50 bg-card px-4 py-3 shadow-xl md:bottom-6"
        >
          <p className="text-sm text-foreground">
            <span className="font-semibold">{quantidade}</span> selecionada{quantidade === 1 ? "" : "s"} ·{" "}
            <span className="font-semibold tabular-nums">{formatarMoeda(total)}</span>
          </p>
          <div className="flex gap-2">
            <Button tamanho="sm" variante="ghost" onClick={onLimpar}>
              Limpar
            </Button>
            <Button tamanho="sm" onClick={() => setAberto(true)}>
              {pagar ? "Dar baixa nas selecionadas" : "Receber as selecionadas"}
            </Button>
          </div>
        </div>
      )}

      {aberto && (
        <ModalBaixaEmLote
          tipo={tipo}
          ids={ids}
          total={total}
          onFechar={() => setAberto(false)}
          onConcluir={async (mensagem) => {
            setAberto(false);
            setAviso(mensagem);
            await onConcluir();
            setTimeout(() => setAviso(null), 6000);
          }}
        />
      )}
    </>
  );
}
