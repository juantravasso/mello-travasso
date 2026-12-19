"use client";

import { createContext, useContext, useLayoutEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from "react";
import { useParams, usePathname, useSearchParams } from "next/navigation";
// Contextos internos do Next: cada tela guardada precisa continuar enxergando o SEU endereço. Sem isso, uma aba
// escondida leria o id da tela aberta em outra. Conferir ao atualizar o Next.
import { PathnameContext, PathParamsContext, SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { abrirTela, fecharAba, SEM_ABAS, type Abas, type Tela } from "@/lib/layout/abas";
import { itemAtivo, ITENS_NAVEGACAO } from "./navegacao";

export interface TelaGuardada extends Tela {
  elemento: ReactNode;
  params: ReturnType<typeof useParams>;
  busca: URLSearchParams;
}

interface AcoesAbas {
  abrir: (tela: Omit<TelaGuardada, "usadaEm" | "modulo">, modulo: string) => void;
  fechar: (modulo: string) => void;
  /** O formulário desta tela terminou (salvou ou cancelou): descartar ao sair dela. */
  concluir: (caminho: string) => void;
}

const EstadoContext = createContext<Abas<TelaGuardada>>(SEM_ABAS);
const AcoesContext = createContext<AcoesAbas | null>(null);

export const useAbas = () => useContext(EstadoContext);
export const useAcoesAbas = () => useContext(AcoesContext);

export function moduloDoCaminho(caminho: string) {
  return ITENS_NAVEGACAO.find((i) => i.grupo === "gestao" && itemAtivo(i, caminho));
}

/** Guarda as telas dos módulos abertos. Fica no layout, então recarregar a página ou sair do sistema zera tudo. */
export function ProvedorAbas({ children }: { children: ReactNode }) {
  const [estado, setEstado] = useState<Abas<TelaGuardada>>(SEM_ABAS);
  const concluidas = useRef(new Set<string>());
  const acoes = useMemo<AcoesAbas>(
    () => ({
      abrir: (tela, modulo) => {
        const descartar = new Set(concluidas.current);
        descartar.delete(tela.caminho);
        for (const c of descartar) concluidas.current.delete(c);
        setEstado((e) => abrirTela(e, { ...tela, modulo, usadaEm: Date.now() }, descartar));
      },
      fechar: (modulo) => setEstado((e) => fecharAba(e, modulo)),
      concluir: (caminho) => void concluidas.current.add(caminho),
    }),
    [],
  );
  return (
    <AcoesContext.Provider value={acoes}>
      <EstadoContext.Provider value={estado}>{children}</EstadoContext.Provider>
    </AcoesContext.Provider>
  );
}

export function Aba({ children }: { children: ReactNode }) {
  const acoes = useAcoesAbas();
  const caminho = usePathname();
  const params = useParams();
  const busca = useSearchParams();
  const modulo = moduloDoCaminho(caminho)?.href;

  // Antes da pintura, para a troca de tela não piscar.
  useLayoutEffect(() => {
    if (acoes && modulo) acoes.abrir({ caminho, elemento: children, params, busca }, modulo);
  }, [acoes, modulo, caminho, children, params, busca]);

  return acoes && modulo ? null : <>{children}</>;
}

/** Marca uma página de gestão para continuar viva quando a pessoa troca de módulo. */
export function emAba<P extends object>(Pagina: ComponentType<P>) {
  return function PaginaEmAba(props: P) {
    return (
      <Aba>
        <Pagina {...props} />
      </Aba>
    );
  };
}

/** Para formulários: chame antes de navegar depois de salvar ou cancelar. */
export function useConcluirTela() {
  const acoes = useAcoesAbas();
  const caminho = usePathname();
  return () => acoes?.concluir(caminho);
}

export function ContextoDaTela({ tela, children }: { tela: TelaGuardada; children: ReactNode }) {
  return (
    <PathnameContext.Provider value={tela.caminho}>
      <PathParamsContext.Provider value={tela.params}>
        <SearchParamsContext.Provider value={tela.busca}>{children}</SearchParamsContext.Provider>
      </PathParamsContext.Provider>
    </PathnameContext.Provider>
  );
}
