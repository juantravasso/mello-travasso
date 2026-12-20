"use client";

import { BotaoRelatorio } from "@/components/relatorios/RelatorioDoCatalogo";
import { useMemo, useState } from "react";
import type { MouseEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ContaForm } from "@/components/contas/ContaForm";
import { ContaListItem } from "@/components/contas/ContaListItem";
import { ModalBaixaEmLote } from "@/components/contas/ModalBaixaEmLote";
import { ModalBaixa } from "@/components/contas/ModalBaixa";
import { TelaModulo } from "@/components/erp/TelaModulo";
import { ThOrdenavel } from "@/components/erp/ThOrdenavel";
import { useStatusPlano } from "@/components/layout/StatusPlanoContext";
import { PrecisaCompletarBadge } from "@/components/ui/PrecisaCompletarBadge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { StatusContaBadge } from "@/components/ui/StatusContaBadge";
import { useCatalogoCategorias, useCatalogoFormasPagamento } from "@/hooks/useCatalogo";
import { useContas } from "@/hooks/useContas";
import { useCursorTabela } from "@/hooks/useCursorTabela";
import { useObras } from "@/hooks/useObras";
import { useSelecaoContas } from "@/hooks/useSelecaoContas";
import { lancadoPor } from "@/lib/autoria";
import { estaVencida, filtrarEOrdenar, filtrosIniciais, origemDaConta, totalEmAberto, type ChaveOrdem, type FiltrosLista, type NomesDaLista, type SituacaoFiltro } from "@/lib/erp/listaContas";
import { formatarData, formatarMoeda, hojeISO } from "@/lib/formatadores";
import type { ContaFinanceira, TipoConta } from "@/types";

const SITUACOES: { valor: SituacaoFiltro; rotulo: string }[] = [
  { valor: "em_aberto", rotulo: "Em aberto" },
  { valor: "vencidas", rotulo: "Vencidas" },
  { valor: "baixada", rotulo: "Pagas" },
  { valor: "cancelada", rotulo: "Canceladas" },
  { valor: "todas", rotulo: "Todas" },
];

const ORDENS: { valor: ChaveOrdem; rotulo: string }[] = [
  { valor: "vencimento", rotulo: "Vencimento" },
  { valor: "lancamento", rotulo: "Lançamento" },
  { valor: "valor", rotulo: "Valor" },
  { valor: "titular", rotulo: "Para quem" },
  { valor: "baixa", rotulo: "Data do pagamento" },
];

const ICONE = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 7a2 2 0 0 1 2-2h13v4" />
    <path d="M3 7v10a2 2 0 0 0 2 2h15V9H5a2 2 0 0 1-2-2Z" />
    <path d="M16 14h.01" />
  </svg>
);

/** Contas a pagar / a receber no padrão do ERP: filtros, total em aberto, seleção, ordenação e teclado. */
export function TelaContas({ tipo }: { tipo: TipoConta }) {
  const pagar = tipo === "pagar";
  const rota = pagar ? "/contas-a-pagar" : "/contas-a-receber";
  const hoje = hojeISO();
  const router = useRouter();
  const { somenteLeitura } = useStatusPlano();
  const { obras, locais } = useObras();
  const { contas, carregando, criarConta, recarregar } = useContas(tipo);
  const categorias = useCatalogoCategorias(tipo);
  const formas = useCatalogoFormasPagamento();

  const [filtros, setFiltros] = useState<FiltrosLista>(() => filtrosIniciais(hoje));
  const [lancando, setLancando] = useState(false);
  // No celular os filtros começam recolhidos: a lista é o que importa.
  const [filtrosAbertos, setFiltrosAbertos] = useState(false);
  const [baixando, setBaixando] = useState<ContaFinanceira[] | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const definir = (mudanca: Partial<FiltrosLista>) => setFiltros((f) => ({ ...f, ...mudanca }));

  const nomes = useMemo<NomesDaLista>(() => {
    const projetos = new Map(locais.map((o) => [o.id, o.nome]));
    const cats = new Map(categorias.opcoes.map((o) => [o.valor, o.rotulo]));
    const fps = new Map(formas.opcoes.map((o) => [o.valor, o.rotulo]));
    return {
      projeto: (c) => (c.obraId ? (projetos.get(c.obraId) ?? "") : ""),
      categoria: (c) => (c.categoria ? (cats.get(c.categoria) ?? c.categoria) : ""),
      forma: (c) => (c.formaPagamento ? (fps.get(c.formaPagamento) ?? c.formaPagamento) : ""),
    };
  }, [locais, categorias.opcoes, formas.opcoes]);

  const visiveis = useMemo(() => filtrarEOrdenar(contas, filtros, nomes, hoje), [contas, filtros, nomes, hoje]);
  const titulares = useMemo(() => [...new Set(contas.map((c) => c.favorecidoOuCliente))].sort((a, b) => a.localeCompare(b, "pt-BR")), [contas]);
  const selecao = useSelecaoContas(visiveis);
  const abrir = (c: ContaFinanceira) => router.push(`${rota}/${c.id}`);

  // Enter paga as marcadas; sem marcação, age na linha destacada (paga a conta em aberto ou abre o detalhe).
  const cursor = useCursorTabela(visiveis.length, (i) => {
    const conta = visiveis[i];
    if (selecao.selecionadas.length > 0 && !somenteLeitura) setBaixando(selecao.selecionadas);
    else if (conta?.status === "em_aberto" && !somenteLeitura) setBaixando([conta]);
    else if (conta) abrir(conta);
  });

  function clicarLinha(e: MouseEvent, c: ContaFinanceira, i: number) {
    if ((e.target as HTMLElement).closest("button, a, input, select")) return;
    cursor.setAtiva(i);
    if (c.status === "em_aberto" && !somenteLeitura) selecao.alternar(c.id);
  }

  const ordenar = (chave: ChaveOrdem) =>
    definir(filtros.ordem === chave ? { direcao: filtros.direcao === "asc" ? "desc" : "asc" } : { ordem: chave, direcao: chave === "valor" ? "desc" : "asc" });
  const th = (rotulo: string, chave: ChaveOrdem, alinhar?: "direita") => (
    <ThOrdenavel rotulo={rotulo} ativa={filtros.ordem === chave} direcao={filtros.direcao} aoOrdenar={() => ordenar(chave)} alinhar={alinhar} />
  );
  const periodo = (rotulo: string, de: "lancamentoDe" | "vencimentoDe" | "baixaDe", ate: "lancamentoAte" | "vencimentoAte" | "baixaAte") => (
    <>
      <Input label={`${rotulo} de`} type="date" value={filtros[de]} onChange={(e) => definir({ [de]: e.target.value })} />
      <Input label={`${rotulo} até`} type="date" value={filtros[ate]} onChange={(e) => definir({ [ate]: e.target.value })} />
    </>
  );
  const totalMarcado = formatarMoeda(selecao.total);

  return (
    <TelaModulo
      titulo={pagar ? "Contas a pagar" : "Contas a receber"}
      icone={ICONE}
      acoes={
        <>
          <Button tamanho="sm" onClick={() => setLancando(true)} disabled={somenteLeitura} title={somenteLeitura ? "Somente leitura: seu teste ou assinatura não está ativo." : undefined}>
            + Lançar conta
          </Button>
          <BotaoRelatorio chave={pagar ? "contas-a-pagar" : "contas-a-receber"} />
        </>
      }
    >
      <Card className="flex flex-col gap-3 p-3">
        <Button tamanho="sm" variante="outline" className="md:hidden" onClick={() => setFiltrosAbertos((v) => !v)} aria-expanded={filtrosAbertos}>
          {filtrosAbertos ? "Ocultar filtros" : "Filtros"}
        </Button>
        <div className={`${filtrosAbertos ? "grid" : "hidden"} grid-cols-2 gap-x-3 gap-y-2 md:grid md:grid-cols-4 xl:grid-cols-6`}>
          <Select label={pagar ? "Titular (para quem)" : "Titular (de quem)"} value={filtros.titular} onChange={(e) => definir({ titular: e.target.value })}>
            <option value="">Todos</option>
            {titulares.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </Select>
          <Select label="Conta / categoria" value={filtros.categoria} onChange={(e) => definir({ categoria: e.target.value })}>
            <option value="">Todas</option>
            {categorias.opcoes.map((o) => (
              <option key={o.valor} value={o.valor}>
                {o.rotulo}
              </option>
            ))}
          </Select>
          <Select label="Forma de pagamento" value={filtros.forma} onChange={(e) => definir({ forma: e.target.value })}>
            <option value="">Todas</option>
            {formas.opcoes.map((o) => (
              <option key={o.valor} value={o.valor}>
                {o.rotulo}
              </option>
            ))}
          </Select>
          <Select label="Projeto" value={filtros.projeto} onChange={(e) => definir({ projeto: e.target.value })}>
            <option value="">Todos</option>
            <option value="sem">Sem projeto</option>
            {locais.map((o) => (
              <option key={o.id} value={o.id}>
                {o.nome}
              </option>
            ))}
          </Select>
          <div className="col-span-2">
            <Input label="Documento ou descrição" value={filtros.texto} onChange={(e) => definir({ texto: e.target.value })} placeholder="Nota, descrição, observação…" />
          </div>
          {periodo("Lançamento", "lancamentoDe", "lancamentoAte")}
          {periodo("Vencimento", "vencimentoDe", "vencimentoAte")}
          {periodo(pagar ? "Pagamento" : "Recebimento", "baixaDe", "baixaAte")}
          <Select label="Ordenar por" value={filtros.ordem} onChange={(e) => definir({ ordem: e.target.value as ChaveOrdem })}>
            {ORDENS.map((o) => (
              <option key={o.valor} value={o.valor}>
                {o.rotulo}
              </option>
            ))}
          </Select>
          <Select label="Direção" value={filtros.direcao} onChange={(e) => definir({ direcao: e.target.value as "asc" | "desc" })}>
            <option value="asc">Crescente</option>
            <option value="desc">Decrescente</option>
          </Select>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <fieldset className="flex flex-col gap-1">
            <legend className="mb-1 text-xs font-semibold text-muted">Exibir somente</legend>
            <div className="inline-flex flex-wrap rounded-lg border border-border bg-surface p-1">
              {SITUACOES.map((s) => (
                <button
                  key={s.valor}
                  type="button"
                  aria-pressed={filtros.situacao === s.valor}
                  onClick={() => definir({ situacao: s.valor })}
                  className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${filtros.situacao === s.valor ? "bg-primary text-primary-foreground" : "text-muted hover:text-foreground"}`}
                >
                  {!pagar && s.valor === "baixada" ? "Recebidas" : s.rotulo}
                </button>
              ))}
            </div>
          </fieldset>
          <Button tamanho="sm" variante="ghost" onClick={() => setFiltros({ ...filtrosIniciais(hoje), situacao: filtros.situacao })}>
            Limpar filtros
          </Button>
          <Button tamanho="sm" variante="ghost" onClick={() => void recarregar()}>
            Atualizar
          </Button>
          <p className="ml-auto text-right">
            <span className="block text-xs font-semibold text-muted">Total em aberto (na lista)</span>
            <span className="text-2xl font-extrabold tabular-nums">{formatarMoeda(totalEmAberto(visiveis))}</span>
          </p>
        </div>
      </Card>

      {aviso && (
        <p role="status" className="rounded-lg border border-success bg-success-bg px-3 py-2 text-sm text-success">
          {aviso}
        </p>
      )}

      {/* Faixa de altura fixa: marcar uma linha não pode empurrar a lista (senão o duplo clique cai em outra conta). */}
      <div className="flex min-h-11 flex-wrap items-center gap-2">
        {selecao.selecionadas.length > 0 ? (
          <>
            <Button tamanho="sm" onClick={() => setBaixando(selecao.selecionadas)}>
              {pagar ? "Pagar" : "Receber"} {selecao.selecionadas.length} selecionada{selecao.selecionadas.length > 1 ? "s" : ""} ({totalMarcado})
            </Button>
            <Button tamanho="sm" variante="ghost" onClick={selecao.limpar}>
              Desmarcar
            </Button>
          </>
        ) : (
          <p className="text-sm text-muted">
            Marque uma ou mais contas para {pagar ? "pagar" : "receber"} de uma vez. Duplo clique abre a conta; ↑ ↓ e Enter funcionam no teclado.
          </p>
        )}
      </div>

      <Card className="hidden overflow-x-auto p-0 md:block">
        {carregando ? (
          <p className="p-4 text-muted">Buscando contas…</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-surface-2 text-xs text-muted">
              <tr>
                <th className="w-8 px-1.5 py-2">
                  <input type="checkbox" aria-label="Selecionar todas as contas em aberto" checked={selecao.todasMarcadas} disabled={somenteLeitura || selecao.selecionaveis.length === 0} onChange={selecao.alternarTodas} />
                </th>
                {th("Vencimento", "vencimento")}
                {th(pagar ? "Para" : "De", "titular")}
                {th("Descrição", "descricao")}
                {th("Projeto", "projeto")}
                {th("Conta", "categoria")}
                {th("Valor", "valor", "direita")}
                {th(pagar ? "Pago em" : "Recebido em", "baixa")}
                <th className="px-1.5 py-2 text-left font-semibold">Situação</th>
                <th className="sticky right-0 bg-surface-2 px-1.5 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {visiveis.map((c, i) => {
                const vencida = estaVencida(c, hoje);
                const marcada = selecao.marcadas.has(c.id) && c.status === "em_aberto";
                const ativa = i === cursor.ativa;
                return (
                  <tr
                    key={c.id}
                    ref={ativa ? (el) => el?.scrollIntoView({ block: "nearest" }) : undefined}
                    aria-selected={marcada}
                    onClick={(e) => clicarLinha(e, c, i)}
                    onDoubleClick={(e) => {
                      if (!(e.target as HTMLElement).closest("button, a, input, select")) abrir(c);
                    }}
                    className={`cursor-default select-none hover:bg-surface-2 ${marcada ? "bg-primary/10" : ""} ${ativa ? "outline outline-2 -outline-offset-2 outline-primary/50" : ""}`}
                  >
                    <td className="px-1.5 py-2">
                      {c.status === "em_aberto" && !somenteLeitura && <input type="checkbox" aria-label={`Selecionar ${c.favorecidoOuCliente}`} checked={marcada} onChange={() => selecao.alternar(c.id)} />}
                    </td>
                    <td className={`whitespace-nowrap px-1.5 py-2 tabular-nums ${vencida ? "font-bold text-danger" : ""}`}>{formatarData(c.dataVencimento)}</td>
                    <td className="min-w-32 px-1.5 py-2 font-semibold">{c.favorecidoOuCliente}</td>
                    <td className="max-w-56 px-1.5 py-2" title={c.descricao}>
                      <span className="block truncate">{c.descricao}</span>
                      <span className="block truncate text-xs text-muted">{[c.parcela && `Parcela ${c.parcela.numero}/${c.parcela.totalParcelas}`, origemDaConta(c), lancadoPor(c)].filter(Boolean).join(" · ")}</span>
                    </td>
                    <td className="max-w-40 truncate px-1.5 py-2 text-muted">
                      {nomes.projeto(c) || "—"}
                      {c.rateios && c.rateios.length > 1 ? ` +${c.rateios.length - 1}` : ""}
                    </td>
                    <td className="max-w-40 px-1.5 py-2 text-muted" title={nomes.categoria(c)}>
                      <span className="block truncate">{nomes.categoria(c) || "—"}</span>
                      {c.formaPagamento && <span className="block truncate text-xs">{nomes.forma(c)}</span>}
                    </td>
                    <td className="whitespace-nowrap px-1.5 py-2 text-right font-bold tabular-nums">{formatarMoeda(c.valor)}</td>
                    <td className="whitespace-nowrap px-1.5 py-2 tabular-nums">{c.dataBaixa ? formatarData(c.dataBaixa) : "—"}</td>
                    <td className="px-1.5 py-2">
                      {vencida ? <span className="font-semibold text-danger">Vencida</span> : <StatusContaBadge status={c.status} tipo={c.tipo} />}
                      {c.precisaCompletarCadastro && <PrecisaCompletarBadge />}
                    </td>
                    <td className="sticky right-0 whitespace-nowrap bg-card px-1.5 py-2 text-right shadow-[-8px_0_8px_-8px_rgb(0_0_0/0.15)]">
                      {c.status === "em_aberto" && !somenteLeitura && (
                        <Button tamanho="sm" variante="outline" onClick={() => setBaixando([c])}>
                          {pagar ? "Pagar" : "Receber"}
                        </Button>
                      )}{" "}
                      <Link href={`${rota}/${c.id}`} className="px-1 text-sm font-medium text-primary hover:underline">
                        Abrir
                      </Link>
                    </td>
                  </tr>
                );
              })}
              {visiveis.length === 0 && (
                <tr>
                  <td colSpan={10} className="px-3 py-6 text-center text-muted">
                    Nenhuma conta com esses filtros.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </Card>

      {/* No celular a tabela vira cartões, com a mesma seleção. */}
      <div className="flex flex-col gap-3 md:hidden">
        {carregando && <p className="text-sm text-muted">Buscando contas…</p>}
        {!carregando && visiveis.length === 0 && <p className="text-sm text-muted">Nenhuma conta com esses filtros.</p>}
        {visiveis.map((c) => (
          <div key={c.id} className="flex items-stretch gap-2">
            {c.status === "em_aberto" && !somenteLeitura && (
              <label className="flex w-8 flex-shrink-0 items-center justify-center">
                <input type="checkbox" aria-label={`Selecionar ${c.favorecidoOuCliente}`} checked={selecao.marcadas.has(c.id)} onChange={() => selecao.alternar(c.id)} className="h-5 w-5" />
              </label>
            )}
            <div className="min-w-0 flex-1">
              <ContaListItem conta={c} obra={locais.find((o) => o.id === c.obraId)} />
            </div>
          </div>
        ))}
      </div>

      {baixando?.length === 1 && (
        <ModalBaixa
          conta={baixando[0]!}
          onFechar={() => setBaixando(null)}
          onFeito={async (mensagem) => {
            setBaixando(null);
            selecao.limpar();
            setAviso(mensagem);
            await recarregar();
          }}
        />
      )}
      {baixando && baixando.length > 1 && (
        <ModalBaixaEmLote
          tipo={tipo}
          ids={baixando.map((c) => c.id)}
          total={baixando.reduce((s, c) => s + Math.round(c.valor * 100), 0) / 100}
          onFechar={() => setBaixando(null)}
          onConcluir={async (mensagem) => {
            setBaixando(null);
            selecao.limpar();
            setAviso(mensagem);
            await recarregar();
          }}
        />
      )}

      {lancando && (
        <Modal titulo={pagar ? "Lançar conta a pagar" : "Lançar conta a receber"} tamanho="lg" onFechar={() => setLancando(false)}>
          <ContaForm
            tipo={tipo}
            obras={obras}
            onCancelar={() => setLancando(false)}
            onSalvar={async (entradas) => {
              for (const entrada of entradas) await criarConta(entrada);
              setLancando(false);
            }}
          />
        </Modal>
      )}
    </TelaModulo>
  );
}
