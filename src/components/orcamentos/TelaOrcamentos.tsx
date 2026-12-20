"use client";

import { useRelatorio } from "@/components/relatorios/useRelatorio";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Relatorio } from "@/components/erp/Relatorio";
import { TabelaCadastro, type Coluna } from "@/components/erp/TabelaCadastro";
import { TelaModulo } from "@/components/erp/TelaModulo";
import { useStatusPlano } from "@/components/layout/StatusPlanoContext";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { estaVencido } from "@/lib/erp/orcamento";
import { formatarData, formatarMoeda, hojeISO } from "@/lib/formatadores";
import { mensagemDeErro } from "@/lib/mensagemErroAcao";
import { listarOrcamentos } from "@/services/data/server/orcamentosActions";
import type { ResumoOrcamento, StatusOrcamento } from "@/types/orcamento";

export const ICONE_ORCAMENTO = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
    <path d="M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6" />
  </svg>
);

export const ROTULO_ORCAMENTO: Record<StatusOrcamento, { texto: string; tom: "warning" | "success" | "neutral" | "info" | "danger" }> = {
  rascunho: { texto: "Rascunho", tom: "warning" },
  enviado: { texto: "Enviado", tom: "info" },
  aprovado: { texto: "Aprovado", tom: "success" },
  recusado: { texto: "Recusado", tom: "danger" },
  cancelado: { texto: "Cancelado", tom: "neutral" },
};

export const situacao = (o: ResumoOrcamento) => (estaVencido(o, hojeISO()) ? { texto: "Vencido", tom: "danger" as const } : ROTULO_ORCAMENTO[o.status]);

const COLUNAS: Coluna<ResumoOrcamento>[] = [
  { titulo: "Nº", celula: (o) => o.numero, valor: (o) => o.numero },
  { titulo: "Cliente", celula: (o) => o.clienteNome, valor: (o) => o.clienteNome },
  { titulo: "Serviço", celula: (o) => o.titulo, valor: (o) => o.titulo },
  { titulo: "Data", celula: (o) => formatarData(o.data), valor: (o) => o.data },
  { titulo: "Validade", celula: (o) => formatarData(o.validadeAte), valor: (o) => o.validadeAte },
  { titulo: "Valor", celula: (o) => formatarMoeda(o.total), valor: (o) => o.total, alinhar: "direita" },
  { titulo: "Situação", celula: (o) => <Badge tom={situacao(o).tom}>{situacao(o).texto}</Badge>, valor: (o) => situacao(o).texto },
];

export function TelaOrcamentos() {
  const router = useRouter();
  const { somenteLeitura } = useStatusPlano();
  const [lista, setLista] = useState<ResumoOrcamento[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const [status, setStatus] = useState<StatusOrcamento | "">("");
  const [relatorio, setRelatorio] = useRelatorio();

  useEffect(() => {
    void listarOrcamentos()
      .then((r) => (r.ok ? setLista(r.dados) : setErro(r.mensagem)))
      .catch((e) => setErro(mensagemDeErro(e)));
  }, []);

  const termo = busca.trim().toLocaleLowerCase("pt-BR");
  const filtrados = (lista ?? [])
    .filter((o) => !status || o.status === status)
    .filter((o) => !termo || `${o.numero} ${o.clienteNome} ${o.titulo}`.toLocaleLowerCase("pt-BR").includes(termo));
  const soma = (s: StatusOrcamento) => filtrados.filter((o) => o.status === s).reduce((t, o) => t + o.total, 0);
  const respondidos = filtrados.filter((o) => o.status === "aprovado" || o.status === "recusado");
  const taxa = respondidos.length ? Math.round((respondidos.filter((o) => o.status === "aprovado").length / respondidos.length) * 100) : null;
  const indicadores = `Aguardando resposta ${formatarMoeda(soma("enviado"))} · aprovados ${formatarMoeda(soma("aprovado"))}${taxa === null ? "" : ` · ${taxa}% de aprovação`}`;

  return (
    <TelaModulo
      titulo="Orçamentos"
      icone={ICONE_ORCAMENTO}
      acoes={
        <>
          {!somenteLeitura && (
            <Link href="/orcamentos/novo">
              <Button tamanho="sm">+ Novo orçamento</Button>
            </Link>
          )}
          <Button tamanho="sm" variante="outline" onClick={() => setRelatorio(true)} disabled={filtrados.length === 0}>
            Relatório
          </Button>
        </>
      }
    >
      <Card className="grid gap-2 md:grid-cols-3">
        <div className="md:col-span-2">
          <Input label="Cliente, serviço ou número" value={busca} onChange={(e) => setBusca(e.target.value)} />
        </div>
        <Select label="Situação" value={status} onChange={(e) => setStatus(e.target.value as StatusOrcamento | "")}>
          <option value="">Todas</option>
          {Object.entries(ROTULO_ORCAMENTO).map(([valor, r]) => (
            <option key={valor} value={valor}>
              {r.texto}
            </option>
          ))}
        </Select>
      </Card>
      {erro && <p role="alert" className="text-sm text-danger">{erro}</p>}
      {!lista && !erro && <Card className="h-32 animate-pulse bg-surface-2">{null}</Card>}
      {lista && <p className="text-sm text-muted">{indicadores}</p>}
      {lista?.length === 0 && <Card className="text-sm text-muted">Nenhum orçamento ainda. Crie o primeiro: escolha o cliente, descreva o serviço e envie o PDF.</Card>}
      {filtrados.length > 0 && (
        <TabelaCadastro
          linhas={filtrados}
          colunas={COLUNAS}
          principal={1}
          aoAbrir={(o) => router.push(`/orcamentos/${o.id}`)}
          cartao={(o) => (
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium">
                  {o.numero} · {o.clienteNome}
                </span>
                <Badge tom={situacao(o).tom}>{situacao(o).texto}</Badge>
              </div>
              <span className="text-sm text-muted">
                {o.titulo} · {formatarMoeda(o.total)}
              </span>
            </div>
          )}
        />
      )}
      {relatorio && (
        <Relatorio
          titulo="Orçamentos"
          subtitulo={status ? ROTULO_ORCAMENTO[status].texto : "Todas as situações"}
          colunas={COLUNAS.map((c) => ({ titulo: c.titulo, alinhar: c.alinhar, celula: c.titulo === "Situação" ? (o: ResumoOrcamento) => situacao(o).texto : c.celula }))}
          linhas={filtrados}
          resumo={<p className="text-sm">{indicadores}</p>}
          onFechar={() => setRelatorio(false)}
        />
      )}
    </TelaModulo>
  );
}
