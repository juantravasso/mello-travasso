"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Relatorio } from "@/components/erp/Relatorio";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { formatarData, formatarMoeda } from "@/lib/formatadores";
import { mensagemDeErro } from "@/lib/mensagemErroAcao";
import { desempenhoDoUsuario } from "@/services/data/server/relatoriosActions";
import type { DesempenhoUsuario as Desempenho } from "@/types/relatorio";
import { periodoPadrao } from "./RelatorioDoCatalogo";

const SITUACAO: Record<string, string> = { rascunho: "Rascunho", enviado: "Enviado", aprovado: "Aprovado", recusado: "Recusado", cancelado: "Cancelado" };
type Linha = Desempenho["orcamentos"][number];

/** Quanto a pessoa aprovou em orçamentos no período (do dia 1º até hoje, por padrão), para comissão e meta. */
export function DesempenhoUsuario({ usuarioId, nome, onFechar, aoGerenciar }: { usuarioId: string; nome: string; onFechar: () => void; aoGerenciar: () => void }) {
  const [periodo, setPeriodo] = useState(() => periodoPadrao());
  const [resposta, setResposta] = useState<{ para: string; dados?: Desempenho; erro?: string } | null>(null);
  const [imprimindo, setImprimindo] = useState(false);
  const pedido = `${periodo.de}|${periodo.ate}`;

  useEffect(() => {
    let vale = true;
    const para = `${periodo.de}|${periodo.ate}`;
    void desempenhoDoUsuario(usuarioId, periodo.de, periodo.ate)
      .catch((e: unknown) => ({ ok: false as const, mensagem: mensagemDeErro(e) }))
      .then((r) => vale && setResposta(r.ok ? { para, dados: r.dados } : { para, erro: r.mensagem }));
    return () => {
      vale = false;
    };
  }, [usuarioId, periodo]);

  const atual = resposta?.para === pedido ? resposta : null;
  const d = atual?.dados;

  if (imprimindo && d) {
    return (
      <Relatorio<Linha>
        titulo={`Desempenho · ${nome}`}
        subtitulo={`${formatarData(periodo.de)} a ${formatarData(periodo.ate)}`}
        colunas={[
          { titulo: "Nº", celula: (o) => o.numero },
          { titulo: "Data", celula: (o) => formatarData(o.data) },
          { titulo: "Cliente", celula: (o) => o.cliente },
          { titulo: "Título", celula: (o) => o.titulo },
          { titulo: "Situação", celula: (o) => SITUACAO[o.status] ?? o.status },
          { titulo: "Valor", celula: (o) => formatarMoeda(o.total), alinhar: "direita" },
        ]}
        linhas={d.orcamentos}
        resumo={<p className="text-sm font-medium">Aprovado: {formatarMoeda(d.valorAprovado)} em {d.aprovados} orçamento(s)</p>}
        onFechar={() => setImprimindo(false)}
      />
    );
  }

  return (
    <Modal titulo={`Desempenho · ${nome}`} tamanho="lg" onFechar={onFechar}>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end gap-2">
          <Input label="De" type="date" value={periodo.de} onChange={(e) => e.target.value && setPeriodo({ ...periodo, de: e.target.value })} />
          <Input label="Até" type="date" value={periodo.ate} onChange={(e) => e.target.value && setPeriodo({ ...periodo, ate: e.target.value })} />
        </div>
        <Button variante="ghost" tamanho="sm" className="self-start" onClick={aoGerenciar}>
          Gerenciar acesso desta pessoa
        </Button>
        {atual?.erro && <p role="alert" className="text-sm text-danger">{atual.erro}</p>}
        {!atual && <p className="text-sm text-muted">Carregando…</p>}
        {d && (
          <>
            <div>
              <p className="text-sm text-muted">Aprovado no período</p>
              <p className="text-2xl font-bold tabular-nums">{formatarMoeda(d.valorAprovado)}</p>
              <p className="text-sm text-muted">
                {d.aprovados} aprovado(s) · {d.emAberto} em aberto ({formatarMoeda(d.valorEmAberto)}) · {d.recusados} recusado(s) · {d.cancelados} cancelado(s)
              </p>
            </div>
            {d.orcamentos.length === 0 ? (
              <p className="text-sm text-muted">Nenhum orçamento no período.</p>
            ) : (
              <ul className="max-h-72 divide-y divide-border overflow-auto text-sm">
                {d.orcamentos.map((o) => (
                  <li key={o.id}>
                    <Link href={`/orcamentos/${o.id}`} className="flex items-center gap-3 py-2">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">
                          Nº {o.numero} · {o.cliente}
                        </span>
                        <span className="block truncate text-xs text-muted">
                          {SITUACAO[o.status] ?? o.status} · {o.titulo}
                        </span>
                      </span>
                      <span className="tabular-nums">{formatarMoeda(o.total)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            <Button variante="outline" tamanho="sm" onClick={() => setImprimindo(true)} disabled={d.orcamentos.length === 0}>
              Relatório para imprimir
            </Button>
          </>
        )}
      </div>
    </Modal>
  );
}
