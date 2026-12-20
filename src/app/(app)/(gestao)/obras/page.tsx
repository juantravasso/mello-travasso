"use client";

import { BotaoRelatorio } from "@/components/relatorios/RelatorioDoCatalogo";
import { emAba } from "@/components/layout/AbasContext";
import Link from "next/link";
import { ObrasLista } from "@/components/obras/ObrasLista";
import { Button } from "@/components/ui/Button";
import { PageHeader } from "@/components/layout/PageHeader";

function ObrasPage() {
  return (
    <div className="animar-entrada">
      <PageHeader
        titulo="Projetos"
        acao={
          <div className="flex gap-2">
            <BotaoRelatorio chave="projetos" />
            <Link href="/obras/novo">
              <Button tamanho="sm">+ Novo projeto</Button>
            </Link>
          </div>
        }
      />
      <ObrasLista />
    </div>
  );
}

export default emAba(ObrasPage);
