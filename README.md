# Dashboard de Investimentos

Aplicação web para acompanhar uma carteira de investimentos pessoal em um só lugar: **renda variável** (ações, FIIs, ETFs, BDRs) com cotações atualizadas, **renda fixa** (CDB, Tesouro Direto, LCI, LCA) com projeção pelos índices do Banco Central, **proventos**, **compartilhamento somente leitura** e um **assistente de aportes com IA**.

[![CI](https://github.com/pehstevanato/dashboard-investimentos/actions/workflows/ci.yml/badge.svg)](https://github.com/pehstevanato/dashboard-investimentos/actions/workflows/ci.yml)
![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-Postgres%20%2B%20RLS-3FCF8E?logo=supabase&logoColor=white)
![Gemini](https://img.shields.io/badge/Gemini-assistente-8E75B2?logo=googlegemini&logoColor=white)

**▶ [Abrir o app](https://dashboard-investimentos-zeta.vercel.app/)** · para testar, crie uma conta gratuita. As capturas abaixo usam uma carteira com dados fictícios.

![Resumo da carteira](docs/prints/01_dashboard.png)

<table>
  <tr>
    <td width="33%"><img src="docs/prints/02_renda_variavel.png" alt="Posições de renda variável com cotações atualizadas"></td>
    <td width="33%"><img src="docs/prints/03_ativo_wege3.png" alt="Página de um ativo com o histórico de preço"></td>
    <td width="33%"><img src="docs/prints/04_renda_fixa.png" alt="Títulos de renda fixa com valor projetado"></td>
  </tr>
  <tr>
    <td align="center"><sub>Posições pela cotação atual</sub></td>
    <td align="center"><sub>Histórico de preço de cada ativo</sub></td>
    <td align="center"><sub>Renda fixa projetada até o vencimento</sub></td>
  </tr>
</table>

## Funcionalidades

- **Resumo da carteira**: patrimônio atual, valor investido, resultado e alocação entre renda variável e renda fixa.
- **Renda variável**: posições com quantidade, preço médio e resultado, cotações da [brapi.dev](https://brapi.dev) e gráfico do histórico de preço de cada ativo.
- **Renda fixa**: prefixado, % do CDI, % da Selic e IPCA+, com o valor projetado até o vencimento usando as taxas publicadas pelo Banco Central.
- **Proventos**: registro de dividendos e rendimentos por ativo.
- **Compartilhamento somente leitura**: o dono da carteira libera o acesso por e-mail e pode revogar quando quiser; quem recebe só visualiza.
- **Assistente de aportes**: conversa com o Gemini para dividir um novo aporte entre os ativos que o usuário **já tem**, de acordo com a proporção que ele deseja.
- Login por e-mail e senha ou com Google, tema claro e escuro, layout responsivo.

## Arquitetura

```mermaid
flowchart LR
    U[Navegador] --> N[Next.js 16<br/>App Router<br/>Server Components e Server Actions]
    N --> S[(Supabase<br/>Postgres + Auth<br/>RLS por usuário)]
    N --> B[brapi.dev<br/>cotações]
    N --> C[Banco Central SGS<br/>CDI, Selic, IPCA]
    N --> G[Google Gemini<br/>assistente de aportes]
```

As chamadas às APIs externas e as chaves ficam **no servidor** (Server Actions e Route Handler). O navegador só fala com o Next.js e, para a sessão, com o Supabase.

## Decisões técnicas

- **Segurança em duas camadas.** Todas as tabelas têm *Row Level Security*: no banco, cada usuário só lê os próprios dados. Quando entrou o compartilhamento, as políticas passaram a liberar também a carteira de quem compartilhou, e as páginas pessoais, que confiavam só no RLS, começaram a misturar dados do dono e de quem compartilhou. A correção foi filtrar explicitamente pelo `user_id` nas consultas, restringir a leitura de perfis a quem tem relação de compartilhamento e validar o dono do ativo antes de lançar um provento ([commit](https://github.com/pehstevanato/dashboard-investimentos/commit/a89aec9)).
- **Cache de mercado só gravado pelo servidor.** Cotações e taxas são compartilhadas por todos os usuários, então nenhum usuário pode gravar nelas: só o servidor, com a chave `service_role` num módulo marcado como `server-only` ([migration 0006](supabase/migrations/0006_cache_server_only_writes.sql)). Antes, qualquer conta podia gravar uma cotação falsa e alterar o patrimônio exibido para todos.
- **Busca de usuário por e-mail sem expor a tabela.** Para compartilhar, é preciso achar o usuário pelo e-mail antes de existir qualquer relação. Em vez de liberar a leitura de todos os perfis, uma função `security definer` devolve só o id ([migration 0005](supabase/migrations/0005_profiles_restrict_select.sql)).
- **Cache das cotações e dos índices no banco.** Cotações e taxas do Banco Central ficam gravadas no Supabase e só são buscadas de novo quando estão velhas. Se a API externa falhar, a página continua funcionando com o último valor salvo.
- **Uma cotação por requisição na brapi.dev.** O plano gratuito não devolvia vários ativos na mesma chamada, então as cotações são buscadas em paralelo, um ativo por requisição, e uma falha isolada não derruba as outras ([commit](https://github.com/pehstevanato/dashboard-investimentos/commit/9ac21cc)).
- **Projeção de renda fixa explícita.** O valor no vencimento é uma estimativa com a última taxa publicada mantida constante, e a interface trata como estimativa. As contas convertem a taxa diária do CDI para anual pela convenção de 252 dias úteis.
- **Assistente com limites.** O Gemini recebe a carteira do usuário e regras fixas: só sugere reforçar ativos que a pessoa já tem e deixa claro que não é recomendação de investimento. Cada mensagem tem no máximo 2.000 caracteres, e só as 20 últimas vão para o Gemini, para a cota gratuita não ser esgotada.
- **Assistente resistente a picos do Gemini.** Quando o modelo responde que está sobrecarregado (503) ou que o limite foi atingido (429), o app tenta de novo e, por último, usa um modelo mais leve. Cada chamada tem limite de 25 segundos, porque o Gemini sobrecarregado às vezes não responde nada, e a tela nunca fica presa em "Pensando...". Erros que não são passageiros, como chave inválida, aparecem na hora.
- **Login sem redirecionamento aberto.** Depois do login, o app só volta para caminhos internos: um link com `next=//outro-site.com` não tira o usuário do app.
- **Validação com Zod** dos dados de formulário (cadastro, lançamentos, proventos, compartilhamento) nas Server Actions, antes de gravar.

## Qualidade

- **Testes** com Vitest para as contas de renda fixa, a formatação de valores e datas, o redirecionamento do login, os limites do assistente e as novas tentativas quando o Gemini falha (`npm test`). Os testes rodam no fuso de Brasília, que é onde aparecem bugs de data.
- **CI no GitHub Actions** a cada push: lint, checagem de tipos, testes e build.
- **Dependências sem alertas** no `npm audit` e cabeçalhos de segurança em todas as respostas (`next.config.ts`).

## Rodando localmente

1. Instale as dependências:

   ```bash
   npm install
   ```

2. Copie `.env.local.example` para `.env.local` e preencha:

   ```
   NEXT_PUBLIC_SUPABASE_URL=
   NEXT_PUBLIC_SUPABASE_ANON_KEY=
   SUPABASE_SERVICE_ROLE_KEY=
   BRAPI_TOKEN=
   GEMINI_API_KEY=
   ```

   - `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_ANON_KEY` vêm de Project Settings → API no painel do Supabase.
   - `SUPABASE_SERVICE_ROLE_KEY` também vem de Project Settings → API. Fica **só no servidor** e é usada apenas para gravar o cache de cotações e índices. Nunca a coloque numa variável `NEXT_PUBLIC_`. Sem ela, o app funciona, mas as cotações e as taxas param de se atualizar.
   - `BRAPI_TOKEN` é gratuito, gerado em [brapi.dev](https://brapi.dev). Sem ele, as cotações em tempo real ficam indisponíveis (o resto do app funciona normalmente).
   - `GEMINI_API_KEY` é gratuita, gerada em [Google AI Studio](https://aistudio.google.com/apikey). Sem ela, o assistente de aportes (`/assistente`) fica indisponível (o resto do app funciona normalmente).

3. Aplique as migrations de `supabase/migrations/`, na ordem, pelo SQL Editor do Supabase ou pela Supabase CLI.

4. Rode o servidor de desenvolvimento e acesse [http://localhost:3000](http://localhost:3000):

   ```bash
   npm run dev
   ```

Outros comandos: `npm test` (testes), `npm run lint`, `npm run typecheck` e `npm run build`.

### Login com Google (opcional)

Requer um OAuth Client ID no Google Cloud Console e o provider Google habilitado no Supabase (Authentication → Providers → Google), com o redirect URI `https://<seu-projeto>.supabase.co/auth/v1/callback`.

## Estrutura do projeto

```
app/
  (auth)/           páginas públicas de login e cadastro
  (app)/            páginas autenticadas (dashboard, renda variável, renda fixa,
                     assistente, compartilhamento)
  (shared)/         visualização somente leitura de carteiras compartilhadas
                     com o usuário (compartilhado-comigo/[ownerId]/...)
  api/chat/         Route Handler do assistente de aportes (chama o Gemini)
  auth/callback/    troca de código OAuth/e-mail por sessão (Supabase)
components/
  auth/             formulários e botões de autenticação
  layout/           navegação, menu do usuário, tema (claro/escuro)
  investments/      formulários de lançamento, botões de exclusão, gráfico de preço
  sharing/          formulário de compartilhamento e botão de revogar
  chat/             UI do assistente de aportes
  ui/               componentes shadcn/ui (não editar manualmente — regenerar via `npx shadcn add`)
lib/
  actions/          server actions (mutações chamadas pelos formulários)
  data/             leituras no servidor (cotações, snapshot da carteira para o assistente)
  calc/             fórmulas de cálculo (valuation de renda fixa)
  external/         clientes de APIs externas (brapi.dev, Banco Central, Gemini)
  supabase/         clientes Supabase (browser, servidor, proxy de sessão e admin, só no servidor)
supabase/migrations/ schema do banco e políticas de RLS (SQL)
docs/prints/        capturas de tela usadas neste README
```

Os testes (`*.test.ts`, com Vitest) ficam ao lado do código que testam.

## Limitações

- As projeções de renda fixa são estimativas: mantêm a última taxa publicada constante até o vencimento e não descontam impostos.
- As cotações dependem da brapi.dev e podem ter atraso.
- O assistente é uma ferramenta de apoio e organização, não recomendação de investimento.

---

Feito por **Pedro Stevanato** · [LinkedIn](https://www.linkedin.com/in/pehstevanato/) · pehstevanato@gmail.com · Licença [MIT](LICENSE)
