"use client";

import { useState, type FormEvent } from "react";
import { SelecionarContaBancaria, useContasParaBaixa } from "@/components/financeiro/SelecionarContaBancaria";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { useCatalogoFormasPagamento } from "@/hooks/useCatalogo";
import { calcularBaixa } from "@/lib/erp/baixa";
import { formatarMoeda, hojeISO, lerNumero } from "@/lib/formatadores";
import { mensagemDeErro } from "@/lib/mensagemErroAcao";
import { registrarBaixa } from "@/services/data/server/contasActions";
import type { ContaFinanceira } from "@/types";

interface Parte {
  chave: number;
  forma: string;
  /** null = a conta padrão da forma. */
  banco: string | null;
  valor: string;
}

const centavos = (texto: string) => {
  const n = texto.trim() === "" ? 0 : lerNumero(texto);
  return Number.isFinite(n) ? Math.round(n * 100) : Number.NaN;
};
const emTexto = (valorCentavos: number) => (valorCentavos / 100).toFixed(2).replace(".", ",");

/** Baixa completa: total ou parcial, juros, multa, desconto e uma ou várias formas/contas. */
export function ModalBaixa({ conta, onFechar, onFeito }: { conta: ContaFinanceira; onFechar: () => void; onFeito: (mensagem: string) => void | Promise<void> }) {
  const pagar = conta.tipo === "pagar";
  const aberto = Math.round(conta.valor * 100);
  const bancos = useContasParaBaixa();
  const formas = useCatalogoFormasPagamento();
  const [data, setData] = useState(hojeISO());
  const [principal, setPrincipal] = useState(emTexto(aberto));
  const [juros, setJuros] = useState("");
  const [multa, setMulta] = useState("");
  const [desconto, setDesconto] = useState("");
  const [vencimento, setVencimento] = useState(conta.dataVencimento);
  const [partes, setPartes] = useState<Parte[]>([{ chave: 0, forma: conta.formaPagamento ?? "", banco: null, valor: "" }]);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const dividida = partes.length > 1;
  const resultado = calcularBaixa({
    aberto,
    principal: centavos(principal),
    juros: centavos(juros),
    multa: centavos(multa),
    desconto: centavos(desconto),
    partes: dividida ? partes.map((p) => centavos(p.valor)) : [],
  });
  const bancoDe = (p: Parte) => p.banco ?? bancos.padraoPorForma[p.forma] ?? "";
  const faltaBanco = bancos.contas.length > 0 && partes.some((p) => !bancoDe(p));
  const mudar = (chave: number, campos: Partial<Parte>) => setPartes((atual) => atual.map((p) => (p.chave === chave ? { ...p, ...campos } : p)));

  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (!resultado.ok || faltaBanco || enviando) return;
    setEnviando(true);
    setErro(null);
    try {
      const unica = partes[0]!;
      const r = await registrarBaixa({
        contaId: conta.id,
        dataBaixa: data,
        valor: centavos(principal) / 100,
        juros: centavos(juros) / 100,
        multa: centavos(multa) / 100,
        desconto: centavos(desconto) / 100,
        formaPagamento: unica.forma || undefined,
        contaBancariaId: dividida ? undefined : bancoDe(unica) || undefined,
        novoVencimento: resultado.restante > 0 ? vencimento : undefined,
        partes: dividida ? partes.map((p) => ({ formaPagamento: p.forma || undefined, contaBancariaId: bancoDe(p) || undefined, valor: centavos(p.valor) / 100 })) : undefined,
      });
      if (!r.ok) {
        setErro(r.mensagem);
        return;
      }
      await onFeito(resultado.restante > 0 ? `Baixa parcial registrada. Ficaram ${formatarMoeda(resultado.restante / 100)} em aberto.` : "Baixa registrada.");
    } catch (falha) {
      setErro(mensagemDeErro(falha));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Modal titulo={pagar ? "Pagar conta" : "Receber conta"} tamanho="lg" onFechar={() => !enviando && onFechar()}>
      <form onSubmit={(e) => void enviar(e)} className="flex flex-col gap-3">
        <p className="text-sm text-muted">
          {conta.favorecidoOuCliente} · em aberto <strong className="tabular-nums text-foreground">{formatarMoeda(conta.valor)}</strong>
        </p>
        <div className="grid grid-cols-2 gap-3">
          <Input label={pagar ? "Valor a pagar (R$)" : "Valor a receber (R$)"} inputMode="decimal" value={principal} onChange={(e) => setPrincipal(e.target.value)} />
          <Input label={pagar ? "Data do pagamento" : "Data do recebimento"} type="date" value={data} onChange={(e) => setData(e.target.value)} />
        </div>
        <div className="grid grid-cols-3 gap-2">
          <Input label="Juros" inputMode="decimal" value={juros} onChange={(e) => setJuros(e.target.value)} placeholder="0,00" />
          <Input label="Multa" inputMode="decimal" value={multa} onChange={(e) => setMulta(e.target.value)} placeholder="0,00" />
          <Input label="Desconto" inputMode="decimal" value={desconto} onChange={(e) => setDesconto(e.target.value)} placeholder="0,00" />
        </div>
        {resultado.ok && (
          <p className="text-sm tabular-nums">
            Total {pagar ? "que sai" : "que entra"}: <strong>{formatarMoeda(resultado.total / 100)}</strong>
            {resultado.restante > 0 && <span className="text-muted"> · ficam {formatarMoeda(resultado.restante / 100)} em aberto</span>}
          </p>
        )}
        {resultado.ok && resultado.restante > 0 && <Input label="Novo vencimento do que ficar em aberto" type="date" value={vencimento} onChange={(e) => setVencimento(e.target.value)} />}

        {partes.map((p, i) => (
          <fieldset key={p.chave} className={dividida ? "flex flex-col gap-2 rounded-lg border border-border p-3" : "flex flex-col gap-3"}>
            {dividida && <legend className="px-1 text-sm font-medium">Forma {i + 1}</legend>}
            <Select label="Forma de pagamento" value={p.forma} onChange={(e) => mudar(p.chave, { forma: e.target.value, banco: null })}>
              <option value="">Sem forma</option>
              {formas.opcoes
                .filter((f) => !f.inativa || f.valor === p.forma)
                .map((f) => (
                  <option key={f.valor} value={f.valor}>
                    {f.rotulo}
                  </option>
                ))}
            </Select>
            <SelecionarContaBancaria rotulo={pagar ? "Sai de qual conta" : "Entra em qual conta"} opcoes={bancos} value={bancoDe(p)} onChange={(banco) => mudar(p.chave, { banco })} />
            {dividida && (
              <div className="flex items-end gap-2">
                <div className="flex-1">
                  <Input label="Valor desta forma (R$)" inputMode="decimal" value={p.valor} onChange={(e) => mudar(p.chave, { valor: e.target.value })} />
                </div>
                <Button type="button" variante="ghost" onClick={() => setPartes((atual) => atual.filter((x) => x.chave !== p.chave))}>
                  Remover
                </Button>
              </div>
            )}
          </fieldset>
        ))}
        {partes.length < 10 && (
          <button
            type="button"
            onClick={() =>
              setPartes((atual) => {
                const total = resultado.ok ? resultado.total : 0;
                const usado = atual.reduce((s, p) => s + (centavos(p.valor) || 0), 0);
                const resto = total > usado ? emTexto(total - usado) : "";
                return [...atual, { chave: Math.max(...atual.map((p) => p.chave)) + 1, forma: "", banco: null, valor: resto }];
              })
            }
            className="w-fit text-sm font-medium text-primary underline underline-offset-2"
          >
            + Dividir em outra forma
          </button>
        )}

        {(erro || (!resultado.ok && principal.trim() !== "")) && (
          <p role="alert" className="text-sm text-danger">
            {erro ?? (resultado.ok ? "" : resultado.erro)}
          </p>
        )}
        <div className="flex gap-3">
          <Button type="button" variante="outline" className="flex-1" onClick={onFechar} disabled={enviando}>
            Voltar
          </Button>
          <Button type="submit" className="flex-1" disabled={!resultado.ok || faltaBanco || enviando || !data}>
            {enviando ? "Salvando…" : pagar ? "Confirmar pagamento" : "Confirmar recebimento"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
