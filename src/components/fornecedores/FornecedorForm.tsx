"use client";

import { useState } from "react";
import type { Fornecedor, NovoFornecedorInput } from "@/types";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";
import { formatarCpfCnpj } from "@/lib/documento";
import { buscarEmpresaPorCnpj } from "@/lib/lookupPublico";
import { useBuscaCep } from "@/hooks/useBuscaCep";

interface FornecedorFormProps {
  fornecedor?: Fornecedor;
  onSalvar: (input: NovoFornecedorInput) => Promise<void>;
  onCancelar: () => void;
}

/** Preenche `campo` só se ainda estiver vazio — nunca sobrescreve o que o usuário já digitou. */
function preencherSeVazio(valorAtual: string, valorNovo?: string): string {
  return valorAtual.trim() === "" && valorNovo ? valorNovo : valorAtual;
}

export function FornecedorForm({ fornecedor, onSalvar, onCancelar }: FornecedorFormProps) {
  const [nome, setNome] = useState(fornecedor?.nome ?? "");
  const [documento, setDocumento] = useState(formatarCpfCnpj(fornecedor?.documento));
  const [telefone, setTelefone] = useState(fornecedor?.telefone ?? "");
  const [email, setEmail] = useState(fornecedor?.email ?? "");
  const [cep, setCep] = useState(fornecedor?.cep ?? "");
  const [logradouro, setLogradouro] = useState(fornecedor?.logradouro ?? "");
  const [numero, setNumero] = useState(fornecedor?.numero ?? "");
  const [complemento, setComplemento] = useState(fornecedor?.complemento ?? "");
  const [bairro, setBairro] = useState(fornecedor?.bairro ?? "");
  const [cidade, setCidade] = useState(fornecedor?.cidade ?? "");
  const [estado, setEstado] = useState(fornecedor?.estado ?? "");
  const [observacao, setObservacao] = useState(fornecedor?.observacao ?? "");
  const [buscandoCnpj, setBuscandoCnpj] = useState(false);
  const [avisoBusca, setAvisoBusca] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [nomeFantasia, setNomeFantasia] = useState(fornecedor?.nomeFantasia ?? "");
  const [situacaoReceita, setSituacaoReceita] = useState(fornecedor?.situacaoReceita ?? "");
  const [ativo, setAtivo] = useState(fornecedor?.ativo === false ? "nao" : "sim");

  const valido = nome.trim() !== "";

  // CEP completo → preenche rua, bairro, cidade e UF assim que o último dígito é digitado.
  const cepBusca = useBuscaCep((endereco) => {
    setLogradouro((atual) => endereco.logradouro || atual);
    setBairro((atual) => endereco.bairro || atual);
    setCidade((atual) => endereco.cidade || atual);
    setEstado((atual) => endereco.estado || atual);
  });

  async function aoSairDoDocumento() {
    const digitos = documento.replace(/\D/g, "");
    setDocumento(formatarCpfCnpj(documento) || documento);
    if (digitos.length !== 14) return; // busca automática só existe para CNPJ (pessoa jurídica)
    setBuscandoCnpj(true);
    setAvisoBusca(null);
    try {
      const empresa = await buscarEmpresaPorCnpj(digitos);
      if (!empresa) {
        setAvisoBusca("CNPJ não encontrado na Receita — preencha os dados manualmente.");
        return;
      }
      setNome((atual) => preencherSeVazio(atual, empresa.razaoSocial ?? empresa.nome));
      setNomeFantasia((atual) => preencherSeVazio(atual, empresa.nomeFantasia));
      setSituacaoReceita(empresa.situacaoCadastral ?? "");
      setTelefone((atual) => preencherSeVazio(atual, empresa.telefone));
      setEmail((atual) => preencherSeVazio(atual, empresa.email));
      setCep((atual) => preencherSeVazio(atual, empresa.cep));
      setLogradouro((atual) => preencherSeVazio(atual, empresa.logradouro));
      setNumero((atual) => preencherSeVazio(atual, empresa.numero));
      setBairro((atual) => preencherSeVazio(atual, empresa.bairro));
      setCidade((atual) => preencherSeVazio(atual, empresa.cidade));
      setEstado((atual) => preencherSeVazio(atual, empresa.estado));
    } finally {
      setBuscandoCnpj(false);
    }
  }

  async function salvar() {
    if (!valido) return;
    setSalvando(true);
    try {
      await onSalvar({
        nome: nome.trim(),
        documento: documento.trim() || undefined,
        telefone: telefone.trim() || undefined,
        email: email.trim() || undefined,
        cep: cep.trim() || undefined,
        logradouro: logradouro.trim() || undefined,
        numero: numero.trim() || undefined,
        complemento: complemento.trim() || undefined,
        bairro: bairro.trim() || undefined,
        cidade: cidade.trim() || undefined,
        estado: estado.trim() || undefined,
        observacao: observacao.trim() || undefined,
        nomeFantasia: nomeFantasia.trim() || undefined,
        situacaoReceita: situacaoReceita || undefined,
        ativo: ativo === "sim",
      });
    } finally {
      setSalvando(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <Input label="Nome ou razão social" value={nome} onChange={(e) => setNome(e.target.value)} autoFocus />
      <Input label="Nome fantasia" value={nomeFantasia} onChange={(e) => setNomeFantasia(e.target.value)} />
      <div className="grid grid-cols-2 gap-3">
        <Input
          label="CNPJ ou CPF"
          value={documento}
          onChange={(e) => setDocumento(e.target.value)}
          onBlur={aoSairDoDocumento}
          placeholder="Buscamos os dados pra você"
        />
        <Input label="Telefone" value={telefone} onChange={(e) => setTelefone(e.target.value)} />
      </div>
      {buscandoCnpj && <p className="text-xs text-muted">Buscando dados do CNPJ…</p>}
      {situacaoReceita && (
        <p className={`text-xs ${situacaoReceita.toUpperCase() === "ATIVA" ? "text-success" : "text-danger"}`}>Situação na Receita: {situacaoReceita}</p>
      )}
      <Input label="E-mail" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />

      <div className="grid grid-cols-2 gap-3">
        <Input
          label="CEP"
          value={cep}
          onChange={(e) => setCep(cepBusca.aoDigitar(e.target.value))}
          inputMode="numeric"
          placeholder="Preenche a rua"
        />
        <Input label="Número" value={numero} onChange={(e) => setNumero(e.target.value)} />
      </div>
      {cepBusca.buscando && <p className="text-xs text-muted">Buscando endereço do CEP…</p>}
      {cepBusca.aviso && <p className="text-xs text-info">{cepBusca.aviso}</p>}
      {avisoBusca && <p className="text-xs text-info">{avisoBusca}</p>}
      <Input label="Rua/Logradouro" value={logradouro} onChange={(e) => setLogradouro(e.target.value)} />
      <div className="grid grid-cols-2 gap-3">
        <Input label="Bairro" value={bairro} onChange={(e) => setBairro(e.target.value)} />
        <Input label="Complemento" value={complemento} onChange={(e) => setComplemento(e.target.value)} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Input label="Cidade" value={cidade} onChange={(e) => setCidade(e.target.value)} />
        <Input label="Estado (UF)" value={estado} maxLength={2} onChange={(e) => setEstado(e.target.value.toUpperCase())} />
      </div>

      <Select label="Situação" value={ativo} onChange={(e) => setAtivo(e.target.value)}>
        <option value="sim">Ativo</option>
        <option value="nao">Inativo (some das listas de escolha)</option>
      </Select>
      <Textarea label="Observação" value={observacao} onChange={(e) => setObservacao(e.target.value)} />

      <div className="flex gap-3 pt-2">
        <Button variante="outline" className="flex-1" onClick={onCancelar} disabled={salvando}>
          Cancelar
        </Button>
        <Button className="flex-1" onClick={salvar} disabled={!valido || salvando}>
          {salvando ? "Salvando…" : "Salvar fornecedor"}
        </Button>
      </div>
    </div>
  );
}
