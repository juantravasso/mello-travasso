"use client";

import { useState, type FormEvent } from "react";
import { atualizarEmpresaAtual } from "@/services/data/server/empresaActions";
import { formatarCep } from "@/lib/cep";
import { formatarCpfCnpj } from "@/lib/documento";
import { faltaParaNota, REGIMES_TRIBUTARIOS } from "@/lib/erp/empresaFiscal";
import { buscarEmpresaPorCnpj } from "@/lib/lookupPublico";
import { mensagemDeErro } from "@/lib/mensagemErroAcao";
import { useBuscaCep } from "@/hooks/useBuscaCep";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { Select } from "@/components/ui/Select";
import type { EmpresaAtual, NovaEmpresaAtualInput } from "@/types";

/** Preenche só o que está vazio: o que a pessoa já digitou nunca é sobrescrito pela consulta. */
const seVazio = (atual: string, novo?: string) => (atual.trim() === "" && novo ? novo : atual);

function camposDe(e: EmpresaAtual): Required<NovaEmpresaAtualInput> {
  return {
    razaoSocial: e.razaoSocial,
    nomeFantasia: e.nomeFantasia ?? "",
    telefone: e.telefone ?? "",
    cep: formatarCep(e.cep ?? ""),
    logradouro: e.logradouro ?? "",
    numero: e.numero ?? "",
    complemento: e.complemento ?? "",
    bairro: e.bairro ?? "",
    cidade: e.cidade ?? "",
    estado: e.estado ?? "",
    inscricaoEstadual: e.inscricaoEstadual ?? "",
    inscricaoMunicipal: e.inscricaoMunicipal ?? "",
    regimeTributario: e.regimeTributario ?? "",
    cnae: e.cnae ?? "",
  };
}

/**
 * RF-20: dados da empresa editáveis, exceto documento. Continua liberado
 * mesmo com o teste encerrado (RF-16) — atualizarEmpresaAtual() usa
 * exigirSessaoAction(), não exigirEscritaAction().
 */
export function EmpresaForm({ empresa }: { empresa: EmpresaAtual }) {
  const [campos, setCampos] = useState(() => camposDe(empresa));
  const [salvos, setSalvos] = useState(() => camposDe(empresa));
  const [aviso, setAviso] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [sucesso, setSucesso] = useState(false);
  const [ocupado, setOcupado] = useState<"salvando" | "consultando" | null>(null);
  const pj = empresa.tipoPessoa === "pj";
  const falta = faltaParaNota(salvos);

  const mudar = (mudanca: Partial<typeof campos>) => {
    setSucesso(false);
    setCampos((atual) => ({ ...atual, ...mudanca }));
  };

  // CEP completo → preenche rua, bairro, cidade e UF (número e complemento a pessoa informa).
  const cepBusca = useBuscaCep((e) =>
    setCampos((a) => ({ ...a, logradouro: e.logradouro || a.logradouro, bairro: e.bairro || a.bairro, cidade: e.cidade || a.cidade, estado: e.estado || a.estado })),
  );

  async function buscarNaReceita() {
    setOcupado("consultando");
    setAviso(null);
    const dados = await buscarEmpresaPorCnpj(empresa.documento);
    setOcupado(null);
    if (!dados) return setAviso("Não conseguimos consultar a Receita agora. Preencha os dados à mão.");
    setCampos((a) => ({
      ...a,
      nomeFantasia: seVazio(a.nomeFantasia, dados.nomeFantasia),
      telefone: seVazio(a.telefone, dados.telefone),
      cep: seVazio(a.cep, formatarCep(dados.cep ?? "")),
      logradouro: seVazio(a.logradouro, dados.logradouro),
      numero: seVazio(a.numero, dados.numero),
      complemento: seVazio(a.complemento, dados.complemento),
      bairro: seVazio(a.bairro, dados.bairro),
      cidade: seVazio(a.cidade, dados.cidade),
      estado: seVazio(a.estado, dados.estado),
      cnae: seVazio(a.cnae, dados.cnae),
    }));
    setAviso("Preenchemos o que estava em branco com os dados da Receita. Confira e salve.");
  }

  async function salvar(evento: FormEvent) {
    evento.preventDefault();
    setOcupado("salvando");
    setErro(null);
    setSucesso(false);
    try {
      const resultado = await atualizarEmpresaAtual(campos);
      if (!resultado.ok) return setErro(resultado.mensagem);
      setCampos(camposDe(resultado.dados));
      setSalvos(camposDe(resultado.dados));
      setSucesso(true);
    } catch (falha) {
      setErro(mensagemDeErro(falha));
    } finally {
      setOcupado(null);
    }
  }

  return (
    <Card className="flex flex-col gap-3">
      <div>
        <p className="font-medium text-foreground">Dados da empresa</p>
        <p className="text-sm text-muted">
          {pj ? "CNPJ" : "CPF"} {formatarCpfCnpj(empresa.documento)} — não pode ser alterado.
        </p>
      </div>
      {falta.length > 0 && <p className="rounded-lg border border-warning bg-warning-bg px-3 py-2 text-sm text-warning">Para emitir nota ainda falta: {falta.join(", ")}.</p>}
      {pj && (
        <Button type="button" variante="outline" tamanho="sm" className="self-start" disabled={ocupado !== null} onClick={() => void buscarNaReceita()}>
          {ocupado === "consultando" ? "Consultando…" : "Preencher pelo CNPJ"}
        </Button>
      )}
      {aviso && (
        <p role="status" className="text-xs text-info">
          {aviso}
        </p>
      )}
      <form onSubmit={salvar} className="flex flex-col gap-3">
        <Input label={pj ? "Razão social" : "Nome completo"} value={campos.razaoSocial} onChange={(e) => mudar({ razaoSocial: e.target.value })} required />
        {pj && <Input label="Nome fantasia" value={campos.nomeFantasia} onChange={(e) => mudar({ nomeFantasia: e.target.value })} />}
        <Input label="Telefone" inputMode="tel" value={campos.telefone} onChange={(e) => mudar({ telefone: e.target.value })} />
        <div className="grid grid-cols-2 gap-3">
          <Input
            label="CEP"
            inputMode="numeric"
            autoComplete="postal-code"
            placeholder="00000-000"
            value={campos.cep}
            onChange={(e) => mudar({ cep: cepBusca.aoDigitar(e.target.value) })}
          />
          <Input label="UF" maxLength={2} value={campos.estado} onChange={(e) => mudar({ estado: e.target.value.toUpperCase() })} />
        </div>
        {cepBusca.buscando && (
          <p className="text-xs text-muted" aria-live="polite">
            Buscando o endereço do CEP…
          </p>
        )}
        {cepBusca.aviso && <p className="text-xs text-info">{cepBusca.aviso}</p>}
        <Input label="Endereço" value={campos.logradouro} onChange={(e) => mudar({ logradouro: e.target.value })} />
        <div className="grid grid-cols-2 gap-3">
          <Input label="Número" value={campos.numero} onChange={(e) => mudar({ numero: e.target.value })} />
          <Input label="Complemento" value={campos.complemento} onChange={(e) => mudar({ complemento: e.target.value })} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Input label="Bairro" value={campos.bairro} onChange={(e) => mudar({ bairro: e.target.value })} />
          <Input label="Cidade" value={campos.cidade} onChange={(e) => mudar({ cidade: e.target.value })} />
        </div>

        <p className="mt-2 border-t border-border pt-3 text-sm font-medium text-foreground">Dados para nota fiscal</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Input label="Inscrição municipal" value={campos.inscricaoMunicipal} maxLength={20} onChange={(e) => mudar({ inscricaoMunicipal: e.target.value })} />
          <Input label="Inscrição estadual (ou ISENTO)" value={campos.inscricaoEstadual} maxLength={20} onChange={(e) => mudar({ inscricaoEstadual: e.target.value.toUpperCase() })} />
          <Select label="Regime tributário" value={campos.regimeTributario} onChange={(e) => mudar({ regimeTributario: e.target.value })}>
            <option value="">Não informado</option>
            {REGIMES_TRIBUTARIOS.map((r) => (
              <option key={r.valor} value={r.valor}>
                {r.rotulo}
              </option>
            ))}
          </Select>
          <Input label="CNAE principal" inputMode="numeric" value={campos.cnae} maxLength={7} onChange={(e) => mudar({ cnae: e.target.value.replace(/\D/g, "") })} />
        </div>
        <p className="text-xs text-muted">Confirme o regime tributário e as inscrições com o contador.</p>

        {erro && (
          <p role="alert" className="text-sm text-danger">
            {erro}
          </p>
        )}
        {sucesso && (
          <p role="status" className="text-sm text-success">
            Dados salvos.
          </p>
        )}

        <Button type="submit" variante="secondary" aria-busy={ocupado === "salvando"} disabled={ocupado !== null}>
          {ocupado === "salvando" ? "Salvando…" : "Salvar dados da empresa"}
        </Button>
      </form>
    </Card>
  );
}
