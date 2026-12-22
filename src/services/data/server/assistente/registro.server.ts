import "server-only";
import { temAlgumModulo } from "@/lib/auth/modulos";
import type { ContextoContas } from "../contasCore.server";
import { FERRAMENTAS_DE_CALENDARIO } from "./calendario.server";
import { FERRAMENTAS_DE_CADASTRO } from "./cadastros.server";
import { FERRAMENTAS_DE_EDICAO } from "./edicao.server";
import { FERRAMENTAS_DE_COMPRA } from "./compras.server";
import { FERRAMENTAS_DE_ESCRITA } from "./escrita.server";
import { FERRAMENTAS_DE_ESTOQUE } from "./estoque.server";
import { FERRAMENTAS_DE_GESTAO } from "./gestao.server";
import { FERRAMENTAS_DE_PROJETO } from "./projetos.server";
import { FERRAMENTAS_DE_RELATORIO } from "./relatorios.server";
import { FERRAMENTAS_DE_SERVICO } from "./servicos.server";
import { FERRAMENTAS_DE_LEITURA, type Ferramenta } from "./ferramentas.server";

// Todas as ferramentas do assistente. A ordem não muda entre mensagens (a lista vai em cache na API).
export const FERRAMENTAS: readonly Ferramenta[] = [...FERRAMENTAS_DE_LEITURA, ...FERRAMENTAS_DE_GESTAO, ...FERRAMENTAS_DE_ESCRITA, ...FERRAMENTAS_DE_COMPRA, ...FERRAMENTAS_DE_ESTOQUE, ...FERRAMENTAS_DE_CADASTRO, ...FERRAMENTAS_DE_EDICAO, ...FERRAMENTAS_DE_SERVICO, ...FERRAMENTAS_DE_RELATORIO, ...FERRAMENTAS_DE_PROJETO, ...FERRAMENTAS_DE_CALENDARIO];

/** Só as ferramentas que a pessoa pode usar vão para a IA (quem não vê contas nem fica sabendo que elas existem). */
export function ferramentasDaPessoa(ctx: ContextoContas): Ferramenta[] {
  return FERRAMENTAS.filter((f) => temAlgumModulo(ctx, f.modulos));
}
