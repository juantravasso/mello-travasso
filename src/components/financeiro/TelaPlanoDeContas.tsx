"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { TabelaCadastro, type Coluna } from "@/components/erp/TabelaCadastro";
import { TelaModulo } from "@/components/erp/TelaModulo";
import { useAcesso } from "@/components/layout/AcessoContext";
import { useStatusPlano } from "@/components/layout/StatusPlanoContext";
import { Autocomplete } from "@/components/ui/Autocomplete";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { LINHAS_DRE, nomeDaLinhaDre } from "@/lib/erp/dre";
import { mensagemDeErro } from "@/lib/mensagemErroAcao";
import { listarPlanoDeContas, salvarContaDoPlano } from "@/services/data/server/planoContasActions";
import type { ContaPlano, TipoConta } from "@/types";

const ICONE = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
    <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />
  </svg>
);

type Linha = ContaPlano & { id: string };

const COLUNAS: Coluna<Linha>[] = [
  { titulo: "Código", celula: (c) => <span className="tabular-nums text-muted">{c.codigo}</span> },
  { titulo: "Conta", celula: (c) => c.nome },
  { titulo: "Grupo", celula: (c) => c.grupo || "Sem grupo" },
  { titulo: "Linha do DRE", celula: (c) => nomeDaLinhaDre(c.linhaDre) },
  { titulo: "Situação", celula: (c) => (c.ativo ? "Ativa" : <Badge tom="neutral">Desativada</Badge>) },
];

/** Plano de contas no padrão do ERP: contas a pagar e a receber com código, grupo e linha do DRE. */
export function TelaPlanoDeContas() {
  const [tipo, setTipo] = useState<TipoConta>("pagar");
  const [contas, setContas] = useState<ContaPlano[] | null>(null);
  const [falhou, setFalhou] = useState(false);
  const [busca, setBusca] = useState("");
  const [editando, setEditando] = useState<ContaPlano | "nova" | null>(null);
  const { somenteLeitura } = useStatusPlano();
  const dono = useAcesso().pessoa.papel === "dono";
  const bloqueado = somenteLeitura || !dono;

  const recarregar = useCallback(async () => {
    setFalhou(false);
    try {
      setContas(await listarPlanoDeContas(tipo));
    } catch {
      setFalhou(true);
    }
  }, [tipo]);
  useEffect(() => {
    void recarregar();
  }, [recarregar]);

  const termo = busca.trim().toLowerCase();
  // Ao trocar de lado, a lista do outro não pode aparecer enquanto a nova não chega.
  const daAba = contas?.filter((c) => c.tipo === tipo);
  const carregando = !daAba || (contas!.length > 0 && daAba.length === 0);
  const linhas: Linha[] = (daAba ?? []).filter((c) => !termo || `${c.codigo} ${c.nome} ${c.grupo}`.toLowerCase().includes(termo)).map((c) => ({ ...c, id: c.chave }));

  return (
    <TelaModulo
      titulo="Plano de contas"
      icone={ICONE}
      acoes={
        <Button tamanho="sm" onClick={() => setEditando("nova")} disabled={bloqueado} title={bloqueado ? "Só o dono da empresa, com o plano ativo, muda o plano de contas." : undefined}>
          + Nova conta
        </Button>
      }
    >
      <Card className="flex flex-col gap-3 p-3 sm:flex-row sm:items-end">
        <div className="inline-flex self-start rounded-lg border border-border bg-surface p-1 sm:self-end">
          {(["pagar", "receber"] as const).map((t) => (
            <button key={t} type="button" aria-pressed={tipo === t} onClick={() => setTipo(t)} className={`rounded-md px-4 py-1.5 text-sm font-medium ${tipo === t ? "bg-primary text-primary-foreground" : "text-muted hover:text-foreground"}`}>
              {t === "pagar" ? "A pagar" : "A receber"}
            </button>
          ))}
        </div>
        <div className="flex-1">
          <Input label="Buscar" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Código, nome ou grupo…" />
        </div>
      </Card>

      {falhou && (
        <p role="alert" className="flex flex-wrap items-center gap-2 rounded-lg border border-danger bg-danger-bg px-3 py-2 text-sm text-danger">
          Não foi possível buscar o plano de contas.
          <Button tamanho="sm" variante="outline" onClick={() => void recarregar()}>
            Tentar de novo
          </Button>
        </p>
      )}
      {carregando && !falhou && <p className="text-sm text-muted">Buscando contas…</p>}
      {!carregando && linhas.length === 0 && <Card className="text-sm text-muted">Nenhuma conta com essa busca.</Card>}
      {linhas.length > 0 && (
        <TabelaCadastro
          linhas={linhas}
          colunas={COLUNAS}
          principal={1}
          aoAbrir={(c) => !bloqueado && setEditando(c)}
          cartao={(c) => (
            <button type="button" className="w-full text-left" onClick={() => !bloqueado && setEditando(c)}>
              <Card className="p-3">
                <span className="font-medium">
                  {c.codigo} · {c.nome}
                </span>
                <span className="block text-sm text-muted">
                  {c.grupo || "Sem grupo"}
                  {!c.ativo && " · desativada"}
                </span>
              </Card>
            </button>
          )}
        />
      )}

      {editando && (
        <Modal titulo={editando === "nova" ? "Nova conta" : `Editar conta ${editando.codigo}`} onFechar={() => setEditando(null)}>
          <FormularioConta
            conta={editando === "nova" ? undefined : editando}
            tipo={tipo}
            grupos={[...new Set((daAba ?? []).flatMap((c) => c.grupo || []))]}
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

function FormularioConta({ conta, tipo, grupos, aoSalvar, aoCancelar }: { conta?: ContaPlano; tipo: TipoConta; grupos: string[]; aoSalvar: () => void; aoCancelar: () => void }) {
  const [codigo, setCodigo] = useState(conta?.codigo ?? "");
  const [nome, setNome] = useState(conta?.nome ?? "");
  const [grupo, setGrupo] = useState(conta?.grupo ?? "");
  const [linhaDre, setLinhaDre] = useState(conta?.linhaDre ?? "");
  const [ativo, setAtivo] = useState(conta?.ativo ?? true);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  async function salvar(e: FormEvent) {
    e.preventDefault();
    setSalvando(true);
    setErro(null);
    try {
      const r = await salvarContaDoPlano({ chave: conta?.chave, tipo, codigo, nome, grupo, linhaDre, ativo });
      if (r.ok) aoSalvar();
      else setErro(r.mensagem);
    } catch (falha) {
      setErro(mensagemDeErro(falha));
    } finally {
      setSalvando(false);
    }
  }

  return (
    <form onSubmit={salvar} className="flex flex-col gap-3">
      <div className="grid grid-cols-[8rem_1fr] gap-3">
        <Input label="Código" value={codigo} onChange={(e) => setCodigo(e.target.value)} maxLength={12} placeholder="Automático" />
        <Input label="Nome" value={nome} onChange={(e) => setNome(e.target.value)} maxLength={80} autoFocus />
      </div>
      <Autocomplete label="Grupo" value={grupo} onChange={setGrupo} sugestoes={grupos} maxLength={60} />
      <Select label="Linha do DRE" value={linhaDre} onChange={(e) => setLinhaDre(e.target.value)}>
        <option value="">Sem classificação</option>
        {LINHAS_DRE.map((l) => (
          <option key={l.chave} value={l.chave}>
            {`${l.grupo} · ${l.nome}`}
          </option>
        ))}
      </Select>
      <p className="-mt-1 text-xs text-muted">Diz onde os lançamentos desta conta entram no resultado. Confirme a classificação com o contador.</p>
      <label className="flex items-center gap-2 text-sm font-medium">
        <input type="checkbox" className="size-4" checked={ativo} onChange={(e) => setAtivo(e.target.checked)} />
        Conta ativa
      </label>
      {!ativo && <p className="text-sm text-muted">Desativada, não aparece mais para escolher; o que já foi lançado nela continua.</p>}
      {erro && (
        <p role="alert" className="rounded-lg border border-danger bg-danger-bg px-3 py-2 text-sm text-danger">
          {erro}
        </p>
      )}
      <div className="flex gap-3 pt-1">
        <Button type="button" variante="outline" className="flex-1" onClick={aoCancelar}>
          Cancelar
        </Button>
        <Button type="submit" className="flex-1" disabled={salvando || !nome.trim()}>
          {salvando ? "Salvando…" : "Salvar"}
        </Button>
      </div>
    </form>
  );
}
