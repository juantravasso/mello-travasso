import { useCallback, useEffect, useState } from "react";
import type { OpcaoPersonalizada, TipoConta } from "@/types";
import { catalogoRepositorio } from "@/services/data";
import { renomearCategoriaPersonalizada, renomearFormaPagamentoPersonalizada } from "@/services/data/server/catalogoActions";
import { rotulosCategoriaPagar, rotulosCategoriaReceber, rotulosFormaPagamento } from "@/lib/categorias";
import { listarFormasPagamentoConfiguradas } from "@/services/data/server/formaPagamentoActions";
import { listarPlanoDeContas } from "@/services/data/server/planoContasActions";

export interface OpcaoCatalogo {
  valor: string;
  rotulo: string;
  /** Criada pela empresa (pode ser renomeada). As opções padrão são fixas. */
  personalizada?: boolean;
  /** Desativada: não é oferecida em lançamento novo, mas continua dando nome aos antigos. */
  inativa?: boolean;
}

function useCatalogoBase(
  listar: () => Promise<OpcaoCatalogo[]>,
  rotulosPadrao: Record<string, string>,
  criarOpcao: (rotulo: string) => Promise<OpcaoPersonalizada>,
  renomearOpcao: (id: string, rotulo: string) => Promise<void>,
) {
  const [opcoes, setOpcoes] = useState<OpcaoCatalogo[]>([]);

  const recarregar = useCallback(async () => {
    // Quem não tem acesso ao catálogo fica com os nomes padrão, sem quebrar a tela.
    const novas = await listar().catch(() => null);
    if (novas) setOpcoes(novas);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void recarregar();
  }, [recarregar]);

  function rotuloDe(valor?: string): string {
    if (!valor) return "";
    return opcoes.find((o) => o.valor === valor)?.rotulo ?? rotulosPadrao[valor] ?? valor;
  }

  async function criar(rotulo: string): Promise<string> {
    const nova = await criarOpcao(rotulo);
    await recarregar();
    return nova.id;
  }

  async function renomear(id: string, rotulo: string): Promise<void> {
    await renomearOpcao(id, rotulo);
    await recarregar();
  }

  return { opcoes, rotuloDe, criar, renomear };
}

export function useCatalogoCategorias(tipo: TipoConta) {
  return useCatalogoBase(
    async () => (await listarPlanoDeContas(tipo)).map((c) => ({ valor: c.chave, rotulo: c.nome, personalizada: !c.padrao, inativa: !c.ativo })),
    tipo === "pagar" ? rotulosCategoriaPagar : rotulosCategoriaReceber,
    (rotulo) => catalogoRepositorio.criarCategoria(tipo, { rotulo }),
    (id, rotulo) => renomearCategoriaPersonalizada(id, { rotulo }),
  );
}

export function useCatalogoFormasPagamento() {
  return useCatalogoBase(
    async () => {
      const r = await listarFormasPagamentoConfiguradas();
      return r.ok ? r.dados.map((f) => ({ valor: f.chave, rotulo: f.rotulo, personalizada: !f.padrao, inativa: !f.ativo })) : [];
    },
    rotulosFormaPagamento,
    (rotulo) => catalogoRepositorio.criarFormaPagamento({ rotulo }),
    (id, rotulo) => renomearFormaPagamentoPersonalizada(id, { rotulo }),
  );
}
