import { TelaDevolucao } from "@/components/compras/TelaDevolucao";
import { Aba } from "@/components/layout/AbasContext";

export default async function Pagina({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Aba>
      <TelaDevolucao id={id} />
    </Aba>
  );
}
