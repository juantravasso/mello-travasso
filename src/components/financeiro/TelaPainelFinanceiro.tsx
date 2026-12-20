"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { TelaModulo } from "@/components/erp/TelaModulo";
import { AbasFinanceiro, ICONE_FINANCEIRO } from "@/components/financeiro/AbasFinanceiro";
import { Card } from "@/components/ui/Card";
import { formatarData, formatarMoeda } from "@/lib/formatadores";
import { mensagemDeErro } from "@/lib/mensagemErroAcao";
import { obterPainelFinanceiro } from "@/services/data/server/financeiroActions";
import type { PainelFinanceiro } from "@/types/financeiro";

export const nomeDoMes = (mes: string) => new Date(`${mes}-15T12:00:00`).toLocaleDateString("pt-BR", { month: "short", year: "2-digit" });

function Indicador({ rotulo, valor, detalhe, alerta }: { rotulo: string; valor: string; detalhe?: string; alerta?: boolean }) {
  return (
    <Card className="flex flex-col gap-0.5">
      <p className="text-xs text-muted">{rotulo}</p>
      <p className={`text-lg font-bold tabular-nums ${alerta ? "text-danger" : ""}`}>{valor}</p>
      {detalhe && <p className="text-xs text-muted">{detalhe}</p>}
    </Card>
  );
}

export function TelaPainelFinanceiro() {
  const [painel, setPainel] = useState<PainelFinanceiro | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    void obterPainelFinanceiro()
      .then((r) => (r.ok ? setPainel(r.dados) : setErro(r.mensagem)))
      .catch((e) => setErro(mensagemDeErro(e)));
  }, []);

  const mes = painel?.meses.at(-1);
  const maior = Math.max(1, ...(painel?.meses.map((m) => Math.max(Math.abs(m.receita), Math.abs(m.lucro))) ?? []));

  return (
    <TelaModulo titulo="Financeiro" icone={ICONE_FINANCEIRO}>
      <AbasFinanceiro atual="/financeiro" />
      {erro && <p role="alert" className="text-sm text-danger">{erro}</p>}
      {!painel && !erro && <Card className="h-32 animate-pulse bg-surface-2">{null}</Card>}
      {painel && (
        <>
          {!painel.temConta && (
            <p className="text-sm text-warning">
              Nenhuma conta bancária cadastrada: o saldo aparece zerado.{" "}
              <Link href="/bancos" className="underline">
                Cadastrar em Bancos
              </Link>
            </p>
          )}
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            <Indicador rotulo="Saldo nas contas" valor={formatarMoeda(painel.saldo)} detalhe={`em 30 dias: ${formatarMoeda(painel.saldoEm30Dias).replaceAll(" ", "\u00a0").replace("-", "\u2011")}`} alerta={painel.saldo < 0} />
            <Indicador rotulo="Menor saldo em 30 dias" valor={formatarMoeda(painel.menorSaldo.valor)} detalhe={`em ${formatarData(painel.menorSaldo.data)}`} alerta={painel.menorSaldo.valor < 0} />
            <Indicador rotulo="A receber" valor={formatarMoeda(painel.aReceber)} detalhe={`${formatarMoeda(painel.aReceberVencido)} vencido`} />
            <Indicador rotulo="A pagar" valor={formatarMoeda(painel.aPagar)} detalhe={`${formatarMoeda(painel.aPagarVencido)} vencido`} />
          </div>
          {mes && (
            <Card className="flex flex-col gap-2">
              <h2 className="font-semibold">
                Lucro de {nomeDoMes(mes.mes)}: <span className={mes.lucro < 0 ? "text-danger" : "text-success"}>{formatarMoeda(mes.lucro)}</span>
              </h2>
              <table className="w-full text-sm tabular-nums">
                <thead>
                  <tr className="text-left text-xs text-muted">
                    <th className="py-1 font-medium">Mês</th>
                    <th className="py-1 text-right font-medium">Receita líquida</th>
                    <th className="py-1 text-right font-medium">Lucro</th>
                    <th className="hidden w-2/5 py-1 pl-4 md:table-cell" aria-hidden />
                  </tr>
                </thead>
                <tbody>
                  {painel.meses.map((m) => (
                    <tr key={m.mes} className="border-t border-border">
                      <td className="py-1">{nomeDoMes(m.mes)}</td>
                      <td className="py-1 text-right">{formatarMoeda(m.receita)}</td>
                      <td className={`py-1 text-right ${m.lucro < 0 ? "text-danger" : ""}`}>{formatarMoeda(m.lucro)}</td>
                      <td className="hidden py-1 pl-4 md:table-cell" aria-hidden>
                        <div className="h-2 rounded bg-primary/40" style={{ width: `${(Math.abs(m.receita) / maior) * 100}%` }} />
                        <div className={`mt-0.5 h-2 rounded ${m.lucro < 0 ? "bg-danger" : "bg-success"}`} style={{ width: `${(Math.abs(m.lucro) / maior) * 100}%` }} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="text-xs text-muted">Por competência: cada conta no mês em que foi lançada.</p>
            </Card>
          )}
          {painel.maioresDespesas.length > 0 && (
            <Card className="flex flex-col gap-1 text-sm">
              <h2 className="font-semibold">Onde mais gastou no mês</h2>
              {painel.maioresDespesas.map((d) => (
                <p key={d.nome} className="flex justify-between gap-2 tabular-nums">
                  <span>{d.nome}</span>
                  <span>{formatarMoeda(d.valor)}</span>
                </p>
              ))}
            </Card>
          )}
        </>
      )}
    </TelaModulo>
  );
}
