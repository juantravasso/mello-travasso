"use client";

import { emAba, useConcluirTela } from "@/components/layout/AbasContext";
import { useRouter } from "next/navigation";
import { useStatusPlano } from "@/components/layout/StatusPlanoContext";
import { Card } from "@/components/ui/Card";
import { FormularioProduto } from "@/components/produtos/FormularioProduto";
import { PageHeader } from "@/components/layout/PageHeader";

function NovoProdutoPage() {
  const router = useRouter();
  const concluirTela = useConcluirTela();
  const { somenteLeitura } = useStatusPlano();

  return (
    <div className="mx-auto max-w-2xl animar-entrada">
      <PageHeader titulo="Novo produto" />
      {somenteLeitura && (
        <Card className="mb-3 border-warning bg-warning-bg text-sm text-warning">
          Somente leitura: seu teste ou assinatura não está ativo. Os dados continuam disponíveis para consulta.
        </Card>
      )}
      <Card>
        <FormularioProduto
          somenteLeitura={somenteLeitura}
          aoCancelar={() => {
            concluirTela();
            router.back();
          }}
          aoSalvar={(produto) => {
            concluirTela();
            router.push(`/estoque/${produto.id}`);
          }}
        />
      </Card>
    </div>
  );
}

export default emAba(NovoProdutoPage);
