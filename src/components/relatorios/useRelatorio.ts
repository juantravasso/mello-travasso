"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";

/** Estado "relatório aberto" da tela, que a tela Relatórios consegue pedir por `?relatorio=1`. */
export function useRelatorio(nome = "1") {
  const busca = useSearchParams();
  const pedido = busca.get("relatorio") === nome;
  const [aberto, setAberto] = useState(pedido);
  const [visto, setVisto] = useState(pedido);
  if (pedido !== visto) {
    setVisto(pedido);
    if (pedido) setAberto(true);
  }
  const mudar = (valor: boolean) => {
    setAberto(valor);
    // Limpa o pedido do endereço, para o mesmo atalho funcionar de novo.
    if (!valor && pedido) window.history.replaceState(null, "", window.location.pathname);
  };
  return [aberto, mudar] as const;
}
