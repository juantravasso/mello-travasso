"use client";

import { useEffect, useState } from "react";
import { Select } from "@/components/ui/Select";
import { listarContasParaBaixa } from "@/services/data/server/bancosActions";
import type { OpcoesDeContaBancaria } from "@/types";

/** Contas ativas para escolher na baixa. Vazio enquanto carrega, sem acesso ou sem conta cadastrada. */
export function useContasParaBaixa(): OpcoesDeContaBancaria {
  const [opcoes, setOpcoes] = useState<OpcoesDeContaBancaria>({ contas: [], padraoPorForma: {} });
  useEffect(() => {
    let vivo = true;
    void listarContasParaBaixa()
      .then((r) => vivo && setOpcoes(r))
      .catch(() => {});
    return () => {
      vivo = false;
    };
  }, []);
  return opcoes;
}

export function SelecionarContaBancaria({
  rotulo,
  opcoes,
  value,
  onChange,
  vazio = "Escolha a conta",
}: {
  rotulo: string;
  opcoes: OpcoesDeContaBancaria;
  value: string;
  onChange: (id: string) => void;
  vazio?: string;
}) {
  if (opcoes.contas.length === 0) return null;
  return (
    <Select label={rotulo} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{vazio}</option>
      {opcoes.contas.map((c) => (
        <option key={c.id} value={c.id}>
          {c.nome}
        </option>
      ))}
    </Select>
  );
}
