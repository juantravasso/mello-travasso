"use client";

import Link from "next/link";
import { useState } from "react";
import { emAba } from "@/components/layout/AbasContext";
import { useAcesso } from "@/components/layout/AcessoContext";
import { PageHeader } from "@/components/layout/PageHeader";
import { RelatorioDoCatalogo } from "@/components/relatorios/RelatorioDoCatalogo";
import { Card } from "@/components/ui/Card";
import { definicaoDoModulo } from "@/lib/auth/modulos";
import { RELATORIOS, type DefinicaoRelatorio } from "@/lib/erp/relatorios";

const LINHA = "flex w-full flex-col gap-0.5 rounded-lg px-2 py-3 text-left hover:bg-surface-2";

/** Todos os relatórios que a pessoa pode ver, por área. */
function RelatoriosPage() {
  const { podeAbrir } = useAcesso();
  const [aberto, setAberto] = useState<string | null>(null);
  const meus = (RELATORIOS as readonly DefinicaoRelatorio[]).filter((r) => podeAbrir(definicaoDoModulo(r.modulo).rota));
  const secoes = [...new Set(meus.map((r) => r.secao))];

  const texto = (r: DefinicaoRelatorio) => (
    <>
      <span className="font-medium">{r.titulo}</span>
      <span className="text-sm text-muted">{r.descricao}</span>
    </>
  );

  return (
    <div className="mx-auto max-w-3xl animar-entrada">
      <PageHeader titulo="Relatórios" />
      <div className="flex flex-col gap-4">
        {secoes.length === 0 && <Card className="text-sm text-muted">Nenhum relatório liberado para o seu acesso.</Card>}
        {secoes.map((secao) => (
          <section key={secao} aria-label={secao}>
            <h2 className="mb-1 text-sm font-semibold text-muted">{secao}</h2>
            <Card className="p-2">
              <ul className="divide-y divide-border">
                {meus
                  .filter((r) => r.secao === secao)
                  .map((r) => (
                    <li key={r.chave}>
                      {r.href ? (
                        <Link href={`${r.href}?relatorio=1`} className={LINHA}>
                          {texto(r)}
                        </Link>
                      ) : (
                        <button type="button" className={LINHA} onClick={() => setAberto(r.chave)}>
                          {texto(r)}
                        </button>
                      )}
                    </li>
                  ))}
              </ul>
            </Card>
          </section>
        ))}
      </div>
      {aberto && <RelatorioDoCatalogo chave={aberto} onFechar={() => setAberto(null)} />}
    </div>
  );
}

export default emAba(RelatoriosPage);
