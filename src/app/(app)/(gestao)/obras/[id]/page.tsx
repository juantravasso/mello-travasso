import { Aba } from "@/components/layout/AbasContext";
import { ObraDetalhe } from "@/components/obras/ObraDetalhe";
import { PageHeader } from "@/components/layout/PageHeader";

async function ObraDetalhePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <div className="animar-entrada">
      <PageHeader titulo="Detalhe do projeto" />
      <ObraDetalhe obraId={id} />
    </div>
  );
}

export default function Pagina(props: { params: Promise<{ id: string }> }) {
  return (
    <Aba>
      <ObraDetalhePage {...props} />
    </Aba>
  );
}
