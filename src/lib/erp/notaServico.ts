// Nota de serviço (NFS-e Nacional) pela Focus NFe: o que mandar e como ler a resposta. Sem rede nem banco.
// Nomes de campo: campos.focusnfe.com.br/nfse_nacional/EmissaoDPSXml.html

export type StatusNota = "processando" | "autorizada" | "rejeitada" | "cancelada" | "incerta";

export interface DadosDaDps {
  emitidaEm: Date;
  serie: number;
  numeroDps: number;
  dataCompetencia: string;
  prestador: { cnpj: string; inscricaoMunicipal?: string; regimeTributario: string; codigoMunicipio: number };
  tomador: { documento: string; nome: string; email?: string; telefone?: string; endereco?: { codigoMunicipio: number; cep: string; logradouro: string; numero: string; complemento?: string; bairro: string } };
  codigoMunicipioServico: number;
  codigoServico: string;
  descricao: string;
  valorCentavos: number;
  issRetido: boolean;
  percentualTributos?: number | null;
}

const digitos = (s: string | undefined) => (s ?? "").replace(/\D/g, "");

/** Regime do cadastro da empresa (1, 2 = Simples; 3 = normal; 4 = MEI) para o código da nota. */
export const opcaoSimples = (regime: string) => (regime === "4" ? 2 : regime === "3" ? 1 : 3);

/** Data e hora de Brasília, um minuto atrás: o emissor recusa horário no futuro. */
export function dataHoraDeEmissao(agora: Date): string {
  const local = new Date(agora.getTime() - 3 * 3_600_000 - 60_000).toISOString().slice(0, 19);
  return `${local}-0300`;
}

export function montarDps(d: DadosDaDps): Record<string, string | number> {
  const t = d.tomador;
  const documento = digitos(t.documento);
  const opcao = opcaoSimples(d.prestador.regimeTributario);
  const dps: Record<string, string | number | undefined> = {
    data_emissao: dataHoraDeEmissao(d.emitidaEm),
    serie_dps: d.serie,
    numero_dps: d.numeroDps,
    data_competencia: d.dataCompetencia,
    emitente_dps: 1,
    codigo_municipio_emissora: d.prestador.codigoMunicipio,
    cnpj_prestador: digitos(d.prestador.cnpj),
    inscricao_municipal_prestador: digitos(d.prestador.inscricaoMunicipal),
    codigo_opcao_simples_nacional: opcao,
    // ME e EPP do Simples: tributos federais e municipal apurados dentro do Simples.
    regime_tributario_simples_nacional: opcao === 3 ? 1 : undefined,
    regime_especial_tributacao: 0,
    [documento.length === 11 ? "cpf_tomador" : "cnpj_tomador"]: documento,
    razao_social_tomador: t.nome.slice(0, 150),
    email_tomador: t.email?.slice(0, 80),
    telefone_tomador: digitos(t.telefone).length >= 6 ? digitos(t.telefone) : undefined,
    codigo_municipio_tomador: t.endereco?.codigoMunicipio,
    cep_tomador: t.endereco && digitos(t.endereco.cep),
    logradouro_tomador: t.endereco?.logradouro,
    numero_tomador: t.endereco?.numero,
    complemento_tomador: t.endereco?.complemento,
    bairro_tomador: t.endereco?.bairro,
    codigo_municipio_prestacao: d.codigoMunicipioServico,
    codigo_tributacao_nacional_iss: d.codigoServico,
    descricao_servico: d.descricao.slice(0, 1000),
    valor_servico: d.valorCentavos / 100,
    tributacao_iss: 1,
    tipo_retencao_iss: d.issRetido ? 2 : 1,
    percentual_total_tributos_simples_nacional: opcao === 3 ? (d.percentualTributos ?? undefined) : undefined,
    finalidade_emissao: 0,
    consumidor_final: documento.length === 11 ? 1 : 0,
    indicador_destinatario: 0,
  };
  return Object.fromEntries(Object.entries(dps).filter(([, v]) => v !== undefined && v !== "")) as Record<string, string | number>;
}

export interface RespostaDoEmissor {
  status: StatusNota;
  mensagem?: string;
  numero?: string;
  codigoVerificacao?: string;
  urlPortal?: string;
  urlPdf?: string;
  urlXml?: string;
}

const texto = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v) : undefined);
const erros = (corpo: Record<string, unknown>) =>
  (Array.isArray(corpo.erros) ? (corpo.erros as { codigo?: string; mensagem?: string; correcao?: string }[]) : [])
    .map((e) => [e.codigo, e.mensagem, e.correcao].filter(Boolean).join(" · "))
    .join(" | ") || texto(corpo.mensagem);

/** `http` 0 = sem resposta. Na dúvida a nota fica "incerta", nunca "rejeitada": reenviar poderia duplicar. */
export function lerResposta(http: number, corpo: Record<string, unknown> | null, host: string): RespostaDoEmissor {
  if (http === 401 || http === 403) return { status: "rejeitada", mensagem: "O emissor recusou o token. Confira a configuração da Focus NFe." };
  if (http === 0 || http >= 500 || !corpo) return { status: "incerta", mensagem: "Sem resposta do emissor. Use Atualizar para saber se a nota saiu." };
  const status = texto(corpo.status);
  const link = (v: unknown) => {
    const u = texto(v);
    return !u ? undefined : /^https?:\/\//.test(u) ? u : `${host}${u}`;
  };
  if (status === "autorizado")
    return { status: "autorizada", numero: texto(corpo.numero), codigoVerificacao: texto(corpo.codigo_verificacao), urlPortal: link(corpo.url), urlPdf: link(corpo.url_danfse), urlXml: link(corpo.caminho_xml_nota_fiscal) };
  if (status === "cancelado") return { status: "cancelada" };
  // O cancelamento foi recusado: a nota segue valendo.
  if (status === "erro_cancelamento") return { status: "autorizada", mensagem: erros(corpo) };
  if (status === "processando_autorizacao") return { status: "processando" };
  if (status === "erro_autorizacao" || status === "negado") return { status: "rejeitada", mensagem: erros(corpo) ?? "A nota foi recusada." };
  if (http >= 400) return { status: "rejeitada", mensagem: erros(corpo) ?? "O emissor recusou o envio." };
  return { status: "incerta", mensagem: "Resposta inesperada do emissor. Use Atualizar." };
}
