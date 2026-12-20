export interface NotaRecebida {
  chave: string;
  emitente: string;
  documento: string;
  /** Em reais. */
  valor: number;
  data: string;
  cancelada: boolean;
  /** Ainda sem "ciência da operação": os itens podem não vir. */
  semCiencia: boolean;
  compra?: { id: string; numero: number };
}

export interface NotasRecebidas {
  ativa: boolean;
  teste: boolean;
  /** Há mais notas do que a tela busca. */
  incompleta: boolean;
  notas: NotaRecebida[];
}
