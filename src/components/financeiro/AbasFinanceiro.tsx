import Link from "next/link";

const ABAS = [
  { href: "/financeiro", rotulo: "Painel" },
  { href: "/financeiro/fluxo", rotulo: "Fluxo de caixa" },
  { href: "/financeiro/dre", rotulo: "DRE" },
  { href: "/financeiro/rentabilidade", rotulo: "Rentabilidade" },
];

export function AbasFinanceiro({ atual }: { atual: string }) {
  return (
    <nav aria-label="Financeiro" className="flex gap-1 overflow-x-auto border-b border-border">
      {ABAS.map((a) => (
        <Link
          key={a.href}
          href={a.href}
          aria-current={a.href === atual ? "page" : undefined}
          className={`min-h-10 whitespace-nowrap border-b-2 px-2 py-2 text-sm sm:px-3 ${a.href === atual ? "border-primary font-semibold text-primary" : "border-transparent text-muted"}`}
        >
          {a.rotulo}
        </Link>
      ))}
    </nav>
  );
}

export const ICONE_FINANCEIRO = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
  </svg>
);
