import "server-only";

/**
 * Focus NFe. Variáveis: FOCUS_NFE_TOKEN (da empresa), FOCUS_NFE_CNPJ (só essa empresa usa), FOCUS_NFE_AMBIENTE
 * ("producao" vale; o resto é teste), FOCUS_NFE_SERIE. FOCUS_NFE_URL só fora de produção. O certificado A1 fica na
 * Focus, nunca no Elo.
 */
const HOSTS = { homologacao: "https://homologacao.focusnfe.com.br", producao: "https://api.focusnfe.com.br" };

export function configuracaoFocus() {
  const token = process.env.FOCUS_NFE_TOKEN;
  const cnpj = (process.env.FOCUS_NFE_CNPJ ?? "").replace(/\D/g, "");
  if (!token || !cnpj) return null;
  const ambiente = process.env.FOCUS_NFE_AMBIENTE === "producao" ? "producao" : "homologacao";
  const teste = process.env.NODE_ENV === "production" ? undefined : process.env.FOCUS_NFE_URL;
  return { token, cnpj, ambiente: ambiente as "producao" | "homologacao", host: teste || HOSTS[ambiente], serie: Number(process.env.FOCUS_NFE_SERIE) || 1 };
}

export type ConfiguracaoFocus = NonNullable<ReturnType<typeof configuracaoFocus>>;

/** `http` 0 = sem resposta. `texto` é o corpo cru (o XML da nota não é JSON). */
export async function chamarFocus(cfg: ConfiguracaoFocus, metodo: "GET" | "POST" | "DELETE", caminho: string, corpo?: object) {
  try {
    const r = await fetch(`${cfg.host}/v2/${caminho}`, {
      method: metodo,
      headers: { Authorization: `Basic ${Buffer.from(`${cfg.token}:`).toString("base64")}`, "Content-Type": "application/json" },
      body: corpo && JSON.stringify(corpo),
      cache: "no-store",
      signal: AbortSignal.timeout(30_000),
    });
    const texto = await r.text();
    let json: unknown = null;
    try {
      json = JSON.parse(texto);
    } catch {}
    const erro = json as { codigo?: string; mensagem?: string } | null;
    if (!r.ok) console.error("focusNfe", r.status, erro?.codigo, erro?.mensagem);
    return { http: r.status, corpo: json as Record<string, unknown> | null, texto, maiorVersao: Number(r.headers.get("x-max-version")) || 0 };
  } catch (e) {
    console.error("focusNfe", e instanceof Error ? e.message : e);
    return { http: 0, corpo: null, texto: "", maiorVersao: 0 };
  }
}
