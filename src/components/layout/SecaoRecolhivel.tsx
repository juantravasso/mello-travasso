"use client";

import { useId, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";

interface SecaoRecolhivelProps {
  titulo: string;
  /** Uma linha dizendo o que tem dentro, para não precisar abrir só para descobrir. */
  resumo?: string;
  abertaAoIniciar?: boolean;
  children: ReactNode;
}

/**
 * Bloco que mostra só o título e abre ao clicar. O conteúdo só é montado quando está aberto: seções que consultam o
 * servidor (WhatsApp, equipe) não consultam enquanto ninguém olha.
 */
export function SecaoRecolhivel({ titulo, resumo, abertaAoIniciar = false, children }: SecaoRecolhivelProps) {
  const [aberta, setAberta] = useState(abertaAoIniciar);
  const idConteudo = useId();

  return (
    <section className="rounded-xl border border-border bg-card shadow-sm shadow-black/20">
      <button
        type="button"
        aria-expanded={aberta}
        aria-controls={idConteudo}
        onClick={() => setAberta((v) => !v)}
        className="flex min-h-14 w-full items-center justify-between gap-3 rounded-xl px-4 py-3 text-left outline-none focus-visible:outline-2 focus-visible:outline-primary"
      >
        <span className="min-w-0">
          <span className="block font-medium text-foreground">{titulo}</span>
          {resumo && <span className="block truncate text-sm text-muted">{resumo}</span>}
        </span>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className={cn("h-4 w-4 flex-shrink-0 text-muted transition-transform", aberta && "rotate-180")} aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {aberta && (
        <div id={idConteudo} className="flex flex-col gap-4 border-t border-border p-3">
          {children}
        </div>
      )}
    </section>
  );
}
