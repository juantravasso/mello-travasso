"use client";

import { useRelatorio } from "@/components/relatorios/useRelatorio";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Relatorio } from "@/components/erp/Relatorio";
import { TabelaCadastro, type Coluna } from "@/components/erp/TabelaCadastro";
import { TelaModulo } from "@/components/erp/TelaModulo";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { formatarNumeroCompra } from "@/lib/compras";
import { formatarData, formatarMoeda } from "@/lib/formatadores";
import { mensagemDeErro } from "@/lib/mensagemErroAcao";
import { listarDevolucoes } from "@/services/data/server/devolucaoActions";
import type { DevolucaoResumo, StatusDevolucao } from "@/types/devolucao";

export const ICONE_DEVOLUCAO = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
    <path d="M9 14L4 9l5-5M4 9h11a5 5 0 010 10h-3" />
  </svg>
);

export const ROTULO_DEVOLUCAO: Record<StatusDevolucao, { texto: string; tom: "warning" | "success" | "neutral" }> = {
  rascunho: { texto: "Rascunho", tom: "warning" },
  efetivada: { texto: "Efetivada", tom: "success" },
  cancelada: { texto: "Cancelada", tom: "neutral" },
};

const COLUNAS: Coluna<DevolucaoResumo>[] = [
  { titulo: "Nº", celula: (d) => d.numero, valor: (d) => d.numero },
  { titulo: "Fornecedor", celula: (d) => d.fornecedorNome, valor: (d) => d.fornecedorNome },
  { titulo: "Compra", celula: (d) => formatarNumeroCompra(d.compraNumero), valor: (d) => d.compraNumero },
  { titulo: "NF", celula: (d) => d.numeroNf ?? "—" },
  { titulo: "NF de devolução", celula: (d) => d.nfDevolucao?.numero ?? "—" },
  { titulo: "Aberta em", celula: (d) => formatarData(d.criadoEm.slice(0, 10)), valor: (d) => d.criadoEm },
  { titulo: "Motivo", celula: (d) => d.motivo || "—" },
  { titulo: "Valor", celula: (d) => formatarMoeda(d.total), valor: (d) => d.total, alinhar: "direita" },
  { titulo: "Situação", celula: (d) => <Badge tom={ROTULO_DEVOLUCAO[d.status].tom}>{ROTULO_DEVOLUCAO[d.status].texto}</Badge>, valor: (d) => d.status },
];

export function TelaDevolucoes() {
  const router = useRouter();
  const [lista, setLista] = useState<DevolucaoResumo[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [relatorio, setRelatorio] = useRelatorio();

  useEffect(() => {
    void listarDevolucoes()
      .then((r) => (r.ok ? setLista(r.dados) : setErro(r.mensagem)))
      .catch((e) => setErro(mensagemDeErro(e)));
  }, []);

  return (
    <TelaModulo
      titulo="Devoluções ao fornecedor"
      icone={ICONE_DEVOLUCAO}
      acoes={
        <>
          <Link href="/compras">
            <Button tamanho="sm" variante="ghost">
              Compras
            </Button>
          </Link>
          <Button tamanho="sm" variante="outline" onClick={() => setRelatorio(true)} disabled={!lista?.length}>
            Relatório
          </Button>
        </>
      }
    >
      {erro && <p role="alert" className="text-sm text-danger">{erro}</p>}
      {!lista && !erro && <Card className="h-32 animate-pulse bg-surface-2">{null}</Card>}
      {lista?.length === 0 && <Card className="text-sm text-muted">Nenhuma devolução ainda. Abra uma compra efetivada e use “Devolver ao fornecedor”.</Card>}
      {lista && lista.length > 0 && (
        <TabelaCadastro
          linhas={lista}
          colunas={COLUNAS}
          principal={1}
          aoAbrir={(d) => router.push(`/compras/devolucoes/${d.id}`)}
          cartao={(d) => (
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium">
                  {d.numero} · {d.fornecedorNome}
                </span>
                <Badge tom={ROTULO_DEVOLUCAO[d.status].tom}>{ROTULO_DEVOLUCAO[d.status].texto}</Badge>
              </div>
              <span className="text-sm text-muted">
                Compra {formatarNumeroCompra(d.compraNumero)} · {formatarMoeda(d.total)}
              </span>
            </div>
          )}
        />
      )}
      {relatorio && lista && (
        <Relatorio
          titulo="Devoluções ao fornecedor"
          subtitulo={`${lista.length} registro(s)`}
          colunas={COLUNAS.map((c) => ({ titulo: c.titulo, alinhar: c.alinhar, celula: c.titulo === "Situação" ? (d: DevolucaoResumo) => ROTULO_DEVOLUCAO[d.status].texto : c.celula }))}
          linhas={lista}
          resumo={<p className="text-sm">Efetivadas: {formatarMoeda(lista.filter((d) => d.status === "efetivada").reduce((s, d) => s + d.total, 0))}</p>}
          onFechar={() => setRelatorio(false)}
        />
      )}
    </TelaModulo>
  );
}
