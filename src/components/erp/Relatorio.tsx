"use client";

import { useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/Button";

export interface ColunaRelatorio<T> {
  titulo: string;
  celula: (linha: T) => ReactNode;
  alinhar?: "direita";
  /** Começa desmarcada. */
  oculta?: boolean;
}

/**
 * Relatório para conferir e imprimir (ou salvar em PDF pelo navegador), com colunas que se desmarcam. É montado direto
 * no body: na impressão todo o resto some (ver globals.css).
 */
export function Relatorio<T extends { id: string }>({
  titulo,
  subtitulo,
  colunas,
  linhas,
  resumo,
  filtros,
  carregando,
  onFechar,
}: {
  titulo: string;
  subtitulo: string;
  colunas: ColunaRelatorio<T>[];
  linhas: T[];
  resumo?: ReactNode;
  /** Controles (período) que não vão para o papel. */
  filtros?: ReactNode;
  carregando?: boolean;
  onFechar: () => void;
}) {
  const [ocultas, setOcultas] = useState<ReadonlySet<string>>(() => new Set(colunas.filter((c) => c.oculta).map((c) => c.titulo)));
  const visiveis = colunas.filter((c) => !ocultas.has(c.titulo));
  const alternar = (t: string) =>
    setOcultas((atual) => {
      const novas = new Set(atual);
      if (!novas.delete(t)) novas.add(t);
      return novas;
    });

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={titulo} className="folha-relatorio fixed inset-0 z-[70] overflow-auto bg-background p-4 text-foreground">
      <div className="mx-auto flex max-w-4xl flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <Button onClick={() => window.print()} disabled={carregando || visiveis.length === 0}>
            Imprimir ou salvar PDF
          </Button>
          <Button variante="outline" onClick={onFechar}>
            Fechar
          </Button>
        </div>
        {filtros && <div className="print:hidden">{filtros}</div>}
        <fieldset className="flex flex-wrap gap-x-4 gap-y-1 text-sm print:hidden">
          <legend className="mb-1 font-medium">Colunas</legend>
          {colunas.map((c) => (
            <label key={c.titulo} className="flex min-h-8 items-center gap-1.5">
              <input type="checkbox" checked={!ocultas.has(c.titulo)} onChange={() => alternar(c.titulo)} />
              {c.titulo}
            </label>
          ))}
        </fieldset>
        <header>
          <h1 className="text-lg font-bold">{titulo}</h1>
          <p className="text-sm text-muted">{subtitulo}</p>
        </header>
        {resumo}
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-border">
                {visiveis.map((c) => (
                  <th key={c.titulo} scope="col" className={`px-1.5 py-1 font-semibold ${c.alinhar === "direita" ? "text-right" : "text-left"}`}>
                    {c.titulo}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {linhas.map((l) => (
                <tr key={l.id} className="border-b border-border">
                  {visiveis.map((c) => (
                    <td key={c.titulo} className={`px-1.5 py-1 align-top ${c.alinhar === "direita" ? "whitespace-nowrap text-right tabular-nums" : "text-left"}`}>
                      {c.celula(l)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {linhas.length === 0 && <p className="py-3 text-sm text-muted">{carregando ? "Gerando…" : "Nada no período."}</p>}
        </div>
      </div>
    </div>,
    document.body,
  );
}
