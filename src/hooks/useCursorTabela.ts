import { useEffect, useRef, useState } from "react";

/**
 * Linha destacada de uma tabela, movida pelo teclado (↑ ↓, Enter), como no ERP de referência. Ignora as teclas quando
 * o foco está num campo, botão ou diálogo.
 */
export function useCursorTabela(tamanho: number, aoEnter: (indice: number) => void) {
  const [ativa, setAtiva] = useState(0);
  const enter = useRef(aoEnter);
  useEffect(() => {
    enter.current = aoEnter;
  });
  const indice = tamanho === 0 ? -1 : Math.min(ativa, tamanho - 1);

  useEffect(() => {
    function aoTeclar(e: KeyboardEvent) {
      if ((e.target as HTMLElement).closest("input, select, textarea, button, a, dialog, [role=dialog], [role=listbox]")) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        setAtiva((a) => Math.max(0, Math.min(tamanho - 1, a + (e.key === "ArrowDown" ? 1 : -1))));
      } else if (e.key === "Enter" && indice >= 0) {
        e.preventDefault();
        enter.current(indice);
      }
    }
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, [tamanho, indice]);

  return { ativa: indice, setAtiva };
}
