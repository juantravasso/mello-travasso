"use client";

import { useState, type FormEvent } from "react";
import { quantidade } from "@/components/estoque/LivroEstoque";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { lerNumero } from "@/lib/formatadores";
import { mensagemDeErro } from "@/lib/mensagemErroAcao";
import { movimentarEstoque } from "@/services/data/server/depositoActions";
import type { Deposito, Obra, ProdutoDoCatalogo, TipoMovimentacao } from "@/types";

export const TITULOS: Record<TipoMovimentacao, string> = {
  entrada: "Entrada avulsa",
  saida: "Saída avulsa",
  transferencia: "Transferir entre depósitos",
  destinar: "Destinar a um projeto",
  devolver: "Devolver ao estoque",
};

/** Uma janela para as cinco movimentações, com um ou vários produtos. */
export function ModalMovimentar({
  tipo,
  iniciais,
  produtos,
  depositos,
  posicoes,
  projetos,
  onFechar,
  onFeito,
}: {
  tipo: TipoMovimentacao;
  iniciais: string[];
  produtos: ProdutoDoCatalogo[];
  depositos: Deposito[];
  posicoes: Record<string, Record<string, number>>;
  projetos: Obra[];
  onFechar: () => void;
  onFeito: (mensagem: string) => void;
}) {
  const ativos = depositos.filter((d) => d.ativo);
  const [depositoId, setDepositoId] = useState(ativos.find((d) => d.padrao)?.id ?? ativos[0]?.id ?? "");
  const [destinoId, setDestinoId] = useState("");
  const [obraId, setObraId] = useState("");
  const [observacao, setObservacao] = useState("");
  const [linhas, setLinhas] = useState(() => iniciais.map((produtoId) => ({ produtoId, quantidade: "" })));
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const porId = new Map(produtos.map((p) => [p.id, p]));
  const comProjeto = tipo === "destinar" || tipo === "devolver";
  const tiraDoDeposito = tipo === "saida" || tipo === "transferencia" || tipo === "destinar";
  const preenchidas = linhas.filter((l) => l.quantidade.trim() !== "");
  const invalida = preenchidas.some((l) => !(lerNumero(l.quantidade) > 0));
  const pronto = preenchidas.length > 0 && !invalida && depositoId !== "" && (!comProjeto || obraId !== "") && (tipo !== "transferencia" || destinoId !== "");

  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (!pronto || enviando) return;
    setEnviando(true);
    setErro(null);
    try {
      const r = await movimentarEstoque({
        tipo,
        depositoId,
        destinoId: tipo === "transferencia" ? destinoId : undefined,
        obraId: comProjeto ? obraId : undefined,
        observacao: observacao.trim() || undefined,
        linhas: preenchidas.map((l) => ({ produtoId: l.produtoId, quantidade: lerNumero(l.quantidade) })),
      });
      if (r.ok) onFeito(`${TITULOS[tipo]}: ${r.dados} ${r.dados === 1 ? "produto lançado" : "produtos lançados"}.`);
      else setErro(r.mensagem);
    } catch (falha) {
      setErro(mensagemDeErro(falha));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Modal titulo={TITULOS[tipo]} tamanho="lg" onFechar={() => !enviando && onFechar()}>
      <form onSubmit={(e) => void enviar(e)} className="flex flex-col gap-3">
        {comProjeto && (
          <Select label="Projeto" value={obraId} onChange={(e) => setObraId(e.target.value)}>
            <option value="">Escolha o projeto</option>
            {projetos.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nome}
              </option>
            ))}
          </Select>
        )}
        <Select label={tipo === "entrada" || tipo === "devolver" ? "Entra no depósito" : "Sai do depósito"} value={depositoId} onChange={(e) => setDepositoId(e.target.value)}>
          {ativos.map((d) => (
            <option key={d.id} value={d.id}>
              {d.nome}
            </option>
          ))}
        </Select>
        {tipo === "transferencia" && (
          <Select label="Para o depósito" value={destinoId} onChange={(e) => setDestinoId(e.target.value)}>
            <option value="">{ativos.length < 2 ? "Cadastre outro depósito na aba Depósitos" : "Escolha o destino"}</option>
            {ativos
              .filter((d) => d.id !== depositoId)
              .map((d) => (
                <option key={d.id} value={d.id}>
                  {d.nome}
                </option>
              ))}
          </Select>
        )}

        <ul className="flex flex-col gap-2">
          {linhas.map((l) => {
            const p = porId.get(l.produtoId);
            if (!p) return null;
            const saldo = posicoes[p.id]?.[depositoId] ?? 0;
            return (
              <li key={p.id} className="flex items-end gap-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{p.nome}</p>
                  <p className="text-xs text-muted">
                    No depósito: {quantidade(saldo, p.unidade)}
                    {tiraDoDeposito && lerNumero(l.quantidade) > saldo && <span className="text-danger"> · passa do saldo</span>}
                  </p>
                </div>
                <div className="w-28">
                  <Input
                    aria-label={`Quantidade de ${p.nome}`}
                    inputMode="decimal"
                    placeholder="Qtde"
                    value={l.quantidade}
                    onChange={(e) => setLinhas((atual) => atual.map((x) => (x.produtoId === l.produtoId ? { ...x, quantidade: e.target.value } : x)))}
                  />
                </div>
                <button type="button" aria-label={`Tirar ${p.nome} da lista`} className="flex size-11 items-center justify-center rounded-lg text-muted hover:text-danger" onClick={() => setLinhas((atual) => atual.filter((x) => x.produtoId !== l.produtoId))}>
                  ×
                </button>
              </li>
            );
          })}
        </ul>
        <Select label="Incluir produto" value="" onChange={(e) => e.target.value && setLinhas((atual) => [...atual, { produtoId: e.target.value, quantidade: "" }])}>
          <option value="">Procure pelo nome</option>
          {produtos
            .filter((p) => p.ativo && !linhas.some((l) => l.produtoId === p.id))
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.nome}
              </option>
            ))}
        </Select>
        <Input label="Observação (opcional)" value={observacao} onChange={(e) => setObservacao(e.target.value)} maxLength={500} />

        {erro && (
          <p role="alert" className="text-sm text-danger">
            {erro}
          </p>
        )}
        <div className="flex gap-3">
          <Button type="button" variante="outline" className="flex-1" onClick={onFechar} disabled={enviando}>
            Voltar
          </Button>
          <Button type="submit" className="flex-1" disabled={!pronto || enviando}>
            {enviando ? "Lançando…" : "Lançar"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
