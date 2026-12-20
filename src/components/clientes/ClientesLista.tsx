"use client";

import { BotaoRelatorio } from "@/components/relatorios/RelatorioDoCatalogo";
import { useEffect, useState } from "react";
import type { Cliente, FiltrosCliente, IndicativoIE, MoedaCliente, TipoPessoaCliente } from "@/types";
import { useClientes } from "@/hooks/useClientes";
import { useStatusPlano } from "@/components/layout/StatusPlanoContext";
import { clientesRepositorio } from "@/services/data";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { TabelaCadastro, type Coluna } from "@/components/erp/TabelaCadastro";
import { TelaModulo } from "@/components/erp/TelaModulo";
import { formatarCodigoCliente, ROTULO_INDICATIVO_IE, ROTULO_MOEDA, ROTULO_TIPO_PESSOA } from "@/lib/clientes";
import { formatarCpfCnpj } from "@/lib/documento";
import { formatarTelefone } from "@/lib/rede/texto";
import { UFS } from "@/lib/rede/ufs";
import { ClienteCard } from "./ClienteCard";
import { ClienteForm } from "./ClienteForm";

const SEM_FILTROS: FiltrosCliente = {};

const ICONE = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
    <circle cx="10" cy="8" r="4" />
    <path d="M3 21a7 7 0 0 1 14 0M19 8v6M16 11h6" />
  </svg>
);

const COLUNAS: Coluna<Cliente>[] = [
  { titulo: "Código", celula: (c) => <span className="tabular-nums text-muted">{formatarCodigoCliente(c.codigo)}</span> },
  {
    titulo: "Nome / Razão social",
    celula: (c) => (
      <>
        {c.razaoSocial}
        {c.nomeFantasia && c.nomeFantasia !== c.razaoSocial && <span className="block text-xs font-normal text-muted">{c.nomeFantasia}</span>}
      </>
    ),
  },
  { titulo: "CPF / CNPJ", celula: (c) => <span className="whitespace-nowrap tabular-nums">{formatarCpfCnpj(c.documento)}</span> },
  { titulo: "Cidade", celula: (c) => [c.cidade, c.estado].filter(Boolean).join("/") || "—" },
  { titulo: "Telefone", celula: (c) => <span className="whitespace-nowrap tabular-nums">{c.telefone ? formatarTelefone(c.telefone) : "—"}</span> },
  { titulo: "E-mail", celula: (c) => c.email ?? "—" },
  { titulo: "Grupo", celula: (c) => c.grupo ?? "—" },
];

export function ClientesLista() {
  const [busca, setBusca] = useState("");
  const [filtros, setFiltros] = useState<FiltrosCliente>(SEM_FILTROS);
  const [filtrosAbertos, setFiltrosAbertos] = useState(false);
  // A busca espera a pessoa parar de digitar: sem isso cada letra seria uma consulta ao servidor.
  const [buscaAplicada, setBuscaAplicada] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setBuscaAplicada(busca.trim()), 300);
    return () => clearTimeout(t);
  }, [busca]);

  const consulta: FiltrosCliente = { ...filtros, ...(buscaAplicada ? { busca: buscaAplicada } : {}) };
  const { clientes, opcoes, carregando, recarregar } = useClientes(consulta);
  const { somenteLeitura } = useStatusPlano();
  const [modalNovoAberto, setModalNovoAberto] = useState(false);
  const [emEdicao, setEmEdicao] = useState<Cliente | null>(null);

  const definir = <K extends keyof FiltrosCliente>(campo: K, valor: FiltrosCliente[K] | "") =>
    setFiltros((f) => {
      const proximo = { ...f, [campo]: valor };
      if (valor === "" || valor === undefined) delete proximo[campo];
      return proximo;
    });
  const quantosFiltros = Object.keys(filtros).length;
  const textos = (valores: string[]) => valores.map((v) => (
    <option key={v} value={v}>
      {v}
    </option>
  ));

  return (
    <TelaModulo
      titulo="Clientes"
      icone={ICONE}
      acoes={
        <>
          <Button
            tamanho="sm"
            onClick={() => setModalNovoAberto(true)}
            disabled={somenteLeitura}
            title={somenteLeitura ? "Somente leitura: seu teste ou assinatura não está ativo. Os dados continuam disponíveis para consulta." : undefined}
          >
            + Novo cliente
          </Button>
          <BotaoRelatorio chave="clientes" />
        </>
      }
    >
        <Card className="p-3">
          <div className="flex items-end gap-3">
            <div className="min-w-0 flex-1">
              <Input
                label="Buscar"
                placeholder="Nome, CPF/CNPJ, código, telefone, e-mail, cidade, rua…"
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
              />
            </div>
            <Button variante="outline" tamanho="sm" onClick={() => setFiltrosAbertos((v) => !v)} aria-expanded={filtrosAbertos}>
              Filtros{quantosFiltros > 0 ? ` (${quantosFiltros})` : ""}
            </Button>
          </div>

          {filtrosAbertos && (
            <div className="mt-3 grid grid-cols-1 gap-3 border-t border-border pt-3 sm:grid-cols-2 lg:grid-cols-3">
              <Select label="Tipo de pessoa" value={filtros.tipoPessoa ?? ""} onChange={(e) => definir("tipoPessoa", e.target.value as TipoPessoaCliente | "")}>
                <option value="">Todos</option>
                {Object.entries(ROTULO_TIPO_PESSOA).map(([v, r]) => (
                  <option key={v} value={v}>
                    {r}
                  </option>
                ))}
              </Select>
              <Select label="Estado" value={filtros.estado ?? ""} onChange={(e) => definir("estado", e.target.value)}>
                <option value="">Todos</option>
                {UFS.map((uf) => (
                  <option key={uf.sigla} value={uf.sigla}>
                    {uf.sigla} · {uf.nome}
                  </option>
                ))}
              </Select>
              <Select label="Cidade" value={filtros.cidade ?? ""} onChange={(e) => definir("cidade", e.target.value)}>
                <option value="">Todas</option>
                {textos(opcoes.cidades)}
              </Select>
              <Select label="Grupo" value={filtros.grupo ?? ""} onChange={(e) => definir("grupo", e.target.value)}>
                <option value="">Todos</option>
                {textos(opcoes.grupos)}
              </Select>
              <Select label="Unidade de negócio" value={filtros.unidadeNegocio ?? ""} onChange={(e) => definir("unidadeNegocio", e.target.value)}>
                <option value="">Todas</option>
                {textos(opcoes.unidadesNegocio)}
              </Select>
              <Select label="Conceito" value={filtros.conceito ?? ""} onChange={(e) => definir("conceito", e.target.value)}>
                <option value="">Todos</option>
                {textos(opcoes.conceitos)}
              </Select>
              <Select label="Indicativo IE" value={filtros.indicativoIE ?? ""} onChange={(e) => definir("indicativoIE", e.target.value as IndicativoIE | "")}>
                <option value="">Todos</option>
                {Object.entries(ROTULO_INDICATIVO_IE).map(([v, r]) => (
                  <option key={v} value={v}>
                    {r}
                  </option>
                ))}
              </Select>
              <Select label="Moeda" value={filtros.moeda ?? ""} onChange={(e) => definir("moeda", e.target.value as MoedaCliente | "")}>
                <option value="">Todas</option>
                {Object.entries(ROTULO_MOEDA).map(([v, r]) => (
                  <option key={v} value={v}>
                    {r}
                  </option>
                ))}
              </Select>
              <Select
                label="E-mail automático"
                value={filtros.recebeEmailAutomatico === undefined ? "" : filtros.recebeEmailAutomatico ? "sim" : "nao"}
                onChange={(e) => setFiltros((f) => ({ ...f, recebeEmailAutomatico: e.target.value === "" ? undefined : e.target.value === "sim" }))}
              >
                <option value="">Todos</option>
                <option value="sim">Recebe</option>
                <option value="nao">Não recebe</option>
              </Select>
              {quantosFiltros > 0 && (
                <div className="flex items-end">
                  <Button variante="ghost" tamanho="sm" onClick={() => setFiltros(SEM_FILTROS)}>
                    Limpar filtros
                  </Button>
                </div>
              )}
            </div>
          )}
        </Card>

      {carregando && <p className="text-sm text-muted">Carregando…</p>}
      {!carregando && clientes.length === 0 && (
        <p className="text-sm text-muted">{buscaAplicada || quantosFiltros > 0 ? "Nenhum cliente com essa busca e esses filtros." : "Nenhum cliente cadastrado ainda."}</p>
      )}
      {!carregando && clientes.length > 0 && (
        <p className="text-sm text-muted">
          {clientes.length} cliente{clientes.length === 1 ? "" : "s"}. Duplo clique edita; ↑ ↓ e Enter funcionam no teclado.
        </p>
      )}

      {clientes.length > 0 && <TabelaCadastro linhas={clientes} colunas={COLUNAS} principal={1} aoAbrir={setEmEdicao} cartao={(c) => <ClienteCard cliente={c} onClick={() => setEmEdicao(c)} />} />}

      {modalNovoAberto && (
        <Modal titulo="Novo cliente" tamanho="lg" onFechar={() => setModalNovoAberto(false)}>
          <ClienteForm
            opcoes={opcoes}
            onCancelar={() => setModalNovoAberto(false)}
            onSalvar={async (input) => {
              const r = await clientesRepositorio.criar(input);
              if (r.ok) {
                await recarregar();
                setModalNovoAberto(false);
              }
              return r;
            }}
          />
        </Modal>
      )}

      {emEdicao && (
        <Modal titulo={emEdicao.razaoSocial} tamanho="lg" onFechar={() => setEmEdicao(null)}>
          <ClienteForm
            cliente={emEdicao}
            opcoes={opcoes}
            onCancelar={() => setEmEdicao(null)}
            onSalvar={async (input) => {
              const r = await clientesRepositorio.atualizar(emEdicao.id, input);
              if (r.ok) {
                await recarregar();
                setEmEdicao(null);
              }
              return r;
            }}
          />
        </Modal>
      )}
    </TelaModulo>
  );
}
