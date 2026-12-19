// Regras das abas de módulos abertos, como no ERP de referência. Puro (sem React), para ser testado.

/** Mais que isso deixa a navegação pesada: é preciso fechar uma aba para abrir outra. */
export const MAXIMO_ABAS = 6;
/** Dentro de uma aba ficam guardadas as últimas telas (ex.: a lista e a compra aberta). */
export const MAXIMO_TELAS_POR_ABA = 3;

export interface Tela {
  caminho: string;
  /** Raiz do módulo (ex.: "/compras"). */
  modulo: string;
  usadaEm: number;
}

export interface Abas<T extends Tela> {
  /** Módulos abertos, na ordem das abas. */
  abas: string[];
  /** Na ordem em que abriram: reordenar faria as telas perderem a rolagem interna. */
  telas: T[];
  /** Último caminho visitado em cada módulo, para a aba voltar onde a pessoa parou. */
  ultimo: Record<string, string>;
  /** Tela que não abriu porque o limite de abas foi atingido. */
  pendente: T | null;
}

export const SEM_ABAS: Abas<never> = { abas: [], telas: [], ultimo: {}, pendente: null };

/** Tira as telas indicadas; módulo que fica sem tela perde a aba. */
function descartar<T extends Tela>(estado: Abas<T>, caminhos: ReadonlySet<string>): Abas<T> {
  if (!estado.telas.some((t) => caminhos.has(t.caminho))) return estado;
  const telas = estado.telas.filter((t) => !caminhos.has(t.caminho));
  const abas = estado.abas.filter((m) => telas.some((t) => t.modulo === m));
  const ultimo = Object.fromEntries(Object.entries(estado.ultimo).filter(([m, c]) => abas.includes(m) && !caminhos.has(c)));
  return { ...estado, abas, telas, ultimo };
}

/**
 * Abre (ou traz de volta) uma tela. `concluidas` são telas cujo formulário já foi salvo ou cancelado: saem da memória,
 * para ninguém voltar a um formulário preenchido e lançar de novo.
 */
export function abrirTela<T extends Tela>(estado: Abas<T>, tela: T, concluidas: ReadonlySet<string> = new Set()): Abas<T> {
  const base = descartar(estado, new Set([...concluidas].filter((c) => c !== tela.caminho)));
  const nova = !base.abas.includes(tela.modulo);
  if (nova && base.abas.length >= MAXIMO_ABAS) return { ...base, pendente: tela };

  let telas = base.telas.some((t) => t.caminho === tela.caminho) ? base.telas.map((t) => (t.caminho === tela.caminho ? tela : t)) : [...base.telas, tela];
  const doModulo = telas.filter((t) => t.modulo === tela.modulo);
  if (doModulo.length > MAXIMO_TELAS_POR_ABA) {
    const antiga = doModulo.reduce((a, b) => (b.usadaEm < a.usadaEm ? b : a));
    telas = telas.filter((t) => t !== antiga);
  }
  return { abas: nova ? [...base.abas, tela.modulo] : base.abas, telas, ultimo: { ...base.ultimo, [tela.modulo]: tela.caminho }, pendente: null };
}

/** Fecha a aba; se havia uma tela esperando vaga, ela entra. */
export function fecharAba<T extends Tela>(estado: Abas<T>, modulo: string): Abas<T> {
  const semModulo = descartar(estado, new Set(estado.telas.filter((t) => t.modulo === modulo).map((t) => t.caminho)));
  const limpo = { ...semModulo, pendente: null };
  return estado.pendente && estado.pendente.modulo !== modulo ? abrirTela(limpo, estado.pendente) : limpo;
}

/** Para onde ir ao fechar a aba em que a pessoa está: a vizinha da esquerda, a da direita ou nenhuma. */
export function abaVizinha(abas: readonly string[], modulo: string): string | null {
  const i = abas.indexOf(modulo);
  return abas[i - 1] ?? abas[i + 1] ?? null;
}
