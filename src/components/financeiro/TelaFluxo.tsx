"use client";

import { useRelatorio } from "@/components/relatorios/useRelatorio";
import { useEffect, useState } from "react";
import { Relatorio } from "@/components/erp/Relatorio";
import { TelaModulo } from "@/components/erp/TelaModulo";
import { AbasFinanceiro, ICONE_FINANCEIRO } from "@/components/financeiro/AbasFinanceiro";
import { nomeDoMes } from "@/components/financeiro/TelaPainelFinanceiro";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { formatarData, formatarMoeda, hojeISO } from "@/lib/formatadores";
import { mensagemDeErro } from "@/lib/mensagemErroAcao";
import { obterFluxoDeCaixa } from "@/services/data/server/financeiroActions";
import type { FluxoDeCaixa } from "@/types/financeiro";

type Periodo = FluxoDeCaixa["periodos"][number] & { id: string };

const reais = (c: number) => formatarMoeda(c / 100);
const daqui = (dias: number) => new Date(Date.parse(`${hojeISO()}T12:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10);
const quando = (chave: string) => (chave.length === 7 ? nomeDoMes(chave) : formatarData(chave));
const COLUNAS = [
  { titulo: "Entrou", chave: "entrou" },
  { titulo: "Saiu", chave: "saiu" },
  { titulo: "A receber", chave: "aReceber" },
  { titulo: "A pagar", chave: "aPagar" },
] as const;

export function TelaFluxo() {
  const [de, setDe] = useState(hojeISO().slice(0, 8) + "01");
  const [ate, setAte] = useState(() => daqui(60));
  const [por, setPor] = useState<"dia" | "mes">("dia");
  const [fluxo, setFluxo] = useState<FluxoDeCaixa | null>(null);
  const [relatorio, setRelatorio] = useRelatorio();
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    if (!de || !ate) return;
    let vivo = true;
    void obterFluxoDeCaixa(de, ate, por)
      .then((r) => {
        if (!vivo) return;
        setFluxo(r.ok ? r.dados : null);
        setErro(r.ok ? null : r.mensagem);
      })
      .catch((e) => setErro(mensagemDeErro(e)));
    return () => {
      vivo = false;
    };
  }, [de, ate, por]);

  return (
    <TelaModulo
      titulo="Financeiro"
      icone={ICONE_FINANCEIRO}
      acoes={
        <Button tamanho="sm" variante="outline" onClick={() => setRelatorio(true)} disabled={!fluxo?.periodos.length}>
          Relatório
        </Button>
      }
    >
      <AbasFinanceiro atual="/financeiro/fluxo" />
      <Card className="grid grid-cols-2 gap-2 md:grid-cols-3">
        <Input label="De" type="date" value={de} onChange={(e) => setDe(e.target.value)} />
        <Input label="Até" type="date" value={ate} onChange={(e) => setAte(e.target.value)} />
        <div className="col-span-2 md:col-span-1">
          <Select label="Agrupar" value={por} onChange={(e) => setPor(e.target.value as "dia" | "mes")}>
            <option value="dia">Por dia</option>
            <option value="mes">Por mês</option>
          </Select>
        </div>
      </Card>
      {erro && <p role="alert" className="text-sm text-danger">{erro}</p>}
      {!fluxo && !erro && <Card className="h-32 animate-pulse bg-surface-2">{null}</Card>}
      {fluxo && (
        <>
          <p className="text-sm text-muted">
            Saldo hoje {reais(fluxo.saldoHoje)}
            {!fluxo.temConta && " (sem conta bancária cadastrada)"}. Vencido e fora da projeção: {reais(fluxo.vencidos.aReceber)} a receber e {reais(fluxo.vencidos.aPagar)} a pagar.
          </p>
          {fluxo.periodos.length === 0 ? (
            <Card className="text-sm text-muted">Nada no período.</Card>
          ) : (
            <Card className="overflow-x-auto">
              <table className="w-full text-sm tabular-nums">
                <thead>
                  <tr className="text-xs text-muted">
                    <th className="py-1 text-left font-medium">Quando</th>
                    {COLUNAS.map((c) => (
                      <th key={c.chave} className="py-1 pl-3 text-right font-medium">
                        {c.titulo}
                      </th>
                    ))}
                    <th className="py-1 pl-3 text-right font-medium">Saldo previsto</th>
                  </tr>
                </thead>
                <tbody>
                  {fluxo.periodos.map((p) => (
                    <tr key={p.chave} className="border-t border-border">
                      <td className="whitespace-nowrap py-1.5">{quando(p.chave)}</td>
                      {COLUNAS.map((c) => (
                        <td key={c.chave} className="whitespace-nowrap py-1.5 pl-3 text-right">
                          {p[c.chave] ? reais(p[c.chave]) : "–"}
                        </td>
                      ))}
                      <td className={`whitespace-nowrap py-1.5 pl-3 text-right font-semibold ${p.saldo !== null && p.saldo < 0 ? "text-danger" : ""}`}>{p.saldo === null ? "–" : reais(p.saldo)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}
        </>
      )}
      {relatorio && fluxo && (
        <Relatorio
          titulo="Fluxo de caixa"
          subtitulo={`${formatarData(de)} a ${formatarData(ate)} · saldo hoje ${reais(fluxo.saldoHoje)}`}
          colunas={[
            { titulo: "Quando", celula: (p: Periodo) => quando(p.chave) },
            ...COLUNAS.map((c) => ({ titulo: c.titulo, celula: (p: Periodo) => reais(p[c.chave]), alinhar: "direita" as const })),
            { titulo: "Saldo previsto", celula: (p: Periodo) => (p.saldo === null ? "–" : reais(p.saldo)), alinhar: "direita" as const },
          ]}
          linhas={fluxo.periodos.map((p) => ({ ...p, id: p.chave }))}
          onFechar={() => setRelatorio(false)}
        />
      )}
    </TelaModulo>
  );
}
