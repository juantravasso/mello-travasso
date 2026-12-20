"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Relatorio, type ColunaRelatorio } from "@/components/erp/Relatorio";
import { TelaModulo } from "@/components/erp/TelaModulo";
import { quando, quantidade } from "@/components/estoque/LivroEstoque";
import { ICONE_BALANCO, ROTULO_STATUS, TOM_STATUS } from "@/components/estoque/TelaBalancos";
import { useStatusPlano } from "@/components/layout/StatusPlanoContext";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { diferenca, totaisDoBalanco } from "@/lib/erp/balanco";
import { formatarMoeda, lerNumero } from "@/lib/formatadores";
import { mensagemDeErro } from "@/lib/mensagemErroAcao";
import { cancelarBalanco, efetivarBalanco, gravarBalanco, obterBalanco } from "@/services/data/server/balancoActions";
import { obterPosicoes } from "@/services/data/server/depositoActions";
import { listarCatalogoProdutos } from "@/services/data/server/estoqueActions";
import type { ProdutoDoCatalogo, ResultadoAction } from "@/types";
import type { BalancoDetalhado, ItemBalanco } from "@/types/balanco";

type Visao = "todos" | "pendentes" | "diferenca";
type Linha = ItemBalanco & { id: string; contadoNumero: number | null };

const emTexto = (n: number | null) => (n === null ? "" : String(n).replace(".", ","));

export function TelaBalanco({ id }: { id: string }) {
  const { somenteLeitura } = useStatusPlano();
  const [balanco, setBalanco] = useState<BalancoDetalhado | null>(null);
  const [produtos, setProdutos] = useState<ProdutoDoCatalogo[]>([]);
  const [posicoes, setPosicoes] = useState<Record<string, Record<string, number>>>({});
  /** O que está na tela: {produtoId: texto digitado}. */
  const [contagem, setContagem] = useState<Record<string, string>>({});
  const [ids, setIds] = useState<string[]>([]);
  const [titulo, setTitulo] = useState("");
  const [busca, setBusca] = useState("");
  const [visao, setVisao] = useState<Visao>("todos");
  const [mudou, setMudou] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [confirmando, setConfirmando] = useState<"efetivar" | "cancelar" | null>(null);
  const [relatorio, setRelatorio] = useState(false);
  const [folha, setFolha] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const falhar = (e: unknown) => setErro(mensagemDeErro(e));

  function aplicar(b: BalancoDetalhado) {
    setBalanco(b);
    setTitulo(b.titulo);
    setIds(b.linhas.map((l) => l.produtoId));
    setContagem(Object.fromEntries(b.linhas.map((l) => [l.produtoId, emTexto(l.contado)])));
    setMudou(false);
  }

  useEffect(() => {
    void obterBalanco(id)
      .then((r) => (r.ok ? aplicar(r.dados) : setErro(r.mensagem)))
      .catch(falhar);
    void listarCatalogoProdutos().then(setProdutos).catch(falhar);
    void obterPosicoes()
      .then((r) => r.ok && setPosicoes(r.dados.posicoes))
      .catch(falhar);
  }, [id]);

  if (!balanco) return <p className={erro ? "text-sm text-danger" : "text-sm text-muted"}>{erro ?? "Carregando…"}</p>;

  const aberto = balanco.status === "rascunho";
  const editavel = aberto && !somenteLeitura;
  const gravadas = new Map(balanco.linhas.map((l) => [l.produtoId, l]));
  const porId = new Map(produtos.map((p) => [p.id, p]));
  const lido = (texto: string) => (texto.trim() === "" ? null : lerNumero(texto));
  const linhas: Linha[] = ids.flatMap((produtoId) => {
    const g = gravadas.get(produtoId);
    const p = porId.get(produtoId);
    if (!g && !p) return [];
    const base: ItemBalanco = g ?? {
      produtoId,
      nome: p!.nome,
      unidade: p!.unidade,
      codigoBarras: p!.codigoBarras ? [p!.codigoBarras] : [],
      marca: p!.marca,
      setor: p!.setor,
      sistema: posicoes[produtoId]?.[balanco.depositoId] ?? 0,
      contado: null,
      custo: p!.ultimoCusto ?? 0,
    };
    const numero = lido(contagem[produtoId] ?? "");
    return [{ ...base, id: produtoId, contadoNumero: numero !== null && numero >= 0 ? numero : null }];
  });
  const invalida = ids.some((i) => {
    const n = lido(contagem[i] ?? "");
    return n !== null && !(n >= 0);
  });
  const totais = totaisDoBalanco(linhas.map((l) => ({ sistema: l.sistema, contado: l.contadoNumero, custo: l.custo })));
  const palavras = busca.trim().toLocaleLowerCase("pt-BR");
  const visiveis = linhas
    .filter((l) => l.nome.toLocaleLowerCase("pt-BR").includes(palavras) || l.codigoBarras.includes(busca.trim()))
    .filter((l) => visao === "todos" || (visao === "pendentes" ? l.contadoNumero === null : Boolean(diferenca({ sistema: l.sistema, contado: l.contadoNumero }))));

  function incluir(novos: string[]) {
    setIds((atual) => [...atual, ...novos.filter((n) => !atual.includes(n))]);
    setMudou(true);
  }

  async function executar<T>(acao: () => Promise<ResultadoAction<T>>, depois: (dados: T) => void | Promise<void>) {
    setEnviando(true);
    setErro(null);
    setAviso(null);
    try {
      const r = await acao();
      if (r.ok) await depois(r.dados);
      else setErro(r.mensagem);
    } catch (e) {
      falhar(e);
    } finally {
      setEnviando(false);
      setConfirmando(null);
    }
  }

  const dados = () => ({ titulo, itens: ids.map((produtoId) => ({ produtoId, contado: lido(contagem[produtoId] ?? "") })) });
  const salvar = (atualizarSaldos = false) =>
    executar(
      () => gravarBalanco(id, balanco.versao, dados(), atualizarSaldos),
      (b) => {
        aplicar(b);
        setAviso(atualizarSaldos ? "Saldos do sistema atualizados." : "Contagem salva.");
      },
    );

  const colunas: ColunaRelatorio<Linha>[] = [
    { titulo: "Produto", celula: (l) => l.nome },
    { titulo: "Unidade", celula: (l) => l.unidade ?? "" },
    { titulo: "Marca", celula: (l) => l.marca ?? "" },
    { titulo: "Setor", celula: (l) => l.setor ?? "" },
    { titulo: "Sistema", celula: (l) => quantidade(l.sistema), alinhar: "direita" },
    { titulo: "Contado", celula: (l) => (l.contadoNumero === null ? "______" : quantidade(l.contadoNumero)), alinhar: "direita" },
    { titulo: "Diferença", celula: (l) => (l.contadoNumero === null ? "" : quantidade(diferenca({ sistema: l.sistema, contado: l.contadoNumero })!)), alinhar: "direita" },
    { titulo: "Custo", celula: (l) => formatarMoeda(l.custo), alinhar: "direita" },
    { titulo: "Valor da diferença", celula: (l) => (l.contadoNumero === null ? "" : formatarMoeda((l.contadoNumero - l.sistema) * l.custo)), alinhar: "direita" },
  ];

  return (
    <TelaModulo
      titulo={`Balanço nº ${balanco.numero} · ${balanco.depositoNome}`}
      icone={ICONE_BALANCO}
      acoes={
        <>
          <Badge tom={TOM_STATUS[balanco.status]}>{ROTULO_STATUS[balanco.status]}</Badge>
          <Link href="/balanco">
            <Button tamanho="sm" variante="ghost">
              Voltar
            </Button>
          </Link>
          {aberto && (
            <Button tamanho="sm" variante="outline" onClick={() => setFolha(true)} disabled={visiveis.length === 0}>
              Folha de contagem
            </Button>
          )}
          <Button tamanho="sm" variante="outline" onClick={() => setRelatorio(true)} disabled={linhas.length === 0}>
            Relatório
          </Button>
          {editavel && (
            <>
              <Button tamanho="sm" variante="outline" onClick={() => void salvar()} disabled={enviando || invalida}>
                Salvar
              </Button>
              <Button tamanho="sm" onClick={() => setConfirmando("efetivar")} disabled={enviando || invalida || mudou || totais.contados === 0} title={mudou ? "Salve a contagem antes de efetivar" : undefined}>
                Efetivar
              </Button>
            </>
          )}
        </>
      }
    >
      {aviso && <p role="status" className="text-sm text-success">{aviso}</p>}
      {erro && <p role="alert" className="text-sm text-danger">{erro}</p>}
      {!aberto && balanco.efetivadoEm && (
        <p className="text-sm text-muted">
          Efetivado por {balanco.efetivadoPorNome} em {quando(balanco.efetivadoEm)}.
        </p>
      )}

      <Card className="grid grid-cols-2 gap-3 text-sm md:grid-cols-4">
        <p>
          Contados<br />
          <strong className="text-lg tabular-nums">
            {totais.contados} de {totais.itens}
          </strong>
        </p>
        <p>
          Com diferença<br />
          <strong className="text-lg tabular-nums">{totais.comDiferenca}</strong>
        </p>
        <p>
          Sobra (pelo custo)<br />
          <strong className="text-lg tabular-nums text-success">{formatarMoeda(totais.sobra)}</strong>
        </p>
        <p>
          Falta (pelo custo)<br />
          <strong className="text-lg tabular-nums text-danger">{formatarMoeda(totais.falta)}</strong>
        </p>
      </Card>
      {totais.semCusto > 0 && <p className="text-xs text-warning">{totais.semCusto} produto(s) com diferença não têm custo: entram valendo R$ 0,00.</p>}

      {editavel && (
        <Card className="grid gap-2 md:grid-cols-2">
          <Input label="Descrição" value={titulo} maxLength={80} onChange={(e) => {
            setTitulo(e.target.value);
            setMudou(true);
          }} />
          <Select label="Incluir produto" value="" onChange={(e) => e.target.value && incluir([e.target.value])}>
            <option value="">Procure pelo nome</option>
            {produtos
              .filter((p) => p.ativo && !ids.includes(p.id))
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nome}
                </option>
              ))}
          </Select>
          <div className="flex flex-wrap gap-2 md:col-span-2">
            <Button tamanho="sm" variante="outline" onClick={() => incluir(produtos.filter((p) => posicoes[p.id]?.[balanco.depositoId]).map((p) => p.id))}>
              Incluir tudo que tem saldo aqui
            </Button>
            <Button tamanho="sm" variante="ghost" onClick={() => void salvar(true)} disabled={enviando || invalida || ids.length === 0}>
              Atualizar saldos do sistema
            </Button>
            <Button tamanho="sm" variante="ghost" onClick={() => setConfirmando("cancelar")}>
              Cancelar balanço
            </Button>
          </div>
        </Card>
      )}

      {linhas.length > 0 && (
        <Card className="flex flex-col gap-2">
          <div className="flex flex-wrap gap-2">
            <div className="min-w-48 flex-1">
              <Input aria-label="Procurar produto ou código de barras" placeholder="Produto ou código de barras" value={busca} onChange={(e) => setBusca(e.target.value)} />
            </div>
            <div className="w-44">
              <Select value={visao} onChange={(e) => setVisao(e.target.value as Visao)}>
                <option value="todos">Todos</option>
                <option value="pendentes">Falta contar</option>
                <option value="diferenca">Com diferença</option>
              </Select>
            </div>
          </div>
          <ul className="divide-y divide-border">
            {visiveis.map((l) => {
              const d = diferenca({ sistema: l.sistema, contado: l.contadoNumero });
              return (
                <li key={l.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                  <div className="min-w-40 flex-1">
                    <p className="font-medium">{l.nome}</p>
                    <p className="text-xs text-muted">
                      Sistema: {quantidade(l.sistema, l.unidade)}
                      {d !== null && d !== 0 && <span className={d > 0 ? "text-success" : "text-danger"}> · {d > 0 ? "sobra" : "falta"} {quantidade(Math.abs(d))}</span>}
                    </p>
                  </div>
                  <div className="w-28">
                    <Input
                      aria-label={`Contado de ${l.nome}`}
                      inputMode="decimal"
                      placeholder="Contado"
                      disabled={!editavel}
                      value={contagem[l.id] ?? ""}
                      onChange={(e) => {
                        setContagem((c) => ({ ...c, [l.id]: e.target.value }));
                        setMudou(true);
                      }}
                    />
                  </div>
                  {editavel && (
                    <button type="button" aria-label={`Tirar ${l.nome} do balanço`} className="flex size-11 items-center justify-center rounded-lg text-muted hover:text-danger" onClick={() => {
                      setIds((atual) => atual.filter((x) => x !== l.id));
                      setMudou(true);
                    }}>
                      ×
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      )}
      {linhas.length === 0 && <Card className="text-sm text-muted">Inclua os produtos que vai contar.</Card>}

      {confirmando && (
        <Modal titulo={confirmando === "efetivar" ? "Efetivar balanço?" : "Cancelar balanço?"} onFechar={() => setConfirmando(null)}>
          <div className="flex flex-col gap-3">
            <p className="text-sm">
              {confirmando === "efetivar"
                ? `O estoque de ${totais.comDiferenca} produto(s) será acertado. ${totais.pendentes > 0 ? `${totais.pendentes} ainda sem contagem ficam como estão. ` : ""}Depois de efetivado não dá para desfazer; só com outro balanço.`
                : "A contagem fica no histórico e nada muda no estoque."}
            </p>
            <div className="flex gap-3">
              <Button variante="outline" className="flex-1" onClick={() => setConfirmando(null)}>
                Voltar
              </Button>
              <Button
                className="flex-1"
                disabled={enviando}
                onClick={() =>
                  void (confirmando === "efetivar"
                    ? executar(
                        () => efetivarBalanco(id, balanco.versao),
                        (b) => {
                          aplicar(b);
                          setAviso("Balanço efetivado. O estoque foi acertado.");
                        },
                      )
                    : executar(
                        () => cancelarBalanco(id, balanco.versao),
                        async () => {
                          const r = await obterBalanco(id);
                          if (r.ok) aplicar(r.dados);
                        },
                      ))
                }
              >
                {enviando ? "Aguarde…" : confirmando === "efetivar" ? "Efetivar" : "Cancelar balanço"}
              </Button>
            </div>
          </div>
        </Modal>
      )}
      {folha && (
        <Relatorio<Linha>
          titulo={`Folha de contagem · balanço nº ${balanco.numero}`}
          subtitulo={`${balanco.depositoNome} · ${titulo || "Sem descrição"} · ${visiveis.length} produtos · Contado por: ______________  Data: ___/___/_____`}
          colunas={[
            { titulo: "Produto", celula: (l) => l.nome },
            { titulo: "Código de barras", celula: (l) => l.codigoBarras[0] ?? "" },
            { titulo: "Marca", celula: (l) => l.marca ?? "", oculta: true },
            { titulo: "Setor", celula: (l) => l.setor ?? "" },
            { titulo: "Unidade", celula: (l) => l.unidade ?? "" },
            { titulo: "Saldo no sistema", celula: (l) => quantidade(l.sistema, l.unidade), alinhar: "direita", oculta: true },
            { titulo: "Contado", celula: () => <span className="inline-block w-28 border-b border-current">&nbsp;</span>, alinhar: "direita" },
          ]}
          linhas={[...visiveis].sort((a, b) => (a.setor ?? "").localeCompare(b.setor ?? "", "pt-BR") || a.nome.localeCompare(b.nome, "pt-BR"))}
          onFechar={() => setFolha(false)}
        />
      )}
      {relatorio && (
        <Relatorio
          titulo={`Balanço nº ${balanco.numero} · ${balanco.depositoNome}`}
          subtitulo={`${titulo || "Sem descrição"} · ${ROTULO_STATUS[balanco.status]} · aberto em ${quando(balanco.criadoEm)} por ${balanco.criadoPorNome}`}
          colunas={colunas}
          linhas={visiveis}
          resumo={
            <p className="text-sm">
              {totais.contados} de {totais.itens} contados · sobra {formatarMoeda(totais.sobra)} · falta {formatarMoeda(totais.falta)}
            </p>
          }
          onFechar={() => setRelatorio(false)}
        />
      )}
    </TelaModulo>
  );
}
