import "server-only";
import { z } from "zod";
import { temAlgumModulo } from "@/lib/auth/modulos";
import { deCentavos } from "@/lib/centavos";
import { relatorioPorChave } from "@/lib/erp/relatorios";
import type { RelatorioGerado } from "@/types/relatorio";
import { listarCompras } from "../comprasCore.server";
import { listarDevolucoes } from "../devolucaoCore.server";
import { fluxoDeCaixa } from "../financeiroCore.server";
import { gerarRelatorio } from "../relatoriosCore.server";
import { data, ferramenta, PedidoIncompleto, real, type Ferramenta } from "./ferramentas.server";

// Relatórios resumidos no chat: as mesmas contas da tela Relatórios, em texto curto (os primeiros itens e os totais).
// Só consulta. Impressão e todas as colunas continuam na tela do site.

const MAX_LINHAS = 10;
const dia = (d: string) => d.split("-").reverse().join("/");
const dinheiro = (v: number) => real(v);

const PADRAO = {
  contas_a_pagar: { chave: "contas-a-pagar", titulo: "Contas a pagar" },
  contas_a_receber: { chave: "contas-a-receber", titulo: "Contas a receber" },
  clientes: { chave: "clientes", titulo: "Clientes" },
  fornecedores: { chave: "fornecedores", titulo: "Fornecedores" },
  projetos: { chave: "projetos", titulo: "Projetos" },
  produtos: { chave: "produtos", titulo: "Produtos" },
  funcionarios: { chave: "funcionarios", titulo: "Funcionários" },
} as const;

const NOMES = [...Object.keys(PADRAO), "compras", "devolucoes"] as unknown as [string, ...string[]];

/** Primeiro e último dia do mês de `hoje`. */
function mesDe(hoje: string): { primeiro: string; ultimo: string } {
  const [a, m] = hoje.split("-").map(Number) as [number, number];
  const fim = new Date(Date.UTC(a, m, 0)).getUTCDate();
  return { primeiro: `${hoje.slice(0, 7)}-01`, ultimo: `${hoje.slice(0, 7)}-${String(fim).padStart(2, "0")}` };
}

function texto(titulo: string, periodo: string | null, r: RelatorioGerado): string {
  const lista = r.linhas.slice(0, MAX_LINHAS).map((l) => `• ${l.celulas.filter((c) => c && c !== "—").slice(0, 5).join(" · ")}`);
  return [
    `*${titulo}*${periodo ? ` · ${periodo}` : ""}`,
    r.resumo,
    ...(lista.length ? ["", ...lista] : ["", "Nada no período."]),
    ...(r.linhas.length > MAX_LINHAS ? [`… e mais ${r.linhas.length - MAX_LINHAS}. A lista completa, com todas as colunas e impressão, está na tela Relatórios do app.`] : []),
  ].join("\n");
}

const relatorio = ferramenta({
  nome: "relatorio",
  descricao:
    "Relatório resumido de um módulo, com totais e os primeiros itens: contas_a_pagar, contas_a_receber (vencimentos do período), clientes (quanto aprovaram), fornecedores (quanto foi comprado de cada um), projetos (previsto, gasto, recebido), produtos (custo, preço, margem, saldo), funcionarios, compras (compras efetivadas do período) e devolucoes (devoluções ao fornecedor). Sem período, o mês atual. Só consulta. Resultado/DRE: resultado_dre; fluxo: fluxo_de_caixa; estoque: consultar_estoque.",
  entrada: z.object({ nome: z.enum(NOMES), de: data.optional(), ate: data.optional() }).strict().refine((a) => !a.de || !a.ate || a.de <= a.ate, "período inválido"),
  modulos: ["contas_pagar", "contas_receber", "clientes", "fornecedores", "projetos", "estoque", "funcionarios", "captura"],
  async executar(ctx, a) {
    const empresaId = ctx.contas.empresaId;
    const mes = mesDe(ctx.hoje);
    const de = a.de ?? mes.primeiro;
    const ate = a.ate ?? mes.ultimo;
    const periodo = `${dia(de)} a ${dia(ate)}`;

    if (a.nome === "compras") {
      if (!temAlgumModulo(ctx.contas, ["captura"])) throw new PedidoIncompleto("Essa pessoa não tem acesso às compras. Diga isso.");
      const lista = await listarCompras({ empresaId, nome: ctx.contas.nome }, { de, ate, status: "efetivada" });
      const r: RelatorioGerado = {
        colunas: [],
        linhas: lista.compras.map((c) => ({ id: c.id, celulas: [`Nº ${String(c.numero).padStart(6, "0")}`, dia(c.dataCompra), c.fornecedorNome, dinheiro(c.valorTotal)] })),
        resumo: `${lista.totais.quantidade} compras · ${dinheiro(lista.totais.valorCompras)} · em aberto ${dinheiro(lista.totais.valorAberto)} · pago ${dinheiro(lista.totais.valorPago)}`,
      };
      return { dados: { enviar_ao_usuario_exatamente: texto("Compras de mercadoria", periodo, r) } };
    }
    if (a.nome === "devolucoes") {
      if (!temAlgumModulo(ctx.contas, ["captura"])) throw new PedidoIncompleto("Essa pessoa não tem acesso às compras. Diga isso.");
      const todas = (await listarDevolucoes({ empresaId, nome: ctx.contas.nome })).filter((d) => d.status === "efetivada" && d.criadoEm.slice(0, 10) >= de && d.criadoEm.slice(0, 10) <= ate);
      const total = todas.reduce((s, d) => s + d.total, 0);
      const r: RelatorioGerado = {
        colunas: [],
        linhas: todas.map((d) => ({ id: d.id, celulas: [`Devolução ${d.numero}`, dia(d.criadoEm.slice(0, 10)), d.fornecedorNome, dinheiro(d.total), d.motivo] })),
        resumo: `${todas.length} devoluções · ${dinheiro(total)}`,
      };
      return { dados: { enviar_ao_usuario_exatamente: texto("Devoluções de compra", periodo, r) } };
    }

    const def = PADRAO[a.nome as keyof typeof PADRAO];
    const catalogo = relatorioPorChave(def.chave);
    if (!catalogo || !temAlgumModulo(ctx.contas, [catalogo.modulo])) throw new PedidoIncompleto(`Essa pessoa não tem acesso ao relatório de ${def.titulo.toLowerCase()}. Diga isso.`);
    const r = await gerarRelatorio(empresaId, def.chave, de, ate, ctx.hoje);
    const comPeriodo = catalogo.periodo !== undefined;
    return { dados: { enviar_ao_usuario_exatamente: texto(def.titulo, comPeriodo ? periodo : null, r) } };
  },
});

const fluxo = ferramenta({
  nome: "fluxo_de_caixa",
  descricao: "Fluxo de caixa: quanto entrou, saiu e o saldo projetado por dia ou por mês, mais o que está vencido. Sem período, os próximos 30 dias por dia (use por=mes para um ano). Só consulta.",
  entrada: z.object({ de: data.optional(), ate: data.optional(), por: z.enum(["dia", "mes"]).default("dia") }).strict(),
  modulos: ["financeiro"],
  async executar(ctx, a) {
    const fim30 = new Date(Date.parse(`${ctx.hoje}T12:00:00Z`) + 30 * 86_400_000).toISOString().slice(0, 10);
    const de = a.de ?? ctx.hoje;
    const ate = a.ate ?? fim30;
    if (de > ate) throw new PedidoIncompleto("O período está invertido. Pergunte o período certo.");
    const f = await fluxoDeCaixa(ctx.contas.empresaId, de, ate, a.por, ctx.hoje);
    const com = f.periodos.filter((p) => p.entrou || p.saiu || p.aReceber || p.aPagar);
    const v = (c: number) => dinheiro(deCentavos(c));
    const linhas = com.slice(0, 12).map((p) => `• ${p.chave.split("-").reverse().join("/")}: entrou ${v(p.entrou)}, saiu ${v(p.saiu)}${p.aReceber || p.aPagar ? `, a receber ${v(p.aReceber)}, a pagar ${v(p.aPagar)}` : ""}${f.temConta && p.saldo !== null ? ` → saldo ${v(p.saldo)}` : ""}`);
    const t = f.periodos.reduce((s, p) => ({ entrou: s.entrou + p.entrou, saiu: s.saiu + p.saiu, aReceber: s.aReceber + p.aReceber, aPagar: s.aPagar + p.aPagar }), { entrou: 0, saiu: 0, aReceber: 0, aPagar: 0 });
    const texto = [
      `*Fluxo de caixa* · ${dia(de)} a ${dia(ate)}`,
      `Entrou ${v(t.entrou)} · saiu ${v(t.saiu)} · a receber ${v(t.aReceber)} · a pagar ${v(t.aPagar)}`,
      ...(f.temConta ? [`Saldo hoje nas contas: ${v(f.saldoHoje)}`] : ["Sem conta bancária cadastrada: não há saldo para projetar."]),
      ...(f.vencidos.aReceber || f.vencidos.aPagar ? [`Vencidos: a receber ${v(f.vencidos.aReceber)} · a pagar ${v(f.vencidos.aPagar)}`] : []),
      "",
      ...(linhas.length ? linhas : ["Sem movimento no período."]),
      ...(com.length > 12 ? [`… e mais ${com.length - 12} períodos. O gráfico completo está em Financeiro > Fluxo de caixa no app.`] : []),
    ].join("\n");
    return { dados: { enviar_ao_usuario_exatamente: texto } };
  },
});

export const FERRAMENTAS_DE_RELATORIO: Ferramenta[] = [relatorio, fluxo] as unknown as Ferramenta[];
