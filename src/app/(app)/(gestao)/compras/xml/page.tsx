"use client";

import { emAba } from "@/components/layout/AbasContext";
import { useRef, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { useStatusPlano } from "@/components/layout/StatusPlanoContext";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { CompraForm } from "@/components/compras/CompraForm";
import { lerNfe, type DadosNfe } from "@/lib/nfe/lerNfe";
import { ErroXml } from "@/lib/nfe/xml";

/** Importa o XML da nota fiscal: lê no próprio navegador, abre a compra já preenchida e deixa o usuário conferir antes de efetivar. */
function ImportarXmlPage() {
  const { somenteLeitura } = useStatusPlano();
  const entrada = useRef<HTMLInputElement>(null);
  const [nfe, setNfe] = useState<DadosNfe | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [nomeArquivo, setNomeArquivo] = useState("");

  async function aoEscolher(e: React.ChangeEvent<HTMLInputElement>) {
    const arquivo = e.target.files?.[0];
    e.target.value = "";
    if (!arquivo) return;
    setErro(null);
    try {
      const dados = lerNfe(await arquivo.text());
      setNomeArquivo(arquivo.name);
      setNfe(dados);
    } catch (falha) {
      setNfe(null);
      setErro(falha instanceof ErroXml ? falha.message : "Não consegui ler este arquivo. Envie o XML da nota fiscal (NF-e).");
    }
  }

  return (
    <div className="mx-auto max-w-4xl animar-entrada">
      <PageHeader titulo="Importar XML da nota" />
      {somenteLeitura ? (
        <Card className="text-sm text-muted">Somente leitura: os dados continuam disponíveis para consulta. Para lançar compras, fale com a equipe.</Card>
      ) : (
        <div className="flex flex-col gap-4">
          <Card className="flex flex-col gap-3">
            <p className="text-sm text-muted">
              Escolha o arquivo XML que o fornecedor enviou. Trazemos o fornecedor, os itens, os valores e as parcelas; você só confere e liga cada item ao seu produto.
            </p>
            <input ref={entrada} type="file" accept=".xml,text/xml,application/xml" onChange={aoEscolher} className="hidden" />
            <div className="flex flex-wrap items-center gap-3">
              <Button onClick={() => entrada.current?.click()}>{nfe ? "Escolher outro XML" : "Escolher o XML"}</Button>
              {nfe && <span className="text-sm text-muted">{nomeArquivo}</span>}
            </div>
            {erro && (
              <p role="alert" className="text-sm text-danger">
                {erro}
              </p>
            )}
          </Card>
          {nfe && <CompraForm key={nfe.chaveAcesso || nomeArquivo} origem="xml" dadosNfe={nfe} />}
        </div>
      )}
    </div>
  );
}

export default emAba(ImportarXmlPage);
