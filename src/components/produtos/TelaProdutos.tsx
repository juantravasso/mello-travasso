"use client";

import { BotaoRelatorio } from "@/components/relatorios/RelatorioDoCatalogo";
import { useCallback, useEffect, useMemo, useState } from "react";
import { FormularioProduto } from "@/components/produtos/FormularioProduto";
import { TelaModulo } from "@/components/erp/TelaModulo";
import { ThOrdenavel } from "@/components/erp/ThOrdenavel";
import { useStatusPlano } from "@/components/layout/StatusPlanoContext";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { useCursorTabela } from "@/hooks/useCursorTabela";
import { FILTROS_PRODUTO, filtrarProdutos, margemDoPreco, type FiltrosProduto, type OrdemProduto, type SituacaoProduto } from "@/lib/erp/produto";
import { formatarData, formatarMoeda } from "@/lib/formatadores";
import { estoqueRepositorio } from "@/services/data";
import type { ProdutoDoCatalogo } from "@/types";

const ICONE = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 8 12 3 3 8v8l9 5 9-5Z" />
    <path d="m3 8 9 5 9-5M12 13v8" />
  </svg>
);

const quantidade = (p: ProdutoDoCatalogo) => p.saldoTotal.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
const dinheiro = (v: number | undefined) => (v === undefined ? "—" : formatarMoeda(v));
function margemAtual(p: ProdutoDoCatalogo) {
  const m = p.precoVenda === undefined ? undefined : margemDoPreco(p.ultimoCusto, p.precoVenda);
  return m === undefined ? "—" : `${m.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
}

/** Cadastro de produtos no padrão do ERP: busca e filtros, tabela ordenável, teclado e edição em janela. */
export function TelaProdutos() {
  const { somenteLeitura } = useStatusPlano();
  const [produtos, setProdutos] = useState<ProdutoDoCatalogo[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [falhou, setFalhou] = useState(false);
  const [filtros, setFiltros] = useState<FiltrosProduto>(FILTROS_PRODUTO);
  // null = janela fechada; "novo" = cadastrando.
  const [editando, setEditando] = useState<ProdutoDoCatalogo | "novo" | null>(null);
  const definir = (mudanca: Partial<FiltrosProduto>) => setFiltros((f) => ({ ...f, ...mudanca }));

  const recarregar = useCallback(async () => {
    setFalhou(false);
    try {
      setProdutos(await estoqueRepositorio.listarCatalogo());
    } catch {
      setFalhou(true);
    } finally {
      setCarregando(false);
    }
  }, []);
  useEffect(() => {
    void recarregar();
  }, [recarregar]);

  const visiveis = useMemo(() => filtrarProdutos(produtos, filtros), [produtos, filtros]);
  const opcoes = (chave: "categoria" | "marca") => [...new Set(produtos.flatMap((p) => p[chave] ?? []))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  const cursor = useCursorTabela(visiveis.length, (i) => {
    const p = visiveis[i];
    if (p) setEditando(p);
  });

  const th = (rotulo: string, chave: OrdemProduto, alinhar?: "direita") => (
    <ThOrdenavel rotulo={rotulo} ativa={filtros.ordem === chave} direcao={filtros.direcao} alinhar={alinhar} aoOrdenar={() => definir(filtros.ordem === chave ? { direcao: filtros.direcao === "asc" ? "desc" : "asc" } : { ordem: chave, direcao: "asc" })} />
  );

  return (
    <TelaModulo
      titulo="Produtos"
      icone={ICONE}
      acoes={
        <>
          <Button tamanho="sm" onClick={() => setEditando("novo")} disabled={somenteLeitura} title={somenteLeitura ? "Somente leitura: seu teste ou assinatura não está ativo." : undefined}>
            + Novo produto
          </Button>
          <BotaoRelatorio chave="produtos" />
        </>
      }
    >
      <Card className="grid grid-cols-2 gap-x-3 gap-y-2 p-3 md:grid-cols-5">
        <div className="col-span-2">
          <Input label="Buscar" value={filtros.texto} onChange={(e) => definir({ texto: e.target.value })} placeholder="Nome, código, referência, código de barras, NCM…" />
        </div>
        <Select label="Categoria" value={filtros.categoria} onChange={(e) => definir({ categoria: e.target.value })}>
          <option value="">Todas</option>
          {opcoes("categoria").map((v) => (
            <option key={v} value={v}>
              {v}
            </option>
          ))}
        </Select>
        <Select label="Marca" value={filtros.marca} onChange={(e) => definir({ marca: e.target.value })}>
          <option value="">Todas</option>
          {opcoes("marca").map((v) => (
            <option key={v} value={v}>
              {v}
            </option>
          ))}
        </Select>
        <Select label="Situação" value={filtros.situacao} onChange={(e) => definir({ situacao: e.target.value as SituacaoProduto })}>
          <option value="ativos">Ativos</option>
          <option value="inativos">Inativos</option>
          <option value="todos">Todos</option>
        </Select>
      </Card>

      {falhou && (
        <p role="alert" className="flex flex-wrap items-center gap-2 rounded-lg border border-danger bg-danger-bg px-3 py-2 text-sm text-danger">
          Não foi possível buscar os produtos.
          <Button tamanho="sm" variante="outline" onClick={() => void recarregar()}>
            Tentar de novo
          </Button>
        </p>
      )}

      <p className="text-sm text-muted">
        {carregando ? "Buscando produtos…" : `${visiveis.length} de ${produtos.length} produto${produtos.length === 1 ? "" : "s"}. Duplo clique edita; ↑ ↓ e Enter funcionam no teclado.`}
      </p>

      {!carregando && !falhou && visiveis.length === 0 && (
        <Card className="text-sm text-muted">{produtos.length === 0 ? "Nenhum produto ainda. Eles entram sozinhos pelas compras, ou cadastre o primeiro em “+ Novo produto”." : "Nenhum produto com esses filtros."}</Card>
      )}

      {visiveis.length > 0 && (
        <>
          <Card className="hidden overflow-x-auto p-0 md:block">
            <table className="w-full text-sm">
              <thead className="bg-surface-2 text-xs text-muted">
                <tr>
                  {th("Código", "codigo")}
                  {th("Nome comercial", "nome")}
                  <th className="px-1.5 py-2 text-left font-semibold">Un.</th>
                  {th("Estoque", "estoque", "direita")}
                  {th("Última compra", "ultimaCompra")}
                  {th("Último custo", "custo", "direita")}
                  <th className="px-1.5 py-2 text-right font-semibold">Margem</th>
                  {th("Preço", "preco", "direita")}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {visiveis.map((p, i) => (
                  <tr key={p.id} onClick={() => cursor.setAtiva(i)} onDoubleClick={() => setEditando(p)} aria-selected={cursor.ativa === i} className={`cursor-pointer ${cursor.ativa === i ? "bg-surface-2" : "hover:bg-surface-2"}`}>
                    <td className="px-1.5 py-2 text-muted">{p.sku ?? "—"}</td>
                    <td className="px-1.5 py-2">
                      <button type="button" onClick={() => setEditando(p)} className="text-left font-medium hover:text-primary">
                        {p.nome}
                      </button>
                      {!p.ativo && <Badge tom="neutral">Inativo</Badge>}
                    </td>
                    <td className="px-1.5 py-2 text-muted">{p.unidade ?? "—"}</td>
                    <td className="px-1.5 py-2 text-right tabular-nums">
                      {p.estoqueMinimo !== undefined && p.saldoTotal < p.estoqueMinimo && <Badge tom="warning">Baixo</Badge>} {quantidade(p)}
                    </td>
                    <td className="px-1.5 py-2 text-muted">{p.ultimaCompra ? formatarData(p.ultimaCompra) : "—"}</td>
                    <td className="px-1.5 py-2 text-right tabular-nums">{dinheiro(p.ultimoCusto)}</td>
                    <td className="px-1.5 py-2 text-right tabular-nums">{margemAtual(p)}</td>
                    <td className="px-1.5 py-2 text-right font-semibold tabular-nums">{dinheiro(p.precoVenda)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>

          <div className="flex flex-col gap-2 md:hidden">
            {visiveis.map((p) => (
              <button key={p.id} type="button" onClick={() => setEditando(p)} className="text-left">
                <Card className="flex items-center gap-3 p-3">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{p.nome}</span>
                    <span className="block text-sm text-muted">
                      {quantidade(p)} {p.unidade ?? ""} · custo {dinheiro(p.ultimoCusto)}
                    </span>
                  </span>
                  <span className="font-semibold tabular-nums">{dinheiro(p.precoVenda)}</span>
                </Card>
              </button>
            ))}
          </div>
        </>
      )}

      {editando && (
        <Modal titulo={editando === "novo" ? "Novo produto" : "Editar produto"} tamanho="lg" onFechar={() => setEditando(null)}>
          <FormularioProduto
            produto={editando === "novo" ? undefined : editando}
            existentes={produtos}
            somenteLeitura={somenteLeitura}
            aoCancelar={() => setEditando(null)}
            aoSalvar={() => {
              setEditando(null);
              void recarregar();
            }}
          />
        </Modal>
      )}
    </TelaModulo>
  );
}
