"use client";

import { useRelatorio } from "@/components/relatorios/useRelatorio";
import { useCallback, useEffect, useState } from "react";
import { Relatorio } from "@/components/erp/Relatorio";
import { TabelaCadastro, type Coluna } from "@/components/erp/TabelaCadastro";
import { TelaModulo } from "@/components/erp/TelaModulo";
import { useStatusPlano } from "@/components/layout/StatusPlanoContext";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";
import type { StatusNota } from "@/lib/erp/notaServico";
import { formatarData, formatarMoeda, hojeISO, lerNumero } from "@/lib/formatadores";
import { mensagemDeErro } from "@/lib/mensagemErroAcao";
import { atualizarNota, cancelarNota, emitirNota, listarNotas, opcoesDaNota } from "@/services/data/server/notaServicoActions";
import type { NotaResumo, OpcoesDaNota } from "@/types/notaServico";

const SITUACAO: Record<StatusNota, { rotulo: string; cor: string }> = {
  autorizada: { rotulo: "Autorizada", cor: "text-success" },
  processando: { rotulo: "Processando", cor: "text-warning" },
  incerta: { rotulo: "Sem confirmação", cor: "text-warning" },
  rejeitada: { rotulo: "Recusada", cor: "text-danger" },
  cancelada: { rotulo: "Cancelada", cor: "text-muted" },
};
const situacao = (n: NotaResumo) => (
  <span className={`font-medium ${SITUACAO[n.status].cor}`}>
    {SITUACAO[n.status].rotulo}
    {n.teste ? " (teste)" : ""}
  </span>
);

const COLUNAS: Coluna<NotaResumo>[] = [
  { titulo: "Data", celula: (n) => formatarData(n.data), valor: (n) => n.data },
  { titulo: "Número", celula: (n) => n.numero ?? "–", valor: (n) => n.numero ?? "" },
  { titulo: "Cliente", celula: (n) => n.cliente, valor: (n) => n.cliente },
  { titulo: "Serviço", celula: (n) => <span className="line-clamp-1">{n.descricao}</span>, valor: (n) => n.descricao },
  { titulo: "Situação", celula: situacao, valor: (n) => SITUACAO[n.status].rotulo },
  { titulo: "Valor", celula: (n) => formatarMoeda(n.valor), valor: (n) => n.valor, alinhar: "direita" },
];

export function TelaNotas() {
  const { somenteLeitura } = useStatusPlano();
  const [notas, setNotas] = useState<NotaResumo[] | null>(null);
  const [opcoes, setOpcoes] = useState<OpcoesDaNota | null>(null);
  const [filtro, setFiltro] = useState<StatusNota | "">("");
  const [aberta, setAberta] = useState<NotaResumo | null>(null);
  const [nova, setNova] = useState(false);
  const [relatorio, setRelatorio] = useRelatorio();
  const [erro, setErro] = useState<string | null>(null);
  const [versao, setVersao] = useState(0);
  const atualizar = useCallback(() => setVersao((v) => v + 1), []);

  useEffect(() => {
    void listarNotas()
      .then((r) => (r.ok ? setNotas(r.dados) : setErro(r.mensagem)))
      .catch((e) => setErro(mensagemDeErro(e)));
  }, [versao]);

  useEffect(() => {
    // Vindo de um orçamento (?orcamento=id), o formulário já abre preenchido.
    const orcamento = new URLSearchParams(window.location.search).get("orcamento") ?? undefined;
    void opcoesDaNota(orcamento)
      .then((r) => {
        if (!r.ok) return setErro(r.mensagem);
        setOpcoes(r.dados);
        if (r.dados.orcamento && !r.dados.pendencias.length) setNova(true);
      })
      .catch((e) => setErro(mensagemDeErro(e)));
  }, []);

  const lista = (notas ?? []).filter((n) => !filtro || n.status === filtro);
  const autorizadas = lista.filter((n) => n.status === "autorizada").reduce((s, n) => s + n.valor, 0);
  const podeEmitir = !!opcoes && opcoes.pendencias.length === 0 && !somenteLeitura;

  return (
    <TelaModulo
      titulo="Notas fiscais"
      icone={
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 2h9l4 4v16H6zM15 2v4h4M9 12h7M9 16h7" />
        </svg>
      }
      acoes={
        <>
          <Button tamanho="sm" variante="outline" onClick={() => setRelatorio(true)} disabled={!lista.length}>
            Relatório
          </Button>
          <Button tamanho="sm" onClick={() => setNova(true)} disabled={!podeEmitir}>
            Nova nota
          </Button>
        </>
      }
    >
      {opcoes?.pendencias.map((p) => (
        <p key={p} className="text-sm text-warning">
          {p}
        </p>
      ))}
      {opcoes && !opcoes.pendencias.length && opcoes.teste && <p className="text-sm text-warning">Modo de teste: as notas emitidas agora não têm valor fiscal.</p>}
      {erro && <p role="alert" className="text-sm text-danger">{erro}</p>}
      <Card className="max-w-sm">
        <Select label="Situação" value={filtro} onChange={(e) => setFiltro(e.target.value as StatusNota | "")}>
          <option value="">Todas</option>
          {Object.entries(SITUACAO).map(([chave, s]) => (
            <option key={chave} value={chave}>
              {s.rotulo}
            </option>
          ))}
        </Select>
      </Card>
      {!notas && !erro && <Card className="h-32 animate-pulse bg-surface-2">{null}</Card>}
      {notas && lista.length === 0 && <Card className="text-sm text-muted">Nenhuma nota {filtro ? "nesta situação" : "emitida ainda"}.</Card>}
      {lista.length > 0 && (
        <TabelaCadastro
          linhas={lista}
          colunas={COLUNAS}
          principal={2}
          aoAbrir={setAberta}
          cartao={(n) => (
            <div className="flex flex-col gap-0.5 text-sm">
              <span className="flex justify-between gap-2 font-medium">
                <span className="truncate">{n.cliente}</span>
                <span className="whitespace-nowrap tabular-nums">{formatarMoeda(n.valor)}</span>
              </span>
              <span className="flex justify-between gap-2 text-muted">
                <span>
                  {formatarData(n.data)}
                  {n.numero ? ` · nº ${n.numero}` : ""}
                </span>
                {situacao(n)}
              </span>
            </div>
          )}
        />
      )}
      {nova && opcoes && (
        <NovaNota
          opcoes={opcoes}
          onFechar={() => setNova(false)}
          onEmitida={(n) => {
            setNova(false);
            setAberta(n);
            atualizar();
          }}
        />
      )}
      {aberta && (
        <DetalheDaNota
          nota={aberta}
          somenteLeitura={somenteLeitura}
          onFechar={() => setAberta(null)}
          onMudou={(n) => {
            setAberta(n);
            atualizar();
          }}
        />
      )}
      {relatorio && <Relatorio titulo="Notas de serviço" subtitulo={`${lista.length} notas · autorizadas ${formatarMoeda(autorizadas)}`} colunas={COLUNAS} linhas={lista} onFechar={() => setRelatorio(false)} />}
    </TelaModulo>
  );
}

function NovaNota({ opcoes, onFechar, onEmitida }: { opcoes: OpcoesDaNota; onFechar: () => void; onEmitida: (n: NotaResumo) => void }) {
  const o = opcoes.orcamento;
  // Um identificador por formulário aberto: clicar duas vezes não emite duas notas.
  const [id] = useState(() => crypto.randomUUID());
  const [clienteId, setClienteId] = useState(o?.clienteId ?? "");
  const [data, setData] = useState(hojeISO());
  const [descricao, setDescricao] = useState(o?.descricao ?? "");
  const [codigo, setCodigo] = useState(opcoes.padrao.codigoServico);
  const [valor, setValor] = useState(o ? String(o.valor) : "");
  const [tributos, setTributos] = useState(opcoes.padrao.percentualTributos?.toString() ?? "");
  const [retido, setRetido] = useState(false);
  const [cep, setCep] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function emitir(e: React.FormEvent) {
    e.preventDefault();
    setEnviando(true);
    setErro(null);
    const r = await emitirNota({
      id,
      clienteId,
      orcamentoId: o?.id,
      dataCompetencia: data,
      descricao,
      codigoServico: codigo,
      valor: lerNumero(valor) || 0,
      issRetido: retido,
      percentualTributos: tributos ? lerNumero(tributos) || 0 : null,
      cepServico: cep || undefined,
    }).catch((x) => ({ ok: false as const, mensagem: mensagemDeErro(x) }));
    setEnviando(false);
    if (r.ok) onEmitida(r.dados);
    else setErro(r.mensagem);
  }

  return (
    <Modal titulo={opcoes.teste ? "Nova nota de serviço (teste)" : "Nova nota de serviço"} onFechar={onFechar}>
      <form onSubmit={emitir} className="flex flex-col gap-3">
        <Select label="Cliente" value={clienteId} onChange={(e) => setClienteId(e.target.value)}>
          <option value="">Escolha…</option>
          {opcoes.clientes.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nome} · {c.documento}
            </option>
          ))}
        </Select>
        <Textarea label="Serviço prestado" value={descricao} onChange={(e) => setDescricao(e.target.value)} rows={3} maxLength={1000} />
        <div className="grid grid-cols-2 gap-2">
          <Input label="Valor (R$)" inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} />
          <Input label="Data do serviço" type="date" value={data} onChange={(e) => setData(e.target.value)} />
          <Input label="Código de tributação nacional" inputMode="numeric" maxLength={6} value={codigo} onChange={(e) => setCodigo(e.target.value.replace(/\D/g, ""))} />
          <Input label="Tributos aprox. do Simples (%)" inputMode="decimal" value={tributos} onChange={(e) => setTributos(e.target.value)} />
        </div>
        <Input label="CEP do local do serviço (se for em outra cidade)" inputMode="numeric" value={cep} onChange={(e) => setCep(e.target.value)} />
        <label className="flex min-h-10 items-center gap-2 text-sm">
          <input type="checkbox" className="size-5" checked={retido} onChange={(e) => setRetido(e.target.checked)} />
          O cliente retém o ISS
        </label>
        <p className="text-xs text-muted">O código e o percentual são os que o seu contador indicar; a próxima nota já vem com eles.</p>
        {erro && <p role="alert" className="text-sm text-danger">{erro}</p>}
        <Button type="submit" disabled={enviando || !clienteId || !valor || codigo.length !== 6 || descricao.trim().length < 10}>
          {enviando ? "Enviando…" : "Emitir nota"}
        </Button>
      </form>
    </Modal>
  );
}

function DetalheDaNota({ nota, somenteLeitura, onFechar, onMudou }: { nota: NotaResumo; somenteLeitura: boolean; onFechar: () => void; onMudou: (n: NotaResumo) => void }) {
  const [cancelando, setCancelando] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function agir(acao: () => ReturnType<typeof atualizarNota>) {
    setOcupado(true);
    setErro(null);
    const r = await acao().catch((x) => ({ ok: false as const, mensagem: mensagemDeErro(x) }));
    setOcupado(false);
    if (!r.ok) return setErro(r.mensagem);
    setCancelando(false);
    onMudou(r.dados);
  }

  const links = [
    ["Abrir PDF", nota.urlPdf],
    ["Baixar XML", nota.urlXml],
    ["Ver no portal", nota.urlPortal],
  ].filter((l): l is [string, string] => !!l[1]);

  return (
    <Modal titulo={nota.numero ? `Nota nº ${nota.numero}` : `Nota em envio (DPS ${nota.numeroDps})`} onFechar={onFechar}>
      <div className="flex flex-col gap-3 text-sm">
        <p>{situacao(nota)}</p>
        {nota.mensagem && <p className="rounded-md border border-border bg-surface-2 p-2">{nota.mensagem}</p>}
        <p className="font-medium">
          {nota.cliente} · {nota.documento}
        </p>
        <p>{nota.descricao}</p>
        <p className="tabular-nums">
          {formatarMoeda(nota.valor)} · serviço em {formatarData(nota.dataCompetencia)} · código {nota.codigoServico}
          {nota.issRetido ? " · ISS retido" : ""}
        </p>
        <div className="flex flex-wrap gap-2">
          {links.map(([rotulo, url]) => (
            <a key={rotulo} href={url} target="_blank" rel="noopener noreferrer" className="flex min-h-10 items-center rounded-lg border border-border px-3 font-medium text-primary">
              {rotulo}
            </a>
          ))}
          {(nota.status === "processando" || nota.status === "incerta") && (
            <Button onClick={() => void agir(() => atualizarNota(nota.id))} disabled={ocupado || somenteLeitura}>
              {ocupado ? "Consultando…" : "Atualizar situação"}
            </Button>
          )}
          {nota.status === "autorizada" && !cancelando && (
            <Button variante="ghost" onClick={() => setCancelando(true)} disabled={somenteLeitura}>
              Cancelar nota
            </Button>
          )}
        </div>
        {cancelando && (
          <div className="flex flex-col gap-2">
            <Textarea label="Motivo do cancelamento" value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={2} maxLength={255} />
            <p className="text-xs text-muted">O cancelamento é definitivo e depende do prazo do município.</p>
            <Button variante="danger" onClick={() => void agir(() => cancelarNota(nota.id, motivo))} disabled={ocupado || motivo.trim().length < 15}>
              {ocupado ? "Cancelando…" : "Confirmar cancelamento"}
            </Button>
          </div>
        )}
        {erro && <p role="alert" className="text-danger">{erro}</p>}
      </div>
    </Modal>
  );
}
