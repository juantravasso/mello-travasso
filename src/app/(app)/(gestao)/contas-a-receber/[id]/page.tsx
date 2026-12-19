import { Aba } from "@/components/layout/AbasContext";
import { ContaDetalhe } from "@/components/contas/ContaDetalhe";
import { PageHeader } from "@/components/layout/PageHeader";

async function ContaAReceberDetalhePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <div className="mx-auto max-w-xl animar-entrada">
      <PageHeader titulo="Conta a receber" />
      <ContaDetalhe contaId={id} />
    </div>
  );
}

export default function Pagina(props: { params: Promise<{ id: string }> }) {
  return (
    <Aba>
      <ContaAReceberDetalhePage {...props} />
    </Aba>
  );
}
