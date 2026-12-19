"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { ContaFinanceira, Obra, TransferenciaDeposito } from "@/types";
import { contasRepositorio, depositoRepositorio, obrasRepositorio } from "@/services/data";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { StatusObraBadge } from "@/components/ui/StatusObraBadge";
import { ContaListItem } from "@/components/contas/ContaListItem";
import { formatarData, formatarMoeda, hojeISO } from "@/lib/formatadores";
import { useCatalogoCategorias } from "@/hooks/useCatalogo";
import { mensagemDeErro } from "@/lib/mensagemErroAcao";
import { useStatusPlano } from "@/components/layout/StatusPlanoContext";
import { calcularResumoFinanceiro, margemDoProjeto } from "@/lib/resumoFinanceiro";
import { contaTocaDestino, valorDoDestino } from "@/lib/estoque/rateio";

export function ObraDetalhe({ obraId }: { obraId: string }) {
  const [obra, setObra] = useState<Obra | null>(null);
  const contasDoPlano = useCatalogoCategorias("pagar");
  const [contas, setContas] = useState<ContaFinanceira[]>([]);
  const [transferencias, setTransferencias] = useState<TransferenciaDeposito[]>([]);
  const [totalMateriais, setTotalMateriais] = useState(0);
  const [carregando, setCarregando] = useState(true);
  const { somenteLeitura } = useStatusPlano();
  const [encerrar, setEncerrar] = useState(false);
  const [dataFim, setDataFim] = useState(hojeISO());
  const [salvandoStatus, setSalvandoStatus] = useState(false);
  const [erroStatus, setErroStatus] = useState<string | null>(null);

  async function mudarStatus(status: Obra["status"], fim?: string) {
    if (!obra) return;
    setSalvandoStatus(true);
    setErroStatus(null);
    try {
      setObra(await obrasRepositorio.atualizar(obra.id, { status, ...(fim ? { dataFim: fim } : {}) }));
      setEncerrar(false);
    } catch (e) {
      setErroStatus(mensagemDeErro(e));
    } finally {
      setSalvandoStatus(false);
    }
  }

  useEffect(() => {
    void (async () => {
      setCarregando(true);
      const [obraEncontrada, contasDaObra, materiais, custos] = await Promise.all([
        obrasRepositorio.obterPorId(obraId),
        contasRepositorio.listar({ obraId }),
        // Quem não tem acesso ao Estoque/Projetos recebe um erro aqui: o projeto abre igual, sem a seção de materiais.
        depositoRepositorio.listarTransferencias({ obraId }),
        depositoRepositorio.obterCustosTransferidos(),
      ]);
      setObra(obraEncontrada);
      // O filtro do servidor traz toda nota que cita o projeto; aqui só ficam as que têm parte dele.
      setContas(contasDaObra.filter((c) => contaTocaDestino(c, obraId)));
      setTransferencias(materiais.ok ? materiais.dados : []);
      // O total vem do servidor (a lista acima é só as mais recentes): ida menos devoluções.
      setTotalMateriais(custos.ok ? (custos.dados[obraId] ?? 0) : 0);
      setCarregando(false);
    })();
  }, [obraId]);

  if (carregando) return <p className="text-sm text-muted">Carregando…</p>;
  if (!obra) return <p className="text-sm text-danger">Projeto não encontrado.</p>;

  if (obra.ehDeposito) {
    return (
      <Card className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">{obra.nome}</h2>
        <p className="text-sm text-muted">
          O Depósito é o estoque central da empresa, não um projeto. Veja o que há nele, os valores das últimas compras e
          transfira material para os projetos.
        </p>
        <Link href="/estoque/deposito" className="text-sm font-medium text-primary underline">
          Abrir o Depósito
        </Link>
      </Card>
    );
  }

  const resumo = calcularResumoFinanceiro(obra, contas, totalMateriais);
  const contasPagar = contas.filter((c) => c.tipo === "pagar");
  const contasReceber = contas.filter((c) => c.tipo === "receber");
  const temMateriais = transferencias.length > 0;
  const margem = margemDoProjeto(resumo);
  const concluido = obra.status === "concluida";
  const pagarEmAberto = contasPagar.filter((c) => c.status === "em_aberto");
  const receberEmAberto = contasReceber.filter((c) => c.status === "em_aberto");

  // Gastos do projeto por categoria (a parte da conta que é deste projeto, quando a nota foi dividida). Canceladas não contam.
  const porCategoria = new Map<string, number>();
  for (const c of contasPagar) {
    if (c.status === "cancelada") continue;
    const chave = c.categoria ? contasDoPlano.rotuloDe(c.categoria) : "Sem categoria";
    porCategoria.set(chave, (porCategoria.get(chave) ?? 0) + valorDoDestino(c, obra.id));
  }
  const categorias = [...porCategoria.entries()].sort((a, b) => b[1] - a[1]);
  const maiorCategoria = categorias[0]?.[1] ?? 0;

  // Material tirado do Depósito, somado por produto (devolução abate).
  const porProduto = new Map<string, { quantidade: number; unidade: string; custo: number }>();
  for (const t of transferencias) {
    const sinal = t.sentido === "devolucao" ? -1 : 1;
    const atual = porProduto.get(t.produtoNome) ?? { quantidade: 0, unidade: t.unidade ?? "un", custo: 0 };
    atual.quantidade += sinal * t.quantidade;
    atual.custo += sinal * t.custo;
    porProduto.set(t.produtoNome, atual);
  }
  const materiais = [...porProduto.entries()].filter(([, m]) => Math.abs(m.custo) > 0.004 || Math.abs(m.quantidade) > 0).sort((a, b) => b[1].custo - a[1].custo);

  return (
    <div className="flex flex-col gap-4">
      <Card className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">{obra.nome}</h2>
          <StatusObraBadge status={obra.status} />
        </div>
        <p className="text-sm text-muted">{obra.cliente}</p>
        {obra.endereco && <p className="text-sm text-muted">{obra.endereco}</p>}
        <p className="text-sm text-muted">
          Início em {formatarData(obra.dataInicio)}
          {concluido && obra.dataFim ? ` · encerrado em ${formatarData(obra.dataFim)}` : ""}
        </p>
        {!somenteLeitura && (
          <div className="flex gap-2 pt-1">
            {concluido ? (
              <Button variante="outline" tamanho="sm" onClick={() => void mudarStatus("em_andamento")} disabled={salvandoStatus}>
                Reabrir projeto
              </Button>
            ) : (
              <Button tamanho="sm" onClick={() => setEncerrar(true)}>
                Encerrar projeto
              </Button>
            )}
          </div>
        )}
        {erroStatus && <p role="alert" className="text-sm text-danger">{erroStatus}</p>}
      </Card>

      <Card className="flex flex-col gap-3">
        <h3 className="font-medium">{concluido ? "Resultado final do projeto" : "Resultado até agora"}</h3>
        <div className="grid grid-cols-2 gap-3 text-sm md:grid-cols-4">
          <Resumo rotulo="Recebido" valor={resumo.totalRecebido} />
          <Resumo rotulo="Gasto (pago + material)" valor={margem.custoRealizado} />
          <Resumo rotulo="Resultado realizado" valor={margem.margemRealizada} destaqueNegativo={margem.margemRealizada < 0} />
          <Resumo rotulo="Resultado previsto" valor={margem.margemPrevista} destaqueNegativo={margem.margemPrevista < 0} />
        </div>
        <p className="text-xs text-muted">
          Previsto conta também o que falta pagar e receber
          {margem.margemPrevistaPercentual !== null ? ` (margem prevista de ${margem.margemPrevistaPercentual.toFixed(1).replace(".", ",")}%)` : ""}.
          É a conta dos lançamentos no Elo: impostos e custos não lançados não entram.
        </p>
      </Card>

      {categorias.length > 0 && (
        <Card className="flex flex-col gap-3">
          <h3 className="font-medium">Gastos por categoria</h3>
          <ul className="flex flex-col gap-2">
            {categorias.map(([nome, valor]) => (
              <li key={nome} className="flex flex-col gap-1 text-sm">
                <div className="flex justify-between gap-3">
                  <span>{nome}</span>
                  <span className="font-semibold tabular-nums">{formatarMoeda(valor)}</span>
                </div>
                <div className="h-1.5 rounded-full bg-surface-2">
                  <div className="h-1.5 rounded-full bg-primary" style={{ width: `${maiorCategoria > 0 ? Math.max(2, (valor / maiorCategoria) * 100) : 0}%` }} />
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {materiais.length > 0 && (
        <Card className="flex flex-col gap-2">
          <h3 className="font-medium">Materiais usados (do Depósito)</h3>
          <ul className="flex flex-col divide-y divide-border text-sm">
            {materiais.map(([nome, m]) => (
              <li key={nome} className="flex items-center justify-between gap-3 py-2">
                <span className="min-w-0 truncate">
                  {nome} <span className="text-muted tabular-nums">· {Math.round(m.quantidade * 1000) / 1000} {m.unidade}</span>
                </span>
                <span className="flex-shrink-0 font-semibold tabular-nums">{formatarMoeda(m.custo)}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {encerrar && (
        <Modal titulo={`Encerrar ${obra.nome}`} onFechar={() => setEncerrar(false)}>
          <div className="flex flex-col gap-3 text-sm">
            <dl className="grid grid-cols-2 gap-2 rounded-lg bg-surface-2 p-3 tabular-nums">
              <dt className="text-muted">Recebido</dt>
              <dd className="text-right font-medium">{formatarMoeda(resumo.totalRecebido)}</dd>
              <dt className="text-muted">Gasto (pago + material)</dt>
              <dd className="text-right font-medium">{formatarMoeda(margem.custoRealizado)}</dd>
              <dt className="font-medium">Resultado</dt>
              <dd className={`text-right font-semibold ${margem.margemRealizada < 0 ? "text-danger" : ""}`}>{formatarMoeda(margem.margemRealizada)}</dd>
            </dl>
            {(pagarEmAberto.length > 0 || receberEmAberto.length > 0) && (
              <p className="rounded-lg border border-warning bg-warning-bg px-3 py-2 text-warning">
                Ainda há {pagarEmAberto.length} conta(s) a pagar e {receberEmAberto.length} a receber em aberto. Encerrar não paga nem cancela nada:
                elas continuam valendo e aparecendo nas contas.
              </p>
            )}
            <Input label="Data de encerramento" type="date" value={dataFim} onChange={(e) => setDataFim(e.target.value)} />
            <p className="text-muted">O projeto passa a constar como concluído e o assistente do WhatsApp deixa de oferecê-lo para lançamentos. Dá para reabrir quando quiser.</p>
            <div className="flex gap-2">
              <Button variante="outline" className="flex-1" onClick={() => setEncerrar(false)} disabled={salvandoStatus}>
                Voltar
              </Button>
              <Button className="flex-1" onClick={() => void mudarStatus("concluida", dataFim)} disabled={salvandoStatus || !dataFim}>
                {salvandoStatus ? "Encerrando…" : "Encerrar projeto"}
              </Button>
            </div>
          </div>
        </Modal>
      )}

      <Card className="grid grid-cols-2 gap-3 text-sm md:grid-cols-3 lg:grid-cols-6">
        <Resumo rotulo="Total pago" valor={resumo.totalPago} />
        <Resumo rotulo="Em aberto (a pagar)" valor={resumo.totalEmAberto} />
        {temMateriais && <Resumo rotulo="Materiais do estoque" valor={resumo.totalMateriaisDoDeposito} />}
        <Resumo rotulo="Total recebido" valor={resumo.totalRecebido} />
        <Resumo rotulo="A receber" valor={resumo.totalAReceber} />
        {resumo.orcamentoPrevisto !== undefined && (
          <>
            <Resumo rotulo="Orçamento previsto" valor={resumo.orcamentoPrevisto} />
            <Resumo
              rotulo="Saldo do orçamento"
              valor={resumo.saldoOrcamento ?? 0}
              destaqueNegativo={(resumo.saldoOrcamento ?? 0) < 0}
            />
          </>
        )}
      </Card>

      <section className="flex flex-col gap-2">
        <h3 className="font-medium">Contas a pagar ({contasPagar.length})</h3>
        {contasPagar.length === 0 && <p className="text-sm text-muted">Nenhum gasto registrado ainda.</p>}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {contasPagar.map((conta) => (
            <ContaListItem key={conta.id} conta={conta} obraDoContexto={obra.id} />
          ))}
        </div>
      </section>

      {temMateriais && (
        <section className="flex flex-col gap-2">
          <div>
            <h3 className="font-medium">Materiais vindos do depósito ({transferencias.length})</h3>
            <p className="text-sm text-muted">
              Cada material entra no custo do projeto pelo valor da última compra no momento da transferência.
            </p>
          </div>
          <ul className="flex flex-col rounded-xl border border-border bg-card">
            {transferencias.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-3 border-b border-border p-3 text-sm last:border-0">
                <div className="min-w-0">
                  <p className="truncate font-medium">
                    {t.sentido === "devolucao" ? "Devolvido: " : ""}
                    {t.produtoNome}
                  </p>
                  <p className="text-xs tabular-nums text-muted">
                    {t.quantidade} {t.unidade ?? "un"} × {formatarMoeda(t.valorUnitario)} · {formatarData(t.criadoEm)} · {t.lancadoPor}
                  </p>
                </div>
                <span className={`flex-shrink-0 font-semibold tabular-nums ${t.sentido === "devolucao" ? "text-success" : ""}`}>
                  {t.sentido === "devolucao" ? "−" : ""}
                  {formatarMoeda(t.custo)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="flex flex-col gap-2">
        <h3 className="font-medium">Contas a receber ({contasReceber.length})</h3>
        {contasReceber.length === 0 && <p className="text-sm text-muted">Nenhum recebimento registrado ainda.</p>}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {contasReceber.map((conta) => (
            <ContaListItem key={conta.id} conta={conta} />
          ))}
        </div>
      </section>
    </div>
  );
}

function Resumo({ rotulo, valor, destaqueNegativo }: { rotulo: string; valor: number; destaqueNegativo?: boolean }) {
  return (
    <div>
      <p className="text-muted">{rotulo}</p>
      <p className={`font-semibold ${destaqueNegativo ? "text-danger" : ""}`}>{formatarMoeda(valor)}</p>
    </div>
  );
}
