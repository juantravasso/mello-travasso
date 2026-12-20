"use client";

import { useRelatorio } from "@/components/relatorios/useRelatorio";
import { useCallback, useEffect, useState } from "react";
import { Relatorio, type ColunaRelatorio } from "@/components/erp/Relatorio";
import { TelaModulo } from "@/components/erp/TelaModulo";
import { ModalContaBancaria, ModalMovimento, ModalTransferencia } from "@/components/financeiro/ModaisBancarios";
import { useStatusPlano } from "@/components/layout/StatusPlanoContext";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { formatarData, formatarMoeda, hojeISO } from "@/lib/formatadores";
import { mensagemDeErro } from "@/lib/mensagemErroAcao";
import { obrasRepositorio } from "@/services/data";
import { carregarExtrato, carregarPainelBancos, conferirExtrato, definirContaDaBaixa, estornarMovimentoBancario } from "@/services/data/server/bancosActions";
import type { ContaBancariaResumo, ExtratoBancario, Obra, PainelBancos } from "@/types";

const ICONE = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 10l9-6 9 6M5 10v8M9 10v8M15 10v8M19 10v8M3 21h18" />
  </svg>
);

type Linha = ExtratoBancario["linhas"][number];

const ROTULO_TIPO: Record<Linha["tipo"], string> = { recebimento: "Recebimento", pagamento: "Pagamento", entrada: "Entrada", saida: "Saída", transferencia: "Transferência" };

const reais = (centavos: number) => formatarMoeda(centavos / 100);
const comSinal = (centavos: number) => `${centavos < 0 ? "−" : "+"} ${reais(Math.abs(centavos))}`;
const podeEstornar = (t: Linha["tipo"]): t is "entrada" | "saida" | "transferencia" => t === "entrada" || t === "saida" || t === "transferencia";

const COLUNAS: ColunaRelatorio<Linha>[] = [
  { titulo: "Data", celula: (l) => formatarData(l.data) },
  { titulo: "Tipo", celula: (l) => ROTULO_TIPO[l.tipo] },
  { titulo: "Descrição", celula: (l) => l.descricao },
  { titulo: "Quem", celula: (l) => l.pessoa },
  { titulo: "Valor", celula: (l) => comSinal(l.centavos), alinhar: "direita" },
  { titulo: "Saldo", celula: (l) => reais(l.saldo), alinhar: "direita" },
  { titulo: "Conferido", celula: (l) => (l.conferido ? "sim" : "") },
];

type Janela = { tipo: "conta"; conta?: ContaBancariaResumo; dinheiro?: boolean } | { tipo: "entrada" | "saida" | "transferencia" | "relatorio" } | { tipo: "estorno"; linha: Linha };

export function TelaBancos() {
  const { somenteLeitura } = useStatusPlano();
  const [painel, setPainel] = useState<PainelBancos | null>(null);
  const [projetos, setProjetos] = useState<Obra[]>([]);
  const [escolhida, setEscolhida] = useState("");
  const [de, setDe] = useState(hojeISO().slice(0, 8) + "01");
  const [ate, setAte] = useState(hojeISO());
  const [extrato, setExtrato] = useState<ExtratoBancario | null>(null);
  const [janela, setJanela] = useState<Janela | null>(null);
  const [pedido, setPedido] = useRelatorio();
  const [erro, setErro] = useState<string | null>(null);
  const [versao, setVersao] = useState(0);

  const atualizar = useCallback(() => setVersao((v) => v + 1), []);
  const falhar = (e: unknown) => setErro(mensagemDeErro(e));

  useEffect(() => {
    void carregarPainelBancos()
      .then((p) => {
        setPainel(p);
        setEscolhida((atual) => atual || p.contas[0]?.id || "");
      })
      .catch(falhar);
  }, [versao]);

  useEffect(() => {
    void obrasRepositorio
      .listar()
      .then(setProjetos)
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!escolhida || !de || !ate) return;
    let vivo = true;
    void carregarExtrato(escolhida, de, ate)
      .then((r) => {
        if (!vivo) return;
        if (r.ok) {
          setExtrato(r.dados);
          setErro(null);
        } else {
          setExtrato(null);
          setErro(r.mensagem);
        }
      })
      .catch(falhar);
    return () => {
      vivo = false;
    };
  }, [escolhida, de, ate, versao]);

  const contas = painel?.contas ?? [];
  const ativas = contas.filter((c) => c.ativa);
  const conta = contas.find((c) => c.id === escolhida);
  const total = ativas.reduce((s, c) => s + Math.round(c.saldo * 100), 0);
  const fechar = () => setJanela(null);
  const salvo = () => {
    fechar();
    atualizar();
  };
  const inicialDoLancamento = conta?.ativa ? conta.id : "";

  async function conferir(ids: string[], conferido: boolean) {
    if (!ids.length) return;
    // Marca na hora; a releitura abaixo acerta o saldo conferido e desfaz se o servidor recusar.
    setExtrato((e) => e && { ...e, linhas: e.linhas.map((l) => (ids.includes(l.id) ? { ...l, conferido } : l)) });
    const r = await conferirExtrato(escolhida, ids, conferido).catch((e) => ({ ok: false as const, mensagem: mensagemDeErro(e) }));
    if (!r.ok) setErro(r.mensagem);
    atualizar();
  }

  async function colocarNaConta(lancamentoId: string, contaId: string) {
    if (!contaId) return;
    const r = await definirContaDaBaixa(lancamentoId, contaId).catch((e) => ({ ok: false as const, mensagem: mensagemDeErro(e) }));
    if (!r.ok) setErro(r.mensagem);
    atualizar();
  }

  async function estornar(linha: Linha) {
    if (!podeEstornar(linha.tipo)) return;
    const r = await estornarMovimentoBancario(linha.id, linha.tipo).catch((e) => ({ ok: false as const, mensagem: mensagemDeErro(e) }));
    fechar();
    if (!r.ok) setErro(r.mensagem);
    atualizar();
  }

  return (
    <TelaModulo
      titulo="Bancos"
      icone={ICONE}
      acoes={
        <>
          {ativas.length > 0 && (
            <>
              <Button onClick={() => setJanela({ tipo: "entrada" })} disabled={somenteLeitura}>
                Entrada
              </Button>
              <Button onClick={() => setJanela({ tipo: "saida" })} disabled={somenteLeitura}>
                Saída
              </Button>
              {ativas.length > 1 && (
                <Button variante="outline" onClick={() => setJanela({ tipo: "transferencia" })} disabled={somenteLeitura}>
                  Transferir
                </Button>
              )}
            </>
          )}
          {painel?.dono && (
            <Button variante="outline" onClick={() => setJanela({ tipo: "conta" })} disabled={somenteLeitura}>
              + Conta
            </Button>
          )}
        </>
      }
    >
      {erro && (
        <p role="alert" className="rounded-xl border border-danger px-3 py-2 text-sm text-danger">
          {erro}
        </p>
      )}

      {!painel && !erro && <p className="text-sm text-muted">Carregando…</p>}

      {painel && contas.length === 0 && (
        <Card className="flex flex-col items-start gap-2">
          <p className="font-medium">Nenhuma conta cadastrada</p>
          <p className="text-sm text-muted">
            {painel.dono ? "Comece pelo dinheiro em caixa e depois inclua as contas de banco, cada uma com o saldo que tem hoje." : "Peça ao dono da empresa para cadastrar as contas."}
          </p>
          {painel.dono && (
            <Button onClick={() => setJanela({ tipo: "conta", dinheiro: true })} disabled={somenteLeitura}>
              Criar a conta Dinheiro
            </Button>
          )}
        </Card>
      )}

      {contas.length > 0 && (
        <>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {contas.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-pressed={c.id === escolhida}
                onClick={() => setEscolhida(c.id)}
                className={`flex flex-col gap-1 rounded-xl border bg-card p-3 text-left ${c.id === escolhida ? "border-primary" : "border-border hover:bg-surface-2"}`}
              >
                <span className="flex items-center justify-between gap-2 text-sm font-medium">
                  {c.nome}
                  {!c.ativa && <Badge>Desativada</Badge>}
                </span>
                <span className={`text-xl font-bold tabular-nums ${c.saldo < 0 ? "text-danger" : ""}`}>{formatarMoeda(c.saldo)}</span>
              </button>
            ))}
            {ativas.length > 1 && (
              <div className="flex flex-col gap-1 rounded-xl border border-dashed border-border p-3">
                <span className="text-sm font-medium text-muted">Total das contas ativas</span>
                <span className={`text-xl font-bold tabular-nums ${total < 0 ? "text-danger" : ""}`}>{reais(total)}</span>
              </div>
            )}
          </div>

          <Card className="flex flex-col gap-3">
            <div className="flex flex-wrap items-end gap-3">
              <h2 className="mr-auto self-center font-semibold">Extrato · {conta?.nome}</h2>
              <Input label="De" type="date" value={de} onChange={(e) => setDe(e.target.value)} />
              <Input label="Até" type="date" value={ate} onChange={(e) => setAte(e.target.value)} />
              <Button variante="outline" onClick={() => setJanela({ tipo: "relatorio" })} disabled={!extrato}>
                Relatório
              </Button>
              {painel?.dono && conta && (
                <Button variante="outline" onClick={() => setJanela({ tipo: "conta", conta })} disabled={somenteLeitura}>
                  Editar conta
                </Button>
              )}
            </div>
            {extrato && (
              <>
                <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm tabular-nums">
                  <div className="flex gap-1.5">
                    <dt className="text-muted">Saldo anterior</dt>
                    <dd>{reais(extrato.saldoAnterior)}</dd>
                  </div>
                  <div className="flex gap-1.5">
                    <dt className="text-muted">Entradas</dt>
                    <dd className="text-success">{reais(extrato.entradas)}</dd>
                  </div>
                  <div className="flex gap-1.5">
                    <dt className="text-muted">Saídas</dt>
                    <dd className="text-danger">{reais(extrato.saidas)}</dd>
                  </div>
                  <div className="flex gap-1.5 font-semibold">
                    <dt>Saldo no fim</dt>
                    <dd>{reais(extrato.saldoFinal)}</dd>
                  </div>
                  <div className="flex gap-1.5">
                    <dt className="text-muted">Conferido com o banco</dt>
                    <dd>{reais(extrato.saldoConferido)}</dd>
                  </div>
                </dl>
                {extrato.linhas.length === 0 ? (
                  <p className="text-sm text-muted">Nada no período. O extrato começa no saldo inicial, em {conta && formatarData(conta.dataSaldoInicial)}.</p>
                ) : (
                  <ul className="divide-y divide-border">
                    {!somenteLeitura && extrato.linhas.some((l) => !l.conferido) && (
                      <li className="py-1">
                        <Button variante="ghost" tamanho="sm" onClick={() => void conferir(extrato.linhas.filter((l) => !l.conferido).map((l) => l.id), true)}>
                          Marcar todas do período como conferidas
                        </Button>
                      </li>
                    )}
                    {extrato.linhas.map((l) => (
                      <li key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
                        <input
                          type="checkbox"
                          className="size-5"
                          aria-label={`Conferido com o banco: ${l.descricao}`}
                          checked={l.conferido ?? false}
                          disabled={somenteLeitura}
                          onChange={(e) => void conferir([l.id], e.target.checked)}
                        />
                        <span className="w-20 tabular-nums text-muted">{formatarData(l.data)}</span>
                        <span className="min-w-0 flex-1 basis-48">
                          <span className="block truncate font-medium">{l.descricao}</span>
                          <span className="block truncate text-xs text-muted">
                            {ROTULO_TIPO[l.tipo]}
                            {l.pessoa && l.pessoa !== l.descricao ? ` · ${l.pessoa}` : ""}
                          </span>
                        </span>
                        <span className={`tabular-nums ${l.centavos < 0 ? "text-danger" : "text-success"}`}>{comSinal(l.centavos)}</span>
                        <span className="w-28 text-right tabular-nums text-muted">{reais(l.saldo)}</span>
                        {podeEstornar(l.tipo) ? (
                          <Button variante="ghost" onClick={() => setJanela({ tipo: "estorno", linha: l })} disabled={somenteLeitura}>
                            Estornar
                          </Button>
                        ) : (
                          <span className="hidden w-24 md:block" />
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </Card>
        </>
      )}

      {painel && painel.semConta.length > 0 && (
        <Card className="flex flex-col gap-2">
          <h2 className="font-semibold">Baixas sem conta ({painel.semConta.length})</h2>
          <p className="text-sm text-muted">Foram pagas ou recebidas sem indicar a conta e não entram em nenhum saldo.</p>
          <ul className="divide-y divide-border">
            {painel.semConta.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
                <span className="w-20 tabular-nums text-muted">{formatarData(s.data)}</span>
                <span className="min-w-0 flex-1 basis-48 truncate">
                  {s.descricao} · {s.pessoa}
                </span>
                <span className={`tabular-nums ${s.tipo === "pagar" ? "text-danger" : "text-success"}`}>{comSinal(Math.round(s.valor * 100) * (s.tipo === "pagar" ? -1 : 1))}</span>
                <Select value="" onChange={(e) => void colocarNaConta(s.id, e.target.value)} disabled={somenteLeitura} className="w-44">
                  <option value="">Colocar na conta…</option>
                  {ativas.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nome}
                    </option>
                  ))}
                </Select>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {janela?.tipo === "conta" && (
        <ModalContaBancaria
          conta={janela.conta}
          sugestaoDinheiro={janela.dinheiro}
          onFechar={fechar}
          onSalvo={(id) => {
            setEscolhida(id);
            salvo();
          }}
        />
      )}
      {(janela?.tipo === "entrada" || janela?.tipo === "saida") && <ModalMovimento tipo={janela.tipo} contas={ativas} contaInicial={inicialDoLancamento} projetos={projetos} onFechar={fechar} onSalvo={salvo} />}
      {janela?.tipo === "transferencia" && <ModalTransferencia contas={ativas} contaInicial={inicialDoLancamento} onFechar={fechar} onSalvo={salvo} />}
      {janela?.tipo === "estorno" && (
        <Modal titulo="Estornar lançamento" onFechar={fechar}>
          <div className="flex flex-col gap-3">
            <p className="text-sm text-muted">
              {janela.linha.descricao} ({comSinal(janela.linha.centavos)}) sai do extrato e do saldo. Continua guardado no histórico como estornado.
            </p>
            <div className="flex gap-3">
              <Button variante="outline" className="flex-1" onClick={fechar}>
                Voltar
              </Button>
              <Button className="flex-1" onClick={() => void estornar(janela.linha)}>
                Estornar
              </Button>
            </div>
          </div>
        </Modal>
      )}
      {(pedido || janela?.tipo === "relatorio") && extrato && conta && (
        <Relatorio
          titulo={`Extrato · ${conta.nome}`}
          subtitulo={`${formatarData(de)} a ${formatarData(ate)}`}
          colunas={COLUNAS}
          linhas={extrato.linhas}
          resumo={
            <p className="text-sm tabular-nums">
              Saldo anterior {reais(extrato.saldoAnterior)} · Entradas {reais(extrato.entradas)} · Saídas {reais(extrato.saidas)} · Saldo no fim {reais(extrato.saldoFinal)}
            </p>
          }
          onFechar={() => {
            setPedido(false);
            setJanela(null);
          }}
        />
      )}
    </TelaModulo>
  );
}
