"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { TabelaCadastro, type Coluna } from "@/components/erp/TabelaCadastro";
import { TelaModulo } from "@/components/erp/TelaModulo";
import { quando } from "@/components/estoque/LivroEstoque";
import { useStatusPlano } from "@/components/layout/StatusPlanoContext";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { formatarMoeda } from "@/lib/formatadores";
import { mensagemDeErro } from "@/lib/mensagemErroAcao";
import { criarBalanco, listarBalancos } from "@/services/data/server/balancoActions";
import { obterPosicoes } from "@/services/data/server/depositoActions";
import type { Deposito } from "@/types";
import type { ResumoBalanco, StatusBalanco } from "@/types/balanco";

export const ICONE_BALANCO = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
    <path d="M9 4h6v3H9zM7 5H5v16h14V5h-2M8 13l2 2 5-5" />
  </svg>
);

export const ROTULO_STATUS: Record<StatusBalanco, string> = { rascunho: "Em contagem", efetivado: "Efetivado", cancelado: "Cancelado" };
export const TOM_STATUS: Record<StatusBalanco, "warning" | "success" | "danger"> = { rascunho: "warning", efetivado: "success", cancelado: "danger" };

const COLUNAS: Coluna<ResumoBalanco>[] = [
  { titulo: "Nº", celula: (b) => b.numero, valor: (b) => b.numero },
  { titulo: "Descrição", celula: (b) => b.titulo || "Sem descrição", valor: (b) => b.titulo },
  { titulo: "Depósito", celula: (b) => b.depositoNome, valor: (b) => b.depositoNome },
  { titulo: "Aberto em", celula: (b) => quando(b.criadoEm), valor: (b) => b.criadoEm },
  { titulo: "Contados", celula: (b) => `${b.contados} de ${b.itens}`, alinhar: "direita" },
  { titulo: "Sobra", celula: (b) => formatarMoeda(b.sobra), valor: (b) => b.sobra, alinhar: "direita" },
  { titulo: "Falta", celula: (b) => formatarMoeda(b.falta), valor: (b) => b.falta, alinhar: "direita" },
  { titulo: "Situação", celula: (b) => <Badge tom={TOM_STATUS[b.status]}>{ROTULO_STATUS[b.status]}</Badge>, valor: (b) => b.status },
];

export function TelaBalancos() {
  const router = useRouter();
  const { somenteLeitura } = useStatusPlano();
  const [balancos, setBalancos] = useState<ResumoBalanco[] | null>(null);
  const [depositos, setDepositos] = useState<Deposito[]>([]);
  const [novo, setNovo] = useState(false);
  const [depositoId, setDepositoId] = useState("");
  const [titulo, setTitulo] = useState("");
  const [criando, setCriando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const falhar = (e: unknown) => setErro(mensagemDeErro(e));

  useEffect(() => {
    void listarBalancos()
      .then((r) => (r.ok ? setBalancos(r.dados) : setErro(r.mensagem)))
      .catch(falhar);
    void obterPosicoes()
      .then((r) => {
        if (!r.ok) return;
        const ativos = r.dados.depositos.filter((d) => d.ativo);
        setDepositos(ativos);
        setDepositoId(ativos.find((d) => d.padrao)?.id ?? ativos[0]?.id ?? "");
      })
      .catch(falhar);
  }, []);

  async function abrir(e: React.FormEvent) {
    e.preventDefault();
    setCriando(true);
    setErro(null);
    try {
      const r = await criarBalanco(depositoId, titulo);
      if (r.ok) router.push(`/balanco/${r.dados.id}`);
      else setErro(r.mensagem);
    } catch (falha) {
      falhar(falha);
    } finally {
      setCriando(false);
    }
  }

  return (
    <TelaModulo
      titulo="Balanço de estoque"
      icone={ICONE_BALANCO}
      acoes={
        <Button tamanho="sm" onClick={() => setNovo(true)} disabled={somenteLeitura || depositos.length === 0}>
          + Novo balanço
        </Button>
      }
    >
      {erro && <p role="alert" className="text-sm text-danger">{erro}</p>}
      {!balancos && !erro && <Card className="h-32 animate-pulse bg-surface-2">{null}</Card>}
      {balancos?.length === 0 && <Card className="text-sm text-muted">Nenhum balanço ainda. Abra um, conte as prateleiras e efetive: o estoque passa a bater com o que está lá.</Card>}
      {balancos && balancos.length > 0 && (
        <TabelaCadastro
          linhas={balancos}
          colunas={COLUNAS}
          principal={1}
          aoAbrir={(b) => router.push(`/balanco/${b.id}`)}
          cartao={(b) => (
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium">
                  {b.numero} · {b.titulo || "Sem descrição"}
                </span>
                <Badge tom={TOM_STATUS[b.status]}>{ROTULO_STATUS[b.status]}</Badge>
              </div>
              <span className="text-sm text-muted">
                {b.depositoNome} · {b.contados} de {b.itens} contados
              </span>
            </div>
          )}
        />
      )}
      {novo && (
        <Modal titulo="Novo balanço" onFechar={() => setNovo(false)}>
          <form onSubmit={(e) => void abrir(e)} className="flex flex-col gap-3">
            <Select label="Depósito que vai contar" value={depositoId} onChange={(e) => setDepositoId(e.target.value)}>
              {depositos.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.nome}
                </option>
              ))}
            </Select>
            <Input label="Descrição (opcional)" value={titulo} onChange={(e) => setTitulo(e.target.value)} maxLength={80} placeholder="Ex.: fim de ano, só elétrica" />
            <Button type="submit" disabled={criando || !depositoId}>
              {criando ? "Abrindo…" : "Começar a contar"}
            </Button>
          </form>
        </Modal>
      )}
    </TelaModulo>
  );
}
