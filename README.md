# Elo Negócios

> Seu negócio conectado a novas possibilidades.

Plataforma para gerenciar a empresa, encontrar profissionais confiáveis e descobrir
novas oportunidades, em um só lugar. Tem duas áreas no ar e uma planejada:

- **Elo Gestão**: controle financeiro e operacional (contas a pagar/receber, projetos,
  estoque, funcionários e fornecedores), com pré-preenchimento automático via IA a partir
  de fotos de comprovantes e notas fiscais.
- **Elo Profissionais**: busca, perfis públicos, avaliações, indicações e verificação de
  empresas e autônomos (construção civil, serviços e tecnologia).
- **Elo Marketplace**: compra e venda de produtos e serviços. **Ainda não existe**; aparece
  só como visão futura (`disponivel: false`) e não tem rota.

Nome, slogan, descrição, áreas e cores da marca ficam em [src/lib/marca.ts](src/lib/marca.ts).
O logo é [Logo.tsx](src/components/layout/Logo.tsx); favicon, ícone do app, manifest e imagem
de compartilhamento são gerados por código em `src/app/` (`icon.tsx`, `apple-icon.tsx`,
`manifest.ts`, `opengraph-image.tsx`).

## Stack

- **Next.js 16** (App Router) + **React 19** + **TypeScript estrito** (sem `any`)
- **Postgres (Neon, via integração nativa da Vercel) + Prisma 6** — banco real, compartilhado entre todos os dispositivos/usuários (ver seção própria abaixo)
- **Tailwind CSS v4** — identidade visual Elo (navy + verde-azulado, com dourado no símbolo) com tema claro alternável em [src/app/globals.css](src/app/globals.css), componentes base em [src/components/ui](src/components/ui)
- **anime.js** para as animações de modal e dropdown
- **Recharts** para os gráficos do dashboard (fluxo financeiro, gastos por categoria) e de evolução de preço
- Roteamento: **file-based routing do Next.js** (App Router) — substitui o React Router; cada pasta em `src/app` é uma tela
- Layout responsivo: sidebar colapsada em ícones em telas ≥768px ([Sidebar.tsx](src/components/layout/Sidebar.tsx)), bottom nav abaixo disso ([BottomNav.tsx](src/components/layout/BottomNav.tsx)) — ver [ShellWrapper.tsx](src/components/layout/ShellWrapper.tsx)
- IA de leitura de imagem: **Anthropic Claude (API de visão + tool use)**, chamada apenas server-side
- Gerenciador de pacotes: **yarn**
- Hospedagem alvo: **Vercel**

Por que Next.js em vez de uma SPA com Vite: as rotas de API e Server Actions
(`src/app/api/**`, `src/services/data/server/**`) rodam no mesmo projeto e
mesmo deploy da Vercel — isso resolve de graça tanto "manter a chave de IA
fora do cliente" quanto "falar com o Postgres sem expor credenciais",
sem precisar de um backend separado.

## Arquitetura de pastas

```
src/
  types/            Contratos de dados (Obra, ContaFinanceira, ItemProduto,
                     DadosExtraidosComprovante, ...) — definidos ANTES da UI.
  services/
    ai/              Camada de IA. reciboReader.ts é chamado pela UI;
                      provedor.server.ts e providers/* só rodam no servidor.
    data/            Camada de dados (repositórios). repositorios.ts define as
                      interfaces; server/*Actions.ts são Server Actions "use
                      server" que falam com o Postgres via Prisma
                      (src/lib/prisma.ts); index.ts monta os repositórios a
                      partir dessas actions. UI e hooks só conhecem as
                      interfaces — trocar de banco não toca em componente algum.
  hooks/             useObras, useContas, useConta, useItensProduto, useFuncionarios,
                     useFuncionario, useCamera, useIsDesktop
  components/
    ui/              Design system: Button, Card, Input, Select, Textarea,
                      Badge, StatusContaBadge, StatusObraBadge,
                      StatusFuncionarioBadge, ImageLightbox
    camera/           CameraCapture (câmera no mobile / upload no desktop),
                      PassosCaptura (indicador 1-2-3), ConfirmacaoExtracao
    contas/           Listagem, tabela (desktop), filtros, formulário e detalhe
    obras/            Listagem e detalhe de obras (resumo financeiro)
    funcionarios/     Listagem, formulário e detalhe de funcionários
    produtos/         Gráfico de evolução de preço (recharts)
    dashboard/        KpiCard, FluxoFinanceiroChart, GastosCategoriaChart,
                      ProgressoObrasList, ContasProximasList, AtividadeRecenteList
    layout/           Sidebar (desktop), BottomNav (mobile), Topbar, Logo,
                      ShellWrapper (decide o chrome por rota), PageHeader
  lib/               Helpers puros (formatação, categorias, cn, resumo
                     financeiro, métricas do dashboard)
  app/               Telas (App Router) — ver tabela abaixo
```

## Telas

| Rota                         | Tela                                                    |
|-------------------------------|----------------------------------------------------------|
| `/`                            | Landing page (marketing, sem chrome do app) → CTA "Iniciar" leva ao dashboard |
| `/dashboard`                   | KPIs, fluxo financeiro, gastos por categoria, obras em andamento, contas próximas, atividade recente |
| `/capturar`                    | Wizard de 3 passos (Capturar → Revisar → Confirmar). No desktop pula a câmera e mostra só upload de arquivo |
| `/contas-a-pagar`              | Tabela (desktop) / lista de cards (mobile) + filtros + cadastro manual |
| `/contas-a-pagar/[id]`         | Detalhe + comprovante em tamanho real + dar baixa        |
| `/contas-a-receber`            | Idem, para recebimentos                                  |
| `/contas-a-receber/[id]`       | Idem                                                      |
| `/obras`                       | Lista de obras                                            |
| `/obras/novo`                  | Cadastro de obra                                          |
| `/obras/[id]`                  | Detalhe: resumo financeiro + contas a pagar/receber vinculadas |
| `/custos-produtos`             | Busca por material → histórico de preço, gráfico, tabela por obra/fornecedor |
| `/estoque/deposito`            | Depósito: saldos, última compra, valor em estoque, onde mais o material está, transferir/devolver e histórico |
| `/funcionarios`                | Lista + filtros (obra/status/busca) + cadastro            |
| `/funcionarios/novo`           | Cadastro de funcionário                                    |
| `/funcionarios/[id]`           | Detalhe + ativar/inativar                                  |
| `/configuracoes`               | Placeholder de preferências e integrações                  |

**Decisões de arquitetura:**
- A landing (`/`) fica fora do "shell" do app (sem sidebar/bottom nav) — ver
  a lista `ROTAS_SEM_CHROME` em [ShellWrapper.tsx](src/components/layout/ShellWrapper.tsx).
- A captura/revisão via IA é um wizard de estado local dentro da rota
  `/capturar` (em vez de rotas separadas por passo), para não precisar
  serializar um `Blob` de imagem entre rotas.
- No desktop (`≥768px`, [useIsDesktop.ts](src/hooks/useIsDesktop.ts)), a
  tela de captura pula `getUserMedia` e mostra só um botão de upload —
  fotografar a própria tela não faz sentido nesse contexto.

## Modelo de dados

Definido em [src/types](src/types) antes de qualquer tela, conforme pedido.
Principais tipos: `Obra`, `ContaFinanceira` (pagar/receber), `ItemProduto`
(itens de nota fiscal, alimentam a consulta de custo) e o contrato de IA
`DadosExtraidosComprovante` / `ProvedorExtracaoIA`.

Todo campo que a IA não conseguiu ler com segurança fica `undefined` em vez
de um valor chutado — a UI de confirmação destaca esses campos
(`camposComBaixaConfianca`) em amarelo para revisão manual.

## Leitura por IA (comprovante ou nota fiscal)

- A foto é enviada para `POST /api/ai/extract-recibo` ([route.ts](src/app/api/ai/extract-recibo/route.ts)), que roda no servidor.
- A própria IA classifica o documento (`comprovante` vs `nota_fiscal`) e
  extrai os campos correspondentes — o usuário pode corrigir essa
  classificação no toggle da tela de revisão.
- Provedor usado: **Anthropic Claude**, com `tool_choice` forçando saída
  JSON estruturada (evita parsing frágil de texto livre). Implementação em
  [src/services/ai/providers/anthropicProvider.ts](src/services/ai/providers/anthropicProvider.ts).
- Sem `ANTHROPIC_API_KEY` configurada, o app cai automaticamente para um
  `MockExtracaoProvider` (retorna confiança 0, força preenchimento manual) —
  assim dá para rodar e testar a UI sem custo de API.

### Configuração da API de IA

Copie `.env.example` para `.env.local` e preencha:

```
ANTHROPIC_API_KEY=sk-ant-...
ANTHROPIC_MODEL=claude-sonnet-5   # opcional, esse é o padrão
```

Em produção (Vercel): Project Settings → Environment Variables. **Nunca**
commitar a chave real nem chamar a API de IA a partir do cliente — por isso
`anthropicProvider.ts` só é importado por `provedor.server.ts`, que só é
importado pela API route.

## Banco de dados

Postgres real (Neon, provisionado via `vercel integration add neon` e
conectado ao projeto), não mais `localStorage` — os dados são compartilhados
entre todos os dispositivos e usuários, o que era o motivo de contas
lançadas pelo celular não aparecerem no computador antes desta migração.

- Schema em [prisma/schema.prisma](prisma/schema.prisma). Datas
  (`dataVencimento`, `criadoEm`, etc.) ficam como `String` ISO, não `DateTime`
  nativo — decisão deliberada, ver comentário no topo do schema.
- `historico` de cada conta (quem criou/editou/baixou/cancelou) é um array
  JSON na própria linha, não uma tabela separada.
- Categorias e formas de pagamento criadas pelos usuários (além das opções
  padrão fixas em `src/lib/categorias.ts`) ficam em
  `CategoriaPersonalizada`/`FormaPagamentoPersonalizada`.
- `src/lib/prisma.ts` mantém um único `PrismaClient` (evita esgotar conexões
  a cada hot-reload em dev).

### Rodando migrações / seed

```bash
npx prisma db push     # aplica o schema no Postgres (sem histórico de migrations)
node prisma/seed.mjs   # dados de exemplo — só roda se o banco estiver vazio
```

O Prisma CLI lê `.env` (não `.env.local`, que é uma convenção só do Next.js)
— por isso existe um `.env` além do `.env.local`, ambos gitignorados. Rode
`vercel env pull .env.local` para trazer as variáveis de conexão do projeto
Vercel (`DATABASE_URL`, `DATABASE_URL_UNPOOLED`, etc.) e copie as duas linhas
`DATABASE_URL*` para um `.env` local.

**Nota sobre a versão do Prisma:** o Prisma 7 reestruturou o CLI inteiro em
torno da própria plataforma hospedada deles (`prisma deploy`, `prisma auth
login`, etc.) e não tem mais `prisma generate`/`db push` como comandos de
topo. Este projeto fica no **Prisma 6**, que é o ORM tradicional e funciona
com qualquer Postgres — não instale a v7 por engano.

## Calendário e lembretes

Módulo do Elo Gestão em `/calendario` (visões mês, semana e dia). Cada compromisso é do calendário de quem o criou;
o criador pode compartilhá-lo com usuários ativos da mesma empresa, que o veem no próprio calendário e recebem os
lembretes. A empresa em si não abre o calendário pessoal de ninguém, nem o dono. Só o criador edita, exclui e compartilha.

**Lembretes.** Cada compromisso agendado gera dois: na véspera e no dia, por e-mail (Resend) e notificação no sino.
Com horário, a véspera sai 24 h antes do início e o do dia às 8h locais (nunca a menos de 60 min do início). Dia inteiro:
às 9h locais, na véspera e no dia. Lembrete cujo horário já passou na hora de criar ou editar **não** é enviado depois
do fato. Cancelar, concluir ou excluir cancela o que ainda não saiu; mudar data ou horário recalcula e permite avisar de
novo. Falha de e-mail tem até 5 tentativas (5 min, 15 min, 1 h, 3 h) e depois fica registrada como falha.

**Como funciona o disparo.** Nada depende do site aberto. Um agendador chama `POST /api/cron/lembretes`; a rota é
idempotente e reserva cada item com um UPDATE condicional, então chamadas simultâneas não duplicam. A unicidade
(lembrete, versão, usuário, canal) em `EntregaLembrete` é a segunda barreira, e o e-mail leva chave de idempotência.

**Configuração (uma vez):**

1. Gere um segredo (`node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`) e defina-o como
   `CRON_SECRET` na Vercel (Production). Sem ele a rota responde 503.
2. No GitHub, em Settings > Secrets and variables > Actions, crie `CRON_SECRET` (mesmo valor) e `APP_URL` (endereço do
   site, sem barra final). O workflow `.github/workflows/lembretes.yml` chama a rota a cada 5 minutos.
3. E-mail real: `RESEND_API_KEY` e `EMAIL_REMETENTE` (já usados pela confirmação de e-mail). Sem eles, em produção o
   envio falha e vira nova tentativa; em desenvolvimento a mensagem sai no console.

Opcional: `CALENDARIO_HORA_DIA_INTEIRO` e `CALENDARIO_HORA_LEMBRETE_DO_DIA` (hora local, 0 a 23). O fuso é da empresa
(Configurações, só o dono; padrão Brasília). Preferências de e-mail e de sino são de cada usuário.

**Testes.** `yarn test` roda os testes unitários (regras puras, sem banco). `yarn testar:calendario` roda a integração
contra o banco do `.env.local`: cria duas empresas descartáveis, exercita compartilhamento, isolamento, lembretes,
repetição e concorrência (e-mail simulado) e apaga o que criou.

## Acesso por módulo (funcionários da empresa)

O dono cria os usuários da empresa em Configurações e escolhe os **módulos** de cada um (Dashboard, Calendário, Captura,
Contas a pagar, Contas a receber, Projetos, Estoque, Funcionários, Fornecedores, Elo Profissionais). O dono sempre tem
todos; um membro usa só o que foi marcado, e o dono pode mudar isso depois (precisa da própria senha). A lista de módulos
e o que cada ação exige estão numa definição só, [modulos.ts](src/lib/auth/modulos.ts), usada em três camadas: o menu
esconde o que a pessoa não usa, a página mostra "sem acesso" e, o que realmente protege, **cada Server Action confere
no servidor** (os módulos são lidos do banco a cada requisição, então revogar vale na hora). "Ler" é mais largo que
"escrever": quem lança uma conta enxerga a lista de projetos para escolher, mas só altera projetos quem tem o módulo
Projetos. Os módulos que a pessoa pode receber também respeitam o plano da empresa.

## Depósito, rateio da nota e transferências

Cada empresa tem um **Depósito**: um local de estoque especial (uma linha em `Obra` com `ehDeposito`, no máximo uma por
empresa, garantido por índice único parcial). Ele não é projeto: não aparece nas listas de projetos, não tem orçamento
e não entra nos indicadores de projeto.

**Captura de nota fiscal.** Na revisão, o campo "Destino de todos os itens" manda a nota inteira para um projeto ou para o
Depósito; em cada item é possível trocar o destino. A gravação é uma só, no servidor e numa transação
([capturaCore.server.ts](src/services/data/server/capturaCore.server.ts)): conta (ou parcelas), itens, produto do
catálogo e entrada no estoque do destino do item. Com mais de um destino, o valor da conta é **rateado proporcional ao
valor dos itens** (frete e impostos entram na mesma proporção), em centavos inteiros pelo método do maior resto, para a
soma fechar exatamente no valor da nota ([rateio.ts](src/lib/estoque/rateio.ts)). A conta continua **uma só** (um
boleto, uma baixa): o rateio fica em `RateioConta`, e a conta fica com o projeto de maior parte. Em notas parceladas,
cada parcela é rateada na mesma proporção e os itens ficam na primeira conta. A soma das parcelas precisa bater com o
valor da nota.

**Custo do projeto.** Compra para o Depósito **não** é gasto de projeto. O projeto soma: contas que têm parte dele
(só a parte dele, via rateio) + material transferido do Depósito ao valor da última compra. Isso aparece no detalhe
do projeto (seção "Materiais vindos do depósito") e no progresso de orçamento do dashboard.

**Transferir / devolver** ([depositoCore.server.ts](src/services/data/server/depositoCore.server.ts)). Duas
movimentações de estoque ligadas por `transferenciaId` (saída de um local, entrada no outro) na mesma transação; o
saldo nunca fica negativo e transferências simultâneas não passam do saldo. O valor unitário é o da última compra
(itens de contas não canceladas); sem compra, o custo médio; sem nenhum, R$ 0,00 (a tela avisa antes). Transferir não
é compra: não muda o custo médio, não cria conta e não mexe no caixa. **Devolver** ao Depósito abate o custo do projeto
pelo mesmo critério. Limite conhecido: a devolução usa a última compra *do momento*, então, se o preço mudou entre a ida
e a volta, sobra uma pequena diferença no custo do projeto.

**Testes.** `yarn testar:deposito` (integração, banco do `.env.local`): captura com rateio, parcelas, Depósito,
transferência, devolução, última compra com conta cancelada, isolamento entre empresas e concorrência; cria empresas
descartáveis e apaga o que criou.

## Tema claro (padrão) e link de convite

**Tema.** O tema claro é o padrão do site e do app: as variáveis claras ficam em `:root` ([globals.css](src/app/globals.css)) e o
escuro só vale com `data-theme="dark"`, escolhido em Configurações e guardado no navegador (`elo:tema`). Um script
no `<head>` ([layout.tsx](src/app/layout.tsx)) aplica o escuro antes da primeira pintura, sem flash. As cores de texto do tema
claro foram calculadas para contraste AA (4,5:1), inclusive sobre os fundos tingidos de sucesso, aviso, erro e informação.

**Link de convite.** Cada empresa tem um link (`/criar-conta?convite=CÓDIGO`) que o dono copia ou envia pelo WhatsApp em
Configurações. Quem cria a conta por ele abre a **própria empresa**, separada da que convidou; o convite é só rastreio: grava
`Empresa.convidadaPorId` e o dono vê **quantas** empresas se cadastraram, nunca quem. O código (8 caracteres sem 0/O/1/I/L) nasce
na primeira vez que o dono abre o link ([conviteCore.server.ts](src/services/data/server/conviteCore.server.ts)); código inválido,
desconhecido ou de empresa bloqueada é ignorado e o cadastro segue normalmente. Se a empresa que convidou for apagada, a convidada
permanece (`ON DELETE SET NULL`). `yarn testar:convite` (integração, banco do `.env.local`) cobre código único, chamadas simultâneas,
código inválido/bloqueado, contagem isolada por empresa e a exclusão; cria empresas descartáveis e apaga o que criou.

## Ciclo de vida do cliente: teste, extensão, e-mails e eventos (fase 1)

**Teste.** A duração padrão é **14 dias** (`ConfiguracaoPlataforma`, chave `ciclo_de_vida`, editável em **Admin > Teste e e-mails**; valor
ausente ou inválido volta ao padrão de [config.ts](src/lib/cicloDeVida/config.ts)). Vale só para novos testes: quem já está em teste
mantém a data. O teste começa no cadastro (a pessoa escolhe "Teste de N dias" ou "Só o Elo Profissionais") ou pelo botão da rede
(`iniciarTesteGratis`); nada começa em silêncio. Ao vencer, a conta fica **somente para consulta** (escrita e IA bloqueadas no
servidor, regra que já existia): **nada é apagado** e o plano não muda sozinho.

**Extensão.** Só a administração concede (senha de novo + motivo, registrada em `LogAdmin` e em `ExtensaoTeste`). Limites
configuráveis (padrão: 1 extensão por empresa, até 14 dias, 14 no total) conferidos **no servidor, dentro da transação**
([extensaoCore.server.ts](src/services/data/server/extensaoCore.server.ts)); duas extensões simultâneas não passam juntas. Teste já vencido
conta a partir de hoje. A empresa recebe aviso no app e e-mail com a nova data; o histórico (fim original, extensões, quem concedeu e
por quê) aparece na administração.

**E-mails.** [cicloDeVidaCore.server.ts](src/services/data/server/cicloDeVidaCore.server.ts) mantém uma fila (`EmailAgendado`) com chave única
(sem duplicar), reserva por UPDATE condicional (seguro em paralelo), tentativas com espera crescente (até `MAX_TENTATIVAS`), teto diário
(`EMAIL_LIMITE_CICLO_DIA`, padrão 50) e no máximo **uma mensagem promocional a cada 2 dias** por pessoa. Antes de enviar, cada e-mail é
conferido de novo e **cancelado** se deixou de fazer sentido (pessoa já fez a ação, descadastrou, o fim do teste mudou, empresa bloqueada).
Duas categorias, separadas: **transacional** (boas-vindas, fim do teste, extensão: sobre a conta, ignora a preferência) e **promocional**
(dicas de uso: respeita o descadastro, leva o link e os cabeçalhos `List-Unsubscribe` de um clique). Campanhas: boas-vindas (depois de
confirmar o e-mail), dica da primeira ação (D+1), dica do problema do dia a dia (D+3), recursos não usados (D+7) e aviso do fim do teste
(D-3, D-1, D0). Dias e liga/desliga de cada uma ficam na configuração. **Tudo vem desligado**: ligar "Enviar e-mails de ciclo de vida"
grava o instante, e dicas e boas-vindas só valem para quem se cadastrar depois dele (ninguém antigo recebe rajada). Os avisos de fim do
teste também aparecem no app (sino) e não dependem da chave de e-mails. O descadastro é em `/descadastrar/<token>` (página com botão; o GET
não muda nada) e em `POST /api/descadastrar/<token>` (um clique do provedor), e a preferência fica em Configurações.

**Perfil não publicado.** Quem confirmou o e-mail e nunca publicou o perfil (`primeiraPublicacaoEm` vazio) recebe um aviso no app (sino) e um e-mail
de dica depois de 1 dia, e um único lembrete 5 dias depois do primeiro: no máximo 2 e-mails por pessoa. Diferente das outras dicas, **vale também para
quem já estava cadastrado** antes de ligar os e-mails (continua exigindo a chave geral ligada). É promocional (respeita o descadastro; quem parou de
receber dicas ainda vê o aviso no app). As dicas têm teto próprio por dia (60% do teto geral) e os e-mails da conta saem primeiro na fila, então uma fila
grande de dicas não atrasa a boas-vindas nem o aviso do fim do teste. Dias e liga/desliga ficam na configuração do ciclo de vida (admin).

**Eventos.** `EventoProduto` (sem relações, sem conteúdo sensível, `chave` única = idempotente): `cadastro_concluido`, `primeiro_acesso`,
`teste_iniciado`, `teste_estendido`, `teste_encerrado`, `aviso_fim_teste_app`, `email_enviado`, `email_falhou`, `email_descadastro`. Nenhum evento
é inventado: assinatura confirmada e checkout só existirão quando houver cobrança real. "E-mail entregue/aberto" depende do webhook do
provedor, que ainda não está ligado.

**Agendador.** [.github/workflows/ciclo-de-vida.yml](.github/workflows/ciclo-de-vida.yml) chama `POST /api/cron/ciclo-de-vida` a cada 15 minutos com
`CRON_SECRET` (mesmos segredos `APP_URL` e `CRON_SECRET` de lembretes.yml; sem `CRON_SECRET` a rota fica fechada com 503). É idempotente.

**Para ativar em produção** (nada disso eu configuro por você): `RESEND_API_KEY` e `EMAIL_REMETENTE` (domínio verificado na Resend),
`NEXT_PUBLIC_SITE_URL` (https, com o endereço principal), `CRON_SECRET` na Vercel e `APP_URL` + `CRON_SECRET` nos segredos do GitHub,
`NEXT_PUBLIC_EMAIL_CONTATO` (e-mail de contato mostrado na faixa de teste encerrado e nos e-mails), e então ligar a chave em Admin > Teste e e-mails.
Atenção ao teto de envio do plano da Resend (a conta é compartilhada com o que mais enviar por ela).

**Testes.** `yarn test` (regras puras: datas, extensão, configuração, quando cada campanha se aplica, modelos de e-mail) e
`yarn testar:ciclo` (integração, banco do `.env.local`, nenhum e-mail real: fila, duplicidade, concorrência, falhas e tentativas, descadastro,
fim do teste, extensão, encerramento; cria empresas descartáveis, não toca na configuração real e apaga o que criou).

## Onboarding: tour, "Como funciona?" e checklist de ativação (fase 2)

**Tour inicial.** [TourInicial.tsx](src/components/onboarding/TourInicial.tsx) abre sozinho **só para quem se cadastrou nos últimos 14 dias** e
ainda não viu o tour; quem já usa o sistema não leva susto. Os passos vêm filtrados **no servidor** pelo plano e pelos módulos da pessoa
([tour.ts](src/lib/onboarding/tour.ts)): quem só usa a rede não vê passo de gestão (e recebe o convite para conhecer o Elo Gestão), e o
funcionário só vê o que o dono liberou. Dá para avançar, voltar, **pular** ("pulado") e **retomar**: fechar (X, ESC) guarda o passo em
que parou ("em andamento") e o tour nunca reabre sozinho depois de começado. Em **Ajuda e tutoriais** (`/ajuda`, também em Configurações) há
"Continuar de onde parei", "Recomeçar" e "Rever".

**Como funciona?** Botão ao lado do título das telas de cada módulo ([AjudaDaPagina.tsx](src/components/onboarding/AjudaDaPagina.tsx), dentro do
`PageHeader`). Cada tutorial tem as seis partes pedidas: o que é, qual problema resolve, o que você ganha, como usar (passo a passo),
exemplo prático e o botão da próxima ação ([ajuda.ts](src/lib/onboarding/ajuda.ts)). O texto só descreve o que a tela faz e fala de benefício
possível, nunca de resultado garantido (há teste que confere que cada botão leva à tela do módulo certo). **Ao mudar uma tela, confira o
tutorial dela.** Abrir um tutorial grava "tutorial visto" (uma vez por pessoa) e vira o evento `tutorial_visualizado`.

**Checklist de ativação.** [checklist.ts](src/lib/onboarding/checklist.ts): cada item é "feito" por um **fato real nos dados** (projeto criado,
conta lançada, produto cadastrado, compromisso criado, perfil publicado, dados da empresa preenchidos). **Não existe botão de "marcar como
feito"**, e a conclusão não é guardada como marcação: é calculada a cada leitura. A lista é personalizada pelo plano e pelos módulos (o
funcionário vê só os dele, e itens de dono só o dono vê). A primeira vez que um item aparece feito vira o evento `item_checklist_concluido`
(um por empresa e item). O progresso por pessoa (estado do tour, checklist oculto, tutoriais vistos) fica em `ProgressoOnboarding`. Aparece no
Dashboard e no Perfil da rede, e sempre em Ajuda; "Ocultar do painel" é por pessoa e reversível.

**Instalar no celular.** Em **Ajuda e tutoriais** ([InstalarNoCelular.tsx](src/components/onboarding/InstalarNoCelular.tsx)) há o passo a passo para colocar o
ícone na tela de início do iPhone (Safari) e do Android (Chrome); abre já no aparelho da pessoa, e quem está no computador vê os dois com o aviso para abrir no celular.
Depois da primeira ação concluída, o painel mostra **uma** sugestão ([SugestaoInstalar.tsx](src/components/onboarding/SugestaoInstalar.tsx)), só no celular e só se o site ainda
não está instalado; "Agora não" some para sempre naquele aparelho (fica no navegador, porque a decisão é por aparelho). Textos e detecção de plataforma em
[instalacao.ts](src/lib/onboarding/instalacao.ts), com testes; os nomes dos botões do iOS e do Chrome mudam com as versões, então reconfira os passos de vez em quando.
O manifesto declara PNG de 192 e 512 px e uma versão **maskable** ([rota /icones/[tamanho]](src/app/icones/[tamanho]/route.tsx), pública no proxy): sem 192 e 512 o Chrome
no Android não oferece "Instalar app". Não há botão próprio de "Instalar" (o evento `beforeinstallprompt` não existe no Safari do iPhone, e o Next recomenda não depender dele).

**Eventos novos:** `onboarding_iniciado`, `onboarding_concluido`, `tutorial_visualizado`, `item_checklist_concluido` (todos idempotentes por chave).

**Testes.** `yarn test` (conteúdo e regras: cada módulo tem tutorial completo, links no módulo certo, filtro por plano e módulos, checklist
só por fato real) e `yarn testar:onboarding` (integração, banco do `.env.local`: estado inicial sem gravar, tour e eventos sem repetir,
entradas inválidas recusadas, checklist avançando só com dados reais, isolamento entre pessoas e empresas; cria empresas descartáveis e apaga
o que criou).

## Publicar o perfil no Elo Profissionais é o primeiro passo

Depois do cadastro, o **responsável pela conta** (dono) só usa o resto do sistema depois de publicar o perfil no Elo Profissionais **ao menos uma vez** ([perfilObrigatorio.ts](src/lib/perfilObrigatorio.ts)). O cadastro já leva ao perfil.

- **Três camadas:** o layout de `(app)` redireciona quem abre outra tela direto; [GuardaPerfilObrigatorio.tsx](src/components/layout/GuardaPerfilObrigatorio.tsx) cobre a navegação dentro do app (o layout não roda a cada troca de tela) e mostra a faixa; e `exigirGestaoAction` recusa as ações da gestão com `PERFIL_PENDENTE`.
- **Telas liberadas:** Elo Profissionais (`/minha-rede`), Configurações e Ajuda.
- **Só até a primeira publicação** (`Empresa.primeiraPublicacaoEm`): depois a pessoa pode despublicar, como os Termos prometem, sem ficar presa. Empresas que já estavam publicadas são marcadas na migração.
- **Quem não é obrigado:** funcionários, administrador da plataforma, perfil suspenso pela administração (não dá para republicar) e plano sem o Elo Profissionais.
- **Para publicar** é preciso confirmar o e-mail e ter nome, estado, cidade e ao menos uma profissão. Termos e Privacidade foram para a versão 1.1.

## Comunidade (feed) do Elo Profissionais

Feed público em `/feed` (qualquer visitante lê; postar, comentar e curtir exige sessão, e-mail confirmado, módulo da rede e **perfil publicado**: [exigirParticipante](src/services/data/server/feedCore.server.ts)).

- **Dados:** `Postagem`, `PostagemFoto`, `PostagemCurtida`, `ComentarioPostagem`, `DenunciaPostagem`. As fotos ficam na tabela `Arquivo` (finalidade `postagem`), sem EXIF, e **não contam** no teto de 60 arquivos do perfil.
- **Publicar:** `POST /api/postagens` (multipart: texto + até 4 fotos, tudo numa transação). Limites por empresa/dia em [feed.ts](src/lib/feed.ts): 10 postagens, 60 comentários, 300 curtidas, 10 denúncias.
- **Visibilidade:** a foto só é servida por `/api/arquivos/<id>` enquanto a postagem está `publicada` e o perfil `publicado`. Apagar uma postagem apaga as fotos.
- **Moderação:** denúncia por postagem/comentário vai para `/admin/postagens`, onde a administração oculta (reversível) ou mantém, com motivo e senha, e fica no log. Também dá para ocultar uma postagem sem denúncia.
- **Celular:** a área da rede social (`(rede)`) tem a barra Início · Publicar · Perfil ([NavRedeMobile](src/components/feed/NavRedeMobile.tsx)); a área do app mantém a barra das abas favoritas.
- **Armazenamento:** hoje no Postgres (Neon). Acompanhe o tamanho do banco: o armazenamento está isolado em `armazenamento.server.ts` para trocar por Blob/S3 sem mexer no resto.

## Chamada de configuração de 20 minutos

Cada empresa nova é convidada a marcar uma conversa de 20 minutos com o fundador. O agendamento é numa página externa (Cal.com, Calendly, Google Agenda): o app guarda só o link.

- **Ligar:** Administração → Teste e e-mails → "Chamada de configuração" ([ChamadaConfiguracaoAdmin.tsx](src/components/admin/ChamadaConfiguracaoAdmin.tsx)). Cole o link (só `https://`) e ligue; vem desligado. Salvar pede motivo e senha e entra no registro de ações.
- **Quem vê:** só o responsável pela conta, de empresas criadas nos últimos 45 dias que ainda não responderam ([chamadaConfiguracao.ts](src/lib/chamadaConfiguracao.ts)).
- **Onde aparece:** faixa no topo do app ([ChamadaConfiguracao.tsx](src/components/chamada/ChamadaConfiguracao.tsx)), até a empresa agendar ou dispensar; página `/agendar-configuracao` e link no e-mail de boas-vindas (se os e-mails estiverem ligados).
- **Botões:** "Agendar 20 min" (abre a agenda e registra o clique), "Já agendei" e "Agora não" (o convite some; `Empresa.chamadaConfiguracaoEstado`). O app **não vê a sua agenda**: "agendada" é o que a empresa informa.
- **Eventos** para métrica: `chamada_config_clicou`, `chamada_config_agendada`, `chamada_config_dispensada`.

## Login por empresa + usuário

- **Entrar** ([LoginForm.tsx](src/app/(publico)/login/LoginForm.tsx), `entrar` em [authActions.ts](src/services/data/server/authActions.ts)): nome da empresa + usuário + senha. A empresa é achada pela razão social ou pelo nome fantasia, sem diferença de acento, caixa, pontuação nem "Ltda/ME/S.A." no fim ([usuarioLogin.ts](src/lib/auth/usuarioLogin.ts)); como nomes de empresa não são únicos, vale quem tem a senha certa (até 5 candidatos). Quem digitar um e-mail no campo de usuário ainda entra por ele (contas antigas). As trancas de sempre valem: 5 falhas bloqueiam 15 min, limite por IP, resposta igual para "empresa/usuário errados" e "senha errada".
- **Usuário** (`Usuario.usuarioLogin`, único por empresa): o dono ganha o primeiro nome dele no cadastro; o funcionário, o que o dono define ao dar acesso (sugestão = primeiro nome). A pessoa pode mudá-lo em Configurações → Meus dados. Linhas antigas foram preenchidas pela migração (repetidos na mesma empresa ganharam número: joao, joao2).
- **E-mail opcional** (`Usuario.email` pode ser nulo): sem ele a pessoa entra do mesmo jeito, mas não recupera a senha sozinha (o dono redefine), não recebe e-mails da conta e, para o dono, precisa cadastrar um para assinar um plano (o Mercado Pago exige). Quem não tem e-mail não vê o aviso "confirme seu e-mail" e não entra nas filas de e-mail.
- **Um login por vez**: entrar apaga as outras sessões da pessoa (o último a entrar vence; o outro aparelho cai na próxima ação). Sair num aparelho não derruba os outros.
- **Configurações** ([page.tsx](src/app/(app)/configuracoes/page.tsx)): fica à vista só quem você é; o resto está em seções que abrem ao clicar ([SecaoRecolhivel.tsx](src/components/layout/SecaoRecolhivel.tsx)). A de senha abre sozinha quando a troca é obrigatória.
- Testes: `yarn testar:login` (banco demo) e `usuarioLogin.test.ts`.

## Funcionários com acesso, cargos, calendário de contas e movimentação de estoque

- **Acesso pelo cadastro do funcionário** ([novo/page.tsx](src/app/(app)/(gestao)/funcionarios/novo/page.tsx)): o dono marca "Dar acesso ao sistema", escolhe os módulos e confirma a própria senha. O funcionário entra com **empresa + usuário + senha** (o usuário é o primeiro nome, sem acento, **único na empresa**: se já existir um "joao", o dono escolhe outro, como "joaos"; o e-mail é opcional). A senha inicial começa com `1234` e termina com 6 letras/números sorteados (aparece só uma vez para o dono repassar), a pessoa **só entra no sistema depois de trocá-la** e ela vence em 7 dias ([senhaTemporaria.server.ts](src/lib/auth/senhaTemporaria.server.ts)). A ficha guarda o vínculo (`Funcionario.usuarioId`).
  Em Configurações o dono só gerencia quem já existe (editar módulos, redefinir, desativar); não há mais "Adicionar usuário" lá.
- **Despesa sem projeto**: nem todo gasto é de projeto (combustível, aluguel do escritório). `ContaFinanceira.obraId` pode ser nulo, **só em conta a pagar**; conta a receber sempre exige projeto (regra em `validarReferencias`, [contasCore.server.ts](src/services/data/server/contasCore.server.ts)). Nos formulários o projeto da despesa tem a opção "Sem projeto (despesa geral)"; no WhatsApp o assistente **não pergunta o projeto** da despesa se o usuário não citou um, e o Pix pergunta com "Nenhum (despesa geral)" como última opção (sem projeto cadastrado, lança direto como geral). Editar uma conta não remove o projeto que ela já tem.
- **Enviar o acesso por WhatsApp** ([EnviarAcessoWhatsapp.tsx](src/components/layout/EnviarAcessoWhatsapp.tsx), [mensagemAcesso.ts](src/lib/mensagemAcesso.ts)): depois de criar ou redefinir o acesso, o dono tem o botão "Enviar por WhatsApp" (abre o `wa.me` com a mensagem pronta: link do site, empresa, usuário, senha inicial e a explicação da troca obrigatória; vai direto à conversa se o funcionário tem telefone) e "Copiar mensagem". Tudo no navegador do dono.
- **Compra por XML da nota** ([xml.ts](src/lib/nfe/xml.ts), [lerNfe.ts](src/lib/nfe/lerNfe.ts), página `/compras/xml`): botão "Importar XML" na lista de compras. O XML (NF-e 4.00) é lido **no navegador**, por um leitor próprio que ignora DOCTYPE e entidades (sem XXE), limita tamanho (5 MB) e profundidade, e não depende de pacote. A compra abre já preenchida: fornecedor (casado pelo CNPJ, ou cadastrado), número, série, chave, emissão, itens (código, EAN, NCM, unidade, quantidade, valores, desconto), frete, seguro e as **parcelas da cobrança** (o "Financeiro" é a conta a pagar gerada ao efetivar). O que a nota soma além dos produtos (IPI, ICMS ST, outras) entra em "outras despesas" para o total fechar com o da nota. O servidor recalcula tudo e **não deixa a mesma chave de acesso entrar duas vezes** (compra cancelada não conta). Não valida a assinatura digital: o XML vale como digitação, e a pessoa confere antes de efetivar. "Lançar manualmente" e "por foto" seguem iguais.
- **Identificação de produtos**: por ordem, (1) **código de barras** igual ao de um produto seu (`Produto.codigoBarras`), (2) memória do fornecedor (`VinculoProduto`: código ou descrição daquele item daquele fornecedor), (3) nome igual, (4) parecido. O vínculo guarda também a **conversão de unidade**; ao vincular um item com código de barras a um produto que ainda não tem, o produto aprende o código (na próxima nota de qualquer fornecedor ele é achado sozinho). "Cadastrar como produto novo" continua no mesmo modal.
- **Conversão de unidade** (`CompraItem.fatorConversao`, `VinculoProduto.fatorConversao`): "1 CX da nota = 12 unidades do meu estoque". Ao efetivar, a quantidade que entra no estoque é a convertida e o custo unitário é o da unidade do estoque (o valor pago não muda). A conversão usada fica lembrada para aquele fornecedor e item.
- Testes: `src/lib/nfe/lerNfe.test.ts` e `yarn testar:compras-xml` (banco demo).
- **Projetos pelo WhatsApp** ([projetos.server.ts](src/services/data/server/assistente/projetos.server.ts)): o assistente cria (`criar_projeto`) e encerra (`encerrar_projeto`) projetos, sempre com SIM, para quem tem o módulo Projetos. Ao encerrar, avisa o que está em aberto e responde com o resumo (período, recebido, gasto, material do estoque, lucro ou prejuízo, margem, gastos por categoria e materiais; texto em [resumoProjeto.ts](src/lib/whatsapp/resumoProjeto.ts)). As perguntas numeradas ("para qual projeto?" do Pix e o destino da nota) também oferecem "Cadastrar um projeto novo": a próxima mensagem é o nome (nome repetido reaproveita o existente; cliente fica "A definir").
- **Cargos** ([SeletorCargo.tsx](src/components/funcionarios/SeletorCargo.tsx), tabela `Cargo`): o dono cria e edita cargos; cada um guarda os módulos que vêm marcados ao dar acesso. Mudar um cargo não altera o acesso de quem já foi cadastrado; o dono ajusta pessoa a pessoa. O **cargo é opcional** (no cadastro do funcionário e no convite). Ao dar acesso, se nenhum módulo for marcado, **vale o que o cargo escolhido libera** (copiado no cadastro, em `criarFuncionarioComAcesso`); sem cargo com permissões e sem módulo marcado, o cadastro é recusado.
- **Contas no calendário** ([contasActions.ts](src/services/data/server/contasActions.ts), `listarContasNoCalendario`): contas a pagar e a receber **em aberto** aparecem no dia do vencimento (só os tipos que a pessoa pode ver) e levam à conta.
- **Movimentação de estoque:** entrada e saída usam o preço da última compra do produto (custo médio se nunca foi comprado), calculado no servidor. Entrada lançada à mão no projeto conta como gasto dele ("Materiais do estoque").
- **Editar sem sair da tela:** categoria e forma de pagamento (renomear as criadas pela empresa), projeto e fornecedor têm botão "Editar" ao lado do campo; categoria, projeto e fornecedor também criam na hora.

## Formas de pagamento: baixa automática e dia de vencimento

Em Configurações (só o dono), cada forma de pagamento tem **baixa automática** e **dia do vencimento** ([FormasPagamentoConfig.tsx](src/components/layout/FormasPagamentoConfig.tsx), tabela `ConfiguracaoFormaPagamento`).
Padrões ([formaPagamento.ts](src/lib/formaPagamento.ts)): dinheiro, PIX, débito e transferência baixam sozinhos; cartão de crédito, boleto e cheque ficam em aberto até o vencimento.

- **Baixa automática:** a conta nasce `baixada` quando o cadastro está completo (categoria e forma escolhidas) e não é parcelada, na captura, no lançamento manual e ao completar o cadastro. A data da baixa é a do vencimento, nunca no futuro; o histórico registra "Baixa automática".
- **Dia do vencimento:** conta sem baixa automática entra para pagar na próxima ocorrência desse dia (mês curto usa o último dia). No lançamento manual só vale se a data de vencimento ficou no padrão (o dia do lançamento); data escolhida à mão vale.
- Teste de integração: `yarn testar:forma-pagamento` (rodar contra a branch demo, não contra o banco real).

## Lembretes por e-mail e notificação push

No topo do Calendário ([AvisosDoCalendario.tsx](src/components/calendario/AvisosDoCalendario.tsx)) e em Configurações há dois interruptores: **e-mail** (preferência da conta) e **push neste aparelho**
([InterruptorPush.tsx](src/components/notificacoes/InterruptorPush.tsx), [usePush.ts](src/hooks/usePush.ts)). O push é **por aparelho**: cada navegador pede a permissão e cria a própria inscrição (`InscricaoPush`).

**Como funciona:** o service worker [public/sw.js](public/sw.js) só mostra a notificação e abre o app ao tocar (sem cache e sem modo offline). O servidor envia com `web-push` ([enviar.server.ts](src/lib/push/enviar.server.ts)),
no mesmo processador dos lembretes ([lembretesWorker.server.ts](src/services/data/server/lembretesWorker.server.ts)): o push é um terceiro canal (`push`), com a mesma garantia de não duplicar e de tentar de novo.
Aparelho que o navegador informa como expirado (404/410) é apagado; falha temporária reagenda.

**Para ligar em produção:** gere o par de chaves **uma vez** com `npx web-push generate-vapid-keys` e coloque `NEXT_PUBLIC_VAPID_PUBLIC_KEY` e `VAPID_PRIVATE_KEY` na Vercel (e faça redeploy). Sem as duas, o interruptor de push nem aparece.
Trocar o par depois derruba todas as inscrições. A migração `20261024120000_push_lembretes` precisa ser aplicada no banco.

**Limites:** no iPhone o push só funciona com o app **instalado na tela de início** (iOS 16.4+); a tela avisa e leva ao guia de instalação. Se a pessoa bloquear as notificações no navegador, só ela libera lá.

## Termos, privacidade, cancelamento e retenção

**Textos definitivos** (versão 1.0): [termos](src/app/(publico)/termos/page.tsx) e [privacidade](src/app/(publico)/privacidade/page.tsx). Quem opera, o encarregado de dados, o foro e os prazos prometidos ficam em [operadora.ts](src/lib/operadora.ts)
(`OPERADORA` e `POLITICA`); o e-mail de contato é `MARCA.emailContato` (`NEXT_PUBLIC_EMAIL_CONTATO` sobrescreve). Mudou o texto de forma relevante? Suba `VERSAO_TERMOS_ATUAL` em [termos.ts](src/lib/termos.ts).

**Política:** cancelar a qualquer momento, sem multa; o acesso vale até o fim do período pago; reembolso integral em 7 dias (CDC art. 49); dados guardados até 12 meses depois do fim do período pago (e apagados antes, a pedido, em até 15 dias).

**Como o código cumpre isso** ([assinaturaComercialCore.server.ts](src/services/data/server/assinaturaComercialCore.server.ts), regra de datas em [periodo.ts](src/lib/planos/periodo.ts)):
- ao autorizar a assinatura mensal, `proximaCobrancaEm` = hoje + 1 mês (o primeiro mês pago);
- `cancelled` no Mercado Pago marca a assinatura como `cancelada`, mas a empresa **continua ativa**; `proximaCobrancaEm` passa a ser o fim do período pago (notificação repetida não mexe nessa data);
- o cron `/api/cron/assinaturas` suspende (somente leitura) quando essa data passa, uma vez só, e não suspende quem já assinou de novo o mesmo plano;
- `paused` (cobrança falhou) continua suspendendo na hora; o anual não renova sozinho e é suspenso no vencimento.

**Ainda é manual:** o reembolso de 7 dias (devolver no Mercado Pago e suspender a conta pelo painel admin) e o apagamento dos dados depois de 12 meses.

## Cadastro enxuto, CEP e senha

**Poucos campos** ([CriarContaForm.tsx](src/app/(publico)/criar-conta/CriarContaForm.tsx)): o **autônomo** informa nome, CPF, e-mail e senha (o nome da conta e o da pessoa são o mesmo, então só se pergunta uma vez); a **empresa**
informa CNPJ (a Receita preenche razão social, telefone e endereço), o nome do responsável, e-mail e senha. O endereço da empresa é opcional e fica recolhido. Telefone e endereço completo se preenchem depois, em Configurações.

**CEP:** ao completar os 8 dígitos o endereço (rua, bairro, cidade e UF) é preenchido na hora ([useBuscaCep.ts](src/hooks/useBuscaCep.ts), ViaCEP), no cadastro, em Configurações e no fornecedor. Resposta atrasada de um CEP que já foi trocado é descartada;
CEP inexistente e falha de rede têm mensagens diferentes, e o que a pessoa digitou nunca é apagado.

**Senha:** mínimo de **8 caracteres** ([auth.ts](src/lib/validacao/auth.ts), `TAMANHO_MINIMO_SENHA`), o mesmo número no servidor, nos formulários e nos textos de ajuda.

**Erros claros:** a tela confere tudo no navegador com o mesmo esquema do servidor ([cadastroMensagens.ts](src/lib/validacao/cadastroMensagens.ts)) e mostra **todos** os problemas de uma vez, cada um com o nome do campo e o que fazer,
com link que leva ao campo. Os campos não somem depois de um erro. Conta duplicada diz "já existe uma conta com este e-mail ou este CPF/CNPJ" e oferece Entrar e Esqueci minha senha, **sem dizer qual dos dois** existe
(dizer qual deixaria qualquer pessoa descobrir quem tem conta).

## Navegação, favoritos e administração

**Abas numa lista só** ([navegacao.ts](src/components/layout/navegacao.ts)): a barra lateral do computador, o menu lateral do celular e a barra de baixo leem a mesma lista; uma aba nova
entra nos três. Quem pode ver cada aba continua sendo decidido pelos módulos que o dono liberou e pelo plano (o menu esconde, a barreira real está nas Server Actions).

**Celular:** o hambúrguer do topo abre o menu lateral com todas as abas, agrupadas ([MenuMovel.tsx](src/components/layout/MenuMovel.tsx)). A estrela fixa uma aba na barra de baixo, que mostra
**só os favoritos** (até 5, regras em [favoritos.ts](src/lib/layout/favoritos.ts), com testes). A escolha fica no navegador do aparelho (`elo:favoritos`), não na conta; sem escolha vale o padrão
(Buscar profissionais, Início, Agenda, Capturar, A Pagar, as que a pessoa pode acessar). **Computador:** a barra lateral fixa, que recolhe e expande.

**Encontrar profissionais** é o botão de destaque do topo (todas as telas) e o primeiro item do menu. **Planos e valores** fica em Minha conta, e um resumo do teste ("Teste grátis: N dias restantes",
com o link para os planos) aparece no rodapé do menu; a faixa dos últimos 7 dias também leva aos planos.

**Administração** (`/admin`): números reais no topo (empresas por plano, usuários, assinaturas e receita estimada, perfis, avaliações, recomendações, portfólio, denúncias) e as seções
**Preços e planos** (valores, vagas e parcelamento em Planos comerciais), **Pessoas e empresas**, **Conteúdo da rede** e **Acompanhamento**. Recomendações e Portfólio têm moderação própria
([conteudoAdminActions.ts](src/services/data/server/conteudoAdminActions.ts)): remover pede a senha do admin e um motivo, e entra no registro de ações; remover um trabalho também apaga as fotos e avisa a empresa (sem o motivo).
Não existe "post" no produto: o conteúdo que as empresas publicam é perfil, portfólio, avaliações e recomendações.

## Painel de métricas (fase 3)

**Admin > Métricas** (`/admin/metricas`, só administrador, só leitura). Período de 7, 30 ou 90 dias. A leitura é por **coorte**: as
empresas criadas no período e o que aconteceu com elas até agora ([metricasCore.server.ts](src/services/data/server/metricasCore.server.ts)).
Cada número tem a fórmula escrita em [formulas.ts](src/lib/metricas/formulas.ts), e é o mesmo texto que o painel mostra em "Como cada número é calculado".

- **Cadastros, confirmação de e-mail, ativação, indicação:** direto das tabelas. Ativada = tem projeto, conta, produto, compromisso ou perfil publicado (os fatos do checklist, não um clique).
- **Tour:** donos por situação (concluído, pulado, em andamento, não iniciado).
- **Conversão do teste:** entre quem iniciou o teste no período e já teve o prazo vencido (ou mudou de plano), quem está no plano "ativo". Testes em andamento ficam de fora. O plano pode ser trocado à mão pelo painel ou pelo pagamento confirmado no Mercado Pago, então é conversão registrada, não necessariamente pagamento. Mostra também a conversão com e sem extensão.
- **E-mails:** fila por campanha e situação, e descadastros.
- **Sem dado, sem número:** taxa sem base aparece como "—" (nunca 0%), amostra abaixo de 20 recebe aviso, e o painel lista o que ainda não mede (ofertas, abertura e clique de e-mail, receita).

Testes: `yarn test` (fórmulas) e `yarn testar:metricas` (integração: lê o painel, cria empresas descartáveis, confere a diferença e apaga só o que criou).

## Planos comerciais, página de planos e ofertas (fase 3)

**Catálogo** em **Admin > Planos comerciais** (`PlanoComercial`): nome, descrição, preço mensal e anual (opcionais), benefícios, "recomendado", publicado e ordem.
Salvar pede motivo e a senha do admin e entra no registro de ações. Não há exclusão: tirar do ar é despublicar. É só vitrine: **não concede acesso nem cobra**
(o acesso continua em Planos e permissões, e a contratação é combinada com a equipe por e-mail).

**Nada inventado.** Sem plano publicado, a página `/planos` diz que os planos ainda não foram publicados e as ofertas não aparecem. O preço é sempre o cadastrado;
sem preço o plano aparece como "sob consulta"; a economia anual só é mostrada quando os dois preços existem e o anual realmente sai mais barato
([comercial.ts](src/lib/planos/comercial.ts)). Publicar exige ao menos um benefício.

**Onde aparece:** página `/planos` (cards + tabela de comparação; link em Configurações e na faixa de teste encerrado), oferta ao abrir o Elo Gestão sem acesso
([UpsellGestao.tsx](src/components/rede/UpsellGestao.tsx)) e oferta em Configurações depois do fim do teste ([OfertaContextual.tsx](src/components/planos/OfertaContextual.tsx)).
Visualização e clique viram os eventos `oferta_visualizada` e `oferta_clicada` (uma vez por pessoa, contexto, plano e dia) e entram em **Admin > Métricas**.

**Vagas limitadas (plano fundador).** O plano pode ter `vagasTotal`. O "Restam N vagas" que o cliente vê é **calculado**: limite menos as empresas no plano Ativo
com aquela chave de plano comercial (`Empresa.planoComercialChave`, definida por **Admin > Empresas > Plano comercial**). Não existe campo para digitar o "restam", então a
escassez mostrada é sempre a real. A atribuição confere as vagas na mesma transação, com a linha do plano travada (`planosComerciaisCore.server.ts`), e duas
atribuições simultâneas não passam do limite. Quem sai do plano Ativo libera a vaga. Teste: `yarn testar:planos`.

**Parcelamento.** Não há parcelamento sem juros: o anual no cartão vai em até 12x, com os juros do cartão pagos pelo cliente. A coluna `parcelasSemJuros` do banco ficou sem uso.
A parcela é o anual dividido pelo número de parcelas e só aparece se a divisão for exata.

**Conteúdo comercial** ([vitrine.ts](src/lib/planos/vitrine.ts)): os problemas do dia a dia que o sistema resolve e tudo o que o Elo Gestão inclui. Cada item descreve algo que o
sistema faz hoje, sem prometer resultado (há teste contra absolutos como "garantido", "100%", "ilimitado"). Ao mudar uma funcionalidade, confira o texto.

**Cobrança (Mercado Pago).** Existe e está ligada, com a aplicação "Assinaturas" do Mercado Pago (uma só aplicação serve aos dois formatos):
- **Cartão:** mensal = assinatura recorrente (`/preapproval`); anual = pagamento único no Checkout Pro (`/checkout/preferences`), em até 12x com os juros do cartão.
- **Pix (mensal ou anual):** pagamento único pelo período (1 mês ou 1 ano), gerado em `/v1/payments`; o QR e o copia e cola aparecem dentro do site e a tela confere o pagamento sozinha. Não existe recorrência no Pix: a renovação é um novo Pix, avisado por e-mail (3 dias antes no mensal, 14 no anual). Exige chave Pix cadastrada na conta do Mercado Pago.
- O plano da empresa só muda pelo **retorno do Mercado Pago** (webhook `/api/webhooks/mercadopago`, validado pela assinatura secreta), nunca por um clique na tela.
  Eventos assinados no painel: "Planos e assinaturas" e "Pagamentos". O endereço cadastrado é o do `www` (o domínio sem `www` redireciona, e webhook não deve passar por redirecionamento).
- A rotina diária `/api/cron/assinaturas` (workflow `.github/workflows/assinaturas.yml`) suspende quem passou do fim do período pago.
- **Variáveis:** `MERCADOPAGO_ACCESS_TOKEN` (produção na Vercel; em dev só a credencial de **teste**), `MERCADOPAGO_WEBHOOK_SECRET` e `CRON_SECRET` (Vercel). No GitHub, os segredos `CRON_SECRET` (igual ao da Vercel) e `APP_URL`.
  Sem o token a página de planos só mostra "Falar com a equipe"; sem o segredo o webhook responde 503.
- **Testar sem cobrar:** com a credencial de teste e a conta de teste de comprador (o e-mail do pagador tem de ser o de uma conta de teste, no formato `test_user_<número>@testuser.com`). Em produção, o único teste de ponta a ponta é um pagamento real de valor baixo, depois reembolsado.
- **Ainda manual:** reembolso de 7 dias, emissão de nota fiscal e a homologação do Mercado Pago.

## Contas: uma regra para o site e para o WhatsApp

A regra de contas a pagar e a receber (listar, calendário, criar, editar, dar baixa, baixa em lote, cancelar) fica em
`src/services/data/server/contasCore.server.ts` e recebe quem age (`ContextoContas`: empresa, nome, papel e módulos).
`contasActions.ts` só confere a sessão, o plano e o somente leitura e chama o núcleo; o assistente do WhatsApp chama o
mesmo núcleo a partir do número vinculado. O acesso por tipo (pagar/receber) é conferido dentro do núcleo.

**Testes.** `yarn testar:contas` (integração; use o banco de demonstração): isolamento entre empresas, permissão por
tipo, edição e baixa, cancelamento concorrente, baixa em lote e contas no calendário.

## WhatsApp: vínculo do número (etapa 1)

O Elo tem um número de WhatsApp (`WHATSAPP_NUMERO_ELO`), ligado a um WAHA hospedado por nós (fora da Vercel; precisa ficar sempre no ar). Em **Configurações → WhatsApp** a pessoa vincula o próprio número:

- **O Elo nunca escreve primeiro.** A pessoa toca em "Vincular", o site gera um código (8 caracteres, vale 30 min, só o sha256 fica no banco) e abre o WhatsApp com a mensagem `VINCULAR <código>` pronta. Mandar a mensagem é a prova de que ela controla o número, e abre a conversa sem risco de disparo frio.
- **Webhook:** `POST /api/webhooks/whatsapp`. O WAHA assina o corpo com HMAC-SHA512 (`X-Webhook-Hmac`, chave `WAHA_WEBHOOK_HMAC_KEY`); sem a chave a rota fica fechada (503). Só a mensagem `VINCULAR` faz algo; **qualquer outra conversa é ignorada**, porque o mesmo número também atende suporte, por pessoas, pelo aparelho.
- **Identidade:** o WhatsApp pode entregar o remetente como `@lid` (código anônimo, não o telefone). Por isso o vínculo guarda o `chatId` que chegou e só guarda `numero` quando o WhatsApp informa o telefone de verdade. Um WhatsApp só vincula a uma conta.
- **Provedor:** `WHATSAPP_PROVEDOR=waha` (padrão) ou `uazapi`. Os dois são não oficiais, só para teste e apresentação; clientes pagantes vão para a API oficial da Meta. A uazapi não assina o webhook: a rota `/api/webhooks/uazapi/<UAZAPI_WEBHOOK_SEGREDO>` exige o segredo no caminho **e** o token da instância no corpo (`UAZAPI_TOKEN`), e ignora mensagens enviadas pela própria API.
- **Sem configuração, desligado:** faltando qualquer `WAHA_*`/`WHATSAPP_NUMERO_ELO`, a tela esconde o recurso e nada é enviado.
- Teste de integração (banco demo): `yarn testar:whatsapp`. Unitários: `src/lib/whatsapp/vinculo.test.ts`.

### Avisos da conta pelo WhatsApp (etapa 2)

Fim do teste (mesmos marcos do aviso no app), renovação de assinatura perto do vencimento (anual e mensal no Pix) e
suspensão por vencimento também vão pelo WhatsApp, só para **donos** com o número vinculado e os avisos ligados
([whatsappAvisosCore.server.ts](src/services/data/server/whatsappAvisosCore.server.ts)):

- **Fila `AvisoWhatsapp`** com chave única (o mesmo aviso nunca vai duas vezes). Sem WhatsApp configurado, nada é agendado.
- **Envio contido** (provedor não oficial): roda no agendador do ciclo de vida (a cada 15 min), no máximo 10 por rodada com 1,5 s entre mensagens, só das 8h às 20h no fuso da empresa e com teto de 60 em 24 h (`WHATSAPP_AVISOS_DIA`).
- Vínculo, avisos ligados e bloqueios são conferidos **de novo na hora de enviar**; quem desligou ou desvinculou depois não recebe.
- Aviso que passou de `expiraEm` é **cancelado**, nunca enviado atrasado ("termina amanhã" vale até o fim do teste ou 24 h). Falha do provedor: novas tentativas em 1 h e 4 h; na terceira, desiste.
- Teste de integração (banco demo, envio falso): `yarn testar:whatsapp-avisos`.

### Foto da nota pelo WhatsApp (etapa 3)

Quem tem o WhatsApp vinculado manda a foto da nota para o número do Elo e recebe de volta um **rascunho de compra**:

1. O webhook responde na hora; a leitura roda depois da resposta (`after`, dentro dos 60 s da rota).
2. Mesmas barreiras do site ([whatsappCompraCore.server.ts](src/services/data/server/whatsappCompraCore.server.ts)): plano com gestão, módulo de captura (ou dono), perfil publicado, fora do somente leitura, usuário e empresa não bloqueados, e o mesmo limite de 30 leituras por hora por empresa da leitura pelo site.
3. A foto é baixada do provedor (uazapi pelo id da mensagem; WAHA pela URL do próprio servidor), lida pela mesma IA da captura e gravada pelo mesmo `salvarCompra`: origem "foto", destino **Depósito**, a foto fica como comprovante. **Todo item sai ligado a um produto**: memória do fornecedor, nome igual ou o mais parecido; sem nenhum, o produto é **criado** (`resolverProdutoComTx`, que reaproveita nome igual e não duplica). O resumo lista cada item e marca os "parecidos" para conferir (a regra de semelhança pode errar, ex.: 50 kg × 25 kg). Produto criado continua no catálogo mesmo se o rascunho for cancelado.
4. A resposta traz número, fornecedor, total, quantos itens faltam identificar e o link para conferir e **efetivar no app**. Pelo WhatsApp nada é efetivado: nada entra em contas ou estoque sem a pessoa revisar.
5. Mensagem repetida (reenvio do webhook) é lida uma vez só (`EventoProduto` com chave por id da mensagem). Número **não vinculado** não recebe resposta do robô (pode ser suporte). Só foto JPG/PNG/WEBP até 8 MB; PDF e outros pedem para lançar pelo app.
6. **Comprovante (Pix, transferência)** não vira compra: o sistema guarda o que leu numa pergunta em aberto (`PendenciaWhatsapp`, uma por usuário, vale 24 h) e pergunta **do que se trata** (compra de material, pagamento de funcionário, aluguel de equipamento, frete ou transporte, outro gasto) e, com mais de um projeto, **para qual projeto**. Com as respostas, lança a conta a pagar pela mesma gravação da captura (`registrarCaptura`), forma de pagamento Pix (com a baixa automática que a empresa configurou para Pix) e a foto como comprovante. Responde a número ou CANCELAR; texto livre no meio da pergunta não recebe resposta do robô (pode ser suporte). A pendência é consumida antes de lançar (duas respostas iguais lançam uma conta só), e a permissão é conferida de novo na resposta.

   **Pix que paga uma conta já em aberto.** Antes de perguntar a categoria, o sistema procura contas a pagar em aberto do **mesmo valor** (só para quem escreve em contas a pagar) e que tenham favorecido parecido (palavra de 4+ letras em comum) ou vencimento a até 10 dias da data do Pix; até 3, as de nome parecido primeiro (`candidatasDeBaixa`). Se houver, pergunta "parece pagar esta conta: 1. … 2. Nenhuma: lançar como um gasto novo". Escolhendo uma, **dá baixa nela** com a data do Pix e anexa a foto (sem trocar um comprovante que a conta já tenha), em vez de criar uma conta duplicada; "Nenhuma" segue o caminho normal. Nunca baixa sozinho. Se a conta foi baixada ou cancelada no meio da conversa, avisa e não mexe em nada. Evento `whatsapp_comprovante_baixa`.
7. Teste de integração (banco demo, IA e WhatsApp falsos): `yarn testar:whatsapp-foto`.

Pendente de confirmar no primeiro teste real com a uazapi: o valor exato de `messageType` para foto (a documentação só mostra o de texto) e o campo de `mimetype`.

## WhatsApp: assistente (consultas e lançamentos com SIM)

Texto livre de um número vinculado vai para o assistente: a pessoa pergunta em linguagem natural ("quanto tenho para
pagar hoje?", "e a maior?", "tem atrasada?", "quanto faturei este mês?") e recebe a resposta com os dados reais.

**Como funciona.** `services/data/server/assistente/`: a IA (`services/ai/assistente.server.ts`, API de Mensagens da
Anthropic) só escolhe ferramentas; cada ferramenta (`ferramentas.server.ts`) valida os argumentos com zod, confere o
módulo da pessoa e chama o núcleo da aplicação (`contasCore.server.ts`). A empresa sai sempre do número vinculado, nunca
da IA. Leitura: `listar_contas`, `resumo_financeiro`, `detalhar_conta`. Escrita (`escrita.server.ts`): `lancar_conta`,
`dar_baixa`, `alterar_conta`, `cancelar_conta`. Para levar um módulo novo ao assistente, acrescente a ferramenta e
registre em `registro.server.ts`.

**Escrita só com SIM, conferido pelo sistema.** A ferramenta de escrita não grava: valida (acesso por tipo, projeto,
conta em aberto, data real, aviso de duplicidade) e devolve um resumo montado pela aplicação, que é o que a pessoa
recebe (o texto da IA é descartado). A proposta fica em `AcaoAssistente` como `aguardando_confirmacao` por 15 min.
SIM (sim, pode, ok, 👍…) grava sem passar pela IA, depois de conferir de novo o acesso de escrita; NÃO descarta;
qualquer outra resposta descarta e a IA é avisada para refazer com a correção. Dois SIM ao mesmo tempo gravam uma vez.
Uma operação por mensagem. Teste vencido consulta mas não lança; assinatura suspensa deixa o assistente pausado.

**Barreiras, nesta ordem:** número sem vínculo não recebe nada (é suporte) → atendimento humano em curso → mensagem
repetida → limite (40 por hora por pessoa; `WHATSAPP_ASSISTENTE_DIA` por empresa em 24 h, padrão 300) → acesso igual ao
do site (somente leitura ainda consulta, como no app) → cada ferramenta confere de novo o módulo e os argumentos.

**Atendente.** "falar com atendente" (ou "atendente", "quero falar com uma pessoa") deixa o robô quieto por 2 h nessa
conversa; ASSISTENTE devolve antes. Na uazapi, um atendente respondendo pelo próprio aparelho também renova as 2 h
(mensagem `fromMe` que não veio da API; o webhook é cadastrado sem as mensagens da API).

**Auditoria e memória.** Cada ferramenta pedida vira uma linha em `AcaoAssistente` (quem, mensagem de origem, início do
pedido, argumentos, status, detalhe). A memória da conversa (`ConversaWhatsapp`) guarda as últimas 20 mensagens e as
referências das contas citadas, e é apagada pelo cron depois de 24 h sem conversa. Depois de 180 dias a auditoria perde o
conteúdo (`anonimizarAuditoriaAntiga`, no cron do ciclo de vida): início do pedido, argumentos, detalhe e id da mensagem
saem; quem, quando, ferramenta, status e registro ficam.

**Lembretes e agenda** (`assistente/calendario.server.ts`, pelo mesmo `calendarioCore` do app): `criar_lembrete`
("me lembra amanhã às 9h de pagar a internet" vira um compromisso com só o aviso na hora; "reunião sexta às 15h" vira
compromisso normal), `listar_compromissos`, `avisar_antes` ("me avisa 30 min antes") e `cancelar_compromisso`
(fica cancelado, não apaga). Gravam direto, sem SIM (são da própria pessoa e reversíveis no app). O motor de lembretes
ganhou o tipo `antes` (`Compromisso.avisoMinutosAntes`; `lembretesPadrao` desliga véspera/dia) e o canal `whatsapp`
(`VinculoWhatsapp.lembretesAtivos`, com liga/desliga em Configurações). Editar o compromisso pelo app mantém o aviso.
Compromisso pontual (sem término) ainda avisa até 30 min depois do horário, porque o agendador pode atrasar.

**Áudio** (`assistente/audio.server.ts`): mensagem de voz é baixada (até ~600 KB, uns 2 minutos), transcrita e segue
para o assistente como texto, com as mesmas barreiras; a resposta começa com _Ouvi: "…"_. Antes de pagar a transcrição,
confere vínculo, atendimento humano, repetição e limite (20 áudios por hora por pessoa). O áudio não é guardado.
Transcrição em `services/ai/transcricao.server.ts`, no formato que Groq e OpenAI aceitam: `TRANSCRICAO_API_KEY`
(sem ela, o assistente responde que ainda não ouve áudio), `TRANSCRICAO_URL` (padrão Groq,
`https://api.groq.com/openai/v1`) e `TRANSCRICAO_MODELO` (padrão `whisper-large-v3-turbo`; na OpenAI,
`gpt-4o-mini-transcribe`).

**Gestão** (`assistente/gestao.server.ts`, só leitura, pelos mesmos cálculos das telas): `quem_me_deve` (contas a
receber em aberto por cliente, atrasados primeiro), `margem_projeto` (recebido, a receber, pago, a pagar e material do
estoque pelo `calcularResumoFinanceiro` do projeto; margem realizada e prevista em `margemDoProjeto`; é a conta dos
lançamentos, sem impostos) e `consultar_estoque` (saldo por local e abaixo do mínimo). Movimentar estoque continua só
pelo app.

**Boleto** (`lib/boleto.ts`): `lancar_conta` aceita `codigo_boleto` (linha digitável de 47/48 dígitos ou código de
barras de 44). O sistema confere todos os dígitos verificadores e tira valor e vencimento do próprio código (fator de
vencimento com o recomeço em 1000 de 22/02/2025); a IA nunca redigita os números. A linha fica na observação da conta e
o mesmo boleto não é lançado duas vezes. Emitir boleto de cobrança não está aqui (exigiria integração bancária).

**Resumo diário** (`resumoDiario.server.ts`, texto em `lib/whatsapp/resumoDiario.ts`, sem IA): opcional e desligado por
padrão (`VinculoWhatsapp.resumoDiarioAtivo`), ligado em Configurações ou pedindo ao assistente (`resumo_diario`; "parar
resumo diário" desliga). Às 8h no fuso da empresa (na passada do cron de lembretes) manda o que vence hoje, os atrasos
e a agenda, só do que a pessoa vê no app. Dia sem nada não gera mensagem; `resumoDiarioEnviadoEm` garante um por dia.

**Configuração.** Usa a mesma `ANTHROPIC_API_KEY` da leitura de notas. Opcionais: `ASSISTENTE_MODELO` (padrão
`claude-haiku-5-5`; avaliado com o script abaixo), `ASSISTENTE_ESFORCO` (`low` padrão, `medium`, `high`), `WHATSAPP_ASSISTENTE_DIA`.

**Testes.** `yarn testar:whatsapp-assistente` (integração, banco demo, IA e WhatsApp falsos, 27 cenários: vínculo,
isolamento, permissão por tipo, argumentos inválidos, ferramenta inventada, atendente, repetição, falha da IA, laço
sem fim, somente leitura, suspensa, retenção, proposta e SIM/NÃO, SIM duplo, expiração, acesso perdido antes do SIM,
projeto ambíguo, data inexistente, duplicidade, lembrete criado e entregue pelo WhatsApp, aviso antes, cancelamento,
áudio transcrito, áudio repetido, SIM falado). Com a IA real (custa centavos): `node --conditions=react-server --import tsx
scripts/avaliar-assistente-ia.ts` com o banco demo no ambiente.

## Rodando localmente

```bash
yarn install                 # roda "prisma generate" automaticamente (postinstall)
cp .env.example .env.local   # preencha ANTHROPIC_API_KEY (opcional — sem isso, IA roda em modo mock)
# preencha também DATABASE_URL e DATABASE_URL_UNPOOLED em .env.local e .env
# (vercel env pull .env.local traz do projeto Vercel)
yarn dev
```

**Limitação conhecida:** o comprovante fotografado ainda é salvo como data
URL (base64) numa coluna de texto (`ContaFinanceira.comprovanteUrl`), não em
um object storage dedicado. Funciona, mas infla o tamanho das linhas no
Postgres — mover para Vercel Blob/S3 é a melhoria óbvia seguinte.

Abra http://localhost:3000. Em desktop sem câmera, a tela inicial cai
automaticamente no fallback de upload/`capture=environment`.

## Scripts

- `yarn dev` — desenvolvimento
- `yarn build` — build de produção
- `yarn lint` — ESLint (inclui regras do React Compiler/hooks)
- `yarn tsc --noEmit` — checagem de tipos
