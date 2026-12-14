# Prisma — Documentação Técnica

*Levantamento técnico · base de código atual — commit `2853e53` · branch `main` · 22/10/2026*

Gerenciador de projetos, tarefas e colaboração em equipe com Kanban, lista, subtarefas, comentários com menções, workspaces multiusuário e inteligência artificial contextual (Prisma IA, sobre Gemini). O acesso é restrito a contas corporativas **@px.com.br**, criadas pelo administrador. O backend também envia um **resumo diário de tarefas por e-mail** e expõe um servidor **MCP** (Model Context Protocol) com OAuth 2.1 próprio, permitindo que agentes de IA externos consultem, criem e atualizem projetos, tarefas e subtarefas do workspace do usuário autenticado ([§23](#23-visão-geral-do-mcp)). Este documento descreve exclusivamente o que existe hoje no código-fonte.

| | |
|---|---|
| **Frontend** | React 19 + Vite 6 + TS 5.8 · Exitus Design System 2.0 |
| **Backend** | Express 4 (Node, ESM) |
| **Dados** | Firebase / Firestore |
| **Acesso** | Firebase Auth · somente e-mail/senha @px.com.br |
| **IA** | Gemini (`@google/genai`) |
| **E-mail** | Brevo (padrão) ou Resend, via `server/emailProvider.ts` |
| **Agentes de IA** | MCP · OAuth 2.1 |

## Sumário

**Visão geral** — [01](#01-stack-tecnológico) Stack tecnológico · [02](#02-arquitetura) Arquitetura · [03](#03-estrutura-de-pastas) Estrutura de pastas
**Identidade & acesso** — [04](#04-autenticação) Autenticação · [05](#05-workspaces-membros--permissões) Workspaces & permissões · [06](#06-convites) Convites
**Gestão de trabalho** — [07](#07-projetos--tarefas) Projetos & tarefas · [08](#08-kanban-lista--minhas-tarefas) Kanban, Lista & Minhas Tarefas · [09](#09-subtarefas) Subtarefas · [10](#10-comentários-menções--histórico) Comentários & histórico · [11](#11-status-por-projeto--tags) Status & tags · [11.2](#112-sprints-p-006) Sprints
**Comunicação** — [12](#12-notificações--caixa-de-entrada) Notificações & Inbox · [13](#13-dashboard) Dashboard
**Inteligência & busca** — [14](#14-prisma-ia) Prisma IA · [15](#15-busca-global) Busca global
**Plataforma** — [16](#16-backend--api) Backend & API · [17](#17-firestore-collections--regras) Firestore & regras · [18](#18-e-mails-convites-redefinição-de-senha-e-resumo-diário) E-mails & resumo diário · [19](#19-variáveis-de-ambiente) Variáveis de ambiente
**Operação** — [20](#20-desenvolvimento-local--deploy) Dev local & deploy · [21](#21-principais-fluxos-do-sistema) Fluxos do sistema · [22](#22-observações-técnicas) Observações técnicas
**MCP & automação** — [23](#23-visão-geral-do-mcp) Visão geral do MCP · [24](#24-oauth-21-do-mcp) OAuth 2.1 do MCP · [25](#25-autorização-por-workspace) Autorização por workspace · [26](#26-acesso-a-dados-dataaccessts) Acesso a dados · [27](#27-tools-de-consulta-somente-leitura) Tools de consulta · [28](#28-tools-de-mutação-criação-e-atualização) Tools de mutação · [29](#29-o-que-o-mcp-ainda-não-faz) Fora de escopo hoje

---

## 01. Stack tecnológico

Projeto único em TypeScript/ESM (`"type": "module"`) que combina um SPA React com um servidor Express que serve tanto os assets quanto a API. Versões conforme `package.json`:

| Pacote | Versão | Papel |
|---|---|---|
| react / react-dom | 19.0.1 | UI (sem router — navegação por estado e por `pathname`) |
| vite | 6.2.3 | Build & dev server (middleware mode) |
| typescript | ~5.8.2 | Tipagem, `noEmit: true` |
| @tailwindcss/vite | 4.1.14 | Tailwind CSS 4 via plugin Vite; tokens do design system em `src/index.css` |
| express | 4.21.2 | Servidor HTTP + API REST |
| firebase | 12.18.0 | SDK client (Auth + Firestore) |
| firebase-admin | 14.3.0 | SDK server (verificação de token, links de redefinição de senha, escrita privilegiada) |
| @google/genai | 2.4.0 | Cliente Gemini (usado só no backend) |
| resend | 6.26.0 | Provedor de e-mail alternativo (`EMAIL_PROVIDER=resend`); o Brevo é chamado via `fetch` |
| @modelcontextprotocol/sdk | 1.30.0 | Servidor MCP + provider/rotas OAuth 2.1 (ver §23) |
| zod | 4.6.2 | Validação dos parâmetros de entrada de cada tool MCP |
| jsonwebtoken | 9.0.3 | Assinatura/verificação dos access tokens JWT do OAuth do MCP |
| pkce-challenge | 6.0.0 | Verificação do PKCE (S256) no fluxo OAuth do MCP |
| dotenv | 17.2.3 | Carrega `.env` no servidor e no script de migração |
| tsx / esbuild | 4.21.0 / 0.25.0 | Execução TS em dev / bundling do server em produção |
| lucide-react / motion | 0.546.0 / 12.23.24 | Ícones e animações de interface |

Não há biblioteca de cron: o agendamento do resumo diário usa `setInterval` (§18). Alias de import `@/*` aponta para a raiz do projeto. Testes rodam com `bun test` (`npm run lint` é só `tsc --noEmit`) — cobrem backend (OAuth/MCP, autorização, restrição de domínio, redefinição de senha, resumo diário, e-mail de convite, migração de status) e utilitários/serviços do client (`statusUtils`, `emailDomain`, status por projeto em `dbService`); não há testes de componentes React.

## 02. Arquitetura

Monólito Express: o mesmo processo Node serve o app React (SPA client-side, sem SSR) e a API REST, sempre na porta `3000` (`0.0.0.0`). Em desenvolvimento, o Vite roda em *middleware mode* dentro do próprio Express, com HMR real; em produção, o Express serve os estáticos de `dist/` com fallback de SPA.

```
React SPA  →  Express (server.ts)  →  Firebase, Gemini, Brevo/Resend
Contexts       Serve o build/Vite +      Firestore (dados), Firebase Auth,
(Auth,         rotas /api/*. Verifica    API Gemini (IA) e provedor de
Notification,  ID tokens Firebase,       e-mail — só o backend fala com
Workspace) →   exige @px.com.br e        Gemini e com o provedor.
componentes    reautoriza cada ação
por domínio.   por workspace.
```

### Bootstrap do frontend
`src/main.tsx` escolhe o que renderizar pelo `window.location.pathname`: `/authorize` → `OAuthAuthorizeRoute` (consentimento OAuth do MCP, §24); `/redefinir-senha` → `PasswordResetPage` (§04); qualquer outro caminho → `App`. `App.tsx` aninha os providers `AuthProvider → NotificationProvider → WorkspaceProvider`. Dentro do app não há roteamento por URL: a seção ativa (Painel, Caixa de Entrada, Projetos, Minhas Tarefas, Equipe…) é um estado do *Sidebar*. Dois parâmetros de URL são tratados por `App.tsx`:

- `?inviteToken=` — guardado em `sessionStorage` (`pending_invite_token`), removido da URL com `history.replaceState` e validado para alimentar o contexto do convite (§06).
- `?task=&workspace=` — *deep link* vindo do e-mail de resumo diário; aplicado depois do login e do carregamento dos workspaces, só troca para um workspace do qual o usuário já é membro, e abre a tarefa.

### Modo duplo: Firebase configurado × modo local
Todo o acesso a dados passa por `src/firebase/dbService.ts`, que checa `isFirebaseConfigured()` em cada operação. Sem configuração válida do Firebase (nenhuma env var `VITE_FIREBASE_*` nem config salva localmente), o app inteiro opera em **modo offline**, persistindo tudo em `localStorage` (prefixo `taskflow_data_`). Com o Firebase configurado, leituras e assinaturas em tempo real são feitas **exclusivamente** no Firestore, e erros de escrita de usuários autenticados chegam à UI em vez de caírem silenciosamente para o `localStorage`.

### Segundo consumidor: o servidor MCP
O mesmo processo Express também responde em `POST /mcp` a clientes MCP externos (agentes de IA), autenticados via OAuth 2.1 próprio (nunca pelo Firebase ID Token do SPA). Esse caminho não passa por `dbService.ts` nem pelo modo local: fala diretamente com o Firestore via Firebase Admin. Arquitetura completa em §23.

## 03. Estrutura de pastas

```
src/
├── main.tsx, App.tsx, index.css        # bootstrap do SPA; index.css = tokens do design system
├── contexts/
│   ├── AuthContext.tsx                 # sessão: user, signIn, resetPassword, signOut
│   ├── NotificationContext.tsx         # notificações + toasts
│   └── WorkspaceContext.tsx            # workspace ativo, tarefas, projetos, membros, status, tags…
├── firebase/
│   ├── config.ts                       # init do SDK client
│   ├── authService.ts                  # login, redefinição de senha, restrição de domínio
│   └── dbService.ts                    # TODA a camada de acesso a dados (Firestore + fallback local)
├── services/
│   ├── aiService.ts                    # chamadas a /api/ai/* + fallback heurístico
│   ├── invitationApiService.ts         # chamadas a /api/invitations/*
│   └── oauthAuthorizeApiService.ts     # chamadas a /api/oauth/authorize/*
├── hooks/useTaskStatuses.ts            # status por projeto (useTaskStatuses / useProjectStatuses)
├── types/index.ts                      # interfaces de domínio + INITIAL_STATUS_TEMPLATE
├── utils/
│   ├── statusUtils.ts                  # resolução da lista de status de cada projeto
│   ├── emailDomain.ts                  # regra única @px.com.br (isAllowedEmail)
│   ├── memberName.ts                   # resolveMemberName — nome atual do membro
│   └── dateUtils.ts
└── components/
    ├── auth/        AuthModal, PasswordResetPage, OAuthAuthorizeRoute, OAuthAuthorizePage
    ├── layout/      Sidebar, Header
    ├── dashboard/   DashboardView
    ├── inbox/       InboxView
    ├── projects/    ProjectsOverviewView, ProjectDetailView, ProjectModal, ProjectSummaryAIModal
    ├── tasks/       KanbanBoard, TaskListView, MyTasksView, TaskCalendarView,
    │                TaskModal, TaskDetailModal, StatusSelect, DeleteStatusDialog,
    │                TagPicker, CommentText, MentionAutocomplete
    ├── team/        TeamView, InvitationsList, AcceptInviteModal
    ├── search/      GlobalSearchModal
    ├── workspace/   WorkspaceModal
    └── ui/          Avatar, Badge, Conexoes, ConfirmDialog, EmptyState, Logo, Modal, ProgressBar
```

Fora de `src/`:

```
server.ts                      # Express: rotas /api/*, /mcp, OAuth, SPA, agendador do resumo diário
server/
├── authContext.ts             # verifyAuthToken (exige @px.com.br) e isUidFromAllowedDomain (MCP)
├── emailProvider.ts           # envio via Brevo/Resend (só server-side)
├── emailService.ts            # template e envio do e-mail de convite
├── passwordReset/             # rota de redefinição de senha, rate limiter e template (§04/§18)
├── dailyDigest/               # gerador, template e agendador do resumo diário (§18)
├── migrations/projectStatuses.ts  # migração opcional para status por projeto (§11)
├── dataAccess.ts, workspaceAuthz.ts  # acesso a dados e autorização das tools MCP (§25/§26)
├── oauth/                     # provider OAuth 2.1 do MCP (§24)
└── mcp/                       # servidor e tools MCP (§23)
scripts/migrate-project-statuses.ts   # CLI da migração de status (§11)
```

## 04. Autenticação

Implementada em `src/firebase/authService.ts` e exposta via `useAuth()` (`AuthContext.tsx`: `user, loading, signIn, resetPassword, signOut`). A tela de login (`AuthModal.tsx`) tem só dois modos: **entrar com e-mail e senha** e **esqueci minha senha**. Não há cadastro público, login com Google nem login de demonstração — as contas são criadas pelo administrador no Firebase Authentication, e o rodapé da tela orienta "Acesso exclusivo para contas @px.com.br… Fale com o administrador".

### Restrição de domínio (@px.com.br)
A regra única está em `src/utils/emailDomain.ts` (`ALLOWED_EMAIL_DOMAIN = 'px.com.br'`, `isAllowedEmail()`): domínio exato, sem diferenciar maiúsculas, exatamente um `@` — rejeita `@sub.px.com.br`, `@px.com.br.x` e `@xpx.com.br`. Ela é aplicada em camadas:

| Camada | Onde |
|---|---|
| UI | `AuthModal` valida antes de enviar |
| `authService` | antes de chamar o Firebase; de novo sobre o e-mail que o Firebase autenticou (senão faz `signOut`); em `onAuthStateChanged` (sessões persistidas fora do domínio são encerradas); na sessão local, em `getCurrentUser`, `resetPassword` e `verifyPasswordResetCode` |
| API | `verifyAuthToken` (`server/authContext.ts`) devolve `null` → 401 para tokens fora do domínio — vale para todas as rotas `/api/*` protegidas e para `/api/oauth/authorize/*` |
| MCP | `isUidFromAllowedDomain` recusa tokens OAuth de usuários fora do domínio em `/mcp` (erro JSON-RPC `-32001`, *fail closed*, com cache) |
| Firestore | `isAuthenticated()` em `firestore.rules` exige `request.auth.token.email` casando com `[^@]+@px[.]com[.]br` — o mesmo teste de `emailDomain.test.ts` garante a paridade |

### Redefinição de senha
O envio é feito pelo backend, não pelo `sendPasswordResetEmail` do client:

1. `authService.resetPassword` chama `POST /api/auth/password-reset` com `{ email }`. A UI mostra sempre a mesma mensagem genérica ("Se houver uma conta…").
2. O handler (`server/passwordReset/passwordReset.ts`) aplica limite por IP (5 a cada 15 min → 429), valida o e-mail (string ≤ 254 caracteres, `isAllowedEmail` → senão 400), aplica limite global (60/hora, para preservar a cota diária do Brevo) e **responde 202 imediatamente**, com a mesma mensagem genérica.
3. Depois da resposta — para que nem conteúdo nem tempo revelem se a conta existe — aplica o limite por e-mail (3/hora, excedente descartado em silêncio) e roda `processPasswordResetRequest`: `getUserByEmail` no Admin SDK (conta inexistente, desativada ou fora do domínio → nada é enviado), `generatePasswordResetLink(email)`, extração do `oobCode` e montagem do link próprio `<PASSWORD_RESET_PAGE_URL>?mode=resetPassword&oobCode=…&lang=pt-BR`. O e-mail ("Redefinição de senha - Prisma", válido por 1 hora e de uso único) sai pelo provedor configurado. Os logs mascaram o e-mail e nunca contêm o `oobCode` nem o link.
4. A página `/redefinir-senha` (`PasswordResetPage.tsx`) lê `mode`/`oobCode` uma vez e limpa a URL, valida o código com `verifyPasswordResetCode` (que também revalida o domínio), pede nova senha + confirmação (mínimo 6 caracteres) e chama `confirmPasswordReset` — a senha é trocada na mesma conta (mesmo UID).

Os rate limiters (`rateLimiter.ts`, janela fixa, até 10 mil chaves) ficam **em memória, por instância**.

### Sessão e nome do usuário
`onAuthStateChange` assina `onAuthStateChanged` do Firebase. A cada sessão, `dbService.ensureUserWorkspaceAccess(profile)` sincroniza `users/{uid}` (e-mail, foto, `lastLoginAt`; `createdAt` só na criação) e garante o vínculo ao workspace padrão quando aplicável. **O `displayName` salvo em `users/{uid}` é a fonte de verdade do nome**: ele só é gravado a partir do Firebase Auth quando o documento ainda não tem nome, e o valor salvo substitui o nome do Auth na sessão (é dele que vem o "Olá, …" do Dashboard). Para renomear alguém, basta alterar `users/{uid}.displayName` no Firestore. Mensagens de erro `auth/*` são traduzidas para pt-BR por `formatAuthErrorMessage`.

### Modo local
Sem Firebase configurado, usuários simulados ficam em `localStorage` (`taskflow_registered_users`, sessão em `taskflow_current_user`); o login com senha ≥ 6 caracteres de um e-mail @px.com.br ainda não registrado **cria a conta automaticamente**. A redefinição de senha só confere se o e-mail existe localmente, e a página `/redefinir-senha` informa que o recurso não está disponível nesse ambiente.

## 05. Workspaces, membros & permissões

Um workspace (`id, name, description, ownerId, createdAt, updatedAt`) agrupa projetos, tarefas, membros, status, tags e notificações. `WorkspaceContext.tsx` carrega a lista de workspaces do usuário (`getWorkspaces(uid)` — filtrando por vínculo de membership, nunca por *list* aberto) e, ao trocar o workspace ativo, dispara em paralelo `getMembers / getProjects / getTasks / getTags / getStatuses / getWorkspaceActivityLogs`. Um listener (`dbService.subscribe`) reexecuta essas cargas quando há mudanças no Firestore.

### Nome dos membros
`getMembers` lê `workspaceMembers` e, se nenhum membro for Owner, inclui o dono a partir de `workspaces.ownerId` + `users/{ownerId}`. Em seguida, o `displayName` de cada membro é substituído pelo de `users/{userId}` quando houver. Tarefas, subtarefas, projetos, comentários e o histórico guardam uma cópia do nome do momento em que foram salvos (`assigneeName`, `creatorName`, `leadName`, `userName`); `resolveMemberName` (`src/utils/memberName.ts`) exibe o nome atual do membro e só usa a cópia quando a pessoa não está mais no workspace. Assim, uma renomeação em `users/{uid}` aparece em todo o app, inclusive em tarefas antigas.

### Papéis
`WorkspaceRole`: **Owner**, **Admin**, **Member**, **Viewer** — rotulados em pt-BR (`ROLE_LABELS`: Proprietário / Admin / Membro / Visualizador) mas gravados em inglês no Firestore, para casar com `firestore.rules`. O papel efetivo do usuário é calculado no client: `ownerId === user.uid` vence sempre como Owner; caso contrário, busca-se o registro em `workspaceMembers` (por `userId` ou `email`), com Viewer como padrão se não encontrado.

| Capacidade | Owner | Admin | Member | Viewer |
|---|---|---|---|---|
| Excluir workspace | ✓ | — | — | — |
| Gerenciar membros / convites | ✓ | ✓* | — | — |
| Criar/editar projetos, tarefas, status, tags | ✓ | ✓ | ✓ | — |
| Excluir projetos | ✓ | ✓ | — | — |
| Ler dados do workspace | ✓ | ✓ | ✓ | ✓ |

\* Admin não pode promover a Owner nem rebaixar/remover o Owner (imposto tanto pela UI de `TeamView.tsx` quanto pelas regras do Firestore, ver §17). No frontend, os gates explícitos são `canManageTeam` (Owner/Admin) em `TeamView.tsx`, o gerenciamento de colunas do Kanban (Owner/Admin/Member) e o gerenciamento de tags (todos exceto Viewer); as demais restrições são impostas pelas regras do Firestore.

## 06. Convites

Gerenciados inteiramente pelo backend Express — as regras do Firestore bloqueiam `create/update/delete` de `workspaceInvitations` no client, então todo o ciclo de vida passa pelas rotas `/api/invitations/*` usando o Firebase Admin SDK.

**Fluxo — Convite de membro**
1. **Criação** — `TeamView` chama `POST /api/invitations` com e-mail, papel e Bearer token. O backend valida que o solicitante é Owner/Admin, gera um token, grava o *hash* em `workspaceInvitations` (`status: 'pending'`) e, se solicitado ("Enviar por e-mail"), envia o convite pelo provedor de e-mail. Com "Gerar link de convite" nenhum e-mail é enviado; nos dois casos o link é exibido para cópia.
2. **Validação pública do link** — O convidado abre `?inviteToken=`; `GET /api/invitations/validate` (sem auth) retorna metadados (workspace, convidante, papel, e-mail). Deslogado, o `AuthModal` mostra um banner "Convite" e pré-preenche o e-mail ("Faça login com o e-mail do convite para continuar") — não há opção de cadastro, então a conta do convidado precisa já ter sido criada pelo administrador.
3. **Aceite** — Logado, o usuário vê o `AcceptInviteModal`. Se o e-mail da sessão for diferente do convite, o modal oferece trocar de conta. `POST /api/invitations/accept` exige **e-mail verificado** no Firebase Auth e e-mail igual ao do convite, e roda uma transação atômica: valida status/expiração, cria o documento em `workspaceMembers` (nome = `displayName` do Auth ou prefixo do e-mail) e marca o convite como `accepted`. O app então troca para o workspace.
4. **Reenvio / cancelamento** — `POST /api/invitations/:id/resend` gera novo token (validade de 7 dias) e reenvia o e-mail (incrementa `resendCount`); o link novo é sempre exibido no modal, mesmo se o e-mail falhar (o link anterior deixa de valer). `POST /api/invitations/:id/cancel` marca `status: 'cancelled'`. Ambos restritos a Owner/Admin.

> **Atenção:** como o app não envia mais e-mail de verificação, as contas criadas pelo administrador precisam ter `emailVerified = true` no Firebase Auth para conseguir aceitar convites. A criação de convite também não restringe o domínio do convidado: um convite para e-mail fora de @px.com.br é criado, mas nunca poderá ser aceito.

## 07. Projetos & tarefas

### Projetos
`Project`: `id, workspaceId, name, description, color, leadId, leadName?, memberIds[], status, priority, startDate?, dueDate?, createdAt, updatedAt?`. `ProjectStatus` (status do **projeto**, não das tarefas) é fechado: *Planejamento · Em andamento · Em pausa · Concluído · Cancelado*. UI em `src/components/projects/`: listagem (`ProjectsOverviewView`), criação/edição (`ProjectModal`) e detalhe (`ProjectDetailView`, com o Kanban do projeto e o botão "Resumo Prisma IA"). CRUD via `WorkspaceContext` (`createProject/updateProject/deleteProject`). `createProject` grava o projeto e sua lista inicial de status de tarefa na mesma `writeBatch` (§11); excluir um projeto remove localmente as tarefas com aquele `projectId`.

### Tarefas
`Task`: `id, workspaceId, projectId, title, description, assigneeId?/Name?/Photo?, creatorId, creatorName?, collaboratorIds[], status (nome de um status do projeto), priority, createdAt, startDate?, dueDate?, completedAt?, tags[], subtasksCount, completedSubtasksCount, progress (0–100), attachments?[]`. `PriorityLevel`: *Baixa · Média · Alta · Urgente*.

- **Criação** (`TaskModal.tsx`): projeto, título, descrição, status (`StatusSelect`, padrão = status inicial do projeto), prioridade — com botão "IA Sugerir" —, responsável, datas e tags (`TagPicker`).
- **Detalhe/edição** (`TaskDetailModal.tsx`): auto-save por campo (`handleFieldChange → updateTask`); abas de Subtarefas, Comentários, Anexos e Histórico; ações de duplicar (`duplicateTask`) e excluir.
- `progress`, `subtasksCount` e `completedSubtasksCount` são **derivados** das subtarefas — recalculados no `dbService` a cada criação/toggle/remoção, nunca editados manualmente.
- Nomes de responsável e criador são exibidos com `resolveMemberName` (§05).

## 08. Kanban, Lista & Minhas Tarefas

Todas as telas usam o hook `useTaskStatuses()` (`src/hooks/useTaskStatuses.ts`), que resolve a lista de status **de cada projeto** (§11) e expõe `names` (união dos status de todos os projetos, na ordem das colunas — usada em filtros do workspace inteiro), `forProject(projectId)` (`list, names, doneStatus, initialStatus, isDone, colorOf`) e `isTaskDone(task)` (avalia cada tarefa contra a lista do próprio projeto). `useProjectStatuses(projectId)` devolve o escopo de um projeto.

- **Kanban** (`KanbanBoard.tsx`, dentro do `ProjectDetailView`): uma coluna por status do projeto, na ordem salva; drag-and-drop de tarefas chama `onUpdateTaskStatus`. Owner/Admin/Member gerenciam as colunas: arrastar para reordenar, duplo clique para renomear e menu com "Definir como status inicial", "Definir como status de conclusão" e "Excluir status".
- **Lista** (`TaskListView.tsx`): dentro de um projeto usa os status dele; na visão geral usa a união. O dropdown de cada linha usa os status do projeto da tarefa. Há filtros de projeto, prioridade, responsável, tag, busca textual, atrasadas/concluídas, ordenação e edição inline de status/prioridade.
- **Minhas Tarefas** (`MyTasksView.tsx`): tarefas do usuário logado (por `assigneeId`); o toggle de conclusão alterna entre o status inicial e o de conclusão do projeto da tarefa.
- **Calendário** (`TaskCalendarView.tsx`): tarefas por data, sem depender de status.

`StatusSelect.tsx` recebe o `projectId`, lista os status do projeto (mais o valor atual da tarefa, se ele não estiver na lista) e oferece "+ Criar novo status…", que cria o status **naquele projeto**.

## 09. Subtarefas

`Subtask`: `id, taskId, workspaceId, projectId, title, status ('Pendente' | 'Concluído'), assigneeId?, assigneeName?, dueDate?, priority?, createdAt`. Subtarefas não usam os status personalizados: seu status continua fixo.

- **Manual**: `handleAddSubtask → dbService.createSubtask`.
- **Por IA**: no card "Prisma IA" da aba Subtarefas, o botão **"Sugerir Subtarefas"** chama `aiService.generateSubtasks(título, descrição, projeto)` e popula "Sugestões da IA"; o usuário aceita uma (`handleAcceptAISubtask`) ou todas (`handleAcceptAllAISubtasks`) — cada aceite vira uma chamada normal a `createSubtask`.

Toda mutação real de subtarefa (`createSubtask`, `toggleSubtask`, `deleteSubtask`) recalcula `subtasksCount / completedSubtasksCount / progress` na tarefa-pai e registra uma entrada em `ActivityLog`. `updateSubtask` (client SDK) permite editar apenas título, prioridade, responsável e prazo.

## 10. Comentários, menções & histórico

### Comentários
`TaskComment`: `id, taskId, workspaceId, userId, userName, userPhoto?, text, createdAt` — texto sempre armazenado como string simples. A formatação (negrito/itálico/sublinhado/lista) é aplicada como marcadores de texto (`**negrito**`, `__sublinhado__`, `*itálico*`, `- item`) via toolbar em `TaskDetailModal.tsx`, e reconstruída em nós React por `CommentText.tsx` — nunca via `dangerouslySetInnerHTML`. Links `http(s)://` também são detectados e renderizados como âncoras. O autor é exibido com o nome atual (`resolveMemberName`).

### Menções
Ao digitar `@algo`, `MentionAutocomplete` sugere membros reais do workspace. Ao publicar, `extractMentionedMemberIds` identifica quem foi citado — **incluindo o Owner, sem exceção** — e dispara uma notificação tipo `mention` para cada mencionado (exceto o autor) via `dbService.createNotification`.

### Histórico (Activity Log)
`ActivityLog`: `id, taskId, workspaceId, userId, userName, action, details, createdAt` — gravado internamente (`_logActivity`) a cada subtarefa criada/editada/concluída/removida e a cada comentário adicionado/removido. Lido por tarefa (aba "Histórico") e por workspace inteiro (`getWorkspaceActivityLogs`, alimenta o card "Atividade da Equipe" do Dashboard). Nos dois lugares o nome exibido é o atual do membro.

## 11. Status por projeto & tags

### Status de tarefa por projeto
Cada projeto tem sua própria lista de status de tarefa, guardada na coleção `statuses`:

`StatusItem { id, workspaceId, projectId?, name, color, order?, isDone?, isDefault? }` — sem `projectId`, o documento pertence à lista legada do workspace (anterior aos status por projeto). `Task.status` guarda o **nome** do status.

- **Lista inicial** — todo projeto novo recebe `INITIAL_STATUS_TEMPLATE` (`src/types/index.ts`): *Backlog · A fazer (inicial) · Em andamento · Em revisão · Concluído (conclusão)*, com `order` 0–4. Vale tanto para projetos criados pela UI quanto por `create_project` no MCP.
- **Papéis, não nomes** — nenhum nome é regra de negócio. O status de **conclusão** é o marcado com `isDone` e o **inicial** é o marcado com `isDefault` (na falta dele, o primeiro status não concluído). Uma tarefa está concluída quando seu status tem `isDone` na lista do **próprio projeto** — o mesmo critério é usado no Dashboard, na Lista, em Minhas Tarefas e no resumo diário do servidor. Um projeto pode ficar sem status de conclusão.
- **Projetos antigos** — `resolveProjectStatuses` (`src/utils/statusUtils.ts`): se o projeto já tem lista própria (algum documento com `order`), usa os documentos dele ordenados; senão, herda a lista legada do workspace, com IDs determinísticos por projeto. Em ambos os casos, status usados por tarefas do projeto mas sem documento entram no fim da lista. A cópia herdada só é gravada (`ensureProjectStatuses`) na primeira alteração feita pelo usuário — abrir o quadro não escreve nada.

Operações em `dbService` (expostas sem `workspaceId` pelo `WorkspaceContext`):

| Função | Comportamento |
|---|---|
| `createStatus(ws, projectId, name, color)` | Duplicata (sem diferenciar maiúsculas) devolve o existente; senão cria `status_<ts>` no fim da lista |
| `renameStatus` | Recusa conflito de nome e move as tarefas do projeto para o novo nome |
| `reorderStatuses(ws, projectId, ids)` | Regrava `order` |
| `setStatusRole(ws, projectId, id, 'isDone' \| 'isDefault')` | Papel exclusivo: desmarca o anterior |
| `deleteStatus(ws, projectId, id, opções)` | Não exclui o último status; se houver tarefas nele, exige o destino delas; se for o inicial, exige novo inicial; se for o de conclusão, novo de conclusão é opcional |

As alterações que mexem em tarefas usam `writeBatch` em lotes de 450. `DeleteStatusDialog.tsx` é a UI da exclusão: "Mover tarefas para…", escolha do novo status inicial e/ou de conclusão (com a opção "Nenhum", que mostra um aviso) e botão "Mover e excluir" — **tarefas nunca são excluídas**.

### Migração opcional
`scripts/migrate-project-statuses.ts` (lógica em `server/migrations/projectStatuses.ts`) grava, para cada projeto ainda sem lista própria, exatamente a lista que ele já exibe (herdada + status usados pelas tarefas), um batch por projeto. Só **adiciona** documentos em `statuses`: não altera tarefas, não mexe na lista legada e pula projetos já inicializados. É opcional, porque o app faz o mesmo na primeira alteração de status de cada projeto.

```
$ npx tsx scripts/migrate-project-statuses.ts [--workspace=<id>]          # simulação (padrão)
$ npx tsx scripts/migrate-project-statuses.ts --apply [--workspace=<id>]  # grava
```

Credenciais: `FIREBASE_SERVICE_ACCOUNT_KEY` ou Application Default Credentials; projeto: `VITE_FIREBASE_PROJECT_ID`, `FIREBASE_PROJECT_ID` ou `tasks-exitus`. Recomenda-se exportar o Firestore antes de rodar com `--apply`.

### Tags
`TagItem { id, workspaceId, name, color }`, na coleção `tags`, atribuídas à tarefa por `TagPicker.tsx` (seleção múltipla, `Task.tags[]` guarda os nomes). O próprio `TagPicker` tem um modo de gerenciamento (todos exceto Viewer) que mostra quantas tarefas usam cada tag e permite excluí-la, com confirmação: `dbService.deleteTag` remove o nome da tag de `tags[]` de todas as tarefas do workspace (lotes de 450) e apaga o documento da tag. `createTag` evita duplicatas sem diferenciar maiúsculas e, para usuários autenticados, propaga erros do Firestore em vez de cair para o `localStorage`.

## 11.1 Fluxo de etapas (P-002)

Cada projeto pode ter **vários fluxos de etapas** (ex.: "Post" e "Campanha", com responsáveis diferentes por etapa) — botão **Fluxo de etapas** no cabeçalho do projeto; só gerente do projeto (`leadId`), Admins e Proprietário configuram. Cada fluxo fica em `/projectWorkflows/{id}` (`name`, `enabled`, etapas em ordem — `stages`, cada uma ligada a um papel — e papéis — `roles`, lista ordenada de pessoas: **o primeiro é o titular** e recebe as tarefas). Ao criar a tarefa escolhe-se o fluxo (o primeiro ativo vem sugerido) ou **Sem fluxo**; o gerente pode trocar o fluxo depois (a tarefa recomeça na etapa 1 do novo). O estado de cada tarefa fica em `Task.workflow` (`workflowId`, `stageId`, `state` = `in_progress | adjustment | awaiting_review | done`, `revision`, `participantIds`, `adjustment`). Documentos do formato anterior (um fluxo por projeto, id = projectId, sem `workflowId` na tarefa) continuam funcionando.

**Subtarefas:** tarefa num fluxo não tem subtarefas — as etapas fazem esse papel, e o progresso é `etapas concluídas ÷ total`. Tarefas sem fluxo continuam com subtarefas. Subtarefas já gravadas não são apagadas. Na janela da tarefa, o painel do fluxo fica abaixo da descrição.

**Etapa e status são independentes:** a coluna do Kanban continua livre, exceto a de conclusão — a tarefa só é concluída pela última etapa (ou por "Concluir fora do fluxo", do gerente). Tirar a tarefa da coluna de conclusão a reabre na última etapa, com o titular dela, e limpa os dados de conclusão.

| Ação | Quem pode |
|---|---|
| Concluir etapa | Responsável atual, gerente, Admin, Proprietário |
| Pedir ajuste (para uma etapa anterior, com descrição) | Quem já trabalhou na tarefa, gerente, Admin, Proprietário |
| Ajuste feito | Responsável pelo ajuste, gerente, Admin, Proprietário |
| Aprovar / pedir novo ajuste (só tarefas antigas aguardando conferência) | Quem pediu o ajuste, gerente, Admin, Proprietário |
| Mover de etapa, trocar responsável, trocar/tirar o fluxo da tarefa, concluir fora do fluxo, configurar | Gerente, Admin, Proprietário |

Depois do ajuste feito, a tarefa **segue o fluxo normalmente** a partir da etapa ajustada: vai para a próxima etapa (com o titular dela), e não volta direto para quem pediu. Quem pediu recebe uma notificação de que o ajuste foi feito. Tarefas antigas que ficaram em `awaiting_review` (regra anterior) ainda podem ser aprovadas ou receber novo ajuste. Trocar a ordem de um papel transfere para o novo titular as tarefas abertas que estavam com o anterior (não as aguardando conferência nem as reatribuídas manualmente). Desativar o fluxo tira as tarefas do fluxo.

**Validação no servidor.** As regras ficam em `src/utils/workflow.ts` (sem acesso a banco, com testes). Toda gravação passa pelo servidor — `POST /api/projects/:projectId/workflows` (criar), `PUT`/`DELETE /api/projects/:projectId/workflows/:workflowId` (editar; excluir só se nenhuma tarefa usa o fluxo) e `POST /api/tasks/:taskId/workflow` (`{ action, payload, expectedRevision }`, em transação; revisão desatualizada → 409) — implementado em `server/workflow/service.ts`, que também é usado pelo MCP. Cada transição grava um registro no histórico (`kind: 'workflow'`, com quem agiu e em que condição) e notificações do tipo `workflow`. As regras do Firestore impedem o app de gravar `workflow` e `projectWorkflows` e, em tarefa do fluxo, o responsável e os dados de conclusão.

> **Limitação conhecida:** o campo `status` de tarefas do fluxo continua gravável pelo app, porque renomear ou excluir um status reescreve as tarefas no cliente. O app sempre manda as mudanças de coluna para o servidor; uma gravação direta forçada mudaria só a coluna, sem registrar conclusão nem mexer na etapa.

No **modo local** (sem Firebase) as mesmas regras rodam no navegador, só para demonstração e testes.

## 11.2 Sprints (P-006)

Item **Sprints** no menu lateral: planejamento e acompanhamento das demandas de **todos os projetos** num só lugar. Os projetos são os setores — não há cadastro paralelo; qualquer projeto do workspace (inclusive os criados depois) pode entrar numa sprint.

**Modelo de dados.** A sprint é só planejamento: `/sprints/{id}` guarda `name`, `description` (objetivo), `startDate`/`endDate` (datas de calendário), `creatorId`/`creatorName`, `participantIds`, `projectIds` (projetos envolvidos) e o encerramento (`closedAt`, `closedById`, `closedByName`). **Não existe coleção de tarefas da sprint**: as demandas são as tarefas reais com `Task.sprintId` = id da sprint. Por isso o progresso, as concluídas, as pendentes e as atrasadas são sempre calculados das tarefas (nada é copiado) e qualquer mudança feita no projeto aparece na sprint na hora. Uma tarefa está em no máximo uma sprint.

**Fase:** encerrada (`closedAt`) → planejada (hoje antes do início) → em andamento. Não há dias fixos; depois da data de encerramento a sprint mostra "Período terminou" até alguém encerrar.

**Demandas.** "Nova demanda" abre a mesma janela de nova tarefa (projeto, responsável, prioridade, prazo, tags, fluxo de etapas…): a tarefa é criada no projeto pelo caminho normal e, em seguida, o servidor grava o vínculo. Se o vínculo falhar, a tarefa continua no projeto e o usuário é avisado. "Adicionar existente" vincula tarefas já criadas, sem duplicá-las (tarefas que já estão em outra sprint aparecem bloqueadas — use "Mover para outra sprint"). Uma demanda de um projeto que ainda não estava na sprint inclui esse projeto nos envolvidos. Os detalhes da sprint agrupam as demandas por projeto, com filtros Todas/Pendentes/Concluídas/Atrasadas; clicar abre a tarefa original.

**Remover, transferir, encerrar, excluir.** Remover da sprint só limpa o `sprintId` (a tarefa fica no projeto com tudo o que tinha). "Mover para outra sprint" troca o vínculo de uma tarefa não concluída. Encerrar permite transferir, na mesma transação, as pendências escolhidas para uma sprint planejada ou em andamento; as concluídas ficam registradas na sprint encerrada. Sprint encerrada não recebe demandas, mas pode ser reaberta. Excluir a sprint limpa os vínculos das tarefas e apaga só o documento da sprint. Cada vínculo, remoção e transferência grava um registro no histórico da tarefa ("Adicionou à sprint", "Removeu da sprint", "Transferiu de sprint").

| Ação | Quem pode |
|---|---|
| Ver sprints e demandas | Qualquer membro do workspace |
| Criar sprint | Member, Admin, Proprietário (não Viewer) |
| Editar, adicionar/remover/transferir demandas, encerrar, reabrir, excluir | Quem criou a sprint, Admin, Proprietário |

Participantes acompanham a sprint e trabalham nas tarefas normalmente nos projetos.

**Validação no servidor.** As regras ficam em `src/utils/sprints.ts` (sem acesso a banco, com testes) e toda gravação passa por `server/sprints/service.ts` (rotas em `server/sprints/routes.ts`, tabela no §16). Vínculos e encerramento rodam em transação e relêem a tarefa dentro dela, então duas pessoas agindo ao mesmo tempo nunca deixam uma tarefa em duas sprints. As regras do Firestore deixam `/sprints` só para leitura dos membros e impedem o app de gravar `sprintId` (na criação da tarefa ele precisa estar vazio). No **modo local** as mesmas regras rodam no navegador.

## 12. Notificações & Caixa de Entrada

`AppNotification { id, userId, workspaceId, title, message, type, taskId?, projectId?, read, createdAt, createdBy? }`. `NotificationType`: `assignment`, `project_added`, `comment`, `mention`, `deadline_near`, `overdue`, `task_completed`.

`NotificationContext.tsx` assina `dbService.subscribeToNotifications(uid, …)` em tempo real (não é *polling*) e expõe `notifications`, `unreadCount`, `markAsRead / markAllAsRead / deleteNotification / clearNotifications`, além de uma fila de *toasts* (`showToast`, auto-dismiss em 4s) usada em todo o app.

`InboxView.tsx` renderiza a caixa de entrada com `TYPE_META` mapeando cada tipo a ícone/cor, seções "Não lidas"/"Lidas", destaque extra para menções e ações em lote (marcar todas como lidas, limpar tudo).

> Distinção importante: notificações são pessoais (por `userId`); `activityLogs` é a trilha de atividade do workspace inteiro, exibida separadamente no Dashboard. Notificações in-app não geram e-mail — o único e-mail recorrente é o resumo diário (§18).

## 13. Dashboard

`DashboardView.tsx` consome apenas dados já carregados (`useWorkspace()`, `useAuth()`, `useTaskStatuses()`) — nenhuma consulta própria ao Firestore. Conclusão e atraso usam `isTaskDone` (status de conclusão do projeto de cada tarefa).

- **Boas-vindas**: banner "Painel da Equipe" com "Olá, <primeiro nome>!" (do `displayName` da sessão, §04), o nome do workspace e o botão "Nova tarefa". Decorado com o grafismo `Conexoes`.
- **3 métricas**: Projetos Ativos, Tarefas Pendentes e Atrasadas.
- **Minhas Tarefas Ativas**: até 6 tarefas do usuário não concluídas, ordenadas por prazo, com toggle de conclusão inline (status inicial ↔ status de conclusão do projeto).
- **Atividade da Equipe**: últimos 5 `activityLogs`, com nome atual, foto e título da tarefa resolvidos localmente.
- **Distribuição por Status**: contagem por nome de status, usando a união dos status de todos os projetos — status personalizados aparecem.
- **Distribuição por Prioridade**: Urgente, Alta, Média, Baixa.
- **Projetos do Workspace**: um card por projeto com status, descrição e progresso (tarefas concluídas / total).

> Não existe mais card de insight de IA no Dashboard.

## 14. Prisma IA

Integração real com o Gemini, executada **somente no backend** — a chave `GEMINI_API_KEY` nunca chega ao client. Na interface, o recurso se chama "Prisma IA".

| Rótulo na UI | Onde aparece | Rota chamada |
|---|---|---|
| "Resumo Prisma IA" | ProjectDetailView → ProjectSummaryAIModal | `/api/ai/summarize-project` |
| Card "Prisma IA" + "Sugerir Subtarefas" | TaskDetailModal (aba Subtarefas) | `/api/ai/subtasks` |
| "IA Sugerir" (prioridade) | TaskModal | `/api/ai/suggest-priority` |
| "✨ Estruturar com IA" (descrição) | TaskDetailModal | `/api/ai/task-description` |

Todas as rotas `/api/ai/*` exigem **Bearer token** (`verifyAuthToken`, 401 sem token ou fora de @px.com.br). `src/services/aiService.ts` chama essas rotas via `fetch` e, em caso de falha de rede, retorna um *fallback* heurístico local para manter a UI responsiva. No servidor, `getAIClient()` inicializa o `GoogleGenAI` preguiçosamente; sem `GEMINI_API_KEY`, toda rota responde com heurística (`source: 'heuristic'`) sem tentar a API. Com a chave, o prompt (em português, pedindo JSON puro) é enviado com `model: 'gemini-flash-latest'` e `config.responseMimeType: 'application/json'`; a resposta é parseada com `JSON.parse` (`source: 'gemini'`). Erros de chamada caem em `source: 'fallback'`. Não há uso de `responseSchema` — a validação do formato é só via instrução textual do prompt.

## 15. Busca global

`GlobalSearchModal.tsx` é 100% client-side, sem nenhuma consulta ao Firestore: filtra em memória os arrays já carregados pelo `WorkspaceContext` (`projects, tasks, members, tags`) com `.includes()` case-insensitive sobre nome/descrição (projeto), título/descrição (tarefa), nome/e-mail (membro) e nome (tag). Resultados agrupados por categoria com contagem; cada item navega direto para o modal/view correspondente.

## 16. Backend & API

`server.ts` inicializa o Firebase Admin (`FIREBASE_SERVICE_ACCOUNT_KEY` ou Application Default Credentials) e expõe as rotas abaixo. Rotas protegidas leem `Authorization: Bearer <idToken>`; `verifyAuthToken` (`server/authContext.ts`) valida o token e **recusa e-mails fora de @px.com.br**. Autorização por workspace nunca confia no cliente — `verifyWorkspaceAdminOrOwner()` sempre revalida o papel contra o Firestore.

| Método | Rota | Proteção | Função |
|---|---|---|---|
| POST | `/api/auth/password-reset` | pública · rate limit (IP, e-mail, global) | envia o e-mail de redefinição de senha (§04) |
| GET | `/api/health` | pública | status + se `GEMINI_API_KEY` está configurada |
| GET | `/api/config/firebase` | pública | expõe a config pública do Firebase client |
| GET | `/api/invitations/validate` | pública | valida token de convite (hash SHA-256) |
| POST | `/api/invitations` | Bearer · Owner/Admin | cria (ou renova) convite; e-mail opcional |
| POST | `/api/invitations/accept` | Bearer · e-mail verificado | aceita convite (transação atômica) |
| POST | `/api/invitations/:id/cancel` | Bearer · Owner/Admin | cancela convite pendente |
| POST | `/api/invitations/:id/resend` | Bearer · Owner/Admin | novo token + reenvio de e-mail |
| POST | `/api/workspaces/ensure-owner` | Bearer · dono padrão | garante workspace/membro Owner padrão |
| POST | `/api/daily-digest/run` | Bearer `DAILY_DIGEST_CRON_SECRET` | executa o resumo diário (§18) |
| POST | `/api/ai/subtasks` | Bearer | Gemini/heurística — gera subtarefas |
| POST | `/api/ai/summarize-project` | Bearer | Gemini/heurística — resumo de projeto |
| POST | `/api/ai/suggest-priority` | Bearer | Gemini/heurística — sugere prioridade |
| POST | `/api/ai/task-description` | Bearer | Gemini/heurística — gera/melhora descrição |
| GET | `/api/oauth/authorize/details` | Bearer (Firebase ID Token) | valida client_id/redirect_uri/PKCE e devolve dados para a tela de consentimento OAuth |
| POST | `/api/sprints` | Bearer · Member+ | cria uma sprint (§11.2) |
| PUT · DELETE | `/api/sprints/:sprintId` | Bearer · criador/Admin/Owner | edita · exclui (limpa os vínculos; tarefas ficam) |
| POST | `/api/sprints/:sprintId/close` · `/reopen` | Bearer · criador/Admin/Owner | encerra (com transferência opcional das pendências) · reabre |
| POST · DELETE | `/api/sprints/:sprintId/tasks` · `/tasks/:taskId` | Bearer · criador/Admin/Owner | vincula tarefas (`{ taskIds }`) · remove o vínculo |
| POST | `/api/sprints/:sprintId/transfer` | Bearer · criador/Admin/Owner nas duas sprints | transfere pendências (`{ toSprintId, taskIds }`) |
| POST | `/api/oauth/authorize/decision` | Bearer (Firebase ID Token) | aprova/recusa o consentimento; se aprovado, emite o authorization code |

As rotas de IA respondem 200 com um `source` indicando a origem (`gemini | heuristic | fallback`) — a API nunca quebra a UI por falta de chave ou erro do modelo. As duas rotas `/api/oauth/authorize/*` só existem quando o Firestore Admin está configurado (ver §24); nesse caso o servidor também expõe, **fora** do prefixo `/api`, `POST /mcp` (protocolo MCP em si), `/register` (DCR), `/token` e as rotas de metadata `/.well-known/oauth-authorization-server` e `/.well-known/oauth-protected-resource` — todas detalhadas em §23–§24.

Na inicialização, o servidor chama `ensureDefaultWorkspaceAndOwner` e, se o resumo diário estiver habilitado, inicia seu agendador (§18).

## 17. Firestore: collections & regras

Config do client (`src/firebase/config.ts`) vem das env vars `VITE_FIREBASE_*` ou de um config salvo em `localStorage` (tela de setup manual); sem nenhum dos dois, `isFirebaseConfigured()` retorna `false` e o app cai no modo local (§02).

Em todas as regras, "autenticado" (`isAuthenticated()`) significa **logado com e-mail @px.com.br** — contas de outros domínios não leem nem escrevem nada.

| Collection | Campos principais | Leitura | Escrita (client) |
|---|---|---|---|
| users | uid, email, displayName, photoURL, createdAt, lastLoginAt, dailyDigest? | qualquer autenticado | só o próprio usuário; delete bloqueado |
| workspaces | name, description, ownerId | membros (get; list bloqueado) | create: ownerId=self · update: Admin/Owner (ownerId imutável) · delete: Owner |
| workspaceMembers | workspaceId, userId, email, displayName, role, joinedAt | o próprio ou membros do workspace | create: só bootstrap do Owner (`{ws}_{uid}`) — demais via backend · update: Admin/Owner, só displayName/photoURL/role, nunca de/para Owner · delete: Admin/Owner ou o próprio, nunca o Owner |
| workspaceInvitations | email, role, status, tokenHash, expiresAt | Admin/Owner | bloqueada — só backend (Admin SDK) |
| projects | name, status, priority, memberIds | membros | create/update: Member+ · delete: Admin/Owner |
| tasks | title, status, priority, assigneeId, tags[], workflow?, sprintId? | membros | create: Member+ com creatorId=self, sem `workflow`/`sprintId` · update: Member+ (creatorId imutável; `workflow` e `sprintId` só pelo servidor) · delete: criador ou Admin/Owner |
| sprints | workspaceId, name, startDate, endDate, creatorId, participantIds, projectIds, closedAt | membros | bloqueada — só backend (§11.2) |
| subtasks | taskId, title, status | membros | Member/Admin/Owner (taskId imutável) |
| comments | taskId, userId, text | membros | criar: Member+ · editar: autor · excluir: autor ou Admin/Owner |
| tags | workspaceId, name, color | membros | Member/Admin/Owner |
| statuses | workspaceId, projectId?, name, color, order, isDone, isDefault | membros | Member/Admin/Owner; na criação, o `projectId` precisa ser de um projeto do mesmo workspace; `projectId` imutável |
| notifications | userId, type, read, createdBy | só o destinatário | self ou outro membro do mesmo workspace |
| activityLogs | taskId, userId, action, details | membros | create: Member+ com userId=self · update/delete: bloqueados (append-only) |

Regras em `firestore.rules` (raiz do repo). Há um `firestore.indexes.json` no repositório (vazio/mínimo); não há `storage.rules`. Funções auxiliares: `isAuthenticated` (com o domínio), `isUser`, `isWorkspaceMember`, `getMemberRole`, `isWorkspaceOwner`, `isWorkspaceAdminOrOwner`, `canWriteInWorkspace` (Owner/Admin/Member — exclui Viewer) e `statusProjectMatchesWorkspace`.

> `workspaceId` é imutável em updates em todas as coleções de domínio; Owner nunca pode ser removido de `workspaceMembers` nem rebaixado por um Admin.

> **Info:** as coleções só de servidor — `oauthClients`, `oauthAuthorizationCodes`, `oauthRefreshTokens` (OAuth do MCP, §24) e `dailyDigestDeliveries` (resumo diário, §18) — não têm entrada em `firestore.rules`. Sem uma regra `match` correspondente, o Firestore nega leitura/escrita a qualquer cliente não-Admin; só o backend, via Firebase Admin, acessa essas coleções.

## 18. E-mails: convites, redefinição de senha e resumo diário

`server/emailProvider.ts` é a camada de envio compartilhada: `getConfiguredEmailProvider()` lê `EMAIL_PROVIDER` (`brevo`, padrão, ou `resend`), `EMAIL_PROVIDER_API_KEY` e `EMAIL_FROM` (só no backend). O Brevo é chamado via `fetch` em `https://api.brevo.com/v3/smtp/email`. O plano gratuito do Brevo (300 e-mails/dia) é compartilhado entre os três tipos de e-mail.

| E-mail | Template | Quando |
|---|---|---|
| Convite | `server/emailService.ts` | criação com envio e reenvio de convite (§06) |
| Redefinição de senha | `server/passwordReset/template.ts` | "Esqueci minha senha" (§04) |
| Resumo diário | `server/dailyDigest/template.ts` | dias úteis, no horário de cada usuário |

**Convite** — `sendInvitationEmail(params)` é chamado ao criar um convite com envio habilitado e ao reenviar. Se o envio falhar, o convite **permanece válido** — a API responde 502 com o `inviteUrl`, e a tela de equipe exibe o link para cópia.

### Resumo diário
Cada usuário recebe um e-mail ("Seu Resumo de Tarefas — <data> | Prisma") só com as tarefas e subtarefas **atribuídas a ele**, em workspaces dos quais ainda é membro, nas seções *Atrasados*, *Vencem hoje*, *Próximos itens* (7 dias) e *Em andamento* (sem prazo ou prazo além de 7 dias) — até 15 itens por seção (50 em *Em andamento*). Tarefa concluída = status com `isDone` no projeto; subtarefa concluída = `'Concluído'`. Os itens têm *deep link* `?task=&workspace=` e o botão "Abrir o Prisma" leva a `PUBLIC_APP_URL`. Sem nada pendente, nenhum e-mail é enviado.

- **Quando** — fuso `America/Sao_Paulo`, segunda a sexta, a partir da hora preferida do usuário (padrão 8h).
- **Como** — `server/dailyDigest/scheduler.ts`: `setInterval` a cada 15 min (e uma vez ~1 min após o boot), com trava contra execuções sobrepostas. Só é iniciado se `DAILY_DIGEST_ENABLED=true` e houver Firestore e provedor de e-mail configurados. Percorre todos os documentos de `users`; o endereço vem do Firebase Auth (com `users/{uid}.email` como fallback).
- **Sem duplicidade** — antes de enviar, cria `dailyDigestDeliveries/{uid}_{AAAA-MM-DD}` com `create()`, que falha se o documento já existir. O status vai de `sending` para `sent` (com provedor e `messageId`) ou `skipped_empty`; em caso de falha, o documento é apagado para permitir nova tentativa.
- **Disparo externo** — `POST /api/daily-digest/run` com `Authorization: Bearer <DAILY_DIGEST_CRON_SECRET>` (comparação em tempo constante; 503 sem segredo, 401 se errado). Corpo opcional `{ uid?, force?, dryRun? }`: `force` exige `uid` e ignora dia, hora, preferência e duplicidade; `dryRun` monta o resumo sem enviar. Serve para um cron externo (ex.: cron-job.org) acordar a instância gratuita do Render; pode rodar junto com o agendador interno, já que a trava de entrega evita envios duplos.
- **Preferências** — `users/{uid}.dailyDigest = { enabled, hour (0–23) }`; ausente = ativado às 8h. **Não há tela para isso**: para desativar ou mudar o horário de alguém, edite o campo no Firestore.

Não há e-mail para menções, comentários ou atribuições — esses eventos ficam só na Caixa de Entrada in-app.

## 19. Variáveis de ambiente

Documentadas em `.env.example` (raiz do repo); valores reais ficam em `.env`, ignorado pelo Git.

| Variável | Onde é usada | Finalidade |
|---|---|---|
| GEMINI_API_KEY | backend | chave da API Gemini — chamadas reais de IA |
| VITE_FIREBASE_API_KEY / AUTH_DOMAIN / PROJECT_ID / STORAGE_BUCKET / MESSAGING_SENDER_ID / APP_ID | build-time (client) + runtime via `/api/config/firebase` | configuração pública do Firebase client |
| FIREBASE_SERVICE_ACCOUNT_KEY | backend, script de migração | credencial do Admin SDK (JSON/base64); sem ela usa Application Default Credentials |
| FIREBASE_PROJECT_ID | backend | fallback de project id do Admin SDK (padrão `tasks-exitus`) — não está no `.env.example` |
| EMAIL_PROVIDER | backend | provedor de e-mail: `brevo` (padrão) ou `resend` |
| EMAIL_PROVIDER_API_KEY | backend | chave da API do provedor de e-mail |
| EMAIL_FROM | backend | remetente verificado no provedor, ex.: `Prisma <voce@empresa.com.br>` |
| PUBLIC_APP_URL | backend | URL pública canônica para links de convite e do resumo diário |
| SHARED_APP_URL / APP_URL | backend | fallbacks da URL pública (`APP_URL` é ignorada se contiver `ais-dev-`); `SHARED_APP_URL` não está no `.env.example` |
| PASSWORD_RESET_PAGE_URL | backend | URL da página `/redefinir-senha` (https, sem query); padrão `https://task-flow-uthv.onrender.com/redefinir-senha` |
| DAILY_DIGEST_ENABLED | backend | `true` liga o agendador do resumo diário |
| DAILY_DIGEST_CRON_SECRET | backend | segredo Bearer de `/api/daily-digest/run` |
| NODE_ENV | backend | alterna Vite middleware (dev) × estáticos de `dist/` (produção) |
| DISABLE_HMR | vite.config.ts | desliga HMR/file-watch |
| MCP_OAUTH_JWT_SECRET | backend (server/oauth) | assina/verifica os access tokens JWT do OAuth do MCP — sem ela, `/mcp` responde 503 (ver §24) |
| MCP_ISSUER_URL | backend (server/oauth) | URL emissora (`iss`) usada nos metadados OAuth e nos claims do access token; padrão `https://task-flow-uthv.onrender.com` |

## 20. Desenvolvimento local & deploy

**Local**
```
$ npm install
$ npm run dev      # tsx server.ts — Express + Vite middleware (HMR), porta 3000
$ npm run lint     # tsc --noEmit
$ npm test         # bun test
```

**Produção**
```
$ npm run build
                  vite build → dist/ (assets do frontend)
                  esbuild server.ts → dist/server.cjs (CJS único, deps externas)
$ npm run start    # node dist/server.cjs — serve dist/ + /api/*, porta 3000
```

Não há `Dockerfile` nem workflows de CI (`.github/workflows`) no repositório. Há `firebase.json` (aponta `firestore.rules` e `firestore.indexes.json`, banco `southamerica-east1`, e configura os emuladores) e `.firebaserc` (projeto padrão `tasks-exitus`; alias `homolog`) — usados só para deploy das regras/índices via Firebase CLI. **Mudanças em `firestore.rules` (como a restrição de domínio e os status por projeto) só valem depois de `firebase deploy --only firestore:rules`.** Os valores padrão de URLs (`task-flow-uthv.onrender.com`) indicam que a instância pública está hospedada no Render.

### 20.1 Ambientes: produção, homologação e emulador

| Ambiente | `APP_ENV` | Firebase | Para quê |
|---|---|---|---|
| **Produção** | `production` (padrão) | `tasks-exitus` | Prisma oficial (Render). |
| **Homologação** | `homolog` | projeto próprio (ex.: `prisma-homolog`) | URL de teste para o time validar funcionalidades com dados fictícios antes de irem para a produção. |
| **Emulador** | `emulator` | Firebase Emulator Suite local (`demo-prisma`) | Desenvolvimento e testes automatizados com as regras reais, sem nuvem. |

**Proteção** (`server/appEnv.ts`, `resolveFirebaseTarget`, com testes): o servidor e o script de dados de teste **recusam iniciar** quando homologação ou emulador apontam para o projeto de produção, quando o projeto não é informado explicitamente fora da produção, quando o emulador não tem `FIRESTORE_EMULATOR_HOST`/`FIREBASE_AUTH_EMULATOR_HOST` ou não usa um projeto `demo-*`, e quando a produção aponta para emuladores. Fora da produção, uma `FIREBASE_SERVICE_ACCOUNT_KEY` de outro projeto também impede a inicialização. `GET /api/health` informa o ambiente (`environment`). Em homologação e emulador o app mostra o selo "Homologação"/"Emulador local · dados de teste" e prefixa o título da aba (`EnvironmentBadge`).

**Emulador** (requer Java 11+ para o emulador do Firestore e o Firebase CLI):
```
$ npm run emulators        # Auth :9099, Firestore :8080 (regras de firestore.rules), UI :4000
$ npm run seed:emulator    # dados fictícios; --reset para recomeçar (senha: prisma-teste)
$ npm run dev:emulator     # Prisma em http://localhost:3001 usando os emuladores
```
`dev:emulator` carrega `.env.emulator` (versionado, sem segredos) com `node --env-file`, que tem prioridade sobre o `.env`; nele ficam vazias as credenciais, os e-mails e o resumo diário. Pode rodar ao lado do `npm run dev` (porta 3001, HMR 24679). Os dados do emulador são descartados ao encerrá-lo.

**Homologação** — configuração única (feita por quem administra Firebase e Render):
1. Criar o projeto Firebase de homologação (Firestore em `southamerica-east1`; Authentication por e-mail e senha) e ajustar o alias `homolog` em `.firebaserc` se o id não for `prisma-homolog`.
2. Publicar regras e índices nele: `firebase deploy --only firestore:rules,firestore:indexes -P homolog`.
3. Criar no Render um serviço a partir do branch `homolog`, com os mesmos comandos de build/start da produção e as variáveis: `APP_ENV=homolog`, `VITE_APP_ENV=homolog`, `VITE_FIREBASE_*` do projeto de homologação, `FIREBASE_SERVICE_ACCOUNT_KEY` **do projeto de homologação**, `MCP_OAUTH_JWT_SECRET` próprio (diferente do da produção), `MCP_ISSUER_URL`/`APP_URL`/`PUBLIC_APP_URL`/`PASSWORD_RESET_PAGE_URL` com a URL de homologação, `DAILY_DIGEST_ENABLED=false` e **sem** `EMAIL_PROVIDER_API_KEY` (nenhum e-mail sai da homologação). As variáveis `VITE_*` entram no build: alterá-las exige novo deploy.
4. Dados de teste: criar localmente um `.env.homolog` (fora do git) com `APP_ENV=homolog`, `VITE_FIREBASE_PROJECT_ID`, `FIREBASE_SERVICE_ACCOUNT_KEY` da homologação e `SEED_PASSWORD` (8+ caracteres; nunca uma senha conhecida, pois a URL é acessível pela internet), e rodar `npm run seed:homolog`.
5. Contas reais de quem vai testar são criadas no Authentication da homologação (mesma regra @px.com.br).

**Fluxo de trabalho**: branch da funcionalidade → merge/push no branch `homolog` (deploy automático na URL de teste) → validação → merge na `main` → produção.

**Dados de teste** (`server/seed/testData.ts`, com testes): workspace "Prisma (teste)" com os projetos Marketing, Comercial e Tráfego, tarefas em todas as colunas (inclusive concluídas com registro de conclusão, atrasadas e sem responsável), subtarefas, comentários e seis contas fictícias `teste.*@px.com.br` cobrindo Owner, Admin, Member e Viewer. IDs fixos: rodar de novo sobrescreve os mesmos documentos.

**Administração de contas** — usuários são criados pelo administrador no Firebase Authentication (e-mail @px.com.br, com `emailVerified` marcado para poderem aceitar convites). O nome exibido é editado em `users/{uid}.displayName` no Firestore.

## 21. Principais fluxos do sistema

**Fluxo — Primeiro acesso de um colaborador**
1. **Conta** — O administrador cria a conta @px.com.br no Firebase Authentication.
2. **Senha** — O colaborador usa "Esqueci minha senha"; o backend envia o link e ele define a senha em `/redefinir-senha`.
3. **Login** — Ao entrar, `users/{uid}` é criado/sincronizado; o nome pode ser ajustado depois em `displayName`.
4. **Workspace** — Um Owner/Admin o convida (fluxo abaixo) para entrar num workspace.

**Fluxo — Tarefa nova com subtarefas geradas por IA**
1. **Criação** — Usuário abre `TaskModal`, preenche título/descrição/projeto; o status vem preenchido com o status inicial do projeto; pode pedir sugestão de prioridade à IA (`/api/ai/suggest-priority`).
2. **Persistência** — `createTask` grava em `tasks` com `progress: 0` e contadores zerados.
3. **Sugerir Subtarefas** — No detalhe da tarefa, aciona `/api/ai/subtasks` (Gemini ou heurística); sugestões aparecem para aprovação individual ou em lote.
4. **Progresso automático** — Cada subtarefa aceita/concluída recalcula `progress` da tarefa-pai e gera uma entrada em `ActivityLog`.

**Fluxo — Comentário com menção**
1. **Digitação** — Usuário digita `@` no campo de comentário; `MentionAutocomplete` sugere membros reais do workspace.
2. **Publicação** — `extractMentionedMemberIds` resolve os IDs citados; o comentário é salvo em `comments`.
3. **Notificação** — Cada membro mencionado (Owner incluso, autor excluído) recebe uma `AppNotification` tipo `mention`, entregue em tempo real na Caixa de Entrada.

**Fluxo — Convite → ingresso no workspace**
1. **Owner/Admin convida** — `POST /api/invitations` grava o convite e dispara e-mail pelo provedor configurado (se escolhido "Enviar por e-mail").
2. **Convidado abre o link** — Token capturado da URL → `sessionStorage`; `/api/invitations/validate` alimenta o banner do `AuthModal`.
3. **Login** — Com a conta @px.com.br do mesmo e-mail do convite (já criada pelo administrador e com e-mail verificado).
4. **Aceite atômico** — No `AcceptInviteModal`, `POST /api/invitations/accept` cria o vínculo em `workspaceMembers` e marca o convite como aceito, numa única transação.

**Fluxo — Resumo diário**
1. **Agendamento** — A cada 15 min (ou por chamada externa a `/api/daily-digest/run`), o servidor percorre os usuários.
2. **Elegibilidade** — Dia útil, hora ≥ hora preferida, resumo ativado e ainda não enviado hoje (trava em `dailyDigestDeliveries`).
3. **Envio** — Monta as seções a partir das tarefas/subtarefas atribuídas ao usuário e envia pelo provedor; sem pendências, registra `skipped_empty`.

## 22. Observações técnicas

Pontos de atenção identificados durante o levantamento — úteis para priorização futura, não bloqueiam o uso atual do sistema.

> **Gap:** aceitar convite exige `emailVerified`, mas o app não tem mais fluxo de verificação de e-mail — contas criadas sem esse campo marcado não conseguem aceitar convites (§06).

> **Gap:** `POST /api/invitations` aceita e-mails de qualquer domínio; convites fora de @px.com.br nunca podem ser aceitos (§06).

> **Gap:** não há tela para o usuário desativar o resumo diário ou mudar o horário — só editando `users/{uid}.dailyDigest` no Firestore (§18).

> **Gap:** `deleteProject` não apaga os documentos de status do projeto no Firestore (só no modo local) — ficam órfãos na coleção `statuses`.

> **Gap:** `create_task`/`update_task` no MCP aceitam qualquer nome de status, sem validar contra a lista do projeto; um nome desconhecido aparece como coluna extra no Kanban (§28).

> **Info:** os rate limiters da redefinição de senha ficam em memória, por instância — reiniciar o servidor zera os contadores, e várias instâncias não compartilham limites (§04).

> **Info:** restos do nome antigo "TaskFlow" ainda aparecem fora da UI do app: descrições/nome das tools e do servidor MCP (`taskflow-mcp-server`, "TaskFlow MCP Server"), o workspace padrão "TaskFlow HQ", os prompts enviados ao Gemini e as chaves de `localStorage` (`taskflow_*`). O título do modal de resumo de projeto ainda diz "Resumo Inteligente Gemini", e o cabeçalho mostra "Proprietário" para todo usuário.

> **Info:** o comentário de `.env.example` sobre `MCP_OAUTH_JWT_SECRET` ainda fala em "etapa futura", e `FIREBASE_PROJECT_ID`/`SHARED_APP_URL` são lidas pelo código mas não estão documentadas lá (§19).

---

# MCP & automação

## 23. Visão geral do MCP

Além do SPA React, o mesmo processo Express expõe um servidor **MCP** (Model Context Protocol) em `POST /mcp`, permitindo que clientes MCP externos (agentes de IA) consultem e, desde a adição mais recente, criem/atualizem dados do workspace do usuário autenticado — sempre em nome de um usuário real, nunca com acesso irrestrito ao banco.

### Uma instância por requisição
`server.ts` monta `POST /mcp` atrás do middleware `mcpBearerAuth` (ver §24). A cada requisição válida, chama `createMcpServer({ uid }, firestore)` (`server/mcp/server.ts`), que instancia um `McpServer` novo, registra as 16 tools e conecta um `StreamableHTTPServerTransport` com `sessionIdGenerator: undefined` — ou seja, **stateless**: nenhuma sessão MCP é mantida entre requisições, e tanto o transport quanto o server são fechados no `res.on('close', …)`. `GET` e `DELETE /mcp` sempre respondem 405 (method not allowed em JSON-RPC).

### Estrutura de arquivos
```
server/mcp/
├── server.ts                # createMcpServer() — composition root: registra as 16 tools
├── context.ts                # McpAuthenticatedUser{ uid }, McpToolContext{ authUser, firestore }
└── tools/
    ├── shared.ts              # jsonResult / errorResult / accessDeniedResult / noWorkspaceResult / insufficientPermissionResult
    ├── getWorkspaceInfo.ts    # get_workspace_info
    ├── listProjects.ts        # list_projects
    ├── listTasks.ts           # list_tasks
    ├── getTask.ts             # get_task
    ├── listSubtasks.ts        # list_subtasks
    ├── search.ts              # search
    ├── createProject.ts       # create_project
    ├── createTask.ts          # create_task
    ├── createSubtask.ts       # create_subtask
    ├── updateTask.ts          # update_task
    ├── updateSubtask.ts       # update_subtask
    ├── taskWorkflowAction.ts  # task_workflow_action
    └── sprints.ts             # list_sprints, create_sprint, add_tasks_to_sprint, remove_task_from_sprint
```

Cada arquivo de tool exporta uma única função `registerXxxTool(server, ctx)`, chamada uma vez por `createMcpServer()` — o mesmo padrão para todas as tools (`sprints.ts` registra as quatro de sprint numa só função, `registerSprintTools`), o que torna trivial adicionar uma nova. Um handler de erro específico para `/mcp` (`server.ts`) intercepta corpo JSON malformado e responde um erro JSON-RPC (`-32700 Parse error`) em vez da página HTML padrão do Express, para não quebrar clientes JSON-RPC.

## 24. OAuth 2.1 do MCP

`POST /mcp` aceita **exclusivamente** access tokens OAuth emitidos pelo provider próprio deste servidor — Firebase ID Tokens (usados por todas as rotas `/api/*`) não são aceitos aqui. O provider (`server/oauth/provider.ts`, classe `FirestoreOAuthProvider`) implementa a interface `OAuthServerProvider` do SDK MCP sobre três coleções Firestore dedicadas: `oauthClients`, `oauthAuthorizationCodes` e `oauthRefreshTokens` (ver §17). Quando o Firestore Admin não está configurado, `oauthProvider` é `null` e `/mcp` responde 503 para toda requisição.

**Fluxo — Autorização de um cliente MCP (authorization_code + PKCE)**
1. **Registro dinâmico (DCR)** — `POST /register` (pública, RFC 7591) — o cliente MCP se registra sozinho; `FirestoreOAuthClientsStore` valida metadados (redirect_uris, grant_types, response_types) e persiste em `oauthClients`. Se houver `client_secret`, só o hash SHA-256 é salvo — o fluxo padrão do MCP usa cliente público (`token_endpoint_auth_method: 'none'`) com PKCE obrigatório, que dispensa segredo.
2. **/authorize (login + consentimento)** — A navegação do navegador para `/authorize?...` não tem rota Express própria — cai no fallback da SPA, que reconhece `window.location.pathname === '/authorize'` (`src/main.tsx`) e renderiza `OAuthAuthorizePage.tsx` em vez do app normal. Essa página chama, com o **Firebase ID Token** do usuário já logado: `GET /api/oauth/authorize/details` (mostra qual cliente está pedindo acesso) e, na decisão do usuário, `POST /api/oauth/authorize/decision`.
3. **Emissão do authorization code** — Se aprovado, o handler valida de novo client_id/redirect_uri/PKCE (nunca confia que `/details` foi chamado antes) e chama `provider.authorize()`, que exige `code_challenge` S256 válido e grava um código de uso único em `oauthAuthorizationCodes` (só o hash; **TTL de 5 minutos**). O `firebaseUid` do usuário vira o `userId` do código — nunca é repassado ao cliente OAuth.
4. **Troca por tokens** — `POST /token` (`tokenHandler` do SDK MCP) troca o código — validando `code_verifier` contra o `code_challenge` salvo — por um **access token JWT** (HS256, assinado com `MCP_OAUTH_JWT_SECRET`, claims `iss/aud/sub/client_id/scope/jti`, **TTL de 1 hora**) e um **refresh token** (persistido só como hash em `oauthRefreshTokens`, **TTL de 30 dias**, rotacionado a cada uso via `grant_type=refresh_token`). O código só pode ser trocado uma vez (`used: true` após o uso).

### Verificação em /mcp
O middleware `mcpBearerAuth` usa `requireBearerAuth({ verifier: oauthProvider, resourceMetadataUrl })` do SDK MCP, que já cuida do header `WWW-Authenticate`/401 padrão. Ele chama `provider.verifyAccessToken(token)`, que verifica a assinatura/expiração do JWT e devolve `extra.firebaseUid = claims.sub` — esse valor (nunca um dado enviado pelo cliente) é o único repassado ao `McpToolContext` de cada requisição, e é a partir dele que `resolveUserWorkspace`/`getWorkspaceRole` (§25) determinam workspace e papel. Antes de criar o servidor MCP, `server.ts` também confere com `isUidFromAllowedDomain` se esse usuário tem e-mail @px.com.br; caso contrário, responde com erro JSON-RPC `-32001` (§04).

> Metadados do authorization server (`/.well-known/oauth-authorization-server`) e do resource server (`/.well-known/oauth-protected-resource`) são gerados pelos helpers `createOAuthMetadata`/`mcpAuthMetadataRouter` do próprio SDK MCP, sem rotas customizadas. Emissor (`iss`) configurável via `MCP_ISSUER_URL` (ver §19).

## 25. Autorização por workspace

`server/workspaceAuthz.ts` concentra toda a lógica de papel/permissão usada pelas tools MCP — necessária porque elas falam com o Firestore via Firebase Admin, que **ignora completamente** `firestore.rules` (ver §17). Cada regra de segurança relevante do client SDK precisa, portanto, ser reimplementada em código aqui.

| Função | Uso |
|---|---|
| `resolveUserWorkspace(firestore, uid)` | Resolve o workspace **do próprio usuário autenticado**, sem receber nenhum ID: busca `workspaceMembers` por `userId` e, na ausência, `workspaces` por `ownerId`. Se o usuário pertence a vários workspaces, resolve para um único de forma estável, sem pedir desambiguação. Atalho autoritativo embutido para o Owner do workspace padrão (`ws_default_1` / uid fixo), espelhando `verifyWorkspaceAdminOrOwner` de `server.ts`. |
| `getWorkspaceRole(firestore, workspaceId, uid)` | Resolve o papel do usuário num workspace **já conhecido** (tipicamente o `workspaceId` real de um recurso buscado por ID, como uma tarefa ou projeto) — mesma fonte de verdade das regras (`workspaceMembers.role`, com fallback para `workspaces.ownerId`). |
| `canWriteToWorkspace(role)` | Espelha `canWriteInWorkspace()` das regras: `true` para Owner/Admin/Member, `false` para Viewer ou ausência de papel. Usada por todas as 5 tools de mutação (§28) antes de qualquer escrita. |

### Dois padrões de resolução, conforme a tool
Tools sem um ID de recurso de entrada (`get_workspace_info`, `list_projects`, `list_tasks`, `search`, `create_project`) usam `resolveUserWorkspace` — o único workspace que faz sentido é o do próprio chamador. Tools que recebem um ID (`get_task`, `list_subtasks`, `create_task`, `create_subtask`, `update_task`, `update_subtask`) primeiro buscam o recurso (projeto/tarefa) pelo ID informado e então chamam `getWorkspaceRole` com o `workspaceId` **real do documento encontrado** — nunca um valor que poderia ser informado pelo cliente/modelo. Isso também cobre corretamente o caso de um usuário membro de mais de um workspace referenciando um recurso fora do workspace "resolvido" por padrão.

## 26. Acesso a dados (dataAccess.ts)

`server/dataAccess.ts` é a única camada de acesso ao Firestore usada pelas tools MCP, deliberadamente independente de `src/firebase/dbService.ts` (SDK client, usado pelo frontend) — fala com o Firestore exclusivamente via `firebase-admin`. Como o Admin SDK roda com confiança total e ignora `firestore.rules`, cada função de escrita aqui reimplementa o mesmo formato de campos e a mesma convenção de IDs que o client SDK usa, em vez de depender de qualquer coisa validada só no client.

| Função | Tipo | O que faz |
|---|---|---|
| `getProjectsByWorkspace` | leitura | Todos os projetos de um workspace |
| `getStatusesByWorkspace` | leitura | Todos os documentos de `statuses` de um workspace |
| `getProjectStatusDocs` | leitura | Lista de status do projeto: os documentos próprios, se inicializada; senão, a lista legada do workspace (§11) |
| `getStatusByRole` | leitura | Status com o papel pedido (`isDefault`/`isDone`) de menor `order`, ou `undefined` |
| `getProjectById` | leitura | Um projeto por ID, ou `null` |
| `getTasksByWorkspace` | leitura | Tarefas de um workspace, com `projectId` opcional |
| `getTaskById` | leitura | Uma tarefa por ID, ou `null` |
| `getSubtasksByTask` | leitura | Subtarefas de uma tarefa (`where taskId ==`) |
| `getSubtaskById` | leitura | Uma subtarefa por ID, ou `null` |
| `getUserDisplayName` | leitura | Lê `users/{uid}.displayName`; `undefined` (nunca string vazia) se ausente |
| `searchWorkspaceContent` | leitura | Carrega projetos+tarefas do workspace e filtra em memória por substring (case-insensitive) |
| `createProjectDoc` | escrita | Gera `id: 'proj_' + Date.now()`, grava com `createdAt` e, no mesmo batch, a lista inicial de status do projeto (§11) |
| `createTaskDoc` | escrita | Gera `id: 'task_' + Date.now()`, zera `subtasksCount/completedSubtasksCount/progress` |
| `createSubtaskDoc` | escrita | Gera `id: 'sub_' + Date.now() + '_' + rand`; sempre chama `syncSubtaskStats` depois |
| `updateTaskDoc` | escrita | `tasks/{id}.update(updates)` — só os campos passados pela tool |
| `updateSubtaskDoc` | escrita | `subtasks/{id}.update(updates)`; se `updates.status` foi informado, chama `syncSubtaskStats` em seguida |

`syncSubtaskStats` (privada do módulo) espelha `dbService._syncSubtaskStats`/`toggleSubtask`: relê todas as subtarefas da tarefa-pai, recalcula `subtasksCount`, `completedSubtasksCount` e `progress` (arredondado; 100 se o status da própria tarefa for o de conclusão do projeto e não houver subtarefas) e grava na tarefa via `update()`. É a única forma de manter esses contadores corretos quando a subtarefa é criada ou tem o status alterado por uma tool MCP, já que esse caminho não passa pelo `dbService.ts` do frontend.

> Nenhuma função de escrita aqui aceita nem propaga `undefined`: cada tool só inclui no objeto de atualização os campos efetivamente informados (via atribuição condicional, não `stripUndefined`), então um campo omitido nunca chega ao `.set()`/`.update()` do Admin SDK.

## 27. Tools de consulta (somente leitura)

Nenhuma delas exige `workspaceId` ou `firebaseUid` como parâmetro — ambos são resolvidos no servidor a partir do access token OAuth (§24). Todas aceitam qualquer papel (Owner/Admin/Member/Viewer).

| Tool | Parâmetros | Retorno |
|---|---|---|
| `get_workspace_info` | nenhum | `{ name, description, role }` |
| `list_projects` | nenhum | `{ projects[] }` |
| `list_tasks` | `projectId?, sprintId?` | `{ projectId, sprintId?, tasks[] }` |
| `list_sprints` | `phase?, projectId?` | `{ sprints[] }` (com `phase`, `phaseLabel`, `projectNames`, `taskCount`) |
| `get_task` | `taskId` | `{ task, role }` |
| `list_subtasks` | `taskId` | `{ taskId, subtasks[] }` |
| `search` | `query` | `{ query, projects[], tasks[] }` |

### get_workspace_info
Sem parâmetros. Resolve o workspace do usuário via `resolveUserWorkspace` e devolve `name`/`description` do documento `workspaces/{id}` mais o `role` já obtido na resolução. Se o usuário não pertence a nenhum workspace, devolve um erro orientando a pedir convite ou criar um workspace pelo app — **não** cria nada automaticamente.

### list_projects
Sem parâmetros. `resolveUserWorkspace` → `getProjectsByWorkspace(workspaceId)` — todos os projetos do workspace, sem paginação nem filtro adicional.

### list_tasks
`projectId` (opcional, uso interno — obtido via `list_projects`). `resolveUserWorkspace` → `getTasksByWorkspace(workspaceId, projectId?)`; sem `projectId`, devolve todas as tarefas do workspace. `sprintId` (opcional, via `list_sprints`) devolve só as tarefas daquela sprint.

### list_sprints
`phase` (`planned` | `active` | `closed`) e `projectId` opcionais. `resolveUserWorkspace` → sprints do workspace (coleção `sprints`), com a fase calculada por `sprintPhase` (§P-006), os nomes dos projetos envolvidos e o número de tarefas com aquele `sprintId`. Mais recentes primeiro (por `startDate`).

### get_task
`taskId` (obrigatório, uso interno — obtido via `list_tasks`/`search`). Busca a tarefa por ID; a autorização usa o `workspaceId` real do documento encontrado (`getWorkspaceRole`) — nunca um valor informado pelo cliente. Sem papel no workspace → acesso negado; tarefa inexistente → erro de negócio (nunca vaza se o ID existe em outro workspace).

### list_subtasks
`taskId` (obrigatório, uso interno). Mesmo padrão de `get_task`: busca a tarefa, autoriza pelo `workspaceId` real dela, então `getSubtasksByTask(taskId)` — consulta a coleção top-level `subtasks` filtrando por `taskId` (não é uma subcoleção do Firestore).

### search
`query` (obrigatório). `resolveUserWorkspace` → carrega todos os projetos e tarefas do workspace e filtra em memória por substring case-insensitive em nome/descrição (projeto) e título/descrição (tarefa) — mesma abordagem *client-side* do `GlobalSearchModal` (§15), só que rodando no servidor sobre dados lidos via Admin.

## 28. Tools de mutação (criação e atualização)

Todas exigem que o papel do usuário no workspace do recurso permita escrita — `canWriteToWorkspace(role)`: **Owner**, **Admin**, **Member** (Viewer bloqueado). Nenhuma aceita `workspaceId`, `firebaseUid` ou qualquer ID de relação como valor "de negócio" a ser exibido ao usuário — todos são de uso interno, obtidos previamente pelas tools de consulta (§27). Campos opcionais não informados nunca são escritos como `undefined`: simplesmente não entram no payload gravado no Firestore.

| Tool | Parâmetros | Autorização (recurso-fonte) |
|---|---|---|
| `create_project` | `name, description?, color?, status?, priority?, leadId?, memberIds?, startDate?, dueDate?` | workspace do usuário (`resolveUserWorkspace`) |
| `create_task` | `projectId, title, description?, status?, priority?, assigneeId?, assigneeName?, tags?, startDate?, dueDate?, workflowName?, withoutWorkflow?, sprintId?` | workspace real do `projectId` |
| `create_subtask` | `taskId, title, status?, priority?, assigneeId?, dueDate?` | workspace real do `taskId` |
| `update_task` | `taskId, title?, description?, status?, priority?, assigneeId?, assigneeName?, startDate?, dueDate?` | workspace real do `taskId` |
| `update_subtask` | `subtaskId, title?, status?, priority?, assigneeId?, dueDate?` | workspace real do `subtaskId` (via sua tarefa-pai) |
| `create_sprint` | `name, startDate, endDate, projectIds[], description?, participantNames?` | workspace do usuário (`resolveUserWorkspace`); Owner/Admin/Member |
| `add_tasks_to_sprint` | `sprintId, taskIds[]` | workspace real da sprint; quem criou a sprint, Admin ou Owner |
| `remove_task_from_sprint` | `sprintId, taskId` | workspace real da sprint; quem criou a sprint, Admin ou Owner |

### create_project
Workspace resolvido pelo próprio usuário (não há recurso-pai). Defaults quando omitidos: `description: ''`, `color: '#3B82F6'`, `status: 'Planejamento'`, `priority: 'Média'`, `memberIds: []`; `leadId` ausente vira o próprio usuário autenticado. `leadName` é resolvido via `getUserDisplayName(leadId)` e só incluído se encontrado. Grava via `createProjectDoc`, que também cria a lista inicial de status do projeto.

### create_task
`projectId` obrigatório (uso interno, via `list_projects`) — o projeto é buscado por ID e seu `workspaceId` real vira o da tarefa (nunca um valor à parte). `creatorId` é sempre o usuário autenticado (nunca um parâmetro); `creatorName` resolvido via `getUserDisplayName`, com `'Usuário'` como fallback. `assigneeId` opcional (uso interno) resolve `assigneeName` do mesmo jeito, omitido se não encontrado. Sem `status` informado, usa o **status inicial do projeto** (`getStatusByRole(..., 'isDefault')`); se o projeto não tiver status inicial, a tool devolve erro e não cria nada. Um `status` informado é aceito como qualquer string não vazia, sem validação contra a lista do projeto. Demais defaults: `priority: 'Média'`, `tags: []`, `collaboratorIds: []`. Grava via `createTaskDoc` (contadores de subtarefa zerados).

### create_subtask
`taskId` obrigatório (uso interno) — a tarefa é buscada por ID; `workspaceId` e `projectId` da subtarefa vêm **dela**, nunca de parâmetros (o modelo não precisa nem pode informá-los). Default `status: 'Pendente'`. Grava via `createSubtaskDoc`, que sempre recalcula `subtasksCount/completedSubtasksCount/progress` da tarefa-pai depois (§26).

### update_task
`taskId` obrigatório; todos os demais campos são opcionais e só os informados são alterados — os demais permanecem exatamente como estavam (atualização parcial via `.update()`, nunca um `.set()` que sobrescreveria o documento inteiro). `workspaceId`, `creatorId` e `projectId` nunca fazem parte do payload de atualização — permanecem imutáveis, no mesmo espírito das restrições de `firestore.rules` para `tasks` (§17), mesmo essas regras não se aplicando ao Admin SDK. Informar `assigneeId` resolve `assigneeName` de novo; nenhum campo informado → erro ("nenhum campo para atualizar"). `status` aceita qualquer string não vazia (mesmo campo livre do `Task.status` do domínio, §07) — a tool não valida contra a lista de status do projeto; um nome desconhecido aparece como coluna extra no Kanban.

### task_workflow_action
Ações do fluxo de etapas (§11.1): `completeStage`, `requestAdjustment`, `completeAdjustment`, `approveAdjustment` e `rejectAdjustment`, com as mesmas permissões do app (via `server/workflow/service.ts`). A etapa de destino é informada pelo nome (`stageName`). Em tarefas do fluxo, `update_task` também passa status e responsável por esse serviço, `create_task` coloca a tarefa na etapa 1 (do fluxo informado em `workflowName`, ou do primeiro ativo; `withoutWorkflow: true` cria sem fluxo) e `get_task` mostra o fluxo e a etapa atual.

### Responsável pelo nome (assigneeName)
`create_task` e `update_task` aceitam `assigneeName`: o nome ou e-mail da pessoa como o usuário falou ("Bia", "Ana Souza", "ana@px.com.br"). `server/mcp/members.ts` procura entre os membros do workspace **real** do projeto/tarefa, sem diferenciar acentos e maiúsculas, nesta ordem: e-mail ou nome completo exatos, primeiro nome, nome contendo o texto (3+ letras). Uma pessoa encontrada vira o `assigneeId`; nenhuma ou mais de uma devolve erro (com os nomes das opções, nunca ids) e nada é gravado, para o modelo perguntar ao usuário. `assigneeId`, quando informado, tem prioridade. Em tarefas com fluxo de etapas, valem as regras do fluxo (a etapa 1 recebe o titular do papel; trocar o responsável passa por `reassign`).

### Sprints (create_sprint, add_tasks_to_sprint, remove_task_from_sprint)
Toda gravação passa por `server/sprints/service.ts` (`createSprint`, `linkTasks`, `unlinkTask`), com as mesmas regras e mensagens das rotas `/api/sprints` do app: uma tarefa fica em uma sprint só, sprint encerrada não recebe tarefas, projeto de uma tarefa vinculada entra nos projetos da sprint, e os vínculos são gravados em transação com registro no histórico da tarefa. `create_sprint` recebe os participantes por **nome ou e-mail** (`participantNames`), resolvidos no servidor entre os membros do workspace (sem diferenciar acentos e maiúsculas; o primeiro nome vale quando identifica uma pessoa só); nomes desconhecidos ou ambíguos não impedem a criação e voltam em `warning`. Em `create_task`, `sprintId` vincula a tarefa recém-criada; se o vínculo for recusado, a tarefa continua criada e o motivo vem em `warning`. Editar, excluir, encerrar, reabrir e transferir sprints continua só pelo app.

### update_subtask
`subtaskId` obrigatório; mesmo padrão de atualização parcial do `update_task`, mas sobre os campos que `Subtask` realmente tem: `title`, `status` (enum `'Pendente' | 'Concluído'`), `priority`, `assigneeId` e `dueDate` — não existem `description` nem `startDate` em subtarefa. `workspaceId` e `taskId` nunca são alterados. Quando `status` está entre os campos atualizados, `updateSubtaskDoc` automaticamente recalcula os contadores/progresso da tarefa-pai (§26) — o mesmo efeito que `dbService.toggleSubtask` tem no client SDK (§09).

## 29. O que o MCP ainda não faz

As 16 tools registradas em `server/mcp/server.ts` hoje são exatamente as listadas em §27/§28 — nenhuma outra. Em particular, o MCP **não** implementa, para nenhuma entidade do domínio:

> **Não implementado:** **create_workspace** (ou qualquer criação/edição de workspace) — um agente MCP só pode operar dentro do workspace já resolvido para o usuário autenticado (§25); não há como criar um novo workspace, renomear o existente, nem gerenciar membros/convites por essa via.

> **Não implementado:** **Exclusão** de qualquer entidade — não existem `delete_project`, `delete_task` nem `delete_subtask`. Uma vez criado por uma tool MCP, um registro só pode ser removido pela UI do Prisma (client SDK).

> **Não implementado:** nenhuma outra mutação de domínio: sem tools para comentários (§10), gerenciamento de status/tags (§11), anexos, notificações, convites/membros (§06) ou duplicação de tarefa. Também não há uma tool de listagem de membros do workspace: o responsável de tarefas e os participantes de sprints são informados pelo nome (`assigneeName`, `participantNames`) e resolvidos no servidor; `leadId` de `create_project` e o responsável de subtarefas continuam só por id interno.

Qualquer uma dessas capacidades, se adicionada no futuro, seguiria o mesmo padrão descrito em §23–§26: um novo arquivo em `server/mcp/tools/`, autorização via `workspaceAuthz.ts` e acesso ao Firestore via `dataAccess.ts` — nunca importando `src/firebase/dbService.ts` do frontend.

---

*Documento gerado por leitura direta do código-fonte. commit `2853e53` · branch `main` · 22/10/2026.*
