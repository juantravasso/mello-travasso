"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { useCatalogoCategorias, useCatalogoFormasPagamento } from "@/hooks/useCatalogo";
import { TIPOS_CONTA_BANCARIA, type TipoContaBancaria } from "@/lib/erp/bancos";
import { hojeISO } from "@/lib/formatadores";
import { mensagemDeErro } from "@/lib/mensagemErroAcao";
import { lancarMovimentoBancario, salvarContaBancaria, transferirEntreContas } from "@/services/data/server/bancosActions";
import type { ContaBancariaResumo, Obra, ResultadoAction } from "@/types";

/** "1.234,56" ou "1234.56" para número. */
function numero(texto: string): number {
  const limpo = texto.trim();
  return Number(limpo.includes(",") ? limpo.replace(/\./g, "").replace(",", ".") : limpo);
}

function Formulario({ titulo, onFechar, onSalvar, valido, rotulo, children }: { titulo: string; onFechar: () => void; onSalvar: () => Promise<ResultadoAction<unknown>>; valido: boolean; rotulo: string; children: ReactNode }) {
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (!valido || enviando) return;
    setEnviando(true);
    setErro(null);
    try {
      const r = await onSalvar();
      if (!r.ok) setErro(r.mensagem);
    } catch (falha) {
      setErro(mensagemDeErro(falha));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Modal titulo={titulo} onFechar={() => !enviando && onFechar()}>
      <form onSubmit={(e) => void enviar(e)} className="flex flex-col gap-3">
        {children}
        {erro && (
          <p role="alert" className="text-sm text-danger">
            {erro}
          </p>
        )}
        <div className="flex gap-3">
          <Button type="button" variante="outline" className="flex-1" onClick={onFechar} disabled={enviando}>
            Cancelar
          </Button>
          <Button type="submit" className="flex-1" disabled={!valido || enviando}>
            {enviando ? "Salvando…" : rotulo}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function ModalContaBancaria({
  conta,
  sugestaoDinheiro,
  onFechar,
  onSalvo,
}: {
  conta?: ContaBancariaResumo;
  sugestaoDinheiro?: boolean;
  onFechar: () => void;
  onSalvo: (id: string) => void;
}) {
  const formasCatalogo = useCatalogoFormasPagamento();
  const [nome, setNome] = useState(conta?.nome ?? (sugestaoDinheiro ? "Dinheiro" : ""));
  const [tipo, setTipo] = useState<TipoContaBancaria>(conta?.tipo ?? (sugestaoDinheiro ? "dinheiro" : "banco"));
  const [banco, setBanco] = useState(conta?.banco ?? "");
  const [agencia, setAgencia] = useState(conta?.agencia ?? "");
  const [numeroConta, setNumeroConta] = useState(conta?.numero ?? "");
  const [saldo, setSaldo] = useState(conta ? String(conta.saldoInicial).replace(".", ",") : "");
  const [data, setData] = useState(conta?.dataSaldoInicial ?? hojeISO());
  const [ativa, setAtiva] = useState(conta?.ativa ?? true);
  const [formas, setFormas] = useState<string[]>(conta?.formas ?? (sugestaoDinheiro ? ["dinheiro"] : []));

  return (
    <Formulario
      titulo={conta ? "Editar conta" : "Nova conta"}
      rotulo="Salvar conta"
      onFechar={onFechar}
      valido={nome.trim().length >= 2 && saldo.trim() !== "" && Number.isFinite(numero(saldo)) && data !== ""}
      onSalvar={async () => {
        const r = await salvarContaBancaria({ id: conta?.id, nome, tipo, banco, agencia, numero: numeroConta, saldoInicial: numero(saldo), dataSaldoInicial: data, ativa, formas });
        if (r.ok) onSalvo(r.dados.id);
        return r;
      }}
    >
      <Input label="Nome" value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Dinheiro, Itaú, Cofre…" autoFocus />
      <Select label="Tipo" value={tipo} onChange={(e) => setTipo(e.target.value as TipoContaBancaria)}>
        {TIPOS_CONTA_BANCARIA.map((t) => (
          <option key={t.chave} value={t.chave}>
            {t.rotulo}
          </option>
        ))}
      </Select>
      {(tipo === "banco" || tipo === "aplicacao") && (
        <>
          <Input label="Banco (opcional)" value={banco} onChange={(e) => setBanco(e.target.value)} />
          <div className="grid grid-cols-2 gap-3">
            <Input label="Agência (opcional)" value={agencia} onChange={(e) => setAgencia(e.target.value)} />
            <Input label="Número (opcional)" value={numeroConta} onChange={(e) => setNumeroConta(e.target.value)} />
          </div>
        </>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Input label="Saldo inicial (R$)" inputMode="decimal" value={saldo} onChange={(e) => setSaldo(e.target.value)} placeholder="0,00" />
        <Input label="Saldo válido em" type="date" value={data} onChange={(e) => setData(e.target.value)} />
      </div>
      <p className="text-xs text-muted">É o que havia na conta no começo desse dia. O que foi pago ou recebido antes já está dentro dele.</p>
      <fieldset className="flex flex-col gap-1 text-sm">
        <legend className="font-medium">Formas de pagamento que caem nesta conta</legend>
        {formasCatalogo.opcoes
          .filter((f) => !f.inativa || formas.includes(f.valor))
          .map((f) => (
            <label key={f.valor} className="flex min-h-8 items-center gap-2">
              <input type="checkbox" checked={formas.includes(f.valor)} onChange={() => setFormas((a) => (a.includes(f.valor) ? a.filter((v) => v !== f.valor) : [...a, f.valor]))} />
              {f.rotulo}
            </label>
          ))}
        <p className="text-xs text-muted">Na baixa dessas formas a conta já vem escolhida. Cada forma aponta para uma conta só.</p>
      </fieldset>
      {conta && (
        <label className="flex min-h-8 items-center gap-2 text-sm">
          <input type="checkbox" checked={ativa} onChange={(e) => setAtiva(e.target.checked)} />
          Conta ativa (desativada não recebe lançamento novo)
        </label>
      )}
    </Formulario>
  );
}

export function ModalMovimento({
  tipo,
  contas,
  contaInicial,
  projetos,
  onFechar,
  onSalvo,
}: {
  tipo: "entrada" | "saida";
  contas: ContaBancariaResumo[];
  contaInicial: string;
  projetos: Obra[];
  onFechar: () => void;
  onSalvo: () => void;
}) {
  const categorias = useCatalogoCategorias(tipo === "entrada" ? "receber" : "pagar");
  const [contaId, setContaId] = useState(contaInicial);
  const [valor, setValor] = useState("");
  const [data, setData] = useState(hojeISO());
  const [descricao, setDescricao] = useState("");
  const [pessoa, setPessoa] = useState("");
  const [categoria, setCategoria] = useState("");
  const [obraId, setObraId] = useState("");

  return (
    <Formulario
      titulo={tipo === "entrada" ? "Entrada no banco" : "Saída do banco"}
      rotulo={tipo === "entrada" ? "Lançar entrada" : "Lançar saída"}
      onFechar={onFechar}
      valido={contaId !== "" && numero(valor) > 0 && descricao.trim().length >= 3 && categoria !== "" && data !== ""}
      onSalvar={async () => {
        const r = await lancarMovimentoBancario({ tipo, contaBancariaId: contaId, valor: numero(valor), data, descricao, pessoa: pessoa || undefined, categoria, obraId: obraId || undefined });
        if (r.ok) onSalvo();
        return r;
      }}
    >
      <Select label="Conta" value={contaId} onChange={(e) => setContaId(e.target.value)}>
        <option value="">Escolha a conta</option>
        {contas.map((c) => (
          <option key={c.id} value={c.id}>
            {c.nome}
          </option>
        ))}
      </Select>
      <div className="grid grid-cols-2 gap-3">
        <Input label="Valor (R$)" inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} placeholder="0,00" autoFocus />
        <Input label="Data" type="date" value={data} max={hojeISO()} onChange={(e) => setData(e.target.value)} />
      </div>
      <Input label="Descrição" value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder={tipo === "entrada" ? "Rendimento da aplicação" : "Tarifa do mês"} />
      <Select label="Plano de contas" value={categoria} onChange={(e) => setCategoria(e.target.value)}>
        <option value="">Escolha a conta do plano</option>
        {categorias.opcoes
          .filter((c) => !c.inativa)
          .map((c) => (
            <option key={c.valor} value={c.valor}>
              {c.rotulo}
            </option>
          ))}
      </Select>
      <Select label="Projeto (opcional)" value={obraId} onChange={(e) => setObraId(e.target.value)}>
        <option value="">Sem projeto</option>
        {projetos
          .filter((p) => tipo === "saida" || !p.ehDeposito)
          .map((p) => (
            <option key={p.id} value={p.id}>
              {p.ehDeposito ? "Depósito (estoque da empresa)" : p.nome}
            </option>
          ))}
      </Select>
      <Input label={tipo === "entrada" ? "Recebido de (opcional)" : "Pago a (opcional)"} value={pessoa} onChange={(e) => setPessoa(e.target.value)} />
    </Formulario>
  );
}

export function ModalTransferencia({ contas, contaInicial, onFechar, onSalvo }: { contas: ContaBancariaResumo[]; contaInicial: string; onFechar: () => void; onSalvo: () => void }) {
  const [origemId, setOrigemId] = useState(contaInicial);
  const [destinoId, setDestinoId] = useState("");
  const [valor, setValor] = useState("");
  const [data, setData] = useState(hojeISO());
  const [descricao, setDescricao] = useState("");

  return (
    <Formulario
      titulo="Transferir entre contas"
      rotulo="Transferir"
      onFechar={onFechar}
      valido={origemId !== "" && destinoId !== "" && origemId !== destinoId && numero(valor) > 0 && data !== ""}
      onSalvar={async () => {
        const r = await transferirEntreContas({ origemId, destinoId, valor: numero(valor), data, descricao: descricao || undefined });
        if (r.ok) onSalvo();
        return r;
      }}
    >
      <Select label="Sai de" value={origemId} onChange={(e) => setOrigemId(e.target.value)}>
        <option value="">Escolha a conta</option>
        {contas.map((c) => (
          <option key={c.id} value={c.id}>
            {c.nome}
          </option>
        ))}
      </Select>
      <Select label="Entra em" value={destinoId} onChange={(e) => setDestinoId(e.target.value)}>
        <option value="">Escolha a conta</option>
        {contas
          .filter((c) => c.id !== origemId)
          .map((c) => (
            <option key={c.id} value={c.id}>
              {c.nome}
            </option>
          ))}
      </Select>
      <div className="grid grid-cols-2 gap-3">
        <Input label="Valor (R$)" inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} placeholder="0,00" />
        <Input label="Data" type="date" value={data} max={hojeISO()} onChange={(e) => setData(e.target.value)} />
      </div>
      <Input label="Observação (opcional)" value={descricao} onChange={(e) => setDescricao(e.target.value)} />
    </Formulario>
  );
}
