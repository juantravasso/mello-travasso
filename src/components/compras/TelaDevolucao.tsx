"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ICONE_DEVOLUCAO, ROTULO_DEVOLUCAO } from "@/components/compras/TelaDevolucoes";
import { Relatorio, type ColunaRelatorio } from "@/components/erp/Relatorio";
import { TelaModulo } from "@/components/erp/TelaModulo";
import { quantidade } from "@/components/estoque/LivroEstoque";
import { useStatusPlano } from "@/components/layout/StatusPlanoContext";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";
import { formatarNumeroCompra } from "@/lib/compras";
import { formatarMoeda, hojeISO, lerNumero } from "@/lib/formatadores";
import { mensagemDeErro } from "@/lib/mensagemErroAcao";
import { cancelarDevolucao, efetivarDevolucao, obterDevolucao, registrarNfeDevolucao, salvarDevolucao } from "@/services/data/server/devolucaoActions";
import { obterPosicoes } from "@/services/data/server/depositoActions";
import type { Deposito, ResultadoAction } from "@/types";
import type { DevolucaoDetalhe, FinanceiroDevolucao, ItemDevolucao } from "@/types/devolucao";

const emTexto = (n: number) => String(n).replace(".", ",");

export function TelaDevolucao({ id }: { id: string }) {
  const { somenteLeitura } = useStatusPlano();
  const [dev, setDev] = useState<DevolucaoDetalhe | null>(null);
  const [depositos, setDepositos] = useState<Deposito[]>([]);
  const [posicoes, setPosicoes] = useState<Record<string, Record<string, number>>>({});
  const [depositoId, setDepositoId] = useState("");
  const [motivo, setMotivo] = useState("");
  const [retorno, setRetorno] = useState("");
  const [chaveNf, setChaveNf] = useState("");
  const [linhas, setLinhas] = useState<Record<string, { quantidade: string; valor: string }>>({});
  const [financeiro, setFinanceiro] = useState<FinanceiroDevolucao>("abater");
  const [vencimento, setVencimento] = useState(hojeISO());
  const [mudou, setMudou] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [confirmando, setConfirmando] = useState<"efetivar" | "cancelar" | null>(null);
  const [relatorio, setRelatorio] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const falhar = (e: unknown) => setErro(mensagemDeErro(e));

  function aplicar(d: DevolucaoDetalhe) {
    setDev(d);
    setDepositoId(d.depositoId);
    setMotivo(d.motivo);
    setRetorno(d.retorno ?? "");
    setChaveNf(d.nfDevolucao?.chave ?? "");
    setLinhas(
      Object.fromEntries(
        d.devolviveis.map((i) => {
          const salvo = d.itens.find((x) => x.compraItemId === i.compraItemId);
          return [i.compraItemId, { quantidade: salvo ? emTexto(salvo.quantidade) : "", valor: emTexto(salvo?.valorUnitario ?? i.valorUnitario) }];
        }),
      ),
    );
    setMudou(false);
  }

  useEffect(() => {
    void obterDevolucao(id)
      .then((r) => (r.ok ? aplicar(r.dados) : setErro(r.mensagem)))
      .catch(falhar);
    void obterPosicoes()
      .then((r) => {
        if (!r.ok) return;
        setDepositos(r.dados.depositos);
        setPosicoes(r.dados.posicoes);
      })
      .catch(falhar);
  }, [id]);

  if (!dev) return <p className={erro ? "text-sm text-danger" : "text-sm text-muted"}>{erro ?? "Carregando…"}</p>;

  const editavel = dev.status === "rascunho" && !somenteLeitura;
  const escolhidos = dev.devolviveis.flatMap((i) => {
    const l = linhas[i.compraItemId];
    const q = lerNumero(l?.quantidade ?? "");
    return l?.quantidade.trim() ? [{ compraItemId: i.compraItemId, quantidade: q, valorUnitario: lerNumero(l.valor) }] : [];
  });
  const invalida = escolhidos.some((i) => !(i.quantidade > 0) || !(i.valorUnitario >= 0));
  const total = editavel ? escolhidos.reduce((s, i) => s + (i.quantidade > 0 ? i.quantidade * (i.valorUnitario || 0) : 0), 0) : dev.total;
  const mudar = (itemId: string, campo: "quantidade" | "valor", valor: string) => {
    setLinhas((atual) => ({ ...atual, [itemId]: { ...atual[itemId]!, [campo]: valor } }));
    setMudou(true);
  };

  async function executar(acao: () => Promise<ResultadoAction<DevolucaoDetalhe>>, mensagem: string) {
    setEnviando(true);
    setErro(null);
    setAviso(null);
    try {
      const r = await acao();
      if (r.ok) {
        aplicar(r.dados);
        setAviso(mensagem);
      } else setErro(r.mensagem);
    } catch (e) {
      falhar(e);
    } finally {
      setEnviando(false);
      setConfirmando(null);
    }
  }

  const colunas: ColunaRelatorio<ItemDevolucao & { id: string }>[] = [
    { titulo: "Produto", celula: (i) => i.descricao },
    { titulo: "Quantidade", celula: (i) => quantidade(i.quantidade, i.unidade), alinhar: "direita" },
    { titulo: "Valor unitário", celula: (i) => formatarMoeda(i.valorUnitario), alinhar: "direita" },
    { titulo: "Total", celula: (i) => formatarMoeda(i.valorTotal), alinhar: "direita" },
  ];

  return (
    <TelaModulo
      titulo={`Devolução nº ${dev.numero} · ${dev.fornecedorNome}`}
      icone={ICONE_DEVOLUCAO}
      acoes={
        <>
          <Badge tom={ROTULO_DEVOLUCAO[dev.status].tom}>{ROTULO_DEVOLUCAO[dev.status].texto}</Badge>
          <Link href="/compras/devolucoes">
            <Button tamanho="sm" variante="ghost">
              Voltar
            </Button>
          </Link>
          <Button tamanho="sm" variante="outline" onClick={() => setRelatorio(true)} disabled={dev.itens.length === 0 || mudou}>
            Espelho
          </Button>
          {editavel && (
            <>
              <Button tamanho="sm" variante="outline" onClick={() => void executar(() => salvarDevolucao(id, { depositoId, motivo, retorno: retorno || undefined, itens: escolhidos }), "Rascunho salvo.")} disabled={enviando || invalida}>
                Salvar
              </Button>
              <Button tamanho="sm" onClick={() => setConfirmando("efetivar")} disabled={enviando || mudou || dev.itens.length === 0} title={mudou ? "Salve antes de efetivar" : undefined}>
                Efetivar
              </Button>
            </>
          )}
        </>
      }
    >
      {aviso && <p role="status" className="text-sm text-success">{aviso}</p>}
      {erro && <p role="alert" className="text-sm text-danger">{erro}</p>}
      <p className="text-sm text-muted">
        <Link href={`/compras/${dev.compraId}`} className="text-primary underline">
          Compra {formatarNumeroCompra(dev.compraNumero)}
        </Link>
        {dev.numeroNf ? ` · NF ${dev.numeroNf}` : ""} · aberta por {dev.criadoPorNome}
        {dev.efetivadoPorNome ? ` · efetivada por ${dev.efetivadoPorNome}` : ""}
      </p>

      <Card className="flex flex-col gap-3">
        <Select label="Sai do depósito" value={depositoId} disabled={!editavel} onChange={(e) => {
          setDepositoId(e.target.value);
          setMudou(true);
        }}>
          {depositos.map((d) => (
            <option key={d.id} value={d.id}>
              {d.nome}
            </option>
          ))}
        </Select>
        <Input label="Motivo" value={motivo} disabled={!editavel} maxLength={300} placeholder="Ex.: veio quebrado" onChange={(e) => {
          setMotivo(e.target.value);
          setMudou(true);
        }} />
        <Textarea label="Retorno do fornecedor (opcional)" value={retorno} disabled={!editavel} onChange={(e) => {
          setRetorno(e.target.value);
          setMudou(true);
        }} />
      </Card>

      <Card className="flex flex-col gap-2">
        <ul className="divide-y divide-border">
          {(editavel ? dev.devolviveis : dev.itens).map((i) => {
            const salvo = dev.itens.find((x) => x.compraItemId === i.compraItemId);
            const disponivel = dev.devolviveis.find((x) => x.compraItemId === i.compraItemId)?.disponivel ?? 0;
            const saldo = posicoes[i.produtoId]?.[depositoId] ?? 0;
            return (
              <li key={i.compraItemId} className="flex flex-wrap items-end gap-2 py-2 text-sm">
                <div className="min-w-44 flex-1">
                  <p className="font-medium">{i.descricao}</p>
                  {editavel ? (
                    <p className="text-xs text-muted">
                      Pode devolver {quantidade(disponivel, i.unidade)} · no depósito {quantidade(saldo, i.unidade)}
                      {lerNumero(linhas[i.compraItemId]?.quantidade ?? "") > Math.min(disponivel, saldo) && <span className="text-danger"> · passa do que dá para devolver</span>}
                    </p>
                  ) : (
                    <p className="text-xs text-muted">
                      {quantidade(salvo?.quantidade ?? 0, i.unidade)} × {formatarMoeda(salvo?.valorUnitario ?? 0)}
                    </p>
                  )}
                </div>
                {editavel ? (
                  <>
                    <div className="w-24">
                      <Input aria-label={`Quantidade a devolver de ${i.descricao}`} placeholder="Qtde" inputMode="decimal" value={linhas[i.compraItemId]?.quantidade ?? ""} onChange={(e) => mudar(i.compraItemId, "quantidade", e.target.value)} />
                    </div>
                    <div className="w-32">
                      <Input aria-label={`Valor unitário de ${i.descricao}`} inputMode="decimal" value={linhas[i.compraItemId]?.valor ?? ""} onChange={(e) => mudar(i.compraItemId, "valor", e.target.value)} />
                    </div>
                  </>
                ) : (
                  <span className="font-semibold tabular-nums">{formatarMoeda(salvo?.valorTotal ?? 0)}</span>
                )}
              </li>
            );
          })}
        </ul>
        <p className="text-right text-sm font-semibold tabular-nums">Total {formatarMoeda(total)}</p>
      </Card>

      {dev.status === "efetivada" && dev.ajustes.length > 0 && (
        <Card className="flex flex-col gap-1 text-sm">
          <p className="font-medium">O que mudou no financeiro</p>
          {dev.ajustes.map((a) => (
            <p key={a} className="text-muted">
              {a}
            </p>
          ))}
        </Card>
      )}

      {dev.status === "efetivada" && (
        <Card className="flex flex-col gap-2 text-sm">
          <p className="font-medium">NF-e de devolução</p>
          <p className="text-muted">
            {dev.nfDevolucao ? `Registrada: nota ${dev.nfDevolucao.numero}, série ${dev.nfDevolucao.serie}.` : "Emita a nota no seu emissor e registre aqui a chave de acesso."}
          </p>
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-0 flex-1 basis-64">
              <Input label="Chave de acesso (44 números)" inputMode="numeric" value={chaveNf} disabled={somenteLeitura} onChange={(e) => setChaveNf(e.target.value.replace(/[^\d ]/g, ""))} />
            </div>
            <Button
              tamanho="sm"
              variante="outline"
              disabled={somenteLeitura || enviando || chaveNf.replace(/\s/g, "") === (dev.nfDevolucao?.chave ?? "")}
              onClick={() => void executar(() => registrarNfeDevolucao(id, chaveNf), chaveNf.trim() ? "Nota registrada." : "Registro da nota apagado.")}
            >
              Registrar
            </Button>
          </div>
        </Card>
      )}

      {editavel && (
        <Button variante="ghost" tamanho="sm" className="w-fit" onClick={() => setConfirmando("cancelar")}>
          Cancelar devolução
        </Button>
      )}

      {confirmando && (
        <Modal titulo={confirmando === "efetivar" ? "Efetivar devolução?" : "Cancelar devolução?"} onFechar={() => setConfirmando(null)}>
          <div className="flex flex-col gap-3">
            {confirmando === "efetivar" ? (
              <>
                <p className="text-sm">A mercadoria sai do depósito e o financeiro é acertado em {formatarMoeda(dev.total)}. Depois de efetivada não dá para desfazer.</p>
                <Select label="E o dinheiro?" value={financeiro} onChange={(e) => setFinanceiro(e.target.value as FinanceiroDevolucao)}>
                  <option value="abater">Abater das parcelas em aberto ({formatarMoeda(dev.emAberto)})</option>
                  <option value="receber">O fornecedor vai me devolver (conta a receber)</option>
                </Select>
                {(financeiro === "receber" || dev.total > dev.emAberto) && (
                  <Input label={financeiro === "receber" ? "Previsão de recebimento" : "O que passar do aberto vira conta a receber, vencendo em"} type="date" value={vencimento} onChange={(e) => setVencimento(e.target.value)} />
                )}
              </>
            ) : (
              <p className="text-sm">O rascunho fica no histórico e nada muda no estoque nem no financeiro.</p>
            )}
            <div className="flex gap-3">
              <Button variante="outline" className="flex-1" onClick={() => setConfirmando(null)}>
                Voltar
              </Button>
              <Button
                className="flex-1"
                disabled={enviando}
                onClick={() =>
                  void (confirmando === "efetivar"
                    ? executar(() => efetivarDevolucao({ id, financeiro, vencimento }), "Devolução efetivada.")
                    : executar(() => cancelarDevolucao(id), "Devolução cancelada."))
                }
              >
                {enviando ? "Aguarde…" : confirmando === "efetivar" ? "Efetivar" : "Cancelar devolução"}
              </Button>
            </div>
          </div>
        </Modal>
      )}
      {relatorio && (
        <Relatorio
          titulo={`Devolução ao fornecedor nº ${dev.numero}`}
          subtitulo={`${dev.fornecedorNome} · Compra ${formatarNumeroCompra(dev.compraNumero)}${dev.numeroNf ? ` · NF ${dev.numeroNf}` : ""} · Motivo: ${dev.motivo}${dev.nfDevolucao ? ` · NF-e de devolução ${dev.nfDevolucao.numero}, série ${dev.nfDevolucao.serie}, chave ${dev.nfDevolucao.chave}` : ""}`}
          colunas={colunas}
          linhas={dev.itens.map((i) => ({ ...i, id: i.compraItemId }))}
          resumo={
            <p className="text-sm">
              Total a devolver: <strong>{formatarMoeda(dev.total)}</strong>. Documento sem valor fiscal.
            </p>
          }
          onFechar={() => setRelatorio(false)}
        />
      )}
    </TelaModulo>
  );
}
