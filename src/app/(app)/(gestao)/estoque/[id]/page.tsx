import { Aba } from "@/components/layout/AbasContext";
import { ProdutoDetalhe } from "@/components/estoque/ProdutoDetalhe";
import { PageHeader } from "@/components/layout/PageHeader";

async function ProdutoDetalhePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <div className="animar-entrada">
      <PageHeader titulo="Detalhe do produto" />
      <ProdutoDetalhe produtoId={id} />
    </div>
  );
}

export default function Pagina(props: { params: Promise<{ id: string }> }) {
  return (
    <Aba>
      <ProdutoDetalhePage {...props} />
    </Aba>
  );
}
