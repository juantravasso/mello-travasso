export type StatusBalanco = "rascunho" | "efetivado" | "cancelado";

export interface ResumoBalanco {
  id: string;
  numero: number;
  depositoId: string;
  depositoNome: string;
  titulo: string;
  status: StatusBalanco;
  itens: number;
  contados: number;
  sobra: number;
  falta: number;
  criadoPorNome: string;
  criadoEm: string;
  efetivadoPorNome?: string;
  efetivadoEm?: string;
  /** Muda a cada gravação: quem salva por cima de outra pessoa é recusado. */
  versao: string;
}

export interface ItemBalanco {
  produtoId: string;
  nome: string;
  unidade?: string;
  codigoBarras: string[];
  marca?: string;
  setor?: string;
  sistema: number;
  contado: number | null;
  custo: number;
}

export interface BalancoDetalhado extends ResumoBalanco {
  linhas: ItemBalanco[];
}

export interface GravarBalancoInput {
  titulo: string;
  itens: { produtoId: string; contado: number | null }[];
}
