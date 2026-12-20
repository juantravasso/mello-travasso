import type { StatusNota } from "@/lib/erp/notaServico";

export interface NotaResumo {
  id: string;
  status: StatusNota;
  mensagem?: string;
  numero?: string;
  numeroDps: number;
  data: string;
  dataCompetencia: string;
  clienteId: string;
  cliente: string;
  documento: string;
  descricao: string;
  codigoServico: string;
  /** Em reais. */
  valor: number;
  issRetido: boolean;
  teste: boolean;
  urlPdf?: string;
  urlXml?: string;
  urlPortal?: string;
}

export interface OpcoesDaNota {
  /** Vazio quando pode emitir. */
  pendencias: string[];
  teste: boolean;
  clientes: { id: string; nome: string; documento: string }[];
  /** Repetidos da última nota autorizada, para não digitar de novo. */
  padrao: { codigoServico: string; percentualTributos: number | null };
  orcamento?: { id: string; clienteId: string; descricao: string; valor: number };
}
