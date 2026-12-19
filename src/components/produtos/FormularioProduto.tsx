"use client";

import { useState, type FormEvent } from "react";
import { Autocomplete } from "@/components/ui/Autocomplete";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";
import { lerNumero, margemDoPreco, precoPelaMargem } from "@/lib/erp/produto";
import { formatarMoeda } from "@/lib/formatadores";
import { mensagemDeErro } from "@/lib/mensagemErroAcao";
import { estoqueRepositorio } from "@/services/data";
import type { NovoProdutoInput, Produto, ProdutoDoCatalogo } from "@/types";

const UNIDADES = ["un", "kg", "m", "m²", "m³", "L", "saco", "caixa", "lata", "galão", "rolo", "par", "pacote"];
const ORIGENS = ["0 - Nacional", "1 - Estrangeira, importação direta", "2 - Estrangeira, comprada no Brasil", "3 - Nacional, conteúdo importado acima de 40%", "4 - Nacional, processo produtivo básico", "5 - Nacional, conteúdo importado até 40%", "6 - Estrangeira, importação direta sem similar", "7 - Estrangeira, comprada no Brasil sem similar", "8 - Nacional, conteúdo importado acima de 70%"];
const SECOES = [
  { valor: "geral", rotulo: "Geral" },
  { valor: "preco", rotulo: "Preço" },
  { valor: "fiscal", rotulo: "Fiscal" },
] as const;
const IMPOSTOS = [
  { rotulo: "ICMS", cst: "cstIcms", aliquota: "icms" },
  { rotulo: "PIS", cst: "cstPis", aliquota: "pis" },
  { rotulo: "COFINS", cst: "cstCofins", aliquota: "cofins" },
  { rotulo: "IPI", cst: "cstIpi", aliquota: "ipi" },
] as const;

const numeroEmTexto = (v: number | undefined) => (v === undefined ? "" : String(v).replace(".", ","));

function campos(p?: Produto) {
  return {
    nome: p?.nome ?? "",
    sku: p?.sku ?? "",
    referencia: p?.referencia ?? "",
    unidade: p?.unidade ?? "",
    categoria: p?.categoria ?? "",
    tipo: p?.tipo ?? "",
    marca: p?.marca ?? "",
    setor: p?.setor ?? "",
    codigoBarras: p?.codigoBarras ?? "",
    extras: (p?.codigosBarrasExtras ?? []).join(", "),
    estoqueMinimo: numeroEmTexto(p?.estoqueMinimo),
    observacao: p?.observacao ?? "",
    ativo: p?.ativo === false ? "nao" : "sim",
    precoVenda: numeroEmTexto(p?.precoVenda),
    margem: numeroEmTexto(p?.margem),
    ncm: p?.ncm ?? "",
    cest: p?.cest ?? "",
    cfop: p?.cfop ?? "",
    origem: p?.origem === undefined ? "" : String(p.origem),
    cstIcms: p?.cstIcms ?? "",
    icms: numeroEmTexto(p?.icms),
    cstPis: p?.cstPis ?? "",
    pis: numeroEmTexto(p?.pis),
    cstCofins: p?.cstCofins ?? "",
    cofins: numeroEmTexto(p?.cofins),
    cstIpi: p?.cstIpi ?? "",
    ipi: numeroEmTexto(p?.ipi),
  };
}
type Campos = ReturnType<typeof campos>;

/** Cadastro e edição de produto, em três partes. Usado na tela de Produtos, no estoque e em "novo produto". */
export function FormularioProduto({
  produto,
  existentes = [],
  somenteLeitura,
  aoSalvar,
  aoCancelar,
}: {
  produto?: Produto & { ultimoCusto?: number };
  /** Para sugerir categoria, marca, tipo e setor já usados. */
  existentes?: ProdutoDoCatalogo[];
  somenteLeitura?: boolean;
  aoSalvar: (salvo: Produto) => void;
  aoCancelar: () => void;
}) {
  const [c, setC] = useState<Campos>(() => campos(produto));
  const [secao, setSecao] = useState<(typeof SECOES)[number]["valor"]>("geral");
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const custo = produto?.ultimoCusto ?? produto?.custoMedio;
  const definir = (mudanca: Partial<Campos>) => setC((a) => ({ ...a, ...mudanca }));

  const campo = (chave: keyof Campos, rotulo: string, extras: React.ComponentProps<typeof Input> = {}) => (
    <Input label={rotulo} value={c[chave]} onChange={(e) => definir({ [chave]: e.target.value })} {...extras} />
  );
  const sugestao = (chave: "categoria" | "marca" | "tipo" | "setor", rotulo: string) => (
    <Autocomplete label={rotulo} value={c[chave]} onChange={(v) => definir({ [chave]: v })} sugestoes={[...new Set(existentes.flatMap((p) => p[chave] ?? []))].sort((a, b) => a.localeCompare(b, "pt-BR"))} />
  );

  function mudarMargem(texto: string) {
    const margem = lerNumero(texto);
    const preco = margem === undefined ? undefined : precoPelaMargem(custo, margem);
    definir({ margem: texto, ...(preco === undefined ? {} : { precoVenda: numeroEmTexto(preco) }) });
  }
  function mudarPreco(texto: string) {
    const preco = lerNumero(texto);
    const margem = preco === undefined ? undefined : margemDoPreco(custo, preco);
    definir({ precoVenda: texto, ...(margem === undefined ? {} : { margem: numeroEmTexto(margem) }) });
  }

  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (!c.nome.trim()) {
      setSecao("geral");
      setErro("Informe o nome do produto.");
      return;
    }
    const texto = (v: string) => v.trim() || undefined;
    const dados: NovoProdutoInput = {
      nome: c.nome.trim(),
      sku: texto(c.sku),
      referencia: texto(c.referencia),
      unidade: texto(c.unidade),
      categoria: texto(c.categoria),
      tipo: texto(c.tipo),
      marca: texto(c.marca),
      setor: texto(c.setor),
      codigoBarras: texto(c.codigoBarras),
      codigosBarrasExtras: c.extras.split(/[,;\s]+/).filter(Boolean),
      estoqueMinimo: lerNumero(c.estoqueMinimo),
      observacao: texto(c.observacao),
      ativo: c.ativo === "sim",
      precoVenda: lerNumero(c.precoVenda),
      margem: lerNumero(c.margem),
      ncm: texto(c.ncm.replace(/\D/g, "")),
      cest: texto(c.cest.replace(/\D/g, "")),
      cfop: texto(c.cfop.replace(/\D/g, "")),
      origem: c.origem === "" ? undefined : Number(c.origem),
      cstIcms: texto(c.cstIcms),
      icms: lerNumero(c.icms),
      cstPis: texto(c.cstPis),
      pis: lerNumero(c.pis),
      cstCofins: texto(c.cstCofins),
      cofins: lerNumero(c.cofins),
      cstIpi: texto(c.cstIpi),
      ipi: lerNumero(c.ipi),
    };
    setErro(null);
    setSalvando(true);
    try {
      const resultado = await estoqueRepositorio.salvarProduto(dados, produto?.id);
      if (resultado.ok) aoSalvar(resultado.dados);
      else setErro(resultado.mensagem);
    } catch (falha) {
      setErro(mensagemDeErro(falha));
    } finally {
      setSalvando(false);
    }
  }

  return (
    <form onSubmit={salvar} className="flex flex-col gap-3">
      <div role="tablist" aria-label="Partes do cadastro" className="inline-flex self-start rounded-lg border border-border bg-surface p-1">
        {SECOES.map((s) => (
          <button key={s.valor} type="button" role="tab" aria-selected={secao === s.valor} onClick={() => setSecao(s.valor)} className={`rounded-md px-4 py-1.5 text-sm font-medium transition-colors ${secao === s.valor ? "bg-primary text-primary-foreground" : "text-muted hover:text-foreground"}`}>
            {s.rotulo}
          </button>
        ))}
      </div>

      {secao === "geral" && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">{campo("nome", "Nome comercial", { maxLength: 200, autoFocus: true })}</div>
          {campo("sku", "Código", { maxLength: 80 })}
          {campo("referencia", "Referência", { maxLength: 80 })}
          <Autocomplete label="Unidade de medida" value={c.unidade} onChange={(v) => definir({ unidade: v })} sugestoes={UNIDADES} maxLength={20} />
          {sugestao("categoria", "Categoria")}
          {sugestao("marca", "Marca")}
          {sugestao("tipo", "Tipo")}
          {sugestao("setor", "Setor")}
          {campo("estoqueMinimo", "Estoque mínimo", { inputMode: "decimal" })}
          {campo("codigoBarras", "Código de barras principal", { inputMode: "numeric" })}
          {campo("extras", "Outros códigos de barras", { placeholder: "separe por vírgula" })}
          <Select label="Situação" value={c.ativo} onChange={(e) => definir({ ativo: e.target.value })}>
            <option value="sim">Ativo</option>
            <option value="nao">Inativo</option>
          </Select>
          <div className="sm:col-span-2">
            <Textarea label="Observação" value={c.observacao} onChange={(e) => definir({ observacao: e.target.value })} />
          </div>
        </div>
      )}

      {secao === "preco" && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <p className="rounded-lg bg-surface-2 px-3 py-2 text-sm sm:col-span-2">
            {custo ? (
              <>Último custo: <strong className="tabular-nums">{formatarMoeda(custo)}</strong>. Mudar a margem recalcula o preço, e o contrário.</>
            ) : (
              "Sem compra registrada: informe o preço. A margem aparece depois da primeira compra."
            )}
          </p>
          <Input label="Margem sobre o custo (%)" inputMode="decimal" value={c.margem} onChange={(e) => mudarMargem(e.target.value)} disabled={!custo} />
          <Input label="Preço cobrado no orçamento (R$)" inputMode="decimal" value={c.precoVenda} onChange={(e) => mudarPreco(e.target.value)} />
        </div>
      )}

      {secao === "fiscal" && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <p className="col-span-2 text-sm text-muted sm:col-span-4">Usados nas notas de devolução. Confirme os códigos com o contador.</p>
          {campo("ncm", "NCM", { inputMode: "numeric", maxLength: 10 })}
          {campo("cest", "CEST", { inputMode: "numeric", maxLength: 9 })}
          {campo("cfop", "CFOP padrão", { inputMode: "numeric", maxLength: 5 })}
          <Select label="Origem" value={c.origem} onChange={(e) => definir({ origem: e.target.value })}>
            <option value="">Não informada</option>
            {ORIGENS.map((o, i) => (
              <option key={o} value={String(i)}>
                {o}
              </option>
            ))}
          </Select>
          {IMPOSTOS.map((i) => (
            <fieldset key={i.rotulo} className="col-span-2 grid grid-cols-2 gap-2 rounded-lg border border-border p-3">
              <legend className="px-1 text-xs font-semibold text-muted">{i.rotulo}</legend>
              {campo(i.cst, i.rotulo === "ICMS" ? "CST / CSOSN" : "CST", { inputMode: "numeric", maxLength: 4 })}
              {campo(i.aliquota, "Alíquota (%)", { inputMode: "decimal" })}
            </fieldset>
          ))}
        </div>
      )}

      {erro && (
        <p role="alert" className="rounded-lg border border-danger bg-danger-bg px-3 py-2 text-sm text-danger">
          {erro}
        </p>
      )}
      <div className="flex gap-3 pt-1">
        <Button type="button" variante="outline" className="flex-1" onClick={aoCancelar}>
          Cancelar
        </Button>
        <Button type="submit" className="flex-1" disabled={salvando || somenteLeitura}>
          {salvando ? "Salvando…" : "Salvar produto"}
        </Button>
      </div>
    </form>
  );
}
