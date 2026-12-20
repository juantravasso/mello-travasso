"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Relatorio } from "@/components/erp/Relatorio";
import { TelaModulo } from "@/components/erp/TelaModulo";
import { FolhaA4, type ConteudoEtiqueta } from "@/components/etiquetas/FolhasEtiquetas";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { codigoDaEtiqueta, copiasDaCompra, paginar, POSICOES } from "@/lib/erp/etiqueta";
import { formatarData, formatarMoeda, hojeISO } from "@/lib/formatadores";
import { mensagemDeErro } from "@/lib/mensagemErroAcao";
import { obterCompra } from "@/services/data/server/comprasActions";
import { listarCatalogoProdutos } from "@/services/data/server/estoqueActions";
import type { ProdutoDoCatalogo } from "@/types";

export const ICONE_ETIQUETA = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 3h8l10 10-8 8L3 11zM7.5 7.5h.01" />
  </svg>
);

const OPCOES: { chave: keyof ConteudoEtiqueta; rotulo: string }[] = [
  { chave: "preco", rotulo: "Preço de venda" },
  { chave: "barras", rotulo: "Código de barras" },
  { chave: "codigo", rotulo: "Código interno" },
  { chave: "marca", rotulo: "Marca" },
  { chave: "data", rotulo: "Data" },
];
const PADRAO: ConteudoEtiqueta = { preco: true, barras: true, codigo: true, marca: false, data: false };
const CHAVE_CONTEUDO = "etiquetas:conteudo";

/** O que mostrar fica guardado neste computador. */
function conteudoSalvo(): ConteudoEtiqueta {
  try {
    return { ...PADRAO, ...(JSON.parse(localStorage.getItem(CHAVE_CONTEUDO) ?? "{}") as Partial<ConteudoEtiqueta>) };
  } catch {
    return PADRAO;
  }
}

export function TelaEtiquetas({ compraId }: { compraId?: string }) {
  const [produtos, setProdutos] = useState<ProdutoDoCatalogo[] | null>(null);
  /** produtoId -> cópias, na ordem em que entraram. */
  const [escolhidos, setEscolhidos] = useState<ReadonlyMap<string, number>>(new Map());
  const [busca, setBusca] = useState("");
  const [categoria, setCategoria] = useState("");
  const [conteudo, setConteudo] = useState<ConteudoEtiqueta>(conteudoSalvo);
  const [pular, setPular] = useState(0);
  const [relatorio, setRelatorio] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    const falhar = (e: unknown) => setErro(mensagemDeErro(e));
    void listarCatalogoProdutos()
      .then((lista) => setProdutos(lista.filter((p) => p.ativo)))
      .catch(falhar);
    if (compraId) {
      void obterCompra(compraId)
        .then((r) => {
          if (!r.ok) return setErro(r.mensagem);
          if (!r.dados) return setErro("Compra não encontrada.");
          const copias = copiasDaCompra(r.dados.itens);
          setEscolhidos(copias);
          setAviso(`Compra nº ${r.dados.numero}: ${copias.size} ${copias.size === 1 ? "produto" : "produtos"}, uma etiqueta por unidade.`);
        })
        .catch(falhar);
    }
  }, [compraId]);

  if (!produtos) return <p className={erro ? "text-sm text-danger" : "text-sm text-muted"}>{erro ?? "Carregando…"}</p>;

  const porId = new Map(produtos.map((p) => [p.id, p]));
  const lista = [...escolhidos].flatMap(([id, copias]) => (porId.has(id) ? [{ produto: porId.get(id)!, copias }] : []));
  const etiquetas = lista.flatMap((l) => Array<ProdutoDoCatalogo>(l.copias).fill(l.produto));
  const folhas = paginar(etiquetas, pular);
  const hoje = formatarData(hojeISO());
  const semPreco = conteudo.preco ? lista.filter((l) => l.produto.precoVenda === undefined) : [];
  const semCodigo = conteudo.barras ? lista.filter((l) => !codigoDaEtiqueta(l.produto.codigoBarras, l.produto.sku)) : [];
  const incompletos = produtos.filter((p) => p.precoVenda === undefined || !codigoDaEtiqueta(p.codigoBarras, p.sku));

  const termo = busca.trim().toLocaleLowerCase("pt-BR");
  const achados = termo
    ? produtos.filter((p) => !escolhidos.has(p.id) && [p.nome, p.sku, p.codigoBarras, p.marca, p.referencia].some((v) => v?.toLocaleLowerCase("pt-BR").includes(termo))).slice(0, 8)
    : [];
  const categorias = [...new Set(produtos.flatMap((p) => (p.categoria ? [p.categoria] : [])))].sort((a, b) => a.localeCompare(b, "pt-BR"));

  function incluir(novos: ProdutoDoCatalogo[]) {
    setEscolhidos((atual) => {
      const m = new Map(atual);
      for (const p of novos) if (!m.has(p.id)) m.set(p.id, 1);
      return m;
    });
  }
  function copiar(id: string, copias: number) {
    setEscolhidos((atual) => new Map(atual).set(id, Math.min(999, Math.max(1, Math.trunc(copias) || 1))));
  }
  function mostrar(chave: keyof ConteudoEtiqueta, valor: boolean) {
    const novo = { ...conteudo, [chave]: valor };
    setConteudo(novo);
    try {
      localStorage.setItem(CHAVE_CONTEUDO, JSON.stringify(novo));
    } catch {
      // Sem armazenamento: vale só nesta tela.
    }
  }

  return (
    <TelaModulo
      titulo="Etiquetas"
      icone={ICONE_ETIQUETA}
      acoes={
        <>
          <Button tamanho="sm" onClick={() => window.print()} disabled={etiquetas.length === 0}>
            Imprimir {etiquetas.length > 0 ? `${etiquetas.length} (${folhas.length} ${folhas.length === 1 ? "folha" : "folhas"})` : ""}
          </Button>
          <Button tamanho="sm" variante="outline" onClick={() => setRelatorio(true)} disabled={incompletos.length === 0}>
            Relatório
          </Button>
        </>
      }
    >
      {aviso && <p role="status" className="text-sm text-success">{aviso}</p>}
      {erro && <p role="alert" className="text-sm text-danger">{erro}</p>}

      <Card className="flex flex-col gap-2">
        <Input label="Incluir produto" placeholder="Nome, código, código de barras ou marca" value={busca} onChange={(e) => setBusca(e.target.value)} />
        {achados.length > 0 && (
          <ul className="flex flex-col divide-y divide-border">
            {achados.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  className="flex min-h-11 w-full items-center justify-between gap-2 text-left text-sm hover:text-primary"
                  onClick={() => {
                    incluir([p]);
                    setBusca("");
                  }}
                >
                  <span>{p.nome}</span>
                  <span className="whitespace-nowrap text-muted">{p.precoVenda !== undefined ? formatarMoeda(p.precoVenda) : "sem preço"}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap items-end gap-2">
          {categorias.length > 0 && (
            <div className="min-w-48">
              <Select
                label="Incluir uma categoria"
                value={categoria}
                onChange={(e) => {
                  setCategoria("");
                  if (e.target.value) incluir(produtos.filter((p) => p.categoria === e.target.value));
                }}
              >
                <option value="">Escolha</option>
                {categorias.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            </div>
          )}
          <Button variante="outline" tamanho="sm" onClick={() => incluir(produtos.filter((p) => p.saldoTotal > 0))}>
            Todos com saldo
          </Button>
          {lista.length > 0 && (
            <Button variante="ghost" tamanho="sm" onClick={() => setEscolhidos(new Map())}>
              Remover todos
            </Button>
          )}
        </div>
      </Card>

      {produtos.length === 0 && (
        <Card className="text-sm">
          Nenhum produto ativo.{" "}
          <Link href="/produtos" className="text-primary underline">
            Cadastrar produtos
          </Link>
        </Card>
      )}

      {lista.length > 0 && (
        <Card className="flex flex-col divide-y divide-border">
          {lista.map(({ produto, copias }) => (
            <div key={produto.id} className="flex items-center gap-2 py-1.5">
              <span className="min-w-0 flex-1 text-sm">{produto.nome}</span>
              <div className="w-20">
                <Input aria-label={`Cópias de ${produto.nome}`} type="number" min={1} max={999} value={copias} onChange={(e) => copiar(produto.id, Number(e.target.value))} />
              </div>
              <button
                type="button"
                aria-label={`Remover ${produto.nome}`}
                className="min-h-9 px-1 text-xs text-muted hover:text-danger"
                onClick={() =>
                  setEscolhidos((a) => {
                    const m = new Map(a);
                    m.delete(produto.id);
                    return m;
                  })
                }
              >
                Remover
              </button>
            </div>
          ))}
        </Card>
      )}
      {semPreco.length > 0 && <p className="text-sm text-warning">{semPreco.length} sem preço de venda: a etiqueta sai sem valor. Preencha em Produtos.</p>}
      {semCodigo.length > 0 && <p className="text-sm text-warning">{semCodigo.length} sem código de barras nem código interno: a etiqueta sai sem barras.</p>}

      <Card className="flex flex-col gap-3">
        <fieldset className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <legend className="mb-1 font-medium">Na etiqueta (o nome sai sempre)</legend>
          {OPCOES.map((o) => (
            <label key={o.chave} className="flex min-h-8 items-center gap-1.5">
              <input type="checkbox" checked={conteudo[o.chave]} onChange={(e) => mostrar(o.chave, e.target.checked)} />
              {o.rotulo}
            </label>
          ))}
        </fieldset>
        <div className="max-w-60">
          <Input label="Começar na posição (folha já usada)" type="number" min={1} max={POSICOES.length} value={pular + 1} onChange={(e) => setPular(Math.min(POSICOES.length - 1, Math.max(0, Math.trunc(Number(e.target.value)) - 1 || 0)))} />
        </div>
        <p className="text-xs text-muted">Etiqueta 75 × 45 mm, 15 por folha A4. Na janela de impressão use escala 100% e desligue cabeçalho e rodapé.</p>
      </Card>

      {folhas.length > 0 && (
        <div className="flex flex-wrap gap-3 overflow-x-auto">
          {folhas.map((posicoes, i) => (
            <figure key={i}>
              <figcaption className="text-xs text-muted">
                Folha {i + 1} de {folhas.length}
              </figcaption>
              <div className="w-fit border border-border" style={{ zoom: 0.4 }}>
                <FolhaA4 posicoes={posicoes} conteudo={conteudo} hoje={hoje} />
              </div>
            </figure>
          ))}
        </div>
      )}

      {folhas.length > 0 &&
        !relatorio &&
        createPortal(
          <div className="folha-etiquetas">
            <style>{`@media print { @page { size: A4 portrait; margin: 0; } html, body { background: #fff !important; margin: 0 !important; padding: 0 !important; } }`}</style>
            {folhas.map((posicoes, i) => (
              <FolhaA4 key={i} posicoes={posicoes} conteudo={conteudo} hoje={hoje} />
            ))}
          </div>,
          document.body,
        )}

      {relatorio && (
        <Relatorio
          titulo="Produtos sem preço ou sem código"
          subtitulo={`${incompletos.length} ${incompletos.length === 1 ? "produto ativo" : "produtos ativos"}`}
          colunas={[
            { titulo: "Produto", celula: (p: ProdutoDoCatalogo) => p.nome },
            { titulo: "Categoria", celula: (p) => p.categoria ?? "" },
            { titulo: "Saldo", celula: (p) => p.saldoTotal.toLocaleString("pt-BR"), alinhar: "direita" },
            { titulo: "Preço de venda", celula: (p) => (p.precoVenda !== undefined ? formatarMoeda(p.precoVenda) : "falta"), alinhar: "direita" },
            { titulo: "Código", celula: (p) => p.codigoBarras || p.sku || "falta" },
          ]}
          linhas={incompletos}
          onFechar={() => setRelatorio(false)}
        />
      )}
    </TelaModulo>
  );
}
