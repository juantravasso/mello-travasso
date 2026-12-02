"use client";

import { useState } from "react";
import type { Cliente, IndicativoIE, MoedaCliente, NovoClienteInput, OpcoesClientes, ResultadoAction, TipoEmailCliente } from "@/types";
import { Autocomplete } from "@/components/ui/Autocomplete";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";
import { useBuscaCep } from "@/hooks/useBuscaCep";
import { formatarCodigoCliente, ROTULO_INDICATIVO_IE, ROTULO_MOEDA, ROTULO_TIPO_EMAIL, ROTULO_TIPO_PESSOA } from "@/lib/clientes";
import { formatarCpfCnpj, normalizarDocumento, tipoPessoaDoDocumento } from "@/lib/documento";
import { buscarEmpresaPorCnpj } from "@/lib/lookupPublico";
import { formatarTelefone } from "@/lib/rede/texto";
import { UFS } from "@/lib/rede/ufs";
import { formatarCep } from "@/lib/cep";

interface ClienteFormProps {
  cliente?: Cliente;
  opcoes: OpcoesClientes;
  onSalvar: (input: NovoClienteInput) => Promise<ResultadoAction<Cliente>>;
  onCancelar: () => void;
}

const hoje = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
const telefoneNaTela = (v?: string) => (v ? formatarTelefone(v.replace(/\D/g, "")) : "");
const vazioParaUndefined = (v: string) => (v.trim() === "" ? undefined : v.trim());

/** Preenche só o que ainda está vazio: o que a pessoa já digitou nunca é sobrescrito pela consulta. */
const seVazio = (atual: string, novo?: string) => (atual.trim() === "" && novo ? novo : atual);

export function ClienteForm({ cliente, opcoes, onSalvar, onCancelar }: ClienteFormProps) {
  const [dataCadastro, setDataCadastro] = useState(cliente?.dataCadastro ?? hoje());
  const [documento, setDocumento] = useState(formatarCpfCnpj(cliente?.documento));
  const [razaoSocial, setRazaoSocial] = useState(cliente?.razaoSocial ?? "");
  const [nomeFantasia, setNomeFantasia] = useState(cliente?.nomeFantasia ?? "");
  const [aniversario, setAniversario] = useState(cliente?.aniversario ?? "");
  const [indicativoIE, setIndicativoIE] = useState<string>(cliente?.indicativoIE ?? "");
  const [inscricaoEstadual, setInscricaoEstadual] = useState(cliente?.inscricaoEstadual ?? "");
  const [inscricaoMunicipal, setInscricaoMunicipal] = useState(cliente?.inscricaoMunicipal ?? "");
  const [unidadeNegocio, setUnidadeNegocio] = useState(cliente?.unidadeNegocio ?? "");
  const [moeda, setMoeda] = useState<string>(cliente?.moeda ?? "BRL");
  const [contato, setContato] = useState(cliente?.contato ?? "");
  const [grupo, setGrupo] = useState(cliente?.grupo ?? "");
  const [conceito, setConceito] = useState(cliente?.conceito ?? "");
  const [cep, setCep] = useState(formatarCep(cliente?.cep ?? ""));
  const [logradouro, setLogradouro] = useState(cliente?.logradouro ?? "");
  const [numero, setNumero] = useState(cliente?.numero ?? "");
  const [complemento, setComplemento] = useState(cliente?.complemento ?? "");
  const [bairro, setBairro] = useState(cliente?.bairro ?? "");
  const [cidade, setCidade] = useState(cliente?.cidade ?? "");
  const [estado, setEstado] = useState(cliente?.estado ?? "");
  const [referencia, setReferencia] = useState(cliente?.referencia ?? "");
  const [telefone, setTelefone] = useState(telefoneNaTela(cliente?.telefone));
  const [fax, setFax] = useState(telefoneNaTela(cliente?.fax));
  const [email, setEmail] = useState(cliente?.email ?? "");
  const [tipoEmail, setTipoEmail] = useState<string>(cliente?.tipoEmail ?? "");
  const [recebeEmail, setRecebeEmail] = useState(cliente?.recebeEmailAutomatico === false ? "nao" : "sim");
  const [observacao, setObservacao] = useState(cliente?.observacao ?? "");

  const [consultando, setConsultando] = useState(false);
  const [avisoConsulta, setAvisoConsulta] = useState<string | null>(null);
  const [documentoTocado, setDocumentoTocado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  const tipoPessoa = tipoPessoaDoDocumento(documento);
  const erroDocumento = documentoTocado && documento.trim() !== "" && !tipoPessoa ? "CPF ou CNPJ inválido. Confira os números." : undefined;
  const valido = tipoPessoa !== null && razaoSocial.trim() !== "";

  // CEP completo → rua, bairro, cidade e UF.
  const cepBusca = useBuscaCep((e) => {
    setLogradouro((a) => e.logradouro || a);
    setBairro((a) => e.bairro || a);
    setCidade((a) => e.cidade || a);
    setEstado((a) => e.estado || a);
  });

  /** CNPJ válido → consulta a Receita e preenche razão social, fantasia, contato e endereço (só o que estiver vazio). */
  async function consultarCnpj() {
    const digitos = normalizarDocumento(documento) ?? "";
    setDocumento(formatarCpfCnpj(documento) || documento);
    setDocumentoTocado(true);
    setAvisoConsulta(null);
    if (digitos.length !== 14 || !tipoPessoaDoDocumento(digitos)) return; // a consulta só existe para CNPJ válido
    setConsultando(true);
    try {
      const empresa = await buscarEmpresaPorCnpj(digitos);
      if (!empresa) {
        setAvisoConsulta("Não encontramos este CNPJ na Receita agora. Preencha os dados à mão.");
        return;
      }
      setRazaoSocial((a) => seVazio(a, empresa.razaoSocial ?? empresa.nome));
      setNomeFantasia((a) => seVazio(a, empresa.nomeFantasia));
      setTelefone((a) => seVazio(a, telefoneNaTela(empresa.telefone)));
      setEmail((a) => seVazio(a, empresa.email));
      setCep((a) => seVazio(a, formatarCep(empresa.cep ?? "")));
      setLogradouro((a) => seVazio(a, empresa.logradouro));
      setNumero((a) => seVazio(a, empresa.numero));
      setComplemento((a) => seVazio(a, empresa.complemento));
      setBairro((a) => seVazio(a, empresa.bairro));
      setCidade((a) => seVazio(a, empresa.cidade));
      setEstado((a) => seVazio(a, empresa.estado));
      if (empresa.situacaoCadastral && empresa.situacaoCadastral.toUpperCase() !== "ATIVA") {
        setAvisoConsulta(`Atenção: este CNPJ está "${empresa.situacaoCadastral}" na Receita.`);
      }
    } finally {
      setConsultando(false);
    }
  }

  async function salvar() {
    setDocumentoTocado(true);
    if (!valido) return;
    setSalvando(true);
    setErro(null);
    try {
      const r = await onSalvar({
        dataCadastro: dataCadastro || undefined,
        documento: normalizarDocumento(documento) ?? "",
        razaoSocial: razaoSocial.trim(),
        nomeFantasia: vazioParaUndefined(nomeFantasia),
        aniversario: aniversario || undefined,
        indicativoIE: (indicativoIE || undefined) as IndicativoIE | undefined,
        inscricaoEstadual: vazioParaUndefined(inscricaoEstadual),
        inscricaoMunicipal: vazioParaUndefined(inscricaoMunicipal),
        unidadeNegocio: vazioParaUndefined(unidadeNegocio),
        moeda: moeda as MoedaCliente,
        contato: vazioParaUndefined(contato),
        grupo: vazioParaUndefined(grupo),
        conceito: vazioParaUndefined(conceito),
        cep: normalizarDocumento(cep),
        logradouro: vazioParaUndefined(logradouro),
        numero: vazioParaUndefined(numero),
        complemento: vazioParaUndefined(complemento),
        bairro: vazioParaUndefined(bairro),
        cidade: vazioParaUndefined(cidade),
        estado: estado || undefined,
        referencia: vazioParaUndefined(referencia),
        telefone: normalizarDocumento(telefone),
        fax: normalizarDocumento(fax),
        email: vazioParaUndefined(email),
        tipoEmail: (tipoEmail || undefined) as TipoEmailCliente | undefined,
        recebeEmailAutomatico: recebeEmail === "sim",
        observacao: vazioParaUndefined(observacao),
      });
      if (!r.ok) setErro(r.mensagem);
    } catch {
      setErro("Não foi possível salvar agora. Tente de novo.");
    } finally {
      setSalvando(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3">
        <Input label="Código" value={cliente ? formatarCodigoCliente(cliente.codigo) : "Gerado ao salvar"} disabled readOnly />
        <Input label="Data de cadastro" type="date" value={dataCadastro} onChange={(e) => setDataCadastro(e.target.value)} />
      </div>

      <div>
        <Input
          label="CPF/CNPJ *"
          value={documento}
          onChange={(e) => setDocumento(e.target.value)}
          onBlur={consultarCnpj}
          erro={erroDocumento}
          inputMode="numeric"
          placeholder="Digite o CNPJ e buscamos os dados"
          autoFocus={!cliente}
        />
        <p className="mt-1 text-xs text-muted" aria-live="polite">
          {consultando ? "Buscando dados do CNPJ na Receita…" : tipoPessoa ? ROTULO_TIPO_PESSOA[tipoPessoa] : "Obrigatório. CNPJ preenche os dados da empresa sozinho."}
        </p>
        {avisoConsulta && <p className="mt-1 text-xs text-info">{avisoConsulta}</p>}
      </div>

      <Input label="Razão social *" value={razaoSocial} onChange={(e) => setRazaoSocial(e.target.value)} maxLength={200} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Input label="Nome/Fantasia" value={nomeFantasia} onChange={(e) => setNomeFantasia(e.target.value)} maxLength={200} />
        <Input label="Aniversário" type="date" value={aniversario} onChange={(e) => setAniversario(e.target.value)} />
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Select label="Indicativo IE" value={indicativoIE} onChange={(e) => setIndicativoIE(e.target.value)}>
          <option value="">Não informado</option>
          {Object.entries(ROTULO_INDICATIVO_IE).map(([v, r]) => (
            <option key={v} value={v}>
              {r}
            </option>
          ))}
        </Select>
        <Input label="Inscrição estadual" value={inscricaoEstadual} onChange={(e) => setInscricaoEstadual(e.target.value)} maxLength={30} />
        <Input label="Inscrição municipal" value={inscricaoMunicipal} onChange={(e) => setInscricaoMunicipal(e.target.value)} maxLength={30} />
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Autocomplete label="Unidade de negócio" value={unidadeNegocio} onChange={setUnidadeNegocio} sugestoes={opcoes.unidadesNegocio} maxLength={100} />
        <Select label="Moeda" value={moeda} onChange={(e) => setMoeda(e.target.value)}>
          {Object.entries(ROTULO_MOEDA).map(([v, r]) => (
            <option key={v} value={v}>
              {r}
            </option>
          ))}
        </Select>
        <Autocomplete label="Grupo" value={grupo} onChange={setGrupo} sugestoes={opcoes.grupos} maxLength={100} />
        <Autocomplete label="Conceito" value={conceito} onChange={setConceito} sugestoes={opcoes.conceitos} maxLength={100} />
      </div>
      <Input label="Contato" value={contato} onChange={(e) => setContato(e.target.value)} maxLength={120} placeholder="Nome de quem atende" />

      <div className="grid gap-3 sm:grid-cols-[10rem_1fr_7rem]">
        <div>
          <Input label="CEP" value={cep} onChange={(e) => setCep(cepBusca.aoDigitar(e.target.value))} inputMode="numeric" placeholder="Preenche a rua" />
        </div>
        <Input label="Logradouro" value={logradouro} onChange={(e) => setLogradouro(e.target.value)} maxLength={200} />
        <Input label="Nº" value={numero} onChange={(e) => setNumero(e.target.value)} maxLength={20} />
      </div>
      {cepBusca.buscando && <p className="-mt-2 text-xs text-muted">Buscando endereço do CEP…</p>}
      {cepBusca.aviso && <p className="-mt-2 text-xs text-info">{cepBusca.aviso}</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Input label="Complemento" value={complemento} onChange={(e) => setComplemento(e.target.value)} maxLength={100} />
        <Input label="Bairro" value={bairro} onChange={(e) => setBairro(e.target.value)} maxLength={100} />
        <Autocomplete label="Cidade" value={cidade} onChange={setCidade} sugestoes={opcoes.cidades} maxLength={100} />
        <Select label="Estado" value={estado} onChange={(e) => setEstado(e.target.value)}>
          <option value="">Selecione</option>
          {UFS.map((uf) => (
            <option key={uf.sigla} value={uf.sigla}>
              {uf.sigla} · {uf.nome}
            </option>
          ))}
        </Select>
      </div>
      <Input label="Referência" value={referencia} onChange={(e) => setReferencia(e.target.value)} maxLength={200} placeholder="Ex.: próximo ao mercado" />

      <div className="grid gap-3 sm:grid-cols-2">
        <Input label="Telefone" value={telefone} onChange={(e) => setTelefone(e.target.value)} onBlur={() => setTelefone(telefoneNaTela(telefone) || telefone)} inputMode="tel" />
        <Input label="Fax" value={fax} onChange={(e) => setFax(e.target.value)} onBlur={() => setFax(telefoneNaTela(fax) || fax)} inputMode="tel" />
      </div>
      <Input label="E-mail" type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={180} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Select label="Tipo de e-mail" value={tipoEmail} onChange={(e) => setTipoEmail(e.target.value)}>
          <option value="">Não informado</option>
          {Object.entries(ROTULO_TIPO_EMAIL).map(([v, r]) => (
            <option key={v} value={v}>
              {r}
            </option>
          ))}
        </Select>
        <Select label="Receber e-mail automático" value={recebeEmail} onChange={(e) => setRecebeEmail(e.target.value)}>
          <option value="sim">Sim</option>
          <option value="nao">Não</option>
        </Select>
      </div>

      <Textarea label="Observação" value={observacao} onChange={(e) => setObservacao(e.target.value)} maxLength={2000} />

      {erro && (
        <p role="alert" className="text-sm text-danger">
          {erro}
        </p>
      )}
      <div className="flex gap-3 pt-1">
        <Button variante="outline" className="flex-1" onClick={onCancelar} disabled={salvando}>
          Cancelar
        </Button>
        <Button className="flex-1" onClick={salvar} disabled={!valido || salvando}>
          {salvando ? "Salvando…" : "Salvar cliente"}
        </Button>
      </div>
    </div>
  );
}
