"use client";

import { useRelatorio } from "@/components/relatorios/useRelatorio";
import { Fragment, useEffect, useState } from "react";
import { Relatorio } from "@/components/erp/Relatorio";
import { TelaModulo } from "@/components/erp/TelaModulo";
import { AbasFinanceiro, ICONE_FINANCEIRO } from "@/components/financeiro/AbasFinanceiro";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { nomeDaLinhaDre } from "@/lib/erp/dre";
import type { Regime } from "@/lib/erp/financeiro";
import { formatarData, formatarMoeda, hojeISO } from "@/lib/formatadores";
import { mensagemDeErro } from "@/lib/mensagemErroAcao";
import { obterDre } from "@/services/data/server/financeiroActions";
import type { ResultadoDoPeriodo } from "@/types/financeiro";

const reais = (c: number) => formatarMoeda(c / 100);

export function TelaDre() {
  const [de, setDe] = useState(hojeISO().slice(0, 8) + "01");
  const [ate, setAte] = useState(hojeISO());
  const [regime, setRegime] = useState<Regime>("competencia");
  const [resultado, setResultado] = useState<ResultadoDoPeriodo | null>(null);
  const [aberta, setAberta] = useState<string | null>(null);
  const [relatorio, setRelatorio] = useRelatorio();
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    if (!de || !ate) return;
    let vivo = true;
    void obterDre(de, ate, regime)
      .then((r) => {
        if (!vivo) return;
        setResultado(r.ok ? r.dados : null);
        setErro(r.ok ? null : r.mensagem);
      })
      .catch((e) => setErro(mensagemDeErro(e)));
    return () => {
      vivo = false;
    };
  }, [de, ate, regime]);

  const dre = resultado?.dre;
  const anterior = new Map(resultado?.anterior.linhas.map((l) => [l.chave, l.centavos]));
  const percentual = (c: number) => (dre && dre.receitaLiquida > 0 ? `${((c / dre.receitaLiquida) * 100).toFixed(1).replace(".", ",")}%` : "");
  // Depois do lucro vem o que só mexe no caixa: percentual da receita não faz sentido ali.
  const fim = dre?.linhas.findIndex((l) => l.chave === "lucro") ?? -1;
  const fora = new Set(dre?.linhas.slice(fim + 1).map((l) => l.chave));
  const lancamentosDe = (chave: string) =>
    resultado?.lancamentos.filter((l) => (chave === "sem_classificacao" ? !l.linha || nomeDaLinhaDre(l.linha) === "Sem classificação" : l.linha === chave)) ?? [];
  const subtitulo = `${formatarData(de)} a ${formatarData(ate)} · ${regime === "caixa" ? "caixa (pago e recebido)" : "competência (lançado)"}`;

  return (
    <TelaModulo
      titulo="Financeiro"
      icone={ICONE_FINANCEIRO}
      acoes={
        <Button tamanho="sm" variante="outline" onClick={() => setRelatorio(true)} disabled={!dre}>
          Relatório
        </Button>
      }
    >
      <AbasFinanceiro atual="/financeiro/dre" />
      <Card className="grid grid-cols-2 gap-2 md:grid-cols-3">
        <Input label="De" type="date" value={de} onChange={(e) => setDe(e.target.value)} />
        <Input label="Até" type="date" value={ate} onChange={(e) => setAte(e.target.value)} />
        <div className="col-span-2 md:col-span-1">
          <Select label="Contar quando" value={regime} onChange={(e) => setRegime(e.target.value as Regime)}>
            <option value="competencia">Foi lançado (competência)</option>
            <option value="caixa">Foi pago ou recebido (caixa)</option>
          </Select>
        </div>
      </Card>
      {erro && <p role="alert" className="text-sm text-danger">{erro}</p>}
      {!dre && !erro && <Card className="h-32 animate-pulse bg-surface-2">{null}</Card>}
      {dre && resultado && (
        <>
          {dre.semClassificacao !== 0 && <p className="text-sm text-warning">Há lançamentos sem classificação. Ajuste a categoria deles ou a linha em Plano de contas.</p>}
          <Card className="overflow-x-auto">
            <table className="w-full text-sm tabular-nums">
              <thead>
                <tr className="text-left text-xs text-muted">
                  <th className="py-1 font-medium">Linha</th>
                  <th className="py-1 text-right font-medium">Período</th>
                  <th className="hidden py-1 text-right font-medium sm:table-cell">% da receita</th>
                  <th className="py-1 text-right font-medium">Anterior</th>
                </tr>
              </thead>
              <tbody>
                {dre.linhas.map((l, i) => (
                  <Fragment key={l.chave}>
                    {dre.linhas[i - 1]?.chave === "lucro" && (
                      <tr>
                        <td colSpan={4} className="pt-3 text-xs text-muted">
                          Fora do resultado (mexe no caixa, não no lucro)
                        </td>
                      </tr>
                    )}
                    <tr className={`border-t border-border ${l.total ? "font-bold" : ""}`}>
                      <td className="py-1.5">
                        {l.total ? (
                          l.nome
                        ) : (
                          <button type="button" className="text-left underline-offset-2 hover:underline" aria-expanded={aberta === l.chave} onClick={() => setAberta(aberta === l.chave ? null : l.chave)}>
                            {l.nome}
                          </button>
                        )}
                      </td>
                      <td className={`py-1.5 text-right ${l.centavos < 0 ? "text-danger" : ""}`}>{reais(l.centavos)}</td>
                      <td className="hidden py-1.5 text-right text-muted sm:table-cell">{fora.has(l.chave) ? "" : percentual(l.centavos)}</td>
                      <td className="py-1.5 text-right text-muted">{reais(anterior.get(l.chave) ?? 0)}</td>
                    </tr>
                    {aberta === l.chave &&
                      lancamentosDe(l.chave).map((x, k) => (
                        <tr key={k} className="text-xs text-muted">
                          <td className="py-0.5 pl-4">
                            {formatarData(x.data)} · {x.descricao}
                          </td>
                          <td className="py-0.5 text-right">{reais(x.centavos)}</td>
                          <td className="hidden sm:table-cell" />
                          <td />
                        </tr>
                      ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </Card>
          <p className="text-xs text-muted">
            Anterior: {formatarData(resultado.periodoAnterior.de)} a {formatarData(resultado.periodoAnterior.ate)}. Material comprado só vira custo quando vai para um projeto.
          </p>
        </>
      )}
      {relatorio && dre && (
        <Relatorio
          titulo="Demonstração do resultado (DRE)"
          subtitulo={subtitulo}
          colunas={[
            { titulo: "Linha", celula: (l: (typeof dre.linhas)[number] & { id: string }) => (l.total ? <strong>{l.nome}</strong> : fora.has(l.chave) ? `${l.nome} (fora do resultado)` : l.nome) },
            { titulo: "Período", celula: (l) => reais(l.centavos), alinhar: "direita" },
            { titulo: "% da receita", celula: (l) => (fora.has(l.chave) ? "" : percentual(l.centavos)), alinhar: "direita" },
            { titulo: "Anterior", celula: (l) => reais(anterior.get(l.chave) ?? 0), alinhar: "direita" },
          ]}
          linhas={dre.linhas.map((l) => ({ ...l, id: l.chave }))}
          onFechar={() => setRelatorio(false)}
        />
      )}
    </TelaModulo>
  );
}
