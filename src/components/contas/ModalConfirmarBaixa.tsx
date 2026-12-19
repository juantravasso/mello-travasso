"use client";

import { useState } from "react";
import type { TipoConta } from "@/types";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { hojeISO } from "@/lib/formatadores";
import { SelecionarContaBancaria, useContasParaBaixa } from "@/components/financeiro/SelecionarContaBancaria";

interface ModalConfirmarBaixaProps {
  tipo: TipoConta;
  /** Forma de pagamento da conta: define a conta bancária que já vem escolhida. */
  forma?: string;
  onFechar: () => void;
  onConfirmar: (dataBaixa: string, contaBancariaId?: string) => Promise<void>;
}

export function ModalConfirmarBaixa({ tipo, forma, onFechar, onConfirmar }: ModalConfirmarBaixaProps) {
  const [dataBaixa, setDataBaixa] = useState(hojeISO());
  const [enviando, setEnviando] = useState(false);
  const bancos = useContasParaBaixa();
  const [escolhida, setEscolhida] = useState<string | null>(null);
  const contaBancariaId = escolhida ?? bancos.padraoPorForma[forma ?? ""] ?? "";
  const rotuloAcao = tipo === "pagar" ? "Sim, marcar como paga" : "Sim, marcar como recebida";

  async function confirmar() {
    setEnviando(true);
    try {
      await onConfirmar(dataBaixa, contaBancariaId || undefined);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Modal titulo="Cadastro completo — dar baixa?" onFechar={onFechar}>
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted">
          {tipo === "pagar"
            ? "Essa conta já foi paga? Se sim, informe a data para dar baixa agora."
            : "Esse valor já foi recebido? Se sim, informe a data para dar baixa agora."}
        </p>
        <Input label="Data" type="date" value={dataBaixa} onChange={(e) => setDataBaixa(e.target.value)} />
        <SelecionarContaBancaria rotulo={tipo === "pagar" ? "Saiu de qual conta" : "Entrou em qual conta"} opcoes={bancos} value={contaBancariaId} onChange={setEscolhida} />
        <div className="flex gap-3">
          <Button variante="outline" className="flex-1" onClick={onFechar} disabled={enviando}>
            Agora não
          </Button>
          <Button className="flex-1" onClick={confirmar} disabled={enviando || (bancos.contas.length > 0 && !contaBancariaId)}>
            {enviando ? "Salvando…" : rotuloAcao}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
