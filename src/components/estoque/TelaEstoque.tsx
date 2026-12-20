"use client";

import { useRelatorio } from "@/components/relatorios/useRelatorio";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Relatorio, type ColunaRelatorio } from "@/components/erp/Relatorio";
import { TelaModulo } from "@/components/erp/TelaModulo";
import { ThOrdenavel } from "@/components/erp/ThOrdenavel";
import { descreverLancamento, LivroEstoque, quando, quantidade, sinal } from "@/components/estoque/LivroEstoque";
import { ModalMovimentar } from "@/components/estoque/ModalMovimentar";
import { useStatusPlano } from "@/components/layout/StatusPlanoContext";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { formatarMoeda, hojeISO } from "@/lib/formatadores";
import { mensagemDeErro } from "@/lib/mensagemErroAcao";
import { obrasRepositorio } from "@/services/data";
import { listarLancamentos, obterPosicoes, salvarDeposito } from "@/services/data/server/depositoActions";
import { listarCatalogoProdutos } from "@/services/data/server/estoqueActions";
import type { Deposito, LancamentoDeEstoque, Obra, ProdutoDoCatalogo, TipoMovimentacao } from "@/types";

const ICONE = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 8l-9-5-9 5v8l9 5 9-5V8zM3 8l9 5 9-5M12 13v8" />
  </svg>
);

type Aba = "posicao" | "movimentacoes" | "depositos";
type Saldo = "todos" | "com" | "zerado" | "minimo";

interface Linha extends ProdutoDoCatalogo {
  porDeposito: Record<string, number>;
  total: number;
  valor: number;
}

const ABAS: { valor: Aba; rotulo: string }[] = [
  { valor: "posicao", rotulo: "Posição" },
  { valor: "movimentacoes", rotulo: "Movimentações" },
  { valor: "depositos", rotulo: "Depósitos" },
];
const MAXIMO_NA_TELA = 150;

const abaixoDoMinimo = (l: Linha) => l.estoqueMinimo != null && l.total < l.estoqueMinimo;

export function TelaEstoque() {
  const { somenteLeitura } = useStatusPlano();
  const [dados, setDados] = useState<{ produtos: ProdutoDoCatalogo[]; depositos: Deposito[]; posicoes: Record<string, Record<string, number>> } | null>(null);
  const [projetos, setProjetos] = useState<Obra[]>([]);
  const [aba, setAba] = useState<Aba>("posicao");
  const [busca, setBusca] = useState("");
  const [marca, setMarca] = useState("");
  const [setor, setSetor] = useState("");
  const [deposito, setDeposito] = useState("");
  const [saldo, setSaldo] = useState<Saldo>("todos");
  const [ordem, setOrdem] = useState<{ chave: "nome" | "total" | "valor"; direcao: "asc" | "desc" }>({ chave: "nome", direcao: "asc" });
  const [marcados, setMarcados] = useState<ReadonlySet<string>>(new Set());
  const [movendo, setMovendo] = useState<{ tipo: TipoMovimentacao; ids: string[] } | null>(null);
  const [historico, setHistorico] = useState<{ produto: Linha; linhas: LancamentoDeEstoque[] | null } | null>(null);
  const [editando, setEditando] = useState<Deposito | "novo" | null>(null);
  const [relatorio, setRelatorio] = useRelatorio();
  const [aviso, setAviso] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [versao, setVersao] = useState(0);

  const falhar = (e: unknown) => setErro(mensagemDeErro(e));

  useEffect(() => {
    void Promise.all([listarCatalogoProdutos(), obterPosicoes()])
      .then(([produtos, r]) => {
        if (!r.ok) return setErro(r.mensagem);
        setDados({ produtos, depositos: r.dados.depositos, posicoes: r.dados.posicoes });
      })
      .catch(falhar);
  }, [versao]);

  useEffect(() => {
    void obrasRepositorio
      .listar()
      .then((obras) => setProjetos(obras.filter((o) => !o.ehDeposito && o.status !== "concluida")))
      .catch(() => {});
  }, []);

  const recarregar = useCallback(() => setVersao((v) => v + 1), []);

  const depositos = dados?.depositos ?? [];
  const posicoes = dados?.posicoes ?? {};
  const visiveisDep = depositos.filter((d) => (deposito ? d.id === deposito : d.ativo || Object.values(posicoes).some((p) => p[d.id])));
  const linhas: Linha[] = (dados?.produtos ?? []).map((p) => {
    const porDeposito = posicoes[p.id] ?? {};
    const total = visiveisDep.reduce((s, d) => s + (porDeposito[d.id] ?? 0), 0);
    return { ...p, porDeposito, total, valor: total * (p.ultimoCusto ?? 0) };
  });
  const palavras = busca.trim().toLocaleLowerCase("pt-BR").split(/\s+/).filter(Boolean);
  const filtradas = linhas
    .filter((l) => l.ativo || l.total !== 0)
    .filter((l) => !marca || l.marca === marca)
    .filter((l) => !setor || l.setor === setor)
    .filter((l) => {
      const texto = `${l.nome} ${l.sku ?? ""} ${l.referencia ?? ""}`.toLocaleLowerCase("pt-BR");
      return palavras.every((w) => texto.includes(w)) || l.codigoBarras === busca.trim();
    })
    .filter((l) => saldo === "todos" || (saldo === "com" ? l.total > 0 : saldo === "zerado" ? l.total === 0 : abaixoDoMinimo(l)))
    .sort((a, b) => {
      const r = ordem.chave === "nome" ? a.nome.localeCompare(b.nome, "pt-BR") : a[ordem.chave] - b[ordem.chave];
      return ordem.direcao === "asc" ? r : -r;
    });
  const valorTotal = filtradas.reduce((s, l) => s + Math.max(l.valor, 0), 0);
  const opcoes = (campo: "marca" | "setor") => [...new Set(linhas.map((l) => l[campo]).filter((v): v is string => !!v))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  const ordenar = (chave: typeof ordem.chave) => setOrdem((o) => ({ chave, direcao: o.chave === chave && o.direcao === "asc" ? "desc" : "asc" }));
  const marcar = (id: string) =>
    setMarcados((atual) => {
      const novo = new Set(atual);
      if (!novo.delete(id)) novo.add(id);
      return novo;
    });

  const abrirMovimento = (tipo: TipoMovimentacao, ids: string[] = [...marcados]) => {
    setAviso(null);
    setMovendo({ tipo, ids });
  };

  async function abrirHistorico(produto: Linha) {
    setHistorico({ produto, linhas: null });
    try {
      const r = await listarLancamentos({ produtoId: produto.id });
      if (r.ok) setHistorico({ produto, linhas: r.dados });
      else setErro(r.mensagem);
    } catch (e) {
      falhar(e);
    }
  }

  const colunas: ColunaRelatorio<Linha>[] = [
    { titulo: "Produto", celula: (l) => l.nome },
    { titulo: "Unidade", celula: (l) => l.unidade ?? "" },
    { titulo: "Marca", celula: (l) => l.marca ?? "" },
    { titulo: "Setor", celula: (l) => l.setor ?? "" },
    ...visiveisDep.map((d) => ({ titulo: d.nome, celula: (l: Linha) => quantidade(l.porDeposito[d.id] ?? 0), alinhar: "direita" as const })),
    { titulo: "Total", celula: (l) => quantidade(l.total), alinhar: "direita" },
    { titulo: "Mínimo", celula: (l) => (l.estoqueMinimo != null ? quantidade(l.estoqueMinimo) : ""), alinhar: "direita" },
    { titulo: "Último custo", celula: (l) => (l.ultimoCusto != null ? formatarMoeda(l.ultimoCusto) : ""), alinhar: "direita" },
    { titulo: "Valor em estoque", celula: (l) => formatarMoeda(l.valor), alinhar: "direita" },
  ];

  return (
    <TelaModulo
      titulo="Estoque"
      icone={ICONE}
      acoes={
        <>
          <Button tamanho="sm" onClick={() => abrirMovimento("destinar")} disabled={somenteLeitura || !dados}>
            Destinar a projeto
          </Button>
          <Button tamanho="sm" variante="outline" onClick={() => abrirMovimento("entrada")} disabled={somenteLeitura || !dados}>
            Entrada
          </Button>
          <Button tamanho="sm" variante="outline" onClick={() => abrirMovimento("saida")} disabled={somenteLeitura || !dados}>
            Saída
          </Button>
          <Button tamanho="sm" variante="outline" onClick={() => abrirMovimento("transferencia")} disabled={somenteLeitura || !dados}>
            Transferir
          </Button>
          <Button tamanho="sm" variante="outline" onClick={() => abrirMovimento("devolver")} disabled={somenteLeitura || !dados}>
            Devolver
          </Button>
          <Link href="/balanco">
            <Button tamanho="sm" variante="outline">
              Balanço
            </Button>
          </Link>
          <Link href="/estoque/novo">
            <Button tamanho="sm" variante="ghost">
              + Produto
            </Button>
          </Link>
        </>
      }
    >
      <div role="tablist" aria-label="Partes do estoque" className="flex gap-1 rounded-xl border border-border bg-card p-1">
        {ABAS.map((a) => (
          <button key={a.valor} role="tab" type="button" aria-selected={aba === a.valor} onClick={() => setAba(a.valor)} className={`min-h-9 flex-1 rounded-lg px-3 text-sm font-medium ${aba === a.valor ? "bg-primary text-primary-foreground" : "text-muted hover:bg-surface-2"}`}>
            {a.rotulo}
          </button>
        ))}
      </div>

      {aviso && <p role="status" className="text-sm text-success">{aviso}</p>}
      {erro && <p role="alert" className="text-sm text-danger">{erro}</p>}
      {!dados && !erro && <Card className="h-32 animate-pulse bg-surface-2">{null}</Card>}

      {dados && aba === "posicao" && (
        <>
          <Card className="grid grid-cols-2 gap-2 md:grid-cols-5">
            <div className="col-span-2 md:col-span-1">
              <Input label="Produto, código ou barras" value={busca} onChange={(e) => setBusca(e.target.value)} />
            </div>
            <Select label="Marca" value={marca} onChange={(e) => setMarca(e.target.value)}>
              <option value="">Todas</option>
              {opcoes("marca").map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </Select>
            <Select label="Setor" value={setor} onChange={(e) => setSetor(e.target.value)}>
              <option value="">Todos</option>
              {opcoes("setor").map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </Select>
            <Select label="Depósito" value={deposito} onChange={(e) => setDeposito(e.target.value)}>
              <option value="">Todos</option>
              {depositos.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.nome}
                </option>
              ))}
            </Select>
            <Select label="Saldo" value={saldo} onChange={(e) => setSaldo(e.target.value as Saldo)}>
              <option value="todos">Todos</option>
              <option value="com">Com saldo</option>
              <option value="zerado">Zerados</option>
              <option value="minimo">Abaixo do mínimo</option>
            </Select>
          </Card>

          <div className="flex flex-wrap items-center gap-3 text-sm">
            <p>
              <strong>{filtradas.length}</strong> produtos · em estoque <strong className="tabular-nums">{formatarMoeda(valorTotal)}</strong>
              {marcados.size > 0 && <span className="text-muted"> · {marcados.size} marcados (os botões de cima já vêm com eles)</span>}
            </p>
            <Button tamanho="sm" variante="outline" className="ml-auto" onClick={() => setRelatorio(true)}>
              Relatório
            </Button>
          </div>

          {filtradas.length === 0 ? (
            <Card className="text-sm text-muted">Nenhum produto com esses filtros. Os produtos entram pelas compras ou pelo botão “+ Produto”.</Card>
          ) : (
            <>
              <Card className="hidden overflow-x-auto p-0 md:block">
                <table className="w-full text-sm">
                  <thead className="bg-surface-2 text-xs text-muted">
                    <tr>
                      <th className="w-10 px-2">
                        <span className="sr-only">Marcar</span>
                      </th>
                      <ThOrdenavel rotulo="Produto" ativa={ordem.chave === "nome"} direcao={ordem.direcao} aoOrdenar={() => ordenar("nome")} />
                      {visiveisDep.map((d) => (
                        <th key={d.id} scope="col" title={d.nome} className="whitespace-nowrap px-1.5 py-2 text-right font-semibold">
                          {d.sigla || d.nome}
                        </th>
                      ))}
                      <ThOrdenavel rotulo="Total" ativa={ordem.chave === "total"} direcao={ordem.direcao} aoOrdenar={() => ordenar("total")} alinhar="direita" />
                      <ThOrdenavel rotulo="Valor" ativa={ordem.chave === "valor"} direcao={ordem.direcao} aoOrdenar={() => ordenar("valor")} alinhar="direita" />
                      <th className="px-1.5">
                        <span className="sr-only">Ações</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {filtradas.slice(0, MAXIMO_NA_TELA).map((l) => (
                      <tr key={l.id} className="hover:bg-surface-2">
                        <td className="px-2 text-center">
                          <input type="checkbox" aria-label={`Marcar ${l.nome}`} checked={marcados.has(l.id)} onChange={() => marcar(l.id)} />
                        </td>
                        <td className="px-1.5 py-2">
                          <Link href={`/estoque/${l.id}`} className="font-medium hover:text-primary">
                            {l.nome}
                          </Link>
                          {abaixoDoMinimo(l) && (
                            <span className="ml-2">
                              <Badge tom="warning">Abaixo do mínimo</Badge>
                            </span>
                          )}
                        </td>
                        {visiveisDep.map((d) => (
                          <td key={d.id} className="px-1.5 py-2 text-right tabular-nums text-muted">
                            {quantidade(l.porDeposito[d.id] ?? 0)}
                          </td>
                        ))}
                        <td className="whitespace-nowrap px-1.5 py-2 text-right font-semibold tabular-nums">{quantidade(l.total, l.unidade)}</td>
                        <td className="whitespace-nowrap px-1.5 py-2 text-right tabular-nums">{formatarMoeda(l.valor)}</td>
                        <td className="whitespace-nowrap px-1.5 py-2 text-right">
                          <button type="button" className="px-2 py-1 text-primary underline-offset-2 hover:underline disabled:opacity-40" disabled={somenteLeitura} onClick={() => abrirMovimento("destinar", [l.id])}>
                            Destinar
                          </button>
                          <button type="button" className="px-2 py-1 text-primary underline-offset-2 hover:underline" onClick={() => void abrirHistorico(l)}>
                            Histórico
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
              <div className="flex flex-col gap-2 md:hidden">
                {filtradas.slice(0, MAXIMO_NA_TELA).map((l) => (
                  <Card key={l.id} className="flex flex-col gap-2">
                    <div className="flex items-start gap-3">
                      <input type="checkbox" className="mt-1" aria-label={`Marcar ${l.nome}`} checked={marcados.has(l.id)} onChange={() => marcar(l.id)} />
                      <Link href={`/estoque/${l.id}`} className="min-w-0 flex-1 font-medium">
                        {l.nome}
                      </Link>
                      <span className="shrink-0 font-semibold tabular-nums">{quantidade(l.total, l.unidade)}</span>
                    </div>
                    {visiveisDep.length > 1 && <p className="text-xs text-muted">{visiveisDep.map((d) => `${d.sigla || d.nome}: ${quantidade(l.porDeposito[d.id] ?? 0)}`).join(" · ")}</p>}
                    {abaixoDoMinimo(l) && <Badge tom="warning">Abaixo do mínimo</Badge>}
                    <div className="flex gap-2">
                      <Button tamanho="sm" variante="outline" className="flex-1" disabled={somenteLeitura} onClick={() => abrirMovimento("destinar", [l.id])}>
                        Destinar
                      </Button>
                      <Button tamanho="sm" variante="ghost" className="flex-1" onClick={() => void abrirHistorico(l)}>
                        Histórico
                      </Button>
                    </div>
                  </Card>
                ))}
              </div>
              {filtradas.length > MAXIMO_NA_TELA && <p className="text-xs text-muted">Mostrando {MAXIMO_NA_TELA}. Use a busca para achar os demais; o relatório traz todos.</p>}
            </>
          )}
        </>
      )}

      {dados && aba === "movimentacoes" && <Movimentacoes versao={versao} />}

      {dados && aba === "depositos" && (
        <Card className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <p className="min-w-0 flex-1 text-sm text-muted">As compras entram no depósito padrão. Use os outros para guardar mercadoria em outros lugares e transferir.</p>
            <Button tamanho="sm" onClick={() => setEditando("novo")} disabled={somenteLeitura}>
              + Depósito
            </Button>
          </div>
          <ul className="divide-y divide-border">
            {depositos.map((d) => (
              <li key={d.id} className="flex items-center gap-3 py-2 text-sm">
                <span className="min-w-0 flex-1 font-medium">
                  {d.nome}
                  {d.sigla && <span className="text-muted"> · {d.sigla}</span>}
                </span>
                {d.padrao && <Badge tom="info">Padrão</Badge>}
                {!d.ativo && <Badge tom="warning">Desativado</Badge>}
                <Button tamanho="sm" variante="ghost" onClick={() => setEditando(d)} disabled={somenteLeitura}>
                  Editar
                </Button>
              </li>
            ))}
          </ul>
          <Link href="/estoque/deposito" className="w-fit text-sm text-primary underline">
            Visão do depósito (valores e últimas compras)
          </Link>
        </Card>
      )}

      {movendo && dados && (
        <ModalMovimentar
          tipo={movendo.tipo}
          iniciais={movendo.ids}
          produtos={dados.produtos}
          depositos={dados.depositos}
          posicoes={dados.posicoes}
          projetos={projetos}
          onFechar={() => setMovendo(null)}
          onFeito={(mensagem) => {
            setMovendo(null);
            setMarcados(new Set());
            setAviso(mensagem);
            recarregar();
          }}
        />
      )}
      {historico && (
        <Modal titulo={`Histórico · ${historico.produto.nome}`} tamanho="lg" onFechar={() => setHistorico(null)}>
          {historico.linhas ? <LivroEstoque linhas={historico.linhas} semProduto /> : <p className="text-sm text-muted">Carregando…</p>}
        </Modal>
      )}
      {editando && (
        <ModalDeposito
          deposito={editando === "novo" ? undefined : editando}
          onFechar={() => setEditando(null)}
          onSalvo={() => {
            setEditando(null);
            recarregar();
          }}
        />
      )}
      {relatorio && (
        <Relatorio
          titulo="Posição do estoque"
          subtitulo={`${quando(new Date().toISOString())} · ${deposito ? depositos.find((d) => d.id === deposito)?.nome : "todos os depósitos"}`}
          colunas={colunas}
          linhas={filtradas}
          resumo={<p className="text-sm">{filtradas.length} produtos · valor pelo último custo: <strong>{formatarMoeda(valorTotal)}</strong></p>}
          onFechar={() => setRelatorio(false)}
        />
      )}
    </TelaModulo>
  );
}

function Movimentacoes({ versao }: { versao: number }) {
  const [de, setDe] = useState(hojeISO().slice(0, 8) + "01");
  const [ate, setAte] = useState(hojeISO());
  const [linhas, setLinhas] = useState<LancamentoDeEstoque[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [relatorio, setRelatorio] = useState(false);

  useEffect(() => {
    let vivo = true;
    void listarLancamentos({ de, ate })
      .then((r) => {
        if (!vivo) return;
        if (r.ok) setLinhas(r.dados);
        else setErro(r.mensagem);
      })
      .catch((e) => setErro(mensagemDeErro(e)));
    return () => {
      vivo = false;
    };
  }, [de, ate, versao]);

  return (
    <Card className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-2">
        <div className="w-40">
          <Input label="De" type="date" value={de} onChange={(e) => setDe(e.target.value)} />
        </div>
        <div className="w-40">
          <Input label="Até" type="date" value={ate} onChange={(e) => setAte(e.target.value)} />
        </div>
        <Button tamanho="sm" variante="outline" className="ml-auto" onClick={() => setRelatorio(true)} disabled={!linhas}>
          Relatório
        </Button>
      </div>
      {erro && <p role="alert" className="text-sm text-danger">{erro}</p>}
      {linhas ? <LivroEstoque linhas={linhas} /> : <p className="text-sm text-muted">Carregando…</p>}
      {linhas?.length === 500 && <p className="text-xs text-muted">Mostrando as 500 mais recentes. Encurte o período para ver o resto.</p>}
      {relatorio && linhas && (
        <Relatorio
          titulo="Movimentações do estoque"
          subtitulo={`De ${de.split("-").reverse().join("/")} a ${ate.split("-").reverse().join("/")}`}
          colunas={[
            { titulo: "Quando", celula: (l: LancamentoDeEstoque) => quando(l.criadoEm) },
            { titulo: "Produto", celula: (l) => l.produtoNome },
            { titulo: "O que foi", celula: (l) => descreverLancamento(l) },
            { titulo: "Local", celula: (l) => l.local },
            { titulo: "Quantidade", celula: (l) => `${sinal(l)} ${quantidade(l.quantidade, l.unidade)}`, alinhar: "direita" },
            { titulo: "Valor unitário", celula: (l) => (l.valorUnitario !== undefined ? formatarMoeda(l.valorUnitario) : ""), alinhar: "direita" },
            { titulo: "Quem", celula: (l) => l.lancadoPor },
            { titulo: "Observação", celula: (l) => l.observacao ?? "" },
          ]}
          linhas={linhas}
          onFechar={() => setRelatorio(false)}
        />
      )}
    </Card>
  );
}

function ModalDeposito({ deposito, onFechar, onSalvo }: { deposito?: Deposito; onFechar: () => void; onSalvo: () => void }) {
  const [nome, setNome] = useState(deposito?.nome ?? "");
  const [sigla, setSigla] = useState(deposito?.sigla ?? "");
  const [padrao, setPadrao] = useState(deposito?.padrao ?? false);
  const [ativo, setAtivo] = useState(deposito?.ativo ?? true);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    setEnviando(true);
    setErro(null);
    try {
      const r = await salvarDeposito({ nome, sigla: sigla || undefined, padrao, ativo }, deposito?.id);
      if (r.ok) onSalvo();
      else setErro(r.mensagem);
    } catch (falha) {
      setErro(mensagemDeErro(falha));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Modal titulo={deposito ? "Editar depósito" : "Novo depósito"} onFechar={onFechar}>
      <form onSubmit={(e) => void salvar(e)} className="flex flex-col gap-3">
        <Input label="Nome" value={nome} onChange={(e) => setNome(e.target.value)} maxLength={40} />
        <Input label="Sigla (opcional, até 4 letras)" value={sigla} onChange={(e) => setSigla(e.target.value.toUpperCase())} maxLength={4} />
        <label className="flex min-h-8 items-center gap-2 text-sm">
          <input type="checkbox" checked={padrao} disabled={deposito?.padrao} onChange={(e) => setPadrao(e.target.checked)} />
          Depósito padrão
        </label>
        <label className="flex min-h-8 items-center gap-2 text-sm">
          <input type="checkbox" checked={ativo} disabled={deposito?.padrao} onChange={(e) => setAtivo(e.target.checked)} />
          Ativo
        </label>
        {erro && <p role="alert" className="text-sm text-danger">{erro}</p>}
        <div className="flex gap-3">
          <Button type="button" variante="outline" className="flex-1" onClick={onFechar}>
            Voltar
          </Button>
          <Button type="submit" className="flex-1" disabled={enviando || nome.trim().length < 2}>
            {enviando ? "Salvando…" : "Salvar"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
