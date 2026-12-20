"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { TelaModulo } from "@/components/erp/TelaModulo";
import { useStatusPlano } from "@/components/layout/StatusPlanoContext";
import { FolhaOrcamento } from "@/components/orcamentos/FolhaOrcamento";
import { ModalAprovar } from "@/components/orcamentos/ModalAprovar";
import { ICONE_ORCAMENTO, situacao } from "@/components/orcamentos/TelaOrcamentos";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";
import { mensagemDoOrcamento, totaisDoOrcamento, totalDaLinha } from "@/lib/erp/orcamento";
import { formatarData, formatarMoeda, hojeISO, lerNumero } from "@/lib/formatadores";
import { linkWhatsappComMensagem } from "@/lib/mensagemAcesso";
import { mensagemDeErro } from "@/lib/mensagemErroAcao";
import { obterOrcamento, opcoesDoOrcamento, responderOrcamento, salvarOrcamento } from "@/services/data/server/orcamentosActions";
import type { LinhaOrcamento, OpcoesOrcamento, OrcamentoDetalhado, TipoLinhaOrcamento } from "@/types/orcamento";

interface LinhaEditavel {
  tipo: TipoLinhaOrcamento;
  produtoId?: string;
  descricao: string;
  unidade: string;
  quantidade: string;
  valor: string;
}

const emTexto = (n: number) => String(n).replace(".", ",");
const emReais = (n: number) => n.toFixed(2).replace(".", ",");
const linhaNova = (tipo: TipoLinhaOrcamento): LinhaEditavel => ({ tipo, descricao: "", unidade: tipo === "servico" ? "" : "un", quantidade: "1", valor: "" });
const daqui = (dias: number) => new Date(Date.parse(`${hojeISO()}T12:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10);

/** Novo orçamento (sem id) ou um já gravado: editável enquanto não foi respondido. */
export function TelaOrcamento({ id }: { id?: string }) {
  const router = useRouter();
  const { somenteLeitura } = useStatusPlano();
  const [orcamento, setOrcamento] = useState<OrcamentoDetalhado | null>(null);
  const [opcoes, setOpcoes] = useState<OpcoesOrcamento | null>(null);
  const [clienteId, setClienteId] = useState("");
  const [titulo, setTitulo] = useState("");
  const [endereco, setEndereco] = useState("");
  const [data, setData] = useState(hojeISO());
  const [validade, setValidade] = useState(() => daqui(15));
  const [linhas, setLinhas] = useState<LinhaEditavel[]>([linhaNova("servico")]);
  const [desconto, setDesconto] = useState("");
  const [condicoes, setCondicoes] = useState("");
  const [prazo, setPrazo] = useState("");
  const [observacao, setObservacao] = useState("");
  const [mudou, setMudou] = useState(!id);
  const [enviando, setEnviando] = useState(false);
  const [modal, setModal] = useState<"aprovar" | "recusar" | "cancelar" | "folha" | null>(null);
  const [motivo, setMotivo] = useState("");
  const [aviso, setAviso] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const falhar = (e: unknown) => setErro(mensagemDeErro(e));

  function aplicar(o: OrcamentoDetalhado) {
    setOrcamento(o);
    setClienteId(o.clienteId);
    setTitulo(o.titulo);
    setEndereco(o.endereco ?? "");
    setData(o.data);
    setValidade(o.validadeAte);
    setLinhas(o.itens.map((i) => ({ tipo: i.tipo, produtoId: i.produtoId, descricao: i.descricao, unidade: i.unidade ?? "", quantidade: emTexto(i.quantidade), valor: emReais(i.valorUnitario) })));
    setDesconto(o.desconto ? emReais(o.desconto) : "");
    setCondicoes(o.condicoes ?? "");
    setPrazo(o.prazo ?? "");
    setObservacao(o.observacao ?? "");
    setMudou(false);
  }

  useEffect(() => {
    void opcoesDoOrcamento()
      .then((r) => (r.ok ? setOpcoes(r.dados) : setErro(r.mensagem)))
      .catch(falhar);
    if (id) {
      void obterOrcamento(id)
        .then((r) => (r.ok ? aplicar(r.dados) : setErro(r.mensagem)))
        .catch(falhar);
    }
  }, [id]);

  if (!opcoes || (id && !orcamento)) return <p className={erro ? "text-sm text-danger" : "text-sm text-muted"}>{erro ?? "Carregando…"}</p>;

  const status = orcamento?.status ?? "rascunho";
  const editavel = !somenteLeitura && (status === "rascunho" || status === "enviado");
  const itens: LinhaOrcamento[] = linhas.map((l) => ({
    tipo: l.tipo,
    produtoId: l.produtoId,
    descricao: l.descricao.trim(),
    unidade: l.unidade.trim() || undefined,
    quantidade: lerNumero(l.quantidade) || 0,
    valorUnitario: l.valor.trim() ? lerNumero(l.valor) || 0 : 0,
  }));
  const valorDesconto = desconto.trim() ? lerNumero(desconto) || 0 : 0;
  const totais = totaisDoOrcamento(itens, valorDesconto);
  const pronto = clienteId !== "" && titulo.trim().length >= 3 && itens.length > 0 && itens.every((i) => i.descricao && i.quantidade > 0) && totais.total > 0;

  const marcar = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setMudou(true);
  };
  const mudarLinha = (indice: number, mudancas: Partial<LinhaEditavel>) => {
    setLinhas((atual) => atual.map((l, i) => (i === indice ? { ...l, ...mudancas } : l)));
    setMudou(true);
  };

  /** Escreveu um serviço que já existe no catálogo: traz unidade e último preço, se ainda não preenchidos. */
  function descrever(indice: number, texto: string) {
    const conhecido = linhas[indice]?.tipo === "servico" ? opcoes!.servicos.find((s) => s.nome.toLocaleLowerCase("pt-BR") === texto.trim().toLocaleLowerCase("pt-BR")) : undefined;
    mudarLinha(indice, { descricao: texto, ...(conhecido && !linhas[indice]!.valor ? { valor: emReais(conhecido.preco), unidade: conhecido.unidade ?? "" } : {}) });
  }

  function escolherProduto(indice: number, produtoId: string) {
    const p = opcoes!.produtos.find((x) => x.id === produtoId);
    mudarLinha(indice, { produtoId: p?.id, descricao: p?.nome ?? "", unidade: p?.unidade ?? "un", valor: p?.preco !== undefined ? emReais(p.preco) : "" });
  }

  async function salvar() {
    setEnviando(true);
    setErro(null);
    setAviso(null);
    try {
      const r = await salvarOrcamento({ clienteId, data, validadeAte: validade, titulo, endereco, itens, desconto: valorDesconto, condicoes, prazo, observacao }, id, orcamento?.versao);
      if (!r.ok) return setErro(r.mensagem);
      if (!id) return router.replace(`/orcamentos/${r.dados.id}`);
      const atual = await obterOrcamento(id);
      if (atual.ok) aplicar(atual.dados);
      setAviso("Orçamento salvo.");
    } catch (e) {
      falhar(e);
    } finally {
      setEnviando(false);
    }
  }

  async function responder(novo: "enviado" | "recusado" | "cancelado" | "rascunho", mensagem: string) {
    if (!id) return;
    setErro(null);
    setAviso(null);
    try {
      const r = await responderOrcamento(id, novo, motivo);
      if (r.ok) {
        aplicar(r.dados);
        setAviso(mensagem);
      } else setErro(r.mensagem);
    } catch (e) {
      falhar(e);
    } finally {
      setModal(null);
    }
  }

  const link = orcamento
    ? linkWhatsappComMensagem(mensagemDoOrcamento({ numero: orcamento.numero, titulo: orcamento.titulo, total: orcamento.total, validadeAte: orcamento.validadeAte, clienteNome: orcamento.clienteNome, empresa: orcamento.empresa.nome }), orcamento.clienteTelefone)
    : "";

  return (
    <TelaModulo
      titulo={orcamento ? `Orçamento nº ${orcamento.numero}` : "Novo orçamento"}
      icone={ICONE_ORCAMENTO}
      acoes={
        <>
          {orcamento && <Badge tom={situacao(orcamento).tom}>{situacao(orcamento).texto}</Badge>}
          <Link href="/orcamentos">
            <Button tamanho="sm" variante="ghost">
              Voltar
            </Button>
          </Link>
          {orcamento && (
            <Button tamanho="sm" variante="outline" onClick={() => setModal("folha")} disabled={mudou} title={mudou ? "Salve antes de gerar o PDF" : undefined}>
              PDF
            </Button>
          )}
          {orcamento && editavel && !mudou && (
            <a href={link} target="_blank" rel="noopener noreferrer" onClick={() => status === "rascunho" && void responder("enviado", "Marcado como enviado.")}>
              <Button tamanho="sm" variante="outline">
                WhatsApp
              </Button>
            </a>
          )}
          {editavel && (
            <Button tamanho="sm" variante={orcamento && !mudou ? "outline" : "primary"} onClick={() => void salvar()} disabled={!pronto || enviando || !mudou}>
              {enviando ? "Salvando…" : "Salvar"}
            </Button>
          )}
          {orcamento && editavel && (
            <Button tamanho="sm" onClick={() => setModal("aprovar")} disabled={mudou}>
              Aprovar
            </Button>
          )}
        </>
      }
    >
      {aviso && <p role="status" className="text-sm text-success">{aviso}</p>}
      {erro && <p role="alert" className="text-sm text-danger">{erro}</p>}
      {orcamento?.status === "aprovado" && orcamento.obraId && (
        <Card className="text-sm">
          Aprovado por {orcamento.respondidoPorNome}. Projeto{" "}
          <Link href={`/obras/${orcamento.obraId}`} className="text-primary underline">
            {orcamento.projetoNome ?? "abrir"}
          </Link>
          ; as parcelas estão em{" "}
          <Link href="/contas-a-receber" className="text-primary underline">
            Contas a receber
          </Link>
          .{" "}
          <Link href={`/notas-fiscais?orcamento=${orcamento.id}`} className="text-primary underline">
            Emitir nota de serviço
          </Link>
        </Card>
      )}
      {orcamento?.status === "recusado" && orcamento.motivoRecusa && <p className="text-sm text-muted">Motivo da recusa: {orcamento.motivoRecusa}</p>}

      <Card className="grid gap-3 md:grid-cols-2">
        {opcoes.clientes.length === 0 ? (
          <p className="text-sm md:col-span-2">
            Cadastre o cliente primeiro em{" "}
            <Link href="/clientes" className="text-primary underline">
              Clientes
            </Link>
            .
          </p>
        ) : (
          <Select
            label="Cliente"
            value={clienteId}
            disabled={!editavel}
            onChange={(e) => {
              marcar(setClienteId)(e.target.value);
              if (!endereco) setEndereco(opcoes.clientes.find((c) => c.id === e.target.value)?.endereco ?? "");
            }}
          >
            <option value="">Escolha o cliente</option>
            {opcoes.clientes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nome}
              </option>
            ))}
          </Select>
        )}
        <Input label="Serviço" value={titulo} disabled={!editavel} maxLength={120} placeholder="Ex.: Pintura do apartamento 302" onChange={(e) => marcar(setTitulo)(e.target.value)} />
        <Input label="Local do serviço (opcional)" value={endereco} disabled={!editavel} maxLength={200} onChange={(e) => marcar(setEndereco)(e.target.value)} />
        <div className="grid grid-cols-2 gap-3">
          <Input label="Data" type="date" value={data} disabled={!editavel} onChange={(e) => marcar(setData)(e.target.value)} />
          <Input label="Válido até" type="date" value={validade} disabled={!editavel} onChange={(e) => marcar(setValidade)(e.target.value)} />
        </div>
      </Card>

      <datalist id="servicos-orcados">
        {opcoes.servicos.map((s) => (
          <option key={s.nome} value={s.nome} />
        ))}
      </datalist>

      {linhas.map((l, indice) => (
        <Card key={indice} className="grid grid-cols-6 items-end gap-2">
          <div className="col-span-6 md:col-span-3">
            {l.tipo === "material" ? (
              <Select label="Material do estoque" value={l.produtoId ?? ""} disabled={!editavel} onChange={(e) => escolherProduto(indice, e.target.value)}>
                <option value="">{l.descricao || "Escolha o produto"}</option>
                {opcoes.produtos.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nome}
                  </option>
                ))}
              </Select>
            ) : (
              <Input label="Serviço / mão de obra" list="servicos-orcados" value={l.descricao} disabled={!editavel} maxLength={300} onChange={(e) => descrever(indice, e.target.value)} />
            )}
          </div>
          <div className="col-span-2 md:col-span-1">
            <Input label={`Qtde${l.unidade ? ` (${l.unidade})` : ""}`} inputMode="decimal" value={l.quantidade} disabled={!editavel} onChange={(e) => mudarLinha(indice, { quantidade: e.target.value })} />
          </div>
          <div className="col-span-3 md:col-span-1">
            <Input label="Valor unitário" inputMode="decimal" value={l.valor} disabled={!editavel} onChange={(e) => mudarLinha(indice, { valor: e.target.value })} />
          </div>
          <div className="col-span-1 flex flex-col items-end gap-1">
            <span className="text-sm font-semibold tabular-nums">{formatarMoeda(totalDaLinha(itens[indice]!))}</span>
            {editavel && linhas.length > 1 && (
              <button
                type="button"
                aria-label={`Remover linha ${indice + 1}`}
                className="text-xs text-muted hover:text-danger"
                onClick={() => {
                  setLinhas((a) => a.filter((_, i) => i !== indice));
                  setMudou(true);
                }}
              >
                Remover
              </button>
            )}
          </div>
        </Card>
      ))}
      {editavel && (
        <div className="flex gap-2">
          <Button variante="outline" tamanho="sm" onClick={() => marcar(setLinhas)([...linhas, linhaNova("servico")])}>
            + Serviço
          </Button>
          <Button variante="outline" tamanho="sm" onClick={() => marcar(setLinhas)([...linhas, linhaNova("material")])} disabled={opcoes.produtos.length === 0}>
            + Material
          </Button>
        </div>
      )}

      <Card className="grid gap-3 md:grid-cols-2">
        <Input label="Condições de pagamento" value={condicoes} disabled={!editavel} maxLength={1000} placeholder="Ex.: 50% na aprovação, 50% na entrega" onChange={(e) => marcar(setCondicoes)(e.target.value)} />
        <Input label="Prazo de execução" value={prazo} disabled={!editavel} maxLength={200} placeholder="Ex.: 10 dias úteis" onChange={(e) => marcar(setPrazo)(e.target.value)} />
        <div className="md:col-span-2">
          <Textarea label="Observações (aparecem para o cliente)" value={observacao} disabled={!editavel} onChange={(e) => marcar(setObservacao)(e.target.value)} />
        </div>
        <Input label="Desconto (R$)" inputMode="decimal" value={desconto} disabled={!editavel} onChange={(e) => marcar(setDesconto)(e.target.value)} />
        <div className="text-right text-sm tabular-nums">
          <p className="text-muted">
            Serviços {formatarMoeda(totais.servicos)} · materiais {formatarMoeda(totais.materiais)}
          </p>
          <p className="text-lg font-bold">Total {formatarMoeda(totais.total)}</p>
        </div>
      </Card>

      {orcamento && !somenteLeitura && (
        <div className="flex flex-wrap gap-2">
          {editavel && status === "rascunho" && !mudou && (
            <Button variante="ghost" tamanho="sm" onClick={() => void responder("enviado", "Marcado como enviado.")}>
              Marcar como enviado
            </Button>
          )}
          {editavel && (
            <Button variante="ghost" tamanho="sm" onClick={() => setModal("recusar")}>
              Cliente recusou
            </Button>
          )}
          {status === "recusado" && (
            <Button variante="outline" tamanho="sm" onClick={() => void responder("rascunho", "Orçamento reaberto.")}>
              Reabrir para revisar
            </Button>
          )}
          {(editavel || status === "recusado") && (
            <Button variante="ghost" tamanho="sm" onClick={() => setModal("cancelar")}>
              Cancelar orçamento
            </Button>
          )}
          <p className="ml-auto text-xs text-muted">
            Criado por {orcamento.criadoPorNome} em {formatarData(orcamento.data)}
          </p>
        </div>
      )}

      {modal === "folha" && orcamento && <FolhaOrcamento orcamento={orcamento} onFechar={() => setModal(null)} />}
      {modal === "aprovar" && orcamento && (
        <ModalAprovar
          orcamento={orcamento}
          projetos={opcoes.projetos}
          onFechar={() => setModal(null)}
          onAprovado={(o) => {
            setModal(null);
            aplicar(o);
            setAviso("Orçamento aprovado. Projeto e parcelas lançados.");
          }}
        />
      )}
      {(modal === "recusar" || modal === "cancelar") && (
        <Modal titulo={modal === "recusar" ? "Cliente recusou?" : "Cancelar orçamento?"} onFechar={() => setModal(null)}>
          <div className="flex flex-col gap-3">
            {modal === "recusar" ? (
              <Input label="Motivo (opcional)" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={300} placeholder="Ex.: achou caro" />
            ) : (
              <p className="text-sm">O orçamento fica no histórico como cancelado.</p>
            )}
            <div className="flex gap-3">
              <Button variante="outline" className="flex-1" onClick={() => setModal(null)}>
                Voltar
              </Button>
              <Button className="flex-1" onClick={() => void (modal === "recusar" ? responder("recusado", "Marcado como recusado.") : responder("cancelado", "Orçamento cancelado."))}>
                Confirmar
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </TelaModulo>
  );
}
