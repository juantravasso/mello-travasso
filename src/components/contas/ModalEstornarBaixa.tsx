"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Textarea } from "@/components/ui/Textarea";
import { formatarData, formatarMoeda } from "@/lib/formatadores";
import { mensagemDeErro } from "@/lib/mensagemErroAcao";
import { estornarBaixa } from "@/services/data/server/contasActions";
import type { ContaFinanceira } from "@/types";

export function ModalEstornarBaixa({ conta, onFechar, onFeito }: { conta: ContaFinanceira; onFechar: () => void; onFeito: () => void | Promise<void> }) {
  const [motivo, setMotivo] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setEnviando(true);
    setErro(null);
    try {
      const r = await estornarBaixa({ contaId: conta.id, motivo });
      if (r.ok) await onFeito();
      else setErro(r.mensagem);
    } catch (falha) {
      setErro(mensagemDeErro(falha));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Modal titulo="Estornar baixa" onFechar={() => !enviando && onFechar()}>
      <form onSubmit={(e) => void enviar(e)} className="flex flex-col gap-3">
        <p className="text-sm text-muted">
          A baixa de {formatarMoeda(conta.valor)}
          {conta.dataBaixa && ` em ${formatarData(conta.dataBaixa)}`} é desfeita: a conta volta a ficar em aberto e o valor sai do saldo do banco. O motivo fica no histórico.
        </p>
        <Textarea label="Motivo do estorno" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
        {erro && (
          <p role="alert" className="text-sm text-danger">
            {erro}
          </p>
        )}
        <div className="flex gap-3">
          <Button type="button" variante="outline" className="flex-1" onClick={onFechar} disabled={enviando}>
            Voltar
          </Button>
          <Button type="submit" className="flex-1" disabled={motivo.trim().length < 3 || enviando}>
            {enviando ? "Estornando…" : "Estornar"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
