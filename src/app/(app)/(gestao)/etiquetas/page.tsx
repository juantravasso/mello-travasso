import { Aba } from "@/components/layout/AbasContext";
import { TelaEtiquetas } from "@/components/etiquetas/TelaEtiquetas";

export default async function Pagina({ searchParams }: { searchParams: Promise<{ compra?: string }> }) {
  const { compra } = await searchParams;
  return (
    <Aba>
      <TelaEtiquetas key={compra ?? ""} compraId={compra} />
    </Aba>
  );
}
