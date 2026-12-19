"use client";

import type { ReactNode } from "react";
import { Card } from "@/components/ui/Card";
import { useCursorTabela } from "@/hooks/useCursorTabela";

export interface Coluna<T> {
  titulo: string;
  celula: (linha: T) => ReactNode;
  alinhar?: "direita";
}

/**
 * Lista de um cadastro no padrão do ERP: tabela no computador (clique no nome, duplo clique ou Enter abrem) e
 * cartões no celular. A primeira coluna de `principal` é a que abre ao clicar.
 */
export function TabelaCadastro<T extends { id: string }>({
  linhas,
  colunas,
  principal,
  cartao,
  aoAbrir,
}: {
  linhas: T[];
  colunas: Coluna<T>[];
  /** Índice da coluna que funciona como botão de abrir. */
  principal: number;
  cartao: (linha: T) => ReactNode;
  aoAbrir: (linha: T) => void;
}) {
  const cursor = useCursorTabela(linhas.length, (i) => {
    const linha = linhas[i];
    if (linha) aoAbrir(linha);
  });
  const alinhamento = (c: Coluna<T>) => (c.alinhar === "direita" ? "text-right" : "text-left");

  return (
    <>
      <Card className="hidden overflow-x-auto p-0 md:block">
        <table className="w-full text-sm">
          <thead className="bg-surface-2 text-xs text-muted">
            <tr>
              {colunas.map((c) => (
                <th key={c.titulo} scope="col" className={`whitespace-nowrap px-1.5 py-2 font-semibold ${alinhamento(c)}`}>
                  {c.titulo}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {linhas.map((linha, i) => (
              <tr key={linha.id} onClick={() => cursor.setAtiva(i)} onDoubleClick={() => aoAbrir(linha)} aria-selected={cursor.ativa === i} className={`cursor-pointer ${cursor.ativa === i ? "bg-surface-2" : "hover:bg-surface-2"}`}>
                {colunas.map((c, j) => (
                  <td key={c.titulo} className={`px-1.5 py-2 ${alinhamento(c)}`}>
                    {j === principal ? (
                      <button type="button" onClick={() => aoAbrir(linha)} className="text-left font-medium hover:text-primary">
                        {c.celula(linha)}
                      </button>
                    ) : (
                      c.celula(linha)
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <div className="flex flex-col gap-2 md:hidden">
        {linhas.map((linha) => (
          <div key={linha.id}>{cartao(linha)}</div>
        ))}
      </div>
    </>
  );
}
