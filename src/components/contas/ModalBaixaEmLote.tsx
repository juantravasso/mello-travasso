"use client";

import { useState } from "react";
import type { TipoConta } from "@/types";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { formatarMoeda, hojeISO } from "@/lib/formatadores";
import { mensagemDeErro } from "@/lib/mensagemErroAcao";
import { contasRepositorio } from "@/services/data";
import { SelecionarContaBancaria, useContasParaBaixa } from "@/components/financeiro/SelecionarContaBancaria";

interface ModalBaixaEmLoteProps {
  tipo: TipoConta;
  ids: string[];
  total: number;
  onFechar: () => void;
  /** Recebe o texto do resultado, para quem abriu mostrar e recarregar. */
  onConcluir: (mensagem: string) => void | Promise<void>;
}

/** Confirma a data e dá baixa numa ou em várias contas de uma vez. */
export function ModalBaixaEmLote({ tipo, ids, total, onFechar, onConcluir }: ModalBaixaEmLoteProps) {
  const [dataBaixa, setDataBaixa] = useState(hojeISO());
  const [enviando, setEnviando] = useState(false);
  const bancos = useContasParaBaixa();
  const [contaBancariaId, setContaBancariaId] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const pagar = tipo === "pagar";
  const verbo = pagar ? "paga" : "recebida";
  const quantidade = ids.length;

  async function confirmar() {
    setEnviando(true);
    setErro(null);
    try {
      const r = await contasRepositorio.baixarEmLote({ contaIds: ids, dataBaixa, contaBancariaId: contaBancariaId || undefined });
      if (!r.ok) {
        setErro(r.mensagem);
        return;
      }
      await onConcluir(
        r.dados.ignoradas > 0
          ? `${r.dados.baixadas} baixada(s). ${r.dados.ignoradas} já não estava(m) em aberto e ficou(aram) como estava(m).`
          : `${r.dados.baixadas} conta(s) marcada(s) como ${verbo}${r.dados.baixadas === 1 ? "" : "s"}.`,
      );
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Modal titulo={pagar ? "Dar baixa" : "Receber"} onFechar={() => !enviando && onFechar()}>
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted">
          {quantidade} conta{quantidade === 1 ? "" : "s"}, somando <strong className="text-foreground tabular-nums">{formatarMoeda(total)}</strong>, ser{quantidade === 1 ? "á marcada" : "ão marcadas"} como {verbo}
          {quantidade === 1 ? "" : "s"} na data abaixo.
        </p>
        <Input label={pagar ? "Data do pagamento" : "Data do recebimento"} type="date" value={dataBaixa} onChange={(e) => setDataBaixa(e.target.value)} />
        <SelecionarContaBancaria rotulo={pagar ? "Saiu de qual conta" : "Entrou em qual conta"} opcoes={bancos} value={contaBancariaId} onChange={setContaBancariaId} vazio="A conta de cada forma de pagamento" />
        {erro && (
          <p role="alert" className="text-sm text-danger">
            {erro}
          </p>
        )}
        <div className="flex gap-3">
          <Button variante="outline" className="flex-1" onClick={onFechar} disabled={enviando}>
            Voltar
          </Button>
          <Button className="flex-1" onClick={() => void confirmar()} disabled={enviando || !dataBaixa}>
            {enviando ? "Salvando…" : `Confirmar baixa de ${quantidade}`}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
