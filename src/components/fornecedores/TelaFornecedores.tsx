"use client";

import { BotaoRelatorio } from "@/components/relatorios/RelatorioDoCatalogo";
import { useState } from "react";
import { FornecedorCard } from "./FornecedorCard";
import { FornecedorForm } from "./FornecedorForm";
import { TabelaCadastro, type Coluna } from "@/components/erp/TabelaCadastro";
import { TelaModulo } from "@/components/erp/TelaModulo";
import { useStatusPlano } from "@/components/layout/StatusPlanoContext";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { useFornecedores } from "@/hooks/useFornecedores";
import { formatarCpfCnpj, normalizarDocumento } from "@/lib/documento";
import { formatarTelefone } from "@/lib/rede/texto";
import { fornecedoresRepositorio } from "@/services/data";
import type { Fornecedor, NovoFornecedorInput } from "@/types";

const ICONE = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 17h2m14 0h2V11l-3-4h-4M3 17V5h11v12M9 17h6" />
    <circle cx="7" cy="17" r="2" />
    <circle cx="17" cy="17" r="2" />
  </svg>
);

const COLUNAS: Coluna<Fornecedor>[] = [
  { titulo: "Código", celula: (f) => <span className="tabular-nums text-muted">{f.codigo ?? "—"}</span> },
  {
    titulo: "Razão social / Fantasia",
    celula: (f) => (
      <>
        {f.nome}
        {f.nomeFantasia && f.nomeFantasia !== f.nome && <span className="block text-xs font-normal text-muted">{f.nomeFantasia}</span>}
      </>
    ),
  },
  { titulo: "CNPJ / CPF", celula: (f) => <span className="whitespace-nowrap tabular-nums">{formatarCpfCnpj(f.documento) || "—"}</span> },
  { titulo: "Cidade", celula: (f) => [f.cidade, f.estado].filter(Boolean).join("/") || "—" },
  { titulo: "Telefone", celula: (f) => <span className="whitespace-nowrap tabular-nums">{f.telefone ? formatarTelefone(f.telefone) : "—"}</span> },
  { titulo: "E-mail", celula: (f) => f.email ?? "—" },
  { titulo: "Receita", celula: (f) => (f.situacaoReceita ? <Badge tom={f.situacaoReceita.toUpperCase() === "ATIVA" ? "success" : "danger"}>{f.situacaoReceita}</Badge> : "—") },
  { titulo: "Situação", celula: (f) => (f.ativo ? "Ativo" : <Badge tom="neutral">Inativo</Badge>) },
];

export function TelaFornecedores() {
  const [busca, setBusca] = useState("");
  const [situacao, setSituacao] = useState("ativos");
  const { fornecedores, carregando, recarregar } = useFornecedores();
  const { somenteLeitura } = useStatusPlano();
  // null = janela fechada; "novo" = cadastrando.
  const [editando, setEditando] = useState<Fornecedor | "novo" | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  const termo = busca.trim().toLowerCase();
  const digitos = normalizarDocumento(busca);
  const visiveis = fornecedores.filter(
    (f) =>
      (situacao === "todos" || f.ativo === (situacao === "ativos")) &&
      (!termo ||
        [f.nome, f.nomeFantasia, f.cidade, f.email, f.telefone, String(f.codigo ?? "")].some((v) => v?.toLowerCase().includes(termo)) ||
        (!!digitos && !!f.documento?.includes(digitos))),
  );

  function abrir(f: Fornecedor | "novo") {
    setErro(null);
    setEditando(f);
  }

  async function salvar(input: NovoFornecedorInput) {
    setErro(null);
    const r = await fornecedoresRepositorio.salvar(input, editando && editando !== "novo" ? editando.id : undefined);
    if (!r.ok) {
      setErro(r.mensagem);
      return;
    }
    setEditando(null);
    await recarregar();
  }

  return (
    <TelaModulo
      titulo="Fornecedores"
      icone={ICONE}
      acoes={
        <>
          <Button tamanho="sm" onClick={() => abrir("novo")} disabled={somenteLeitura} title={somenteLeitura ? "Somente leitura: seu teste ou assinatura não está ativo." : undefined}>
            + Novo fornecedor
          </Button>
          <BotaoRelatorio chave="fornecedores" />
        </>
      }
    >
      <Card className="grid grid-cols-2 gap-x-3 gap-y-2 p-3 md:grid-cols-4">
        <div className="col-span-2 md:col-span-3">
          <Input label="Buscar" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Nome, fantasia, CNPJ/CPF, código, cidade, telefone, e-mail…" />
        </div>
        <Select label="Situação" value={situacao} onChange={(e) => setSituacao(e.target.value)}>
          <option value="ativos">Ativos</option>
          <option value="inativos">Inativos</option>
          <option value="todos">Todos</option>
        </Select>
      </Card>

      <p className="text-sm text-muted">{carregando ? "Buscando fornecedores…" : `${visiveis.length} de ${fornecedores.length}. Duplo clique edita; ↑ ↓ e Enter funcionam no teclado.`}</p>
      {!carregando && visiveis.length === 0 && <Card className="text-sm text-muted">{fornecedores.length === 0 ? "Nenhum fornecedor ainda." : "Nenhum fornecedor com essa busca."}</Card>}
      {visiveis.length > 0 && <TabelaCadastro linhas={visiveis} colunas={COLUNAS} principal={1} aoAbrir={abrir} cartao={(f) => <FornecedorCard fornecedor={f} onClick={() => abrir(f)} />} />}

      {editando && (
        <Modal titulo={editando === "novo" ? "Novo fornecedor" : "Editar fornecedor"} tamanho="lg" onFechar={() => setEditando(null)}>
          {erro && (
            <p role="alert" className="mb-3 rounded-lg border border-danger bg-danger-bg px-3 py-2 text-sm text-danger">
              {erro}
            </p>
          )}
          <FornecedorForm fornecedor={editando === "novo" ? undefined : editando} onSalvar={salvar} onCancelar={() => setEditando(null)} />
        </Modal>
      )}
    </TelaModulo>
  );
}
