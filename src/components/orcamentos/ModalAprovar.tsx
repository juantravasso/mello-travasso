"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { parcelasSugeridas } from "@/lib/erp/orcamento";
import { formatarMoeda, hojeISO, lerNumero } from "@/lib/formatadores";
import { mensagemDeErro } from "@/lib/mensagemErroAcao";
import { aprovarOrcamento } from "@/services/data/server/orcamentosActions";
import type { OrcamentoDetalhado } from "@/types/orcamento";

const emTexto = (n: number) => n.toFixed(2).replace(".", ",");

/** Aprovação: em que projeto o serviço vai e como o cliente vai pagar. */
export function ModalAprovar({
  orcamento,
  projetos,
  onFechar,
  onAprovado,
}: {
  orcamento: OrcamentoDetalhado;
  projetos: { id: string; nome: string }[];
  onFechar: () => void;
  onAprovado: (o: OrcamentoDetalhado) => void;
}) {
  const [obraId, setObraId] = useState("");
  const [nome, setNome] = useState(`${orcamento.clienteNome} · ${orcamento.titulo}`.slice(0, 120));
  const [quantas, setQuantas] = useState(1);
  const [primeira, setPrimeira] = useState(hojeISO());
  const gerar = (n: number, data: string) => parcelasSugeridas(orcamento.total, n, data).map((p) => ({ valor: emTexto(p.valor), dataVencimento: p.dataVencimento }));
  const [parcelas, setParcelas] = useState(() => gerar(1, hojeISO()));
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const soma = parcelas.reduce((s, p) => s + Math.round((lerNumero(p.valor) || 0) * 100), 0);
  const falta = Math.round(orcamento.total * 100) - soma;
  const pronto = falta === 0 && parcelas.every((p) => lerNumero(p.valor) > 0 && p.dataVencimento) && (obraId !== "" || nome.trim().length >= 2);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (!pronto || enviando) return;
    setEnviando(true);
    setErro(null);
    try {
      const r = await aprovarOrcamento(orcamento.id, {
        projeto: obraId ? { obraId } : { nome: nome.trim() },
        parcelas: parcelas.map((p) => ({ valor: lerNumero(p.valor), dataVencimento: p.dataVencimento })),
      });
      if (r.ok) onAprovado(r.dados);
      else setErro(r.mensagem);
    } catch (falha) {
      setErro(mensagemDeErro(falha));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Modal titulo="Aprovar orçamento" tamanho="lg" onFechar={() => !enviando && onFechar()}>
      <form onSubmit={(e) => void enviar(e)} className="flex flex-col gap-3">
        <Select label="Projeto" value={obraId} onChange={(e) => setObraId(e.target.value)}>
          <option value="">Criar um projeto novo</option>
          {projetos.map((p) => (
            <option key={p.id} value={p.id}>
              {p.nome}
            </option>
          ))}
        </Select>
        {!obraId && <Input label="Nome do projeto novo" value={nome} onChange={(e) => setNome(e.target.value)} maxLength={120} />}

        <div className="grid grid-cols-2 gap-3">
          <Select
            label="Parcelas"
            value={String(quantas)}
            onChange={(e) => {
              const n = Number(e.target.value);
              setQuantas(n);
              setParcelas(gerar(n, primeira));
            }}
          >
            {[1, 2, 3, 4, 5, 6, 8, 10, 12].map((n) => (
              <option key={n} value={String(n)}>
                {n === 1 ? "À vista" : `${n} vezes`}
              </option>
            ))}
          </Select>
          <Input
            label="Primeiro vencimento"
            type="date"
            value={primeira}
            onChange={(e) => {
              setPrimeira(e.target.value);
              if (e.target.value) setParcelas(gerar(quantas, e.target.value));
            }}
          />
        </div>
        <ul className="flex flex-col gap-2">
          {parcelas.map((p, i) => (
            <li key={i} className="grid grid-cols-2 gap-3">
              <Input aria-label={`Valor da parcela ${i + 1}`} inputMode="decimal" value={p.valor} onChange={(e) => setParcelas((a) => a.map((x, k) => (k === i ? { ...x, valor: e.target.value } : x)))} />
              <Input aria-label={`Vencimento da parcela ${i + 1}`} type="date" value={p.dataVencimento} onChange={(e) => setParcelas((a) => a.map((x, k) => (k === i ? { ...x, dataVencimento: e.target.value } : x)))} />
            </li>
          ))}
        </ul>
        {falta !== 0 && <p className="text-sm text-danger">{falta > 0 ? "Faltam" : "Sobram"} {formatarMoeda(Math.abs(falta) / 100)} para fechar {formatarMoeda(orcamento.total)}.</p>}
        <p className="text-xs text-muted">As parcelas vão para Contas a receber, ligadas ao projeto.</p>
        {erro && <p role="alert" className="text-sm text-danger">{erro}</p>}
        <div className="flex gap-3">
          <Button type="button" variante="outline" className="flex-1" onClick={onFechar} disabled={enviando}>
            Voltar
          </Button>
          <Button type="submit" className="flex-1" disabled={!pronto || enviando}>
            {enviando ? "Aprovando…" : "Aprovar"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
