"use client";

import { emAba } from "@/components/layout/AbasContext";
import Link from "next/link";
import { useEstoque } from "@/hooks/useEstoque";
import { EstoqueLista } from "@/components/estoque/EstoqueLista";
import { Button } from "@/components/ui/Button";
import { PageHeader } from "@/components/layout/PageHeader";

function EstoquePage() {
  const { produtos: todos, carregando } = useEstoque();
  // Produto inativo só continua no estoque enquanto ainda houver saldo.
  const produtos = todos.filter((p) => p.ativo || p.saldoTotal !== 0);

  return (
    <div className="animar-entrada">
      <PageHeader
        titulo="Estoque"
        acao={
          <div className="flex gap-2">
            <Link href="/estoque/deposito">
              <Button tamanho="sm" variante="outline">
                Depósito
              </Button>
            </Link>
            <Link href="/estoque/novo">
              <Button tamanho="sm">+ Novo produto</Button>
            </Link>
          </div>
        }
      />
      <EstoqueLista produtos={produtos} carregando={carregando} />
    </div>
  );
}

export default emAba(EstoquePage);
