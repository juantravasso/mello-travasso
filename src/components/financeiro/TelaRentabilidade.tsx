"use client";

import { useRelatorio } from "@/components/relatorios/useRelatorio";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Relatorio } from "@/components/erp/Relatorio";
import { TabelaCadastro, type Coluna } from "@/components/erp/TabelaCadastro";
import { TelaModulo } from "@/components/erp/TelaModulo";
import { AbasFinanceiro, ICONE_FINANCEIRO } from "@/components/financeiro/AbasFinanceiro";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Select } from "@/components/ui/Select";
import { formatarMoeda } from "@/lib/formatadores";
import { mensagemDeErro } from "@/lib/mensagemErroAcao";
import { obterRentabilidade } from "@/services/data/server/financeiroActions";
import type { ProjetoRentavel } from "@/types/financeiro";

const percentual = (p: ProjetoRentavel) => (p.percentual === null ? "–" : `${p.percentual.toLocaleString("pt-BR")}%`);

const COLUNAS: Coluna<ProjetoRentavel>[] = [
  { titulo: "Projeto", celula: (p) => p.nome, valor: (p) => p.nome },
  { titulo: "Cliente", celula: (p) => p.cliente, valor: (p) => p.cliente },
  { titulo: "Receita", celula: (p) => formatarMoeda(p.receita), valor: (p) => p.receita, alinhar: "direita" },
  { titulo: "Custo", celula: (p) => formatarMoeda(p.custo), valor: (p) => p.custo, alinhar: "direita" },
  { titulo: "Margem", celula: (p) => <span className={p.margem < 0 ? "text-danger" : ""}>{formatarMoeda(p.margem)}</span>, valor: (p) => p.margem, alinhar: "direita" },
  { titulo: "Margem %", celula: percentual, valor: (p) => p.percentual ?? 0, alinhar: "direita" },
];

export function TelaRentabilidade() {
  const router = useRouter();
  const [projetos, setProjetos] = useState<ProjetoRentavel[] | null>(null);
  const [filtro, setFiltro] = useState<"" | "andamento" | "concluido">("");
  const [relatorio, setRelatorio] = useRelatorio();
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    void obterRentabilidade()
      .then((r) => (r.ok ? setProjetos(r.dados) : setErro(r.mensagem)))
      .catch((e) => setErro(mensagemDeErro(e)));
  }, []);

  const lista = (projetos ?? []).filter((p) => !filtro || p.concluido === (filtro === "concluido"));
  const total = lista.reduce((s, p) => s + p.margem, 0);
  const resumo = `${lista.length} ${lista.length === 1 ? "projeto" : "projetos"} · margem prevista somada ${formatarMoeda(total)}`;

  return (
    <TelaModulo
      titulo="Financeiro"
      icone={ICONE_FINANCEIRO}
      acoes={
        <Button tamanho="sm" variante="outline" onClick={() => setRelatorio(true)} disabled={lista.length === 0}>
          Relatório
        </Button>
      }
    >
      <AbasFinanceiro atual="/financeiro/rentabilidade" />
      <Card className="max-w-sm">
        <Select label="Projetos" value={filtro} onChange={(e) => setFiltro(e.target.value as typeof filtro)}>
          <option value="">Todos</option>
          <option value="andamento">Não concluídos</option>
          <option value="concluido">Concluídos</option>
        </Select>
      </Card>
      {erro && <p role="alert" className="text-sm text-danger">{erro}</p>}
      {!projetos && !erro && <Card className="h-32 animate-pulse bg-surface-2">{null}</Card>}
      {projetos && <p className="text-sm text-muted">{resumo}. Conta o que já foi lançado: recebido e a receber, menos pago, a pagar e material.</p>}
      {projetos && lista.length === 0 && <Card className="text-sm text-muted">Nenhum projeto com lançamentos.</Card>}
      {lista.length > 0 && (
        <TabelaCadastro
          linhas={lista}
          colunas={COLUNAS}
          principal={0}
          aoAbrir={(p) => router.push(`/obras/${p.id}`)}
          cartao={(p) => (
            <div className="flex justify-between gap-2 text-sm">
              <span className="font-medium">{p.nome}</span>
              <span className={`whitespace-nowrap tabular-nums ${p.margem < 0 ? "text-danger" : ""}`}>
                {formatarMoeda(p.margem)} · {percentual(p)}
              </span>
            </div>
          )}
        />
      )}
      {relatorio && <Relatorio titulo="Rentabilidade dos projetos" subtitulo={resumo} colunas={COLUNAS} linhas={lista} onFechar={() => setRelatorio(false)} />}
    </TelaModulo>
  );
}
