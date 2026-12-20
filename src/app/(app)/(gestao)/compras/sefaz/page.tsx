"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { CompraForm } from "@/components/compras/CompraForm";
import { emAba } from "@/components/layout/AbasContext";
import { PageHeader } from "@/components/layout/PageHeader";
import { useStatusPlano } from "@/components/layout/StatusPlanoContext";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { formatarData, formatarMoeda } from "@/lib/formatadores";
import { mensagemDeErro } from "@/lib/mensagemErroAcao";
import { lerNfe, type DadosNfe } from "@/lib/nfe/lerNfe";
import { ErroXml } from "@/lib/nfe/xml";
import { darCiencia, listarRecebidas, xmlDaRecebida } from "@/services/data/server/notasRecebidasActions";
import type { NotaRecebida, NotasRecebidas } from "@/types/notaRecebida";

const falha = (e: unknown) => ({ ok: false as const, mensagem: mensagemDeErro(e) });

/** Notas que os fornecedores emitiram contra o CNPJ. O XML segue o mesmo caminho da importação de arquivo. */
function BuscarNaSefazPage() {
  const { somenteLeitura } = useStatusPlano();
  const [dados, setDados] = useState<NotasRecebidas | null>(null);
  const [nfe, setNfe] = useState<DadosNfe | null>(null);
  const [chave, setChave] = useState("");
  const [ocupada, setOcupada] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const carregar = useCallback(() => {
    void listarRecebidas()
      .catch(falha)
      .then((r) => (r.ok ? setDados(r.dados) : setErro(r.mensagem)));
  }, []);
  useEffect(() => {
    if (!somenteLeitura) carregar();
  }, [carregar, somenteLeitura]);

  async function lancar(c: string) {
    setOcupada(c);
    setErro(null);
    setAviso(null);
    const r = await xmlDaRecebida(c).catch(falha);
    setOcupada(null);
    if (!r.ok) return setErro(r.mensagem);
    try {
      setNfe(lerNfe(r.dados));
    } catch (e) {
      setErro(e instanceof ErroXml ? e.message : "Não consegui ler o XML desta nota.");
    }
  }

  async function ciencia(n: NotaRecebida) {
    setOcupada(n.chave);
    setErro(null);
    const r = await darCiencia(n.chave).catch(falha);
    setOcupada(null);
    if (!r.ok) return setErro(r.mensagem);
    setAviso("Ciência registrada na SEFAZ. Os itens costumam chegar em alguns minutos.");
    carregar();
  }

  return (
    <div className="mx-auto max-w-4xl animar-entrada">
      <PageHeader titulo="Buscar notas na SEFAZ" />
      {somenteLeitura ? (
        <Card className="text-sm text-muted">Somente leitura: para lançar compras, fale com a equipe.</Card>
      ) : nfe ? (
        <div className="flex flex-col gap-4">
          <Button variante="ghost" tamanho="sm" onClick={() => setNfe(null)}>
            ← Voltar à lista
          </Button>
          <CompraForm key={nfe.chaveAcesso} origem="xml" dadosNfe={nfe} />
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {erro && <p role="alert" className="text-sm text-danger">{erro}</p>}
          {aviso && <p role="status" className="text-sm text-success">{aviso}</p>}
          {!dados && !erro && <Card className="h-32 animate-pulse bg-surface-2">{null}</Card>}
          {dados && !dados.ativa && <Card className="text-sm text-muted">A busca na SEFAZ ainda não foi ativada para esta empresa. Enquanto isso, importe o arquivo XML que o fornecedor enviou.</Card>}
          {dados?.ativa && (
            <>
              {dados.teste && <p className="text-sm text-warning">Modo de teste: a lista vem do ambiente de homologação, não das suas compras reais.</p>}
              <Card className="flex flex-wrap items-end gap-2">
                <div className="min-w-0 flex-1 basis-64">
                  <Input label="Tem a chave de acesso? (44 números)" inputMode="numeric" value={chave} onChange={(e) => setChave(e.target.value.replace(/[^\d ]/g, ""))} />
                </div>
                <Button variante="outline" onClick={() => void lancar(chave)} disabled={chave.replace(/\D/g, "").length !== 44 || ocupada !== null}>
                  Buscar pela chave
                </Button>
              </Card>
              {dados.incompleta && <p className="text-sm text-muted">Há mais notas do que cabem aqui. Use a chave para achar uma específica.</p>}
              {dados.notas.length === 0 ? (
                <Card className="text-sm text-muted">Nenhuma nota recebida ainda.</Card>
              ) : (
                <Card>
                  <ul className="divide-y divide-border">
                    {dados.notas.map((n) => (
                      <li key={n.chave} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3 text-sm">
                        <span className="min-w-0 flex-1 basis-56">
                          <span className="block truncate font-medium">{n.emitente || n.documento}</span>
                          <span className="block text-xs text-muted">
                            {formatarData(n.data)} · chave final {n.chave.slice(-6)}
                            {n.cancelada && <span className="text-danger"> · cancelada pelo fornecedor</span>}
                          </span>
                        </span>
                        <span className="tabular-nums">{formatarMoeda(n.valor)}</span>
                        {n.compra ? (
                          <Link href={`/compras/${n.compra.id}`} className="text-primary underline">
                            Compra nº {n.compra.numero}
                          </Link>
                        ) : n.cancelada ? null : (
                          <span className="flex gap-2">
                            {n.semCiencia && (
                              <Button variante="ghost" tamanho="sm" onClick={() => void ciencia(n)} disabled={ocupada !== null}>
                                Dar ciência
                              </Button>
                            )}
                            <Button tamanho="sm" onClick={() => void lancar(n.chave)} disabled={ocupada !== null}>
                              {ocupada === n.chave ? "Aguarde…" : "Lançar compra"}
                            </Button>
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </Card>
              )}
              <p className="text-xs text-muted">Dar ciência registra na SEFAZ que você sabe da nota. Não confirma a compra nem paga nada.</p>
            </>
          )}
        </div>
      )}
    </div>
  );
}

export default emAba(BuscarNaSefazPage);
