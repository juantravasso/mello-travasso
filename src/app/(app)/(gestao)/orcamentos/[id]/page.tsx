import { Aba } from "@/components/layout/AbasContext";
import { TelaOrcamento } from "@/components/orcamentos/TelaOrcamento";

export default async function Pagina({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Aba>
      <TelaOrcamento key={id} id={id} />
    </Aba>
  );
}
