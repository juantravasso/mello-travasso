import { useCallback, useEffect, useState } from "react";
import type { Cliente, FiltrosCliente, OpcoesClientes } from "@/types";
import { clientesRepositorio } from "@/services/data";

const SEM_OPCOES: OpcoesClientes = { cidades: [], grupos: [], unidadesNegocio: [], conceitos: [] };

export function useClientes(filtros?: FiltrosCliente) {
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [opcoes, setOpcoes] = useState<OpcoesClientes>(SEM_OPCOES);
  const [carregando, setCarregando] = useState(true);
  const filtrosChave = JSON.stringify(filtros ?? {});

  const recarregar = useCallback(async () => {
    setCarregando(true);
    const [lista, valores] = await Promise.all([clientesRepositorio.listar(JSON.parse(filtrosChave)), clientesRepositorio.opcoes()]);
    setClientes(lista);
    setOpcoes(valores);
    setCarregando(false);
  }, [filtrosChave]);

  useEffect(() => {
    void recarregar();
  }, [recarregar]);

  return { clientes, opcoes, carregando, recarregar };
}
