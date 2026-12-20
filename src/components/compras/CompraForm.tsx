"use client";

import { useConcluirTela } from "@/components/layout/AbasContext";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { CompraDetalhe, DadosExtraidosComprovante, EntradaCompra, SugestaoProduto } from "@/types";
import type { DadosNfe } from "@/lib/nfe/lerNfe";
import { useCatalogoCategorias, useCatalogoFormasPagamento } from "@/hooks/useCatalogo";
import { useEstoque } from "@/hooks/useEstoque";
import { useFornecedores } from "@/hooks/useFornecedores";
import { useObras } from "@/hooks/useObras";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";
import { ModalParcelamento, type ParcelaEditavel } from "@/components/contas/ModalParcelamento";
import { SelectComCriacao } from "@/components/contas/SelectComCriacao";
import { SelectFornecedor } from "@/components/contas/SelectFornecedor";
import { SelectProjeto } from "@/components/contas/SelectProjeto";
import { FORMAS_PAGAMENTO_PARCELAVEIS } from "@/lib/categorias";
import { formatarMoeda, hojeISO } from "@/lib/formatadores";
import { formatarNumeroCompra, totaisDaCompra, totalDoItem } from "@/lib/compras";
import { mensagemDeErro } from "@/lib/mensagemErroAcao";
import { comprasRepositorio, estoqueRepositorio } from "@/services/data";
import { DestinosDoItem, type DestinoEditavel } from "./DestinosDoItem";
import { IdentificarProdutos } from "./IdentificarProdutos";

interface ItemEditavel {
  descricao: string;
  codigoFornecedor: string;
  ncm: string;
  codigoBarras: string;
  unidade: string;
  /** Unidades do meu estoque em 1 unidade da nota (caixa com 12 → 12). */
  fatorConversao: string;
  quantidade: string;
  valorUnitario: string;
  desconto: string;
  /** Vazio = o mesmo destino geral da compra. */
  obraId: string;
  /** Partes separadas para projetos; a sobra segue para `obraId`. */
  destinos: DestinoEditavel[];
  produtoId?: string;
}

interface CompraFormProps {
  /** Compra já gravada (rascunho) que está sendo editada. */
  compra?: CompraDetalhe;
  /** Leitura da foto, quando a compra vem do lançamento por foto. */
  dadosExtraidos?: DadosExtraidosComprovante | null;
  /** Dados do XML da nota, quando a compra vem da importação do XML. */
  dadosNfe?: DadosNfe | null;
  comprovanteUrl?: string;
  origem: "foto" | "manual" | "xml";
  /** Aviso sobre a leitura da foto (carregando/erro) mostrado no topo. */
  avisoLeitura?: string | null;
  onCancelar?: () => void;
}

const numero = (texto: string) => {
  const n = Number(texto.replace(",", "."));
  return Number.isFinite(n) ? n : 0;
};
const texto = (n: number) => (n === 0 ? "" : String(n));

function itemVazio(): ItemEditavel {
  return { descricao: "", codigoFornecedor: "", ncm: "", codigoBarras: "", unidade: "un", fatorConversao: "1", quantidade: "1", valorUnitario: "", desconto: "", obraId: "", destinos: [] };
}

/** Lançamento da compra, igual para a foto (já preenchido pela leitura) e para o manual: cabeçalho, itens, valores e pagamento. */
export function CompraForm({ compra, dadosExtraidos, dadosNfe, comprovanteUrl = "", origem, avisoLeitura, onCancelar }: CompraFormProps) {
  const router = useRouter();
  const concluirTela = useConcluirTela();
  const { obras, locais, deposito, criarObra, atualizarObra } = useObras();
  const { fornecedores, criarFornecedor, resolverFornecedor, atualizarFornecedor } = useFornecedores();
  const categoriasCatalogo = useCatalogoCategorias("pagar");
  const formasCatalogo = useCatalogoFormasPagamento();
  const { produtos, recarregar: recarregarProdutos } = useEstoque();

  const [compraId, setCompraId] = useState(compra?.id);
  const [fornecedorId, setFornecedorId] = useState(compra?.fornecedorId ?? "");
  const [fornecedorNome, setFornecedorNome] = useState(compra?.fornecedorNome ?? "");
  const [numeroNf, setNumeroNf] = useState(compra?.numeroNf ?? "");
  const [serie, setSerie] = useState(compra?.serie ?? "");
  const [chaveAcesso, setChaveAcesso] = useState(compra?.chaveAcesso ?? "");
  const [dataEmissao, setDataEmissao] = useState(compra?.dataEmissao ?? "");
  const [dataCompra, setDataCompra] = useState(compra?.dataCompra ?? hojeISO());
  const [obraId, setObraId] = useState(compra?.obraId ?? "");
  const [categoria, setCategoria] = useState(compra?.categoria ?? "");
  const [formaPagamento, setFormaPagamento] = useState(compra?.formaPagamento ?? "");
  const [frete, setFrete] = useState(texto(compra?.frete ?? 0));
  const [seguro, setSeguro] = useState(texto(compra?.seguro ?? 0));
  const [outras, setOutras] = useState(texto(compra?.outrasDespesas ?? 0));
  const [observacao, setObservacao] = useState(compra?.observacao ?? "");
  const [parcelas, setParcelas] = useState<ParcelaEditavel[] | null>(compra && compra.parcelas.length > 0 ? compra.parcelas : null);
  const [itens, setItens] = useState<ItemEditavel[]>(
    compra
      ? compra.itens.map((i) => ({
          descricao: i.descricao,
          codigoFornecedor: i.codigoFornecedor ?? "",
          ncm: i.ncm ?? "",
          codigoBarras: i.codigoBarras ?? "",
          fatorConversao: String(i.fatorConversao ?? 1),
          unidade: i.unidade ?? "",
          quantidade: String(i.quantidade),
          valorUnitario: String(i.valorUnitario),
          desconto: texto(i.desconto),
          obraId: i.obraId === compra.obraId ? "" : i.obraId,
          destinos: (i.destinos ?? []).map((d) => ({ obraId: d.obraId, quantidade: String(d.quantidade).replace(".", ",") })),
          produtoId: i.produtoId,
        }))
      : [itemVazio()],
  );
  const [sugestoes, setSugestoes] = useState<(SugestaoProduto | null)[]>([]);
  const [identificando, setIdentificando] = useState(false);
  const [modalProdutos, setModalProdutos] = useState(false);
  const [modalParcelas, setModalParcelas] = useState(false);
  const [ocupado, setOcupado] = useState<"salvar" | "efetivar" | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [resolvendoFornecedor, setResolvendoFornecedor] = useState(false);
  const [camposDestacados, setCamposDestacados] = useState<string[]>([]);
  const extraidoRef = useRef<DadosExtraidosComprovante | null>(null);

  useEffect(() => {
    // Compra nova: o destino padrão é sempre o depósito (só cai na primeira obra se não houver depósito).
    if (!obraId) {
      const padrao = deposito ?? obras[0];
      if (padrao) setObraId(padrao.id);
    }
  }, [obras, deposito, obraId]);

  // Preenche o formulário com o que a IA leu da foto (uma vez por leitura).
  useEffect(() => {
    if (!dadosExtraidos || extraidoRef.current === dadosExtraidos) return;
    extraidoRef.current = dadosExtraidos;
    if (dadosExtraidos.data) {
      setDataEmissao(dadosExtraidos.data);
      setDataCompra(dadosExtraidos.data);
    }
    if (dadosExtraidos.favorecido) setFornecedorNome(dadosExtraidos.favorecido);
    if (dadosExtraidos.itens?.length) {
      setItens(
        dadosExtraidos.itens.map((i) => {
          const quantidade = i.quantidade ?? 1;
          const unitario = i.valorUnitario ?? (i.valorTotal !== undefined && quantidade > 0 ? i.valorTotal / quantidade : 0);
          const bruto = Math.round(quantidade * unitario * 100) / 100;
          // Se a nota já trouxe o total menor que quantidade × unitário, a diferença é o desconto do item.
          const desconto = i.valorTotal !== undefined && bruto > i.valorTotal ? Math.round((bruto - i.valorTotal) * 100) / 100 : 0;
          return {
            ...itemVazio(),
            descricao: i.descricao ?? "",
            unidade: i.unidade ?? "un",
            quantidade: String(quantidade),
            valorUnitario: unitario ? String(unitario) : "",
            desconto: texto(desconto),
          };
        }),
      );
    }
    setCamposDestacados(dadosExtraidos.camposComBaixaConfianca);
    if (dadosExtraidos.favorecido || dadosExtraidos.cnpjFavorecido) {
      setResolvendoFornecedor(true);
      resolverFornecedor(dadosExtraidos.favorecido ?? "", dadosExtraidos.cnpjFavorecido)
        .then((f) => {
          setFornecedorId(f.id);
          setFornecedorNome(f.nome);
        })
        .finally(() => setResolvendoFornecedor(false));
    }
  }, [dadosExtraidos, resolverFornecedor]);

  // Preenche o formulário com o XML da nota (uma vez por arquivo): tudo vem pronto, o usuário só confere e identifica os produtos.
  const nfeRef = useRef<DadosNfe | null>(null);
  useEffect(() => {
    if (!dadosNfe || nfeRef.current === dadosNfe) return;
    nfeRef.current = dadosNfe;
    setNumeroNf(dadosNfe.numeroNf);
    setSerie(dadosNfe.serie);
    setChaveAcesso(dadosNfe.chaveAcesso);
    if (dadosNfe.dataEmissao) {
      setDataEmissao(dadosNfe.dataEmissao);
      setDataCompra(dadosNfe.dataEmissao);
    }
    setFornecedorNome(dadosNfe.fornecedorFantasia || dadosNfe.fornecedorNome);
    setFrete(texto(dadosNfe.frete));
    setSeguro(texto(dadosNfe.seguro));
    setOutras(texto(dadosNfe.outrasDespesas));
    setItens(
      dadosNfe.itens.map((i) => ({
        ...itemVazio(),
        descricao: i.descricao,
        codigoFornecedor: i.codigoFornecedor,
        ncm: i.ncm,
        codigoBarras: i.codigoBarras,
        unidade: i.unidade || "un",
        quantidade: String(i.quantidade),
        valorUnitario: String(i.valorUnitario),
        desconto: texto(i.desconto),
      })),
    );
    // As parcelas da cobrança da nota viram o parcelamento (o total confere porque "outras despesas" já fecha com a nota).
    if (dadosNfe.parcelas.length > 0) setParcelas(dadosNfe.parcelas);
    setResolvendoFornecedor(true);
    resolverFornecedor(dadosNfe.fornecedorNome, dadosNfe.fornecedorDocumento)
      .then((f) => {
        setFornecedorId(f.id);
        setFornecedorNome(f.nome);
      })
      .finally(() => setResolvendoFornecedor(false));
  }, [dadosNfe, resolverFornecedor]);

  const depositos = locais.filter((o) => o.ehDeposito && (!o.depositoInativo || o.id === obraId));
  const opcoesDeDestino = [...obras, ...depositos];
  const itensCalculados = useMemo(
    () =>
      itens.map((i) => {
        const quantidade = numero(i.quantidade);
        const desconto = numero(i.desconto);
        return { quantidade, desconto, valorUnitario: numero(i.valorUnitario), valorTotal: totalDoItem(quantidade, numero(i.valorUnitario), desconto) };
      }),
    [itens],
  );
  const totais = totaisDaCompra(itensCalculados, numero(frete), numero(seguro), numero(outras));
  // Parcelas escolhidas valem para um total específico: mudou o total, o parcelamento precisa ser refeito.
  useEffect(() => {
    setParcelas((atual) => (atual && Math.round(atual.reduce((a, p) => a + p.valor, 0) * 100) !== Math.round(totais.valorTotal * 100) ? null : atual));
  }, [totais.valorTotal]);
  const semProduto = itens.filter((i) => i.descricao.trim() && !i.produtoId).length;

  function atualizarItem(indice: number, campo: keyof ItemEditavel, valor: string) {
    setItens((atual) =>
      atual.map((item, i) => {
        if (i !== indice) return item;
        // Mudar o que o item é invalida a identificação anterior: ela era de outro produto.
        const mudouIdentidade = campo === "descricao" || campo === "codigoFornecedor" || campo === "codigoBarras";
        return { ...item, [campo]: valor, ...(mudouIdentidade ? { produtoId: undefined } : {}) };
      }),
    );
  }

  const montarEntrada = useCallback((): EntradaCompra => {
    const geral = obraId;
    return {
      origem: compra?.origem ?? origem,
      fornecedorId: fornecedorId || undefined,
      fornecedorNome: fornecedorNome.trim(),
      numeroNf: numeroNf.trim() || undefined,
      serie: serie.trim() || undefined,
      chaveAcesso: chaveAcesso.replace(/\D/g, "") || undefined,
      dataEmissao: dataEmissao || undefined,
      dataCompra,
      obraId: geral,
      categoria: categoria || undefined,
      formaPagamento: formaPagamento || undefined,
      frete: numero(frete),
      seguro: numero(seguro),
      outrasDespesas: numero(outras),
      parcelas: parcelas && parcelas.length > 0 ? parcelas : undefined,
      observacao: observacao.trim() || undefined,
      comprovanteUrl: compra?.comprovanteUrl ?? comprovanteUrl,
      itens: itens
        .filter((i) => i.descricao.trim() !== "")
        .map((i, indice) => {
          const c = itensCalculados[itens.indexOf(i)] ?? itensCalculados[indice]!;
          return {
            descricao: i.descricao.trim(),
            codigoFornecedor: i.codigoFornecedor.trim() || undefined,
            ncm: i.ncm.trim() || undefined,
            codigoBarras: i.codigoBarras.replace(/\D/g, "") || undefined,
            fatorConversao: numero(i.fatorConversao) > 0 ? numero(i.fatorConversao) : 1,
            unidade: i.unidade.trim() || undefined,
            quantidade: c.quantidade,
            valorUnitario: c.valorUnitario,
            desconto: c.desconto,
            valorTotal: c.valorTotal,
            obraId: i.obraId || geral,
            destinos: i.destinos.filter((d) => d.obraId && numero(d.quantidade) > 0).map((d) => ({ obraId: d.obraId, quantidade: numero(d.quantidade) })),
            produtoId: i.produtoId,
          };
        }),
    };
  }, [obraId, compra, origem, fornecedorId, fornecedorNome, numeroNf, serie, chaveAcesso, dataEmissao, dataCompra, categoria, formaPagamento, frete, seguro, outras, parcelas, observacao, comprovanteUrl, itens, itensCalculados]);

  const podeSalvar = fornecedorNome.trim() !== "" && obraId !== "" && itens.some((i) => i.descricao.trim() !== "");

  /** Pede ao servidor a sugestão de produto de cada item e aplica o que ainda não tem escolha. */
  const identificar = useCallback(async () => {
    const lista = itens.map((i) => ({ descricao: i.descricao.trim(), codigoFornecedor: i.codigoFornecedor.trim() || undefined, codigoBarras: i.codigoBarras.replace(/\D/g, "") || undefined }));
    const r = await comprasRepositorio.sugerirIdentificacao({
      fornecedorId: fornecedorId || undefined,
      fornecedorNome: fornecedorNome.trim() || undefined,
      itens: lista,
    });
    if (!r.ok) throw new Error(r.mensagem);
    setSugestoes(r.dados);
    setItens((atual) =>
      atual.map((item, i) => {
        if (item.produtoId) return item;
        const s = r.dados[i];
        // A conversão que já foi usada com este fornecedor volta junto com o produto (a pessoa ainda pode mudar).
        return { ...item, produtoId: s?.produtoId, ...(s?.fatorConversao && s.fatorConversao !== 1 ? { fatorConversao: String(s.fatorConversao) } : {}) };
      }),
    );
  }, [itens, fornecedorId, fornecedorNome]);

  // Na foto, assim que a leitura traz os itens e o fornecedor é resolvido, já tenta identificar sozinho.
  const autoIdentificadoRef = useRef(false);
  useEffect(() => {
    if (origem === "manual" || compra || autoIdentificadoRef.current) return;
    if (!(dadosExtraidos?.itens?.length || dadosNfe?.itens.length) || resolvendoFornecedor || !itens[0]?.descricao) return;
    autoIdentificadoRef.current = true;
    setIdentificando(true);
    identificar()
      .catch(() => undefined)
      .finally(() => setIdentificando(false));
  }, [origem, compra, dadosExtraidos, dadosNfe, resolvendoFornecedor, itens, identificar]);

  async function abrirIdentificacao() {
    setErro(null);
    setModalProdutos(true);
    if (sugestoes.length === 0 && itens.some((i) => !i.produtoId)) {
      try {
        await identificar();
      } catch (e) {
        setErro(mensagemDeErro(e));
      }
    }
  }

  async function gravar(): Promise<string | null> {
    const r = await comprasRepositorio.salvar(montarEntrada(), compraId);
    if (!r.ok) {
      setErro(r.mensagem);
      return null;
    }
    setCompraId(r.dados.id);
    return r.dados.id;
  }

  async function salvar() {
    if (!podeSalvar || ocupado) return;
    setOcupado("salvar");
    setErro(null);
    try {
      const id = await gravar();
      if (id) {
        concluirTela();
        router.push(`/compras/${id}`);
      }
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setOcupado(null);
    }
  }

  async function efetivar() {
    if (!podeSalvar || ocupado) return;
    setOcupado("efetivar");
    setErro(null);
    try {
      const id = await gravar();
      if (!id) return;
      const r = await comprasRepositorio.efetivar(id);
      if (!r.ok) {
        setErro(r.mensagem);
        // A compra ficou gravada como rascunho; leva para a página dela para continuar de lá.
        concluirTela();
        router.replace(`/compras/${id}`);
        return;
      }
      concluirTela();
      router.push("/compras");
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setOcupado(null);
    }
  }

  /** Liga o item a um produto do estoque. Item ainda sem descrição (lançamento à mão) herda o nome e a unidade do produto. */
  function vincularProduto(indice: number, produtoId: string | undefined) {
    setItens((atual) =>
      atual.map((item, i) => {
        if (i !== indice) return item;
        const produto = produtos.find((p) => p.id === produtoId);
        const semDescricao = item.descricao.trim() === "";
        return {
          ...item,
          produtoId,
          ...(produto && semDescricao ? { descricao: produto.nome, unidade: produto.unidade ?? item.unidade } : {}),
        };
      }),
    );
  }

  const [cadastrandoItem, setCadastrandoItem] = useState<number | null>(null);
  /** Cadastra o item como produto novo do estoque (nome e unidade da nota) e já liga o item a ele. */
  async function cadastrarProdutoDoItem(indice: number) {
    const item = itens[indice];
    if (!item || item.descricao.trim() === "") return;
    setCadastrandoItem(indice);
    setErro(null);
    try {
      const novo = await estoqueRepositorio.criarProduto({ nome: item.descricao.trim(), unidade: item.unidade.trim() || undefined });
      await recarregarProdutos();
      vincularProduto(indice, novo.id);
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setCadastrandoItem(null);
    }
  }

  const rotuloDestinoGeral = opcoesDeDestino.find((o) => o.id === obraId)?.nome ?? "—";
  const separacaoRuim = itens.some(
    (i) => i.destinos.some((d) => !d.obraId || !(numero(d.quantidade) > 0)) || i.destinos.reduce((s, d) => s + numero(d.quantidade), 0) > numero(i.quantidade) + 1e-9,
  );
  const [aba, setAba] = useState<"cabecalho" | "itens" | "financeiro">(compra || origem === "manual" ? "cabecalho" : "itens");
  const quantidadeItens = itens.filter((i) => i.descricao.trim()).length;
  const pendencias = [
    fornecedorNome.trim() === "" && "informe o fornecedor",
    obraId === "" && "escolha o destino padrão",
    quantidadeItens === 0 && "adicione ao menos um item",
    semProduto > 0 && `identifique ${semProduto} produto(s)`,
    separacaoRuim && "complete ou tire a separação para projeto",
  ].filter(Boolean) as string[];
  const ROTULO_ORIGEM = { xml: "XML da nota", foto: "Foto da nota", manual: "Lançamento manual" } as const;
  const origemAtual = compra?.origem ?? origem;
  const campoItem = "flex min-w-0 flex-col";
  const abas = [
    { chave: "cabecalho", rotulo: "Cabeçalho", alerta: fornecedorNome.trim() === "" },
    { chave: "itens", rotulo: `Itens (${quantidadeItens})`, alerta: semProduto > 0 },
    { chave: "financeiro", rotulo: "Financeiro", alerta: false },
  ] as const;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        {compra ? <Badge tom="warning">Rascunho</Badge> : <Badge tom="info">Nova compra</Badge>}
        <Badge tom="neutral">{ROTULO_ORIGEM[origemAtual]}</Badge>
        {compra && <span className="text-sm text-muted">Compra {formatarNumeroCompra(compra.numero)}: nada foi para o estoque nem para as contas ainda.</span>}
      </div>

      {(comprovanteUrl || compra?.comprovanteUrl) && (
        <div className="flex gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={compra?.comprovanteUrl || comprovanteUrl} alt="Nota fotografada" className="h-24 w-20 flex-shrink-0 rounded-lg border border-border object-cover" />
          <div className="flex flex-1 flex-col justify-center gap-1 text-sm text-muted">
            {avisoLeitura && <p>{avisoLeitura}</p>}
            {dadosExtraidos && !avisoLeitura && <p>Confiança da leitura: {Math.round(dadosExtraidos.confiancaExtracao * 100)}%. Revise os campos destacados e os valores.</p>}
            {identificando && <p>Procurando os produtos no seu estoque…</p>}
          </div>
        </div>
      )}
      {dadosNfe && !compra && (
        <p role="status" className="rounded-lg border border-info bg-info-bg px-3 py-2 text-sm text-info">
          Nota {dadosNfe.numeroNf} de {dadosNfe.fornecedorNome}: {dadosNfe.itens.length} item(ns), total {formatarMoeda(dadosNfe.valorTotalNota)}
          {dadosNfe.parcelas.length > 1 ? `, em ${dadosNfe.parcelas.length} parcelas` : ""}. Confira, identifique os produtos e efetive.
          {identificando && " Procurando os produtos no seu estoque…"}
        </p>
      )}

      <div role="tablist" aria-label="Partes da compra" className="inline-flex w-full rounded-lg border border-border bg-surface p-1">
        {abas.map((a) => (
          <button
            key={a.chave}
            type="button"
            role="tab"
            aria-selected={aba === a.chave}
            onClick={() => setAba(a.chave)}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium transition-colors ${aba === a.chave ? "bg-primary text-primary-foreground" : "text-muted hover:text-foreground"}`}
          >
            {a.rotulo}
            {a.alerta && <span aria-label="pendente" className="h-2 w-2 rounded-full bg-warning" />}
          </button>
        ))}
      </div>

      {aba === "cabecalho" && (
        <Card className="flex flex-col gap-4">
          <SelectFornecedor
            label="Fornecedor"
            fornecedores={fornecedores}
            fornecedorId={fornecedorId}
            nomeSugerido={fornecedorNome}
            onSelecionar={(f) => {
              setFornecedorId(f.id);
              setFornecedorNome(f.nome);
              setSugestoes([]);
            }}
            onCriar={(nome) => criarFornecedor({ nome })}
            onAtualizar={atualizarFornecedor}
          />
          {resolvendoFornecedor && <p className="-mt-2 text-xs text-muted">Identificando fornecedor…</p>}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Input label="Número da NF" value={numeroNf} onChange={(e) => setNumeroNf(e.target.value)} destaque={camposDestacados.includes("numeroNf")} />
            <Input label="Série" value={serie} onChange={(e) => setSerie(e.target.value)} />
            <Input label="Emissão da NF" type="date" value={dataEmissao} onChange={(e) => setDataEmissao(e.target.value)} destaque={camposDestacados.includes("data")} />
            <Input label="Data da compra" type="date" value={dataCompra} onChange={(e) => setDataCompra(e.target.value)} />
          </div>
          <Input
            label="Chave de acesso (44 números)"
            inputMode="numeric"
            value={chaveAcesso}
            onChange={(e) => setChaveAcesso(e.target.value.replace(/\D/g, "").slice(0, 44))}
            placeholder="Opcional. A mesma nota não entra duas vezes."
          />
          <SelectProjeto
            label="Para onde vão os itens (padrão)"
            value={obraId}
            onChange={setObraId}
            opcoes={opcoesDeDestino}
            criarObra={criarObra}
            atualizarObra={atualizarObra}
            rotuloVazio="Selecione o destino"
          />
          <Textarea label="Observação (opcional)" value={observacao} onChange={(e) => setObservacao(e.target.value)} />
          <div className="flex justify-end">
            <Button variante="outline" tamanho="sm" onClick={() => setAba("itens")}>
              Próximo: itens
            </Button>
          </div>
        </Card>
      )}

      {aba === "itens" && (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-muted">
              {semProduto > 0 ? `${semProduto} de ${quantidadeItens} item(ns) ainda sem produto do estoque.` : quantidadeItens > 0 ? "Todos os itens estão ligados a um produto." : "Nenhum item ainda."}
            </p>
            <div className="flex gap-2">
              <Button variante={semProduto > 0 ? "primary" : "outline"} tamanho="sm" onClick={() => void abrirIdentificacao()} disabled={quantidadeItens === 0}>
                {semProduto > 0 ? `Identificar produtos (${semProduto})` : "Rever identificação"}
              </Button>
              <Button variante="outline" tamanho="sm" onClick={() => setItens((a) => [...a, itemVazio()])}>
                + Adicionar item
              </Button>
            </div>
          </div>

          {itens.map((item, indice) => {
            const calculado = itensCalculados[indice];
            const fator = numero(item.fatorConversao) > 0 ? numero(item.fatorConversao) : 1;
            const nomeProduto = produtos.find((p) => p.id === item.produtoId)?.nome;
            const preenchido = item.descricao.trim() !== "";
            return (
              <Card key={indice} className="flex flex-col gap-3">
                <div className="flex items-start justify-between gap-2">
                  <span className="text-xs font-medium text-muted">Item {indice + 1}</span>
                  <div className="flex items-center gap-2">
                    {preenchido && (item.produtoId ? <Badge tom="success">{`Produto: ${nomeProduto ?? "identificado"}`}</Badge> : <Badge tom="danger">Sem produto do estoque</Badge>)}
                    {itens.length > 1 && (
                      <Button variante="ghost" tamanho="sm" onClick={() => setItens((a) => a.filter((_, i) => i !== indice))} aria-label={`Remover item ${indice + 1}`}>
                        Remover
                      </Button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 md:grid-cols-12">
                  <div className={`${campoItem} col-span-2 md:col-span-6`}>
                    <Input label="Descrição" value={item.descricao} onChange={(e) => atualizarItem(indice, "descricao", e.target.value)} destaque={camposDestacados.includes("itens")} />
                  </div>
                  <div className={`${campoItem} md:col-span-3`}>
                    <Input label="Cód. do fornecedor" value={item.codigoFornecedor} onChange={(e) => atualizarItem(indice, "codigoFornecedor", e.target.value)} />
                  </div>
                  <div className={`${campoItem} md:col-span-3`}>
                    <Input label="Cód. de barras" inputMode="numeric" value={item.codigoBarras} onChange={(e) => atualizarItem(indice, "codigoBarras", e.target.value.replace(/\D/g, "").slice(0, 14))} />
                  </div>

                  <div className={`${campoItem} md:col-span-2`}>
                    <Input label="Quantidade" inputMode="decimal" value={item.quantidade} onChange={(e) => atualizarItem(indice, "quantidade", e.target.value)} />
                  </div>
                  <div className={`${campoItem} md:col-span-2`}>
                    <Input label="Unidade" value={item.unidade} onChange={(e) => atualizarItem(indice, "unidade", e.target.value)} />
                  </div>
                  <div className={`${campoItem} md:col-span-3`}>
                    <Input label="Valor unitário (R$)" inputMode="decimal" value={item.valorUnitario} onChange={(e) => atualizarItem(indice, "valorUnitario", e.target.value)} />
                  </div>
                  <div className={`${campoItem} md:col-span-3`}>
                    <Input label="Desconto (R$)" inputMode="decimal" value={item.desconto} onChange={(e) => atualizarItem(indice, "desconto", e.target.value)} />
                  </div>
                  <div className={`${campoItem} col-span-2 justify-end md:col-span-2`}>
                    <span className="text-sm font-medium text-foreground">Total</span>
                    <span className="flex h-11 items-center text-base font-semibold tabular-nums">{formatarMoeda(calculado?.valorTotal ?? 0)}</span>
                  </div>
                </div>

                <div className="flex flex-col gap-2 rounded-lg border border-border p-3">
                  <Select label="Produto do meu estoque" value={item.produtoId ?? ""} onChange={(e) => vincularProduto(indice, e.target.value || undefined)}>
                    <option value="">Nenhum (escolha ou cadastre)</option>
                    {produtos.filter((p) => p.ativo || p.id === item.produtoId).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.unidade ? `${p.nome} (${p.unidade})` : p.nome}
                      </option>
                    ))}
                  </Select>
                  <p className="text-xs text-muted">
                    {item.produtoId
                      ? "Fica lembrado: nas próximas notas deste fornecedor, este item (pelo código dele ou pela descrição) já vem ligado a este produto, e pelo código de barras em qualquer fornecedor."
                      : "Escolha um produto que você já tem, ou cadastre este item como produto novo. O vínculo fica guardado para as próximas notas."}
                  </p>
                  {!item.produtoId && (
                    <Button variante="outline" tamanho="sm" className="w-fit" onClick={() => void cadastrarProdutoDoItem(indice)} disabled={!preenchido || cadastrandoItem !== null}>
                      {cadastrandoItem === indice ? "Cadastrando…" : "Cadastrar como produto novo"}
                    </Button>
                  )}
                </div>

                <div className="grid gap-3 rounded-lg bg-surface-2 p-3 md:grid-cols-2">
                  <div className="flex flex-col gap-1">
                    <Input
                      label={`1 ${item.unidade.trim() || "un."} da nota = quantas unidades do seu estoque?`}
                      inputMode="decimal"
                      value={item.fatorConversao}
                      onChange={(e) => atualizarItem(indice, "fatorConversao", e.target.value)}
                    />
                    <p className="text-xs text-muted tabular-nums">
                      {fator === 1
                        ? "Sem conversão: entra no estoque do jeito que está na nota."
                        : `Entram ${Math.round((calculado?.quantidade ?? 0) * fator * 1000) / 1000} unidades no estoque, a ${formatarMoeda(((calculado?.valorTotal ?? 0) / Math.max((calculado?.quantidade ?? 0) * fator, 1e-9)) || 0)} cada.`}
                    </p>
                  </div>
                  <SelectProjeto
                    label="Vai para"
                    value={item.obraId}
                    onChange={(novo) => atualizarItem(indice, "obraId", novo)}
                    opcoes={opcoesDeDestino}
                    criarObra={criarObra}
                    atualizarObra={atualizarObra}
                    vazioEscolhivel
                    rotuloVazio={`Igual ao padrão (${rotuloDestinoGeral})`}
                  />
                  <div className="md:col-span-2">
                    <DestinosDoItem
                      destinos={item.destinos}
                      projetos={obras.filter((o) => o.status !== "concluida" || item.destinos.some((d) => d.obraId === o.id))}
                      quantidade={calculado?.quantidade ?? 0}
                      unidade={item.unidade.trim() || "un."}
                      rotuloDaSobra={opcoesDeDestino.find((o) => o.id === (item.obraId || obraId))?.nome ?? "o destino padrão"}
                      onChange={(destinos) => setItens((a) => a.map((x, i) => (i === indice ? { ...x, destinos } : x)))}
                    />
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {aba === "financeiro" && (
        <Card className="flex flex-col gap-4">
          <p className="text-sm text-muted">O financeiro é o que vira conta a pagar quando você efetiva a compra.</p>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <Input label="Frete (R$)" inputMode="decimal" value={frete} onChange={(e) => setFrete(e.target.value)} />
            <Input label="Seguro (R$)" inputMode="decimal" value={seguro} onChange={(e) => setSeguro(e.target.value)} />
            <Input label="Outras despesas / impostos somados (R$)" inputMode="decimal" value={outras} onChange={(e) => setOutras(e.target.value)} />
          </div>
          <dl className="grid grid-cols-2 gap-3 rounded-lg bg-surface-2 p-3 text-sm tabular-nums md:grid-cols-4">
            <div>
              <dt className="text-muted">Produtos</dt>
              <dd className="font-medium">{formatarMoeda(totais.valorProdutos)}</dd>
            </div>
            <div>
              <dt className="text-muted">Descontos já abatidos</dt>
              <dd className="font-medium">{formatarMoeda(totais.descontoTotal)}</dd>
            </div>
            <div>
              <dt className="text-muted">Itens</dt>
              <dd className="font-medium">{quantidadeItens}</dd>
            </div>
            <div>
              <dt className="text-muted">Total da NF</dt>
              <dd className="text-base font-semibold">{formatarMoeda(totais.valorTotal)}</dd>
            </div>
          </dl>
          <p className="-mt-2 text-xs text-muted">Frete, seguro e outras despesas entram no custo de cada produto, na proporção do valor do item.</p>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <SelectComCriacao
              label="Forma de pagamento (opcional)"
              rotuloVazio="Completar depois"
              opcional
              value={formaPagamento}
              onChange={(v) => {
                setFormaPagamento(v);
                if (!FORMAS_PAGAMENTO_PARCELAVEIS.includes(v)) setParcelas(null);
              }}
              opcoes={formasCatalogo.opcoes}
              onCriar={formasCatalogo.criar}
              onRenomear={formasCatalogo.renomear}
              tituloModal="Nova forma de pagamento"
            />
            <SelectComCriacao
              label="Categoria (opcional)"
              rotuloVazio="Completar depois"
              opcional
              value={categoria}
              onChange={(v) => setCategoria(v)}
              opcoes={categoriasCatalogo.opcoes}
              onCriar={categoriasCatalogo.criar}
              onRenomear={categoriasCatalogo.renomear}
              tituloModal="Nova categoria"
            />
          </div>
          {(FORMAS_PAGAMENTO_PARCELAVEIS.includes(formaPagamento) || parcelas) && (
            <div className="flex flex-col gap-2">
              <Button variante="outline" tamanho="sm" className="w-fit" onClick={() => setModalParcelas(true)} disabled={totais.valorTotal <= 0}>
                {parcelas ? (parcelas.length === 1 ? "Vencimento escolhido (alterar)" : `Parcelado em ${parcelas.length}x (alterar)`) : "Parcelar pagamento"}
              </Button>
              {parcelas && (
                <ul className="divide-y divide-border rounded-lg border border-border text-sm tabular-nums">
                  {parcelas.map((p, i) => (
                    <li key={i} className="flex items-center justify-between px-3 py-2">
                      <span className="text-muted">
                        {i + 1}/{parcelas.length} · vence {p.dataVencimento.split("-").reverse().join("/")}
                      </span>
                      <span className="font-medium">{formatarMoeda(p.valor)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </Card>
      )}

      {erro && (
        <p role="alert" className="text-sm text-danger">
          {erro}
        </p>
      )}

      {/* Barra de ações que acompanha a rolagem; no celular fica acima do menu de baixo. */}
      <div className="sticky bottom-[4.5rem] z-20 -mx-1 rounded-xl border border-border bg-card/95 px-4 py-3 shadow-lg backdrop-blur md:bottom-2">
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1 text-sm">
            <p className="font-semibold tabular-nums">Total {formatarMoeda(totais.valorTotal)}</p>
            <p className="truncate text-xs text-muted">{pendencias.length > 0 ? `Para efetivar: ${pendencias.join("; ")}.` : "Tudo certo para efetivar."}</p>
          </div>
          <Button variante="outline" onClick={() => {
            concluirTela();
            if (onCancelar) onCancelar();
            else router.push("/compras");
          }} disabled={ocupado !== null}>
            Cancelar
          </Button>
          <Button variante="outline" onClick={() => void salvar()} disabled={!podeSalvar || separacaoRuim || ocupado !== null}>
            {ocupado === "salvar" ? "Salvando…" : "Salvar rascunho"}
          </Button>
          <Button onClick={() => void efetivar()} disabled={!podeSalvar || semProduto > 0 || separacaoRuim || totais.valorTotal <= 0 || ocupado !== null}>
            {ocupado === "efetivar" ? "Efetivando…" : "Efetivar compra"}
          </Button>
        </div>
      </div>

      {modalProdutos && (
        <IdentificarProdutos
          itens={itens.map((i, indice) => ({
            descricao: i.descricao,
            codigoFornecedor: i.codigoFornecedor || undefined,
            unidade: i.unidade || undefined,
            quantidade: itensCalculados[indice]?.quantidade ?? 0,
            codigoBarras: i.codigoBarras || undefined,
            fatorConversao: numero(i.fatorConversao) > 0 ? numero(i.fatorConversao) : 1,
            produtoId: i.produtoId,
          }))}
          produtos={produtos.filter((p) => p.ativo || itens.some((i) => i.produtoId === p.id))}
          sugestoes={sugestoes}
          onIdentificar={identificar}
          onCriarProduto={async (nome, unidade) => {
            const novo = await estoqueRepositorio.criarProduto({ nome: nome.trim(), unidade });
            await recarregarProdutos();
            return novo.id;
          }}
          onConfirmar={(escolhas, fatores) => {
            setItens((atual) => atual.map((item, i) => ({ ...item, produtoId: escolhas[i], fatorConversao: String(fatores[i] ?? 1) })));
            setModalProdutos(false);
          }}
          onFechar={() => setModalProdutos(false)}
        />
      )}
      {modalParcelas && (
        <ModalParcelamento
          valorTotal={totais.valorTotal}
          dataVencimentoInicial={dataCompra}
          parcelasIniciais={parcelas ?? undefined}
          onFechar={() => setModalParcelas(false)}
          onConfirmar={(novas) => {
            setParcelas(novas);
            setModalParcelas(false);
          }}
        />
      )}
    </div>
  );
}
