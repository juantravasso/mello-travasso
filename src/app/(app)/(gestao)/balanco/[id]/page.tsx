import { TelaBalanco } from "@/components/estoque/TelaBalanco";
import { Aba } from "@/components/layout/AbasContext";

export default async function Pagina({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Aba>
      <TelaBalanco id={id} />
    </Aba>
  );
}
