import { MARCA } from "@/lib/marca";
import {
  IconeAjuda,
  IconeBusca,
  IconeCaixa,
  IconeComentar,
  IconeCalendario,
  IconeCamera,
  IconeCompras,
  IconeConfig,
  IconeDashboard,
  IconeEntrada,
  IconeEscudo,
  IconeEtiqueta,
  IconeCliente,
  IconeFornecedor,
  IconeObra,
  IconePessoas,
  IconeRede,
  IconeSaida,
} from "./icones";

// Lista única das abas do app. A barra lateral do computador, o menu lateral do celular e a barra de baixo (só os
// favoritos) leem daqui, então uma aba nova entra nos três de uma vez. Quem pode ver cada aba continua sendo decidido
// por podeAcessarRota (módulos liberados pelo dono) e pelo plano.

export type GrupoNavegacao = "profissionais" | "gestao" | "conta" | "admin";

/** Categorias dos módulos de gestão, na ordem do menu (as do ERP de referência, mais "Geral"). */
export const CATEGORIAS_GESTAO = ["Geral", "Projetos", "Financeiro", "Compras", "Produtos e estoque", "Gestão"] as const;
export type CategoriaGestao = (typeof CATEGORIAS_GESTAO)[number];

export interface ItemNavegacao {
  href: string;
  rotulo: string;
  /** Nome curto para a barra de baixo, onde falta espaço. */
  rotuloCurto: string;
  Icone: typeof IconeDashboard;
  grupo: GrupoNavegacao;
  /** Só nos itens do grupo "gestao". */
  categoria?: CategoriaGestao;
  /** Módulo de gestão: sem o plano de gestão fica apagado e leva à apresentação. */
  gestao?: boolean;
  /** Só o responsável pela empresa vê. */
  soDono?: boolean;
  /** Outras rotas que contam como "estou nesta aba". */
  tambem?: readonly string[];
  /** Aparece com mais força (Encontrar profissionais). */
  destaque?: boolean;
}

export const TITULO_GRUPO: Record<GrupoNavegacao, string> = {
  profissionais: MARCA.produtos.profissionais.nome,
  gestao: MARCA.produtos.gestao.nome,
  conta: "Minha conta",
  admin: "Plataforma",
};

export const ITENS_NAVEGACAO: readonly ItemNavegacao[] = [
  { href: "/feed", rotulo: "Comunidade", rotuloCurto: "Comunidade", Icone: IconeComentar, grupo: "profissionais", destaque: true },
  { href: "/rede", rotulo: "Encontrar profissionais", rotuloCurto: "Buscar", Icone: IconeBusca, grupo: "profissionais", destaque: true },
  { href: "/minha-rede", rotulo: "Minha rede", rotuloCurto: "Minha rede", Icone: IconeRede, grupo: "profissionais" },
  { href: "/dashboard", rotulo: "Painel principal", rotuloCurto: "Início", Icone: IconeDashboard, grupo: "gestao", gestao: true, categoria: "Geral" },
  { href: "/calendario", rotulo: "Calendário", rotuloCurto: "Agenda", Icone: IconeCalendario, grupo: "gestao", gestao: true, categoria: "Geral" },
  { href: "/capturar", rotulo: "Captura de documentos", rotuloCurto: "Capturar", Icone: IconeCamera, grupo: "gestao", gestao: true, categoria: "Geral" },
  { href: "/orcamentos", rotulo: "Orçamentos", rotuloCurto: "Orçamentos", Icone: IconeEtiqueta, grupo: "gestao", gestao: true, categoria: "Projetos" },
  { href: "/obras", rotulo: "Projetos", rotuloCurto: "Projetos", Icone: IconeObra, grupo: "gestao", gestao: true, categoria: "Projetos" },
  { href: "/clientes", rotulo: "Clientes", rotuloCurto: "Clientes", Icone: IconeCliente, grupo: "gestao", gestao: true, categoria: "Projetos" },
  { href: "/financeiro", rotulo: "Financeiro", rotuloCurto: "Financeiro", Icone: IconeCaixa, grupo: "gestao", gestao: true, categoria: "Financeiro" },
  { href: "/notas-fiscais", rotulo: "Notas fiscais", rotuloCurto: "Notas", Icone: IconeEtiqueta, grupo: "gestao", gestao: true, categoria: "Financeiro" },
  { href: "/contas-a-pagar", rotulo: "Contas a pagar", rotuloCurto: "A Pagar", Icone: IconeSaida, grupo: "gestao", gestao: true, categoria: "Financeiro" },
  { href: "/contas-a-receber", rotulo: "Contas a receber", rotuloCurto: "A Receber", Icone: IconeEntrada, grupo: "gestao", gestao: true, categoria: "Financeiro" },
  { href: "/bancos", rotulo: "Bancos", rotuloCurto: "Bancos", Icone: IconeCaixa, grupo: "gestao", gestao: true, categoria: "Financeiro" },
  { href: "/plano-de-contas", rotulo: "Plano de contas", rotuloCurto: "Plano", Icone: IconeEtiqueta, grupo: "gestao", gestao: true, categoria: "Financeiro" },
  { href: "/compras", rotulo: "Compras", rotuloCurto: "Compras", Icone: IconeCompras, grupo: "gestao", gestao: true, categoria: "Compras" },
  { href: "/fornecedores", rotulo: "Fornecedores", rotuloCurto: "Fornec.", Icone: IconeFornecedor, grupo: "gestao", gestao: true, categoria: "Compras" },
  { href: "/produtos", rotulo: "Produtos", rotuloCurto: "Produtos", Icone: IconeEtiqueta, grupo: "gestao", gestao: true, categoria: "Produtos e estoque" },
  { href: "/estoque", rotulo: "Estoque", rotuloCurto: "Estoque", Icone: IconeCaixa, grupo: "gestao", gestao: true, categoria: "Produtos e estoque", tambem: ["/custos-produtos"] },
  { href: "/balanco", rotulo: "Balanço", rotuloCurto: "Balanço", Icone: IconeCaixa, grupo: "gestao", gestao: true, categoria: "Produtos e estoque" },
  { href: "/etiquetas", rotulo: "Etiquetas", rotuloCurto: "Etiquetas", Icone: IconeEtiqueta, grupo: "gestao", gestao: true, categoria: "Produtos e estoque" },
  { href: "/funcionarios", rotulo: "Funcionários", rotuloCurto: "Equipe", Icone: IconePessoas, grupo: "gestao", gestao: true, categoria: "Gestão" },
  { href: "/relatorios", rotulo: "Relatórios", rotuloCurto: "Relatórios", Icone: IconeEtiqueta, grupo: "gestao", gestao: true, categoria: "Gestão" },
  { href: "/usuarios", rotulo: "Usuários", rotuloCurto: "Usuários", Icone: IconePessoas, grupo: "conta", soDono: true },
  { href: "/planos", rotulo: "Planos e valores", rotuloCurto: "Planos", Icone: IconeEtiqueta, grupo: "conta" },
  { href: "/ajuda", rotulo: "Ajuda e tutoriais", rotuloCurto: "Ajuda", Icone: IconeAjuda, grupo: "conta" },
  { href: "/configuracoes", rotulo: "Configurações", rotuloCurto: "Ajustes", Icone: IconeConfig, grupo: "conta" },
  { href: "/admin", rotulo: "Administração", rotuloCurto: "Admin", Icone: IconeEscudo, grupo: "admin" },
];

/** Título da seção a que o item pertence: a categoria na gestão, o nome do grupo no resto. */
export function secaoDoItem(item: Pick<ItemNavegacao, "grupo" | "categoria">): string {
  return item.categoria ?? TITULO_GRUPO[item.grupo];
}

/** Itens agrupados por seção, na ordem em que aparecem na lista (sem seção vazia). */
export function agruparPorSecao<T extends Pick<ItemNavegacao, "grupo" | "categoria">>(itens: readonly T[]): { titulo: string; itens: T[] }[] {
  const secoes: { titulo: string; itens: T[] }[] = [];
  for (const item of itens) {
    const titulo = secaoDoItem(item);
    const secao = secoes.find((x) => x.titulo === titulo);
    if (secao) secao.itens.push(item);
    else secoes.push({ titulo, itens: [item] });
  }
  return secoes;
}

/** A rota atual pertence a este item? (a própria rota, as de dentro dela e as listadas em `tambem`) */
export function itemAtivo(item: Pick<ItemNavegacao, "href" | "tambem">, pathname: string): boolean {
  const prefixos = [item.href, ...(item.tambem ?? [])];
  return prefixos.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}
