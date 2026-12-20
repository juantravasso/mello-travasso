"use client";

import { useEffect, useState } from "react";
import { Relatorio } from "@/components/erp/Relatorio";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { relatorioPorChave } from "@/lib/erp/relatorios";
import { formatarData } from "@/lib/formatadores";
import { mensagemDeErro } from "@/lib/mensagemErroAcao";
import { gerarRelatorio } from "@/services/data/server/relatoriosActions";
import type { RelatorioGerado } from "@/types/relatorio";

export function periodoPadrao(tipo: "ate_hoje" | "mes_inteiro" = "ate_hoje") {
  const hoje = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  const [ano, mes] = hoje.split("-").map(Number);
  const fimDoMes = `${hoje.slice(0, 8)}${String(new Date(Date.UTC(ano!, mes!, 0)).getUTCDate()).padStart(2, "0")}`;
  return { de: `${hoje.slice(0, 8)}01`, ate: tipo === "mes_inteiro" ? fimDoMes : hoje };
}

/** Um relatório do catálogo, gerado no servidor. */
export function RelatorioDoCatalogo({ chave, onFechar }: { chave: string; onFechar: () => void }) {
  const def = relatorioPorChave(chave)!;
  const [periodo, setPeriodo] = useState(() => periodoPadrao(def.periodo));
  const [resposta, setResposta] = useState<{ para: string; dados?: RelatorioGerado; erro?: string } | null>(null);
  const pedido = `${periodo.de}|${periodo.ate}`;

  useEffect(() => {
    let vale = true;
    void gerarRelatorio(chave, periodo.de, periodo.ate)
      .catch((e: unknown) => ({ ok: false as const, mensagem: mensagemDeErro(e) }))
      .then((r) => vale && setResposta(r.ok ? { para: `${periodo.de}|${periodo.ate}`, dados: r.dados } : { para: `${periodo.de}|${periodo.ate}`, erro: r.mensagem }));
    return () => {
      vale = false;
    };
  }, [chave, periodo]);

  const atual = resposta?.para === pedido ? resposta : null;
  const dados = atual?.dados;
  return (
    <Relatorio
      titulo={def.titulo}
      subtitulo={def.periodo ? `${formatarData(periodo.de)} a ${formatarData(periodo.ate)}` : `Posição em ${formatarData(periodoPadrao().ate)}`}
      colunas={(dados?.colunas ?? []).map((c, i) => ({ titulo: c.titulo, alinhar: c.direita ? ("direita" as const) : undefined, celula: (l: { celulas: string[] }) => l.celulas[i] }))}
      linhas={dados?.linhas ?? []}
      carregando={!atual}
      filtros={
        def.periodo && (
          <div className="flex flex-wrap items-end gap-2">
            <Input label="De" type="date" value={periodo.de} onChange={(e) => e.target.value && setPeriodo({ ...periodo, de: e.target.value })} />
            <Input label="Até" type="date" value={periodo.ate} onChange={(e) => e.target.value && setPeriodo({ ...periodo, ate: e.target.value })} />
          </div>
        )
      }
      resumo={atual?.erro ? <p role="alert" className="text-sm text-danger">{atual.erro}</p> : dados && <p className="text-sm font-medium">{dados.resumo}</p>}
      onFechar={onFechar}
    />
  );
}

export function BotaoRelatorio({ chave, className }: { chave: string; className?: string }) {
  const [aberto, setAberto] = useState(false);
  return (
    <>
      <Button tamanho="sm" variante="ghost" className={className} onClick={() => setAberto(true)}>
        Relatório
      </Button>
      {aberto && <RelatorioDoCatalogo chave={chave} onFechar={() => setAberto(false)} />}
    </>
  );
}
