import type { ReactNode } from "react";

/**
 * Moldura das telas de gestão no padrão do ERP: faixa com ícone, título e ações; conteúdo em largura total.
 * `data-tela-larga` faz a área central do app abrir mais (ver ShellWrapper).
 */
export function TelaModulo({ titulo, icone, acoes, children }: { titulo: string; icone: ReactNode; acoes?: ReactNode; children: ReactNode }) {
  return (
    <div data-tela-larga className="flex animar-entrada flex-col gap-3">
      <header className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card px-3 py-2 shadow-sm">
        <span aria-hidden className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground [&>svg]:size-4">
          {icone}
        </span>
        <h1 className="text-lg font-bold">{titulo}</h1>
        {acoes && <div className="ml-auto flex flex-wrap items-center gap-2">{acoes}</div>}
      </header>
      {children}
    </div>
  );
}
