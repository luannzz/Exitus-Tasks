# Task Flow — Documentação Técnica

*Levantamento técnico · base de código atual — commit `408b440` · branch `main` · 14/09/2026*

Gerenciador de projetos, tarefas e colaboração em equipe com Kanban, lista, subtarefas, comentários com menções, workspaces multiusuário e inteligência artificial contextual (Task Flow IA, sobre Gemini). Desde a integração descrita em [§23](#23-visão-geral-do-mcp), o mesmo backend também expõe um servidor **MCP** (Model Context Protocol) com OAuth 2.1 próprio, permitindo que agentes de IA externos consultem e — desde a adição mais recente — criem e atualizem projetos, tarefas e subtarefas do workspace do usuário autenticado. Este documento descreve exclusivamente o que existe hoje no código-fonte — nenhuma alteração foi feita no repositório da aplicação para produzi-lo.

| | |
|---|---|
| **Frontend** | React 19 + Vite 6 + TS 5.8 |
| **Backend** | Express 4 (Node, ESM) |
| **Dados** | Firebase / Firestore |
| **IA** | Gemini (`@google/genai`) |
| **E-mail** | Brevo (padrão) ou Resend, via `server/emailProvider.ts` |
| **Agentes de IA** | MCP · OAuth 2.1 |

## Sumário

**Visão geral** — [01](#01-stack-tecnológico) Stack tecnológico · [02](#02-arquitetura) Arquitetura · [03](#03-estrutura-de-pastas) Estrutura de pastas
**Identidade & acesso** — [04](#04-autenticação) Autenticação · [05](#05-workspaces-membros--permissões) Workspaces & permissões · [06](#06-convites) Convites
**Gestão de trabalho** — [07](#07-projetos--tarefas) Projetos & tarefas · [08](#08-kanban-lista--minhas-tarefas) Kanban, Lista & Minhas Tarefas · [09](#09-subtarefas) Subtarefas · [10](#10-comentários-menções--histórico) Comentários & histórico · [11](#11-status-personalizados--tags) Status & tags
**Comunicação** — [12](#12-notificações--caixa-de-entrada) Notificações & Inbox · [13](#13-dashboard) Dashboard
**Inteligência & busca** — [14](#14-task-flow-ia) Task Flow IA · [15](#15-busca-global) Busca global
**Plataforma** — [16](#16-backend--api) Backend & API · [17](#17-firestore-collections--regras) Firestore & regras · [18](#18-e-mails) E-mails · [19](#19-variáveis-de-ambiente) Variáveis de ambiente
**Operação** — [20](#20-desenvolvimento-local--deploy) Dev local & deploy · [21](#21-principais-fluxos-do-sistema) Fluxos do sistema · [22](#22-observações-técnicas) Observações técnicas
**MCP & automação** — [23](#23-visão-geral-do-mcp) Visão geral do MCP · [24](#24-oauth-21-do-mcp) OAuth 2.1 do MCP · [25](#25-autorização-por-workspace) Autorização por workspace · [26](#26-acesso-a-dados-dataaccessts) Acesso a dados · [27](#27-tools-de-consulta-somente-leitura) Tools de consulta · [28](#28-tools-de-mutação-criação-e-atualização) Tools de mutação · [29](#29-o-que-o-mcp-ainda-não-faz) Fora de escopo hoje

---

## 01. Stack tecnológico

Projeto único em TypeScript/ESM (`"type": "module"`) que combina um SPA React com um servidor Express que serve tanto os assets quanto a API. Versões conforme `package.json`:

| Pacote | Versão | Papel |
|---|---|---|
| react / react-dom | 19.0.1 | UI (sem router — navegação por estado) |
| vite | 6.2.3 | Build & dev server (middleware mode) |
| typescript | ~5.8.2 | Tipagem, `noEmit: true` |
| @tailwindcss/vite | 4.1.14 | Tailwind CSS 4 via plugin Vite (sem config file) |
| express | 4.21.2 | Servidor HTTP + API REST |
| firebase | 12.18.0 | SDK client (Auth + Firestore) |
| firebase-admin | 14.3.0 | SDK server (verificação de token, escrita privilegiada) |
| @google/genai | 2.4.0 | Cliente Gemini (usado só no backend) |
| resend | 6.26.0 | Provedor de e-mail alternativo (`EMAIL_PROVIDER=resend`) |
| **@modelcontextprotocol/sdk** | **1.30.0** | **Servidor MCP + provider/rotas OAuth 2.1 (ver §23)** |
| **zod** | **4.6.2** | **Validação dos parâmetros de entrada de cada tool MCP** |
| **jsonwebtoken** | **9.0.3** | **Assinatura/verificação dos access tokens JWT do OAuth do MCP** |
| **pkce-challenge** | **6.0.0** | **Verificação do PKCE (S256) no fluxo OAuth do MCP** |
| tsx / esbuild | 4.21.0 / 0.25.0 | Execução TS em dev / bundling do server em produção |
| lucide-react / motion | 0.546.0 / 12.23.24 | Ícones e animações de interface |

Alias de import `@/*` aponta para a raiz do projeto (`tsconfig.json` / `vite.config.ts`). Testes rodam com `bun test` (`npm run lint` continua sendo só `tsc --noEmit`) — hoje cobrem exclusivamente o backend OAuth/MCP (`server/oauth/*.test.ts`, `server/workspaceAuthz.test.ts`) e o client SDK (`src/firebase/dbService.test.ts`); não há testes de componentes React.

## 02. Arquitetura

Monólito Express: o mesmo processo Node serve o app React (SPA client-side, sem SSR) e a API REST, sempre na porta `3000` (`0.0.0.0`). Em desenvolvimento, o Vite roda em *middleware mode* dentro do próprio Express, com HMR real; em produção, o Express serve os estáticos de `dist/` com fallback de SPA.

```
React SPA  →  Express (server.ts)  →  Firebase, Gemini, Brevo
Contexts       Serve o build/Vite +      Firestore (dados), Firebase Auth,
(Auth,         rotas /api/*. Verifica    API Gemini (IA) e API Brevo
Notification,  ID tokens Firebase e      (e-mail) — só o backend fala
Workspace) →   reautoriza cada ação      com Gemini e Brevo.
componentes    por workspace.
por domínio.
```

### Bootstrap do frontend
`src/main.tsx` monta `src/App.tsx`, que aninha os providers `AuthProvider → NotificationProvider → WorkspaceProvider` em torno do conteúdo principal. Não há roteamento por URL: a seção ativa (Dashboard, Kanban, Lista, Projetos, Equipe, Inbox…) é um estado do *Sidebar*. A exceção é o token de convite: capturado de `?inviteToken=` na URL, guardado em `sessionStorage` e a URL é limpa com `history.replaceState`.

### Modo duplo: Firebase configurado × modo local
Todo o acesso a dados passa por `src/firebase/dbService.ts`, que checa `isFirebaseConfigured()` em cada operação. Quando não há configuração válida do Firebase (nenhuma env var `VITE_FIREBASE_*` nem config salva localmente), o app inteiro opera em **modo offline**, persistindo tudo em `localStorage` (prefixo `taskflow_data_`). Quando o Firebase está configurado, leituras e assinaturas em tempo real são feitas **exclusivamente** no Firestore — o fallback local nunca é lido de volta nesse modo (ponto relevante para bugs de persistência, ver §22).

### Segundo consumidor: o servidor MCP
O mesmo processo Express também responde em `POST /mcp` a clientes MCP externos (agentes de IA), autenticados via OAuth 2.1 próprio (nunca pelo Firebase ID Token do SPA). Esse caminho não passa por `dbService.ts` nem pelo modo local: fala diretamente com o Firestore via Firebase Admin, sempre exigindo Firestore configurado. Arquitetura completa em §23.

## 03. Estrutura de pastas

```
src/
├── main.tsx, App.tsx, index.css        # bootstrap do SPA
├── contexts/                           # estado global via React Context
│   ├── AuthContext.tsx                 # sessão / métodos de login
│   ├── NotificationContext.tsx         # notificações + toasts
│   └── WorkspaceContext.tsx            # workspace ativo, tarefas, projetos, membros…
├── firebase/
│   ├── config.ts                       # init do SDK client
│   ├── authService.ts                  # login/cadastro/reset (Firebase ou local)
│   └── dbService.ts                    # TODA a camada de acesso a dados (Firestore + fallback local)
├── services/
│   ├── aiService.ts                    # chamadas a /api/ai/* + fallback heurístico
│   └── invitationApiService.ts         # chamadas a /api/invitations/*
├── types/index.ts                      # todas as interfaces de domínio
├── utils/statusUtils.ts                # composeTaskStatuses — usado por Kanban/Lista/StatusSelect
└── components/
    ├── auth/        AuthModal
    ├── layout/      Sidebar, Header
    ├── dashboard/   DashboardView
    ├── inbox/       InboxView
    ├── projects/    ProjectsOverviewView, ProjectDetailView, ProjectModal, ProjectSummaryAIModal
    ├── tasks/       KanbanBoard, TaskListView, MyTasksView, TaskCalendarView,
    │                TaskModal, TaskDetailModal, StatusSelect, TagPicker,
    │                CommentText, MentionAutocomplete
    ├── team/        TeamView, InvitationsList, AcceptInviteModal
    ├── search/      GlobalSearchModal
    ├── workspace/   WorkspaceModal
    └── ui/          Avatar, Badge, ConfirmDialog, EmptyState, Modal, ProgressBar
```

Fora de `src/`: `server.ts` (raiz — Express + rotas de API e o endpoint `/mcp`), `server/emailService.ts` (template do e-mail de convite) e `server/emailProvider.ts` (envio via Brevo/Resend, só server-side), `server/dataAccess.ts` e `server/workspaceAuthz.ts` (acesso a dados e autorização usados pelas tools MCP, ver §25/§26), `server/oauth/` (provider OAuth 2.1 do MCP, ver §24) e `server/mcp/` (servidor e tools MCP, ver §23).

## 04. Autenticação

Implementada em `src/firebase/authService.ts` e exposta via `useAuth()` (`AuthContext.tsx`). Métodos visíveis hoje na UI de login (`AuthModal.tsx`): **e-mail/senha** (login e cadastro), **Google** (popup) e **recuperação de senha**.

### Modo Firebase × modo local
Cada função de `authService` verifica `isFirebaseConfigured()`: com Firebase, usa `signInWithEmailAndPassword`, `createUserWithEmailAndPassword` + `updateProfile`, `signInWithPopup(GoogleAuthProvider)` e `sendPasswordResetEmail`. Sem Firebase configurado, usuários simulados são mantidos em `localStorage` (`taskflow_registered_users`, sessão em `taskflow_current_user`) e o login com senha ≥ 6 caracteres sem cadastro prévio **cria a conta automaticamente**.

### Sessão
`onAuthStateChange` assina `onAuthStateChanged` do Firebase (ou lê o `localStorage` uma vez, em modo offline). A cada mudança de sessão, `dbService.ensureUserWorkspaceAccess(profile)` roda em segundo plano para sincronizar o documento `users/{uid}` e garantir vínculo ao workspace padrão quando aplicável. Mensagens de erro (`auth/*`) são traduzidas para pt-BR por `formatAuthErrorMessage`.

> **Nota:** `signInWithDemoGoogle` e `signInAsDemo` continuam existindo em `authService.ts`/`AuthContext.tsx` — não foram removidos do serviço. Numa tarefa recente, o botão de UI "Entrar como Demonstração (1-Clique)" foi removido de `AuthModal.tsx`; hoje `signInWithDemoGoogle` só é acionado como *fallback* interno de `signInWithGoogle` quando o Firebase não está configurado, e a partir do card de "domínio não autorizado". `signInAsDemo` ficou sem nenhum chamador na UI atual.

## 05. Workspaces, membros & permissões

Um workspace (`id, name, description, ownerId, createdAt, updatedAt`) agrupa projetos, tarefas, membros, status, tags e notificações. `WorkspaceContext.tsx` carrega a lista de workspaces do usuário (`getWorkspaces(uid)` — filtrando por vínculo de membership, nunca por *list* aberto) e, ao trocar o workspace ativo, dispara em paralelo `getMembers / getProjects / getTasks / getTags / getStatuses / getWorkspaceActivityLogs`. Um listener (`dbService.subscribe`) reexecuta essas cargas quando há mudanças no Firestore.

### Papéis
`WorkspaceRole`: **Owner**, **Admin**, **Member**, **Viewer** — rotulados em pt-BR (`ROLE_LABELS`: Proprietário / Admin / Membro / Visualizador) mas gravados em inglês no Firestore, para casar com `firestore.rules`. O papel efetivo do usuário é calculado no client: `ownerId === user.uid` vence sempre como Owner; caso contrário, busca-se o registro em `workspaceMembers` (por `userId` ou `email`), com Viewer como padrão se não encontrado.

| Capacidade | Owner | Admin | Member | Viewer |
|---|---|---|---|---|
| Excluir workspace | ✓ | — | — | — |
| Gerenciar membros / convites | ✓ | ✓* | — | — |
| Criar/editar projetos, tarefas, status, tags | ✓ | ✓ | ✓ | — |
| Ler dados do workspace | ✓ | ✓ | ✓ | ✓ |

\* Admin não pode promover a Owner nem rebaixar/remover o Owner (imposto tanto pela UI de `TeamView.tsx` quanto pelas regras do Firestore, ver §17). A checagem explícita de papel mais visível no frontend é `canManageTeam = userRole === 'Owner' || userRole === 'Admin'`, em `TeamView.tsx`; as demais restrições de escrita não têm gate no frontend — são impostas pelas regras do Firestore.

## 06. Convites

Gerenciados inteiramente pelo backend Express — as regras do Firestore bloqueiam `create/update/delete` de `workspaceInvitations` no client, então todo o ciclo de vida passa pelas rotas `/api/invitations/*` usando o Firebase Admin SDK.

**Fluxo — Convite de membro**
1. **Criação** — `TeamView` chama `POST /api/invitations` com e-mail, papel e Bearer token. O backend valida que o solicitante é Owner/Admin, gera um token, grava o *hash* em `workspaceInvitations` (`status: 'pending'`) e, se solicitado (botão "Enviar por e-mail"), envia o convite pelo provedor de e-mail configurado. Com "Gerar link de convite" nenhum e-mail é enviado; nos dois casos o link é exibido para cópia.
2. **Validação pública do link** — O convidado abre `?inviteToken=`; `GET /api/invitations/validate` (sem auth) retorna metadados (workspace, convidante, papel, e-mail) exibidos no `AuthModal` via `invitationContext`, pré-preenchendo o e-mail.
3. **Aceite** — Após login/cadastro com o mesmo e-mail e e-mail verificado, `POST /api/invitations/accept` roda uma transação atômica: valida status/expiração/correspondência de e-mail, cria o documento em `workspaceMembers` e marca o convite como `accepted`.
4. **Reenvio / cancelamento** — `POST /api/invitations/:id/resend` gera novo token e reenvia e-mail (incrementa `resendCount`); o link novo é sempre exibido no modal, mesmo se o e-mail falhar (o link anterior deixa de valer); `POST /api/invitations/:id/cancel` marca `status: 'cancelled'`. Ambos restritos a Owner/Admin.

## 07. Projetos & tarefas

### Projetos
`Project`: `id, workspaceId, name, description, color, leadId, leadName?, memberIds[], status, priority, startDate?, dueDate?, createdAt, updatedAt?`. `ProjectStatus` é fechado: *Planejamento · Em andamento · Em pausa · Concluído · Cancelado*. UI em `src/components/projects/`: listagem (`ProjectsOverviewView`), criação/edição (`ProjectModal`) e detalhe (`ProjectDetailView`, com o botão "Resumo Task Flow IA"). CRUD via `WorkspaceContext` (`createProject/updateProject/deleteProject`); excluir um projeto também remove localmente as tarefas com aquele `projectId`.

### Tarefas
`Task`: `id, workspaceId, projectId, title, description, assigneeId?/Name?/Photo?, creatorId, creatorName?, collaboratorIds[], status (string livre), priority, createdAt, startDate?, dueDate?, tags[], subtasksCount, completedSubtasksCount, progress (0–100), attachments?[]`. `PriorityLevel`: *Baixa · Média · Alta · Urgente*.

- **Criação** (`TaskModal.tsx`): projeto, título, descrição, status (`StatusSelect`), prioridade — com botão de sugestão por IA —, responsável, datas e tags (`TagPicker`).
- **Detalhe/edição** (`TaskDetailModal.tsx`): auto-save por campo (`handleFieldChange → updateTask`); abas de Subtarefas, Comentários, Anexos e Histórico; ações de duplicar (`duplicateTask`) e excluir.
- `progress`, `subtasksCount` e `completedSubtasksCount` são **derivados** das subtarefas — recalculados no `dbService` a cada criação/toggle/remoção, nunca editados manualmente.

## 08. Kanban, Lista & Minhas Tarefas

`KanbanBoard.tsx`, `TaskListView.tsx` e `MyTasksView.tsx` compartilham a mesma composição de status através de `composeTaskStatuses(statuses, tasks)` (`src/utils/statusUtils.ts`).

> **Corrigido:** A função combina, sem duplicar: status padrão do sistema (exceto "Concluído") + status personalizados do workspace + status já em uso nas tarefas como *fallback* (mesmo que ausentes do workspace) — e sempre reposiciona "Concluído" como última coluna/opção. Antes, Kanban e Lista só liam a coleção `statuses`, então um status presente apenas em `task.status` não aparecia como coluna nem como filtro.

- **Kanban**: uma coluna por status resultante de `composeTaskStatuses`; drag-and-drop chama `onUpdateTaskStatus` (atalho de `updateTask`) ao soltar em outra coluna.
- **Lista**: mesma composição alimenta o filtro de status; há também filtros de projeto, prioridade, responsável, tag, busca textual, atrasadas/concluídas, ordenação e edição inline de status/prioridade por linha.
- **Minhas Tarefas**: mesma composição para seu filtro de status, aplicado sobre as tarefas do usuário logado (por `assigneeId`).

`StatusSelect.tsx` (usado em `TaskModal`/`TaskDetailModal`) usa a mesma função como base e ainda garante que o valor atual da tarefa sempre apareça, inserido antes de "Concluído" — necessário porque, na criação de uma tarefa nova, ela ainda não existe em `tasks` para alimentar o fallback.

## 09. Subtarefas

`Subtask`: `id, taskId, workspaceId, projectId, title, status ('Pendente' | 'Concluído'), assigneeId?, assigneeName?, dueDate?, priority?, createdAt`.

- **Manual**: `handleAddSubtask → dbService.createSubtask`.
- **Por IA**: `handleGenerateAISubtasks` chama `aiService.generateSubtasks(título, descrição, projeto)`, popula uma lista de sugestões; o usuário aceita uma (`handleAcceptAISubtask`) ou todas (`handleAcceptAllAISubtasks`) — cada aceite vira uma chamada normal a `createSubtask`. Botão correspondente: **"Sugerir Subtarefas"**.

Toda mutação real de subtarefa (`createSubtask`, `toggleSubtask`, `deleteSubtask`) recalcula `subtasksCount / completedSubtasksCount / progress` na tarefa-pai e registra uma entrada em `ActivityLog`. `updateSubtask` (client SDK) permite editar apenas título, prioridade, responsável e prazo.

## 10. Comentários, menções & histórico

### Comentários
`TaskComment`: `id, taskId, workspaceId, userId, userName, userPhoto?, text, createdAt` — texto sempre armazenado como string simples. A formatação (negrito/itálico/sublinhado/lista) é aplicada como marcadores de texto (`**negrito**`, `__sublinhado__`, `*itálico*`, `- item`) via toolbar em `TaskDetailModal.tsx`, e reconstruída em nós React por `CommentText.tsx` — nunca via `dangerouslySetInnerHTML`. Links `http(s)://` também são detectados e renderizados como âncoras.

### Menções
Ao digitar `@algo`, `MentionAutocomplete` sugere membros reais do workspace. Ao publicar, `extractMentionedMemberIds` identifica quem foi citado — **incluindo o Owner, sem exceção** — e dispara uma notificação tipo `mention` para cada mencionado (exceto o autor) via `dbService.createNotification`.

### Histórico (Activity Log)
`ActivityLog`: `id, taskId, workspaceId, userId, userName, action, details, createdAt` — gravado internamente (`_logActivity`) a cada subtarefa criada/editada/concluída/removida e a cada comentário adicionado/removido. Lido por tarefa (aba "Histórico") e por workspace inteiro (`getWorkspaceActivityLogs`, alimenta o card "Atividade da Equipe" do Dashboard).

## 11. Status personalizados & tags

`StatusItem { id, workspaceId, name, color }` e `TagItem { id, workspaceId, name, color }` — ambos criados por membros com permissão de escrita, persistidos nas coleções `statuses` e `tags` do Firestore.

> **Corrigido:** `dbService.createStatus` engolia silenciosamente erros de escrita no Firestore e caía para um *fallback* só em `localStorage` — que, com Firebase configurado, `getStatuses` nunca volta a ler. Isso fazia um status recém-criado "sumir" após reload. Agora, com Firebase configurado, uma falha em `setDoc` propaga o erro em vez de ser tratada como sucesso.

> **Gap conhecido:** `createTag` mantém o mesmo padrão antigo (engole erro do Firestore e cai para `localStorage`) — sujeito ao mesmo risco de "tag fantasma" após reload, ainda não corrigido.

`StatusSelect.tsx` lista as opções via `composeTaskStatuses` e oferece "+ Criar novo status…", que chama `createStatus` do contexto. Tags são atribuídas à tarefa por `TagPicker.tsx` (seleção múltipla) — não há uma tela dedicada de gerenciamento de tags fora desse seletor.

## 12. Notificações & Caixa de Entrada

`AppNotification { id, userId, workspaceId, title, message, type, taskId?, projectId?, read, createdAt, createdBy? }`. `NotificationType`: `assignment`, `project_added`, `comment`, `mention`, `deadline_near`, `overdue`, `task_completed`.

`NotificationContext.tsx` assina `dbService.subscribeToNotifications(uid, …)` em tempo real (não é *polling*) e expõe `notifications`, `unreadCount`, `markAsRead / markAllAsRead / deleteNotification / clearNotifications`, além de uma fila de *toasts* (`showToast`, auto-dismiss em 4s) usada em todo o app.

`InboxView.tsx` renderiza a caixa de entrada com `TYPE_META` mapeando cada tipo a ícone/cor, seções "Não lidas"/"Lidas", destaque extra para menções e ações em lote (marcar todas como lidas, limpar tudo).

> Distinção importante: notificações são pessoais (por `userId`); `activityLogs` é a trilha de atividade do workspace inteiro, exibida separadamente no Dashboard.

## 13. Dashboard

`DashboardView.tsx` consome apenas dados já carregados em `useWorkspace()` (`projects, tasks, members, activityLogs`) — nenhuma consulta própria ao Firestore.

- **4 métricas**: Projetos Ativos, Tarefas Pendentes, Velocidade Média (taxa de conclusão), Atrasadas — todas calculadas no client a partir dos arrays já em memória.
- **Minhas Tarefas Ativas**: até 6 tarefas não concluídas, ordenadas por prazo, com toggle de conclusão inline.
- **Card "Insight de Task Flow IA"**: texto heurístico calculado no client a partir do número de tarefas atrasadas — **não chama a API do Gemini**; "Analisando…" é um `setTimeout` local, não uma requisição real.
- **Atividade da Equipe**: últimos 5 `activityLogs`, com nomes/fotos e títulos de tarefa resolvidos localmente.
- **Distribuição por Status / Prioridade**: gráficos de contagem fixos nos 5 status padrão e 4 prioridades.
- **Grid de Projetos**: um card por projeto com progresso (tarefas concluídas / total).

> **Gap conhecido:** o gráfico "Distribuição por Status" usa uma lista fixa dos 5 status padrão — diferente de Kanban/Lista/Minhas Tarefas, ele **não** usa `composeTaskStatuses`, então um status personalizado (ex.: "Redação") não aparece nesse gráfico específico.

## 14. Task Flow IA

Integração real com o Gemini, executada **somente no backend** — a chave `GEMINI_API_KEY` nunca chega ao client. Os rótulos de interface foram renomeados (de "Gemini" para "Task Flow IA"); a lógica, os prompts e a API permanecem inalterados.

| Rótulo na UI | Onde aparece | Rota chamada |
|---|---|---|
| "Insight de Task Flow IA" | Dashboard | nenhuma (heurística local, ver §13) |
| "Resumo Task Flow IA" | ProjectDetailView → ProjectSummaryAIModal | `/api/ai/summarize-project` |
| "Task Flow IA" + "Sugerir Subtarefas" | TaskDetailModal (aba Subtarefas) | `/api/ai/subtasks` |
| Sugestão de prioridade | TaskModal | `/api/ai/suggest-priority` |
| Melhorar descrição | TaskModal / TaskDetailModal | `/api/ai/task-description` |

`src/services/aiService.ts` chama essas rotas via `fetch` e, em caso de falha de rede, retorna um *fallback* heurístico local (texto fixo) para manter a UI responsiva. No servidor, `getAIClient()` inicializa o `GoogleGenAI` preguiçosamente; sem `GEMINI_API_KEY`, toda rota já responde com heurística (`source: 'heuristic'`) sem tentar a API. Com a chave presente, o prompt (em português, pedindo JSON puro sem *markdown fences*) é enviado com `model: 'gemini-flash-latest'` e `config.responseMimeType: 'application/json'`; a resposta é parseada com `JSON.parse` (`source: 'gemini'`). Erros de chamada caem em `source: 'fallback'`. Não há uso de `responseSchema` estruturado do SDK — a validação do formato é só via instrução textual do prompt.

## 15. Busca global

`GlobalSearchModal.tsx` é 100% client-side, sem nenhuma consulta ao Firestore: filtra em memória os arrays já carregados pelo `WorkspaceContext` (`projects, tasks, members, tags`) com `.includes()` case-insensitive sobre nome/descrição (projeto), título/descrição (tarefa), nome/e-mail (membro) e nome (tag). Resultados agrupados por categoria com contagem; cada item navega direto para o modal/view correspondente.

## 16. Backend & API

`server.ts` inicializa o Firebase Admin (`applicationDefault()` ou `FIREBASE_SERVICE_ACCOUNT_KEY`) e expõe as rotas abaixo, todas sob `/api`. Rotas protegidas leem `Authorization: Bearer <idToken>`; `verifyAuthToken` tenta `getAuth().verifyIdToken()` e, se indisponível, cai para a REST pública `identitytoolkit.googleapis.com`. Autorização por workspace nunca confia no cliente — `verifyWorkspaceAdminOrOwner()` sempre revalida o papel contra o Firestore.

| Método | Rota | Proteção | Função |
|---|---|---|---|
| GET | `/api/health` | pública | status + se `GEMINI_API_KEY` está configurada |
| GET | `/api/config/firebase` | pública | expõe a config pública do Firebase client |
| GET | `/api/invitations/validate` | pública | valida token de convite (hash SHA-256) |
| POST | `/api/invitations` | Bearer · Owner/Admin | cria (ou renova) convite; e-mail opcional |
| POST | `/api/invitations/accept` | Bearer · e-mail verificado | aceita convite (transação atômica) |
| POST | `/api/invitations/:id/cancel` | Bearer · Owner/Admin | cancela convite pendente |
| POST | `/api/invitations/:id/resend` | Bearer · Owner/Admin | novo token + reenvio de e-mail |
| POST | `/api/workspaces/ensure-owner` | Bearer · dono padrão | garante workspace/membro Owner padrão |
| POST | `/api/ai/subtasks` | pública | Gemini/heurística — gera subtarefas |
| POST | `/api/ai/summarize-project` | pública | Gemini/heurística — resumo de projeto |
| POST | `/api/ai/suggest-priority` | pública | Gemini/heurística — sugere prioridade |
| POST | `/api/ai/task-description` | pública | Gemini/heurística — gera/melhora descrição |
| GET | `/api/oauth/authorize/details` | Bearer (Firebase ID Token) | valida client_id/redirect_uri/PKCE e devolve dados para a tela de consentimento OAuth |
| POST | `/api/oauth/authorize/decision` | Bearer (Firebase ID Token) | aprova/recusa o consentimento; se aprovado, emite o authorization code |

Todas as rotas de IA respondem sempre 200 com um `source` indicando a origem (`gemini | heuristic | fallback`) — a API nunca quebra a UI por falta de chave ou erro do modelo. As duas rotas `/api/oauth/authorize/*` só existem quando o Firestore Admin está configurado (ver §24); nesse caso o servidor também expõe, **fora** do prefixo `/api`, `POST /mcp` (protocolo MCP em si), `/register` (DCR), `/token` e as rotas de metadata `/.well-known/oauth-authorization-server` e `/.well-known/oauth-protected-resource` — todas detalhadas em §23–§24.

## 17. Firestore: collections & regras

Config do client (`src/firebase/config.ts`) vem das env vars `VITE_FIREBASE_*` ou de um config salvo em `localStorage` (tela de setup manual); sem nenhum dos dois, `isFirebaseConfigured()` retorna `false` e o app cai no modo local (§02).

| Collection | Campos principais | Leitura | Escrita (client) |
|---|---|---|---|
| users | uid, email, displayName, photoURL, createdAt | qualquer autenticado | só o próprio usuário |
| workspaces | name, description, ownerId | membros (get; list bloqueado) | create: ownerId=self · update/delete: Owner |
| workspaceMembers | workspaceId, userId, email, role, joinedAt | membros do workspace | create bloqueado (só backend) · update/delete: Admin/Owner |
| workspaceInvitations | email, role, status, tokenHash, expiresAt | Admin/Owner | bloqueada — só backend (Admin SDK) |
| projects | name, status, priority, memberIds | membros | Member/Admin/Owner |
| tasks | title, status, priority, assigneeId, tags[] | membros | Member/Admin/Owner (creatorId imutável) |
| subtasks | taskId, title, status | membros | Member/Admin/Owner |
| comments | taskId, userId, text | membros | criar: Member+ · editar/excluir: autor ou Admin/Owner |
| tags / statuses | workspaceId, name, color | membros | Member/Admin/Owner |
| notifications | userId, type, read, createdBy | só o destinatário | self ou outro membro do mesmo workspace |
| activityLogs | taskId, userId, action, details | membros | create: operador do workspace · update/delete: bloqueados (append-only) |

Regras em `firestore.rules` (raiz do repo). Há um `firestore.indexes.json` no repositório (vazio/mínimo); não há `storage.rules`. Funções auxiliares reutilizadas: `isAuthenticated`, `isWorkspaceMember`, `getMemberRole`, `isWorkspaceOwner`, `isWorkspaceAdminOrOwner`, `canWriteInWorkspace` (Owner/Admin/Member — exclui Viewer).

> `workspaceId` é imutável em updates em todas as coleções de domínio; Owner nunca pode ser removido de `workspaceMembers` nem rebaixado por um Admin.

> **Info:** as três coleções do provider OAuth do MCP — `oauthClients`, `oauthAuthorizationCodes`, `oauthRefreshTokens` — não têm nenhuma entrada em `firestore.rules`. Isso não é uma lacuna: sem uma regra `match` correspondente, o Firestore nega leitura/escrita por padrão a qualquer cliente não-Admin, então essas coleções já ficam bloqueadas para o SDK client (e para as tools MCP também, que não as tocam). Só são lidas/escritas pelo backend via Firebase Admin, que ignora `firestore.rules` por completo — ver §24.

## 18. E-mails

`server/emailProvider.ts` é a camada de envio, compartilhada pelo resumo diário e pelos convites: `getConfiguredEmailProvider()` lê `EMAIL_PROVIDER` (`brevo`, padrão, ou `resend`), `EMAIL_PROVIDER_API_KEY` e `EMAIL_FROM` (só no backend — a chave nunca chega ao client). O plano gratuito do Brevo (300 e-mails/dia) é compartilhado entre convites e resumo diário.

`server/emailService.ts` monta o e-mail de convite (HTML + texto) e o envia por essa camada. `sendInvitationEmail(params)` é chamado em três pontos de `server.ts`: ao criar um convite com envio de e-mail habilitado (convite novo ou renovação de um pendente), e ao reenviar um convite existente. Se o envio falhar, o convite **permanece válido** no Firestore — a API responde 502 com o `inviteUrl`, e a tela de equipe exibe o link para cópia com um aviso de que o e-mail não foi enviado. Não há notificação por e-mail para menções, comentários ou atribuições — esses eventos ficam só na Caixa de Entrada in-app.

## 19. Variáveis de ambiente

Documentadas em `.env.example` (raiz do repo); valores reais ficam em `.env`, ignorado pelo Git.

| Variável | Onde é usada | Finalidade |
|---|---|---|
| GEMINI_API_KEY | backend | chave da API Gemini — chamadas reais de IA |
| VITE_FIREBASE_API_KEY / AUTH_DOMAIN / PROJECT_ID / STORAGE_BUCKET / MESSAGING_SENDER_ID / APP_ID | build-time (client) + runtime via `/api/config/firebase` | configuração pública do Firebase client |
| FIREBASE_SERVICE_ACCOUNT_KEY | backend | credencial do Admin SDK (JSON/base64); sem ela usa Application Default Credentials |
| FIREBASE_PROJECT_ID | backend | fallback de project id do Admin SDK |
| EMAIL_PROVIDER | backend | provedor de e-mail (convites e resumo diário): `brevo` (padrão) ou `resend` |
| EMAIL_PROVIDER_API_KEY | backend | chave da API do provedor de e-mail |
| EMAIL_FROM | backend | remetente verificado no provedor, ex.: `Prisma <voce@empresa.com.br>` |
| APP_URL / PUBLIC_APP_URL | backend | URL pública usada para montar links de convite |
| NODE_ENV | backend | alterna Vite middleware (dev) × estáticos de `dist/` (produção) |
| DISABLE_HMR | vite.config.ts | desliga HMR/file-watch (ambiente de execução do agente) |
| **MCP_OAUTH_JWT_SECRET** | backend (server/oauth) | assina/verifica os access tokens JWT do OAuth do MCP — sem ela, `/mcp` responde 503 (ver §24) |
| **MCP_ISSUER_URL** | backend (server/oauth) | URL emissora (`iss`) usada nos metadados OAuth e nos claims do access token; padrão `https://task-flow-uthv.onrender.com` |

## 20. Desenvolvimento local & deploy

**Local**
```
$ npm install
$ npm run dev      # tsx server.ts — Express + Vite middleware (HMR), porta 3000
$ npm run lint     # tsc --noEmit
```

**Produção**
```
$ npm run build
                  vite build → dist/ (assets do frontend)
                  esbuild server.ts → dist/server.cjs (CJS único, deps externas)
$ npm run start    # node dist/server.cjs — serve dist/ + /api/*, porta 3000
```

Não há `Dockerfile` nem workflows de CI (`.github/workflows`) no repositório. Há, sim, `firebase.json` (aponta `firestore.rules` e `firestore.indexes.json`, banco `southamerica-east1`) e `.firebaserc` (projeto padrão `tasks-exitus`) — usados só para deploy das regras/índices do Firestore via Firebase CLI, não para hospedar a aplicação. Comentários em `server.ts` e `.env.example` (URLs `ais-dev-*`/`ais-pre-*`, injeção automática de `GEMINI_API_KEY`/`APP_URL`) indicam ambiente de hospedagem Google AI Studio / Cloud Run; o valor padrão de `MCP_ISSUER_URL` (`https://task-flow-uthv.onrender.com`, ver §24) sugere que a instância pública também já foi hospedada no Render.

## 21. Principais fluxos do sistema

**Fluxo — Tarefa nova com subtarefas geradas por IA**
1. **Criação** — Usuário abre `TaskModal`, preenche título/descrição/projeto; pode pedir sugestão de prioridade à IA antes de salvar (`/api/ai/suggest-priority`).
2. **Persistência** — `createTask` grava em `tasks` com `progress: 0` e contadores zerados.
3. **Sugerir Subtarefas** — No detalhe da tarefa, aciona `/api/ai/subtasks` (Gemini ou heurística); sugestões aparecem para aprovação individual ou em lote.
4. **Progresso automático** — Cada subtarefa aceita/concluída recalcula `progress` da tarefa-pai e gera uma entrada em `ActivityLog`.

**Fluxo — Comentário com menção**
1. **Digitação** — Usuário digita `@` no campo de comentário; `MentionAutocomplete` sugere membros reais do workspace.
2. **Publicação** — `extractMentionedMemberIds` resolve os IDs citados; o comentário é salvo em `comments`.
3. **Notificação** — Cada membro mencionado (Owner incluso, autor excluído) recebe uma `AppNotification` tipo `mention`, entregue em tempo real na Caixa de Entrada.

**Fluxo — Convite → ingresso no workspace**
1. **Owner/Admin convida** — `POST /api/invitations` grava o convite e dispara e-mail pelo provedor configurado (se escolhido "Enviar por e-mail").
2. **Convidado abre o link** — Token capturado da URL → `sessionStorage`; `/api/invitations/validate` alimenta o contexto do `AuthModal`.
3. **Login/cadastro** — Com o mesmo e-mail do convite; exige e-mail verificado no Firebase Auth.
4. **Aceite atômico** — `POST /api/invitations/accept` cria o vínculo em `workspaceMembers` e marca o convite como aceito, numa única transação.

## 22. Observações técnicas

Pontos de atenção identificados durante o levantamento — úteis para priorização futura, não bloqueiam o uso atual do sistema.

> **Gap:** Dashboard → "Distribuição por Status" ignora status personalizados (§13).

> **Gap:** `createTag` ainda pode "perder" uma tag após reload se a escrita no Firestore falhar silenciosamente — mesmo padrão que existia em `createStatus` antes da correção (§11).

> **Gap:** `signInAsDemo` permanece no `authService`/`AuthContext` sem nenhum chamador na UI atual (§04) — candidato a remoção caso não haja plano de reuso.

> **Info:** o card "Insight de Task Flow IA" do Dashboard não chama a API de IA — é um texto heurístico local (§13/§14); só "Resumo Task Flow IA", "Sugerir Subtarefas", sugestão de prioridade e melhoria de descrição chamam o Gemini de fato.

> **Info:** todas as rotas `/api/ai/*` estão publicamente acessíveis (sem `verifyAuthToken`) — diferente das rotas de convites/workspace, que exigem Bearer token.

---

# MCP & automação

## 23. Visão geral do MCP

Além do SPA React, o mesmo processo Express expõe um servidor **MCP** (Model Context Protocol) em `POST /mcp`, permitindo que clientes MCP externos (agentes de IA) consultem e, desde a adição mais recente, criem/atualizem dados do workspace do usuário autenticado — sempre em nome de um usuário real, nunca com acesso irrestrito ao banco.

### Uma instância por requisição
`server.ts` monta `POST /mcp` atrás do middleware `mcpBearerAuth` (ver §24). A cada requisição válida, chama `createMcpServer({ uid }, firestore)` (`server/mcp/server.ts`), que instancia um `McpServer` novo, registra as 11 tools e conecta um `StreamableHTTPServerTransport` com `sessionIdGenerator: undefined` — ou seja, **stateless**: nenhuma sessão MCP é mantida entre requisições, e tanto o transport quanto o server são fechados no `res.on('close', …)`. `GET` e `DELETE /mcp` sempre respondem 405 (method not allowed em JSON-RPC).

### Estrutura de arquivos
```
server/mcp/
├── server.ts                # createMcpServer() — composition root: registra as 11 tools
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
    └── updateSubtask.ts       # update_subtask
```

Cada arquivo de tool exporta uma única função `registerXxxTool(server, ctx)`, chamada uma vez por `createMcpServer()` — o mesmo padrão para as 11 tools, o que torna trivial adicionar uma nova. Um handler de erro específico para `/mcp` (`server.ts`) intercepta corpo JSON malformado e responde um erro JSON-RPC (`-32700 Parse error`) em vez da página HTML padrão do Express, para não quebrar clientes JSON-RPC.

## 24. OAuth 2.1 do MCP

`POST /mcp` aceita **exclusivamente** access tokens OAuth emitidos pelo provider próprio deste servidor — Firebase ID Tokens (usados por todas as rotas `/api/*`) não são aceitos aqui. O provider (`server/oauth/provider.ts`, classe `FirestoreOAuthProvider`) implementa a interface `OAuthServerProvider` do SDK MCP sobre três coleções Firestore dedicadas: `oauthClients`, `oauthAuthorizationCodes` e `oauthRefreshTokens` (ver §17). Quando o Firestore Admin não está configurado, `oauthProvider` é `null` e `/mcp` responde 503 para toda requisição.

**Fluxo — Autorização de um cliente MCP (authorization_code + PKCE)**
1. **Registro dinâmico (DCR)** — `POST /register` (pública, RFC 7591) — o cliente MCP se registra sozinho; `FirestoreOAuthClientsStore` valida metadados (redirect_uris, grant_types, response_types) e persiste em `oauthClients`. Se houver `client_secret`, só o hash SHA-256 é salvo — o fluxo padrão do MCP usa cliente público (`token_endpoint_auth_method: 'none'`) com PKCE obrigatório, que dispensa segredo.
2. **/authorize (login + consentimento)** — A navegação do navegador para `/authorize?...` não tem rota Express própria — cai no fallback da SPA, que reconhece `window.location.pathname === '/authorize'` (`src/main.tsx`) e renderiza `OAuthAuthorizePage.tsx` em vez do app normal. Essa página chama, com o **Firebase ID Token** do usuário já logado: `GET /api/oauth/authorize/details` (mostra qual cliente está pedindo acesso) e, na decisão do usuário, `POST /api/oauth/authorize/decision`.
3. **Emissão do authorization code** — Se aprovado, o handler valida de novo client_id/redirect_uri/PKCE (nunca confia que `/details` foi chamado antes) e chama `provider.authorize()`, que exige `code_challenge` S256 válido e grava um código de uso único em `oauthAuthorizationCodes` (só o hash; **TTL de 5 minutos**). O `firebaseUid` do usuário vira o `userId` do código — nunca é repassado ao cliente OAuth.
4. **Troca por tokens** — `POST /token` (`tokenHandler` do SDK MCP) troca o código — validando `code_verifier` contra o `code_challenge` salvo — por um **access token JWT** (HS256, assinado com `MCP_OAUTH_JWT_SECRET`, claims `iss/aud/sub/client_id/scope/jti`, **TTL de 1 hora**) e um **refresh token** (persistido só como hash em `oauthRefreshTokens`, **TTL de 30 dias**, rotacionado a cada uso via `grant_type=refresh_token`). O código só pode ser trocado uma vez (`used: true` após o uso).

### Verificação em /mcp
O middleware `mcpBearerAuth` usa `requireBearerAuth({ verifier: oauthProvider, resourceMetadataUrl })` do SDK MCP, que já cuida do header `WWW-Authenticate`/401 padrão. Ele chama `provider.verifyAccessToken(token)`, que verifica a assinatura/expiração do JWT e devolve `extra.firebaseUid = claims.sub` — esse valor (nunca um dado enviado pelo cliente) é o único repassado ao `McpToolContext` de cada requisição, e é a partir dele que `resolveUserWorkspace`/`getWorkspaceRole` (§25) determinam workspace e papel.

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
| `getProjectById` | leitura | Um projeto por ID, ou `null` |
| `getTasksByWorkspace` | leitura | Tarefas de um workspace, com `projectId` opcional |
| `getTaskById` | leitura | Uma tarefa por ID, ou `null` |
| `getSubtasksByTask` | leitura | Subtarefas de uma tarefa (`where taskId ==`) |
| `getSubtaskById` | leitura | Uma subtarefa por ID, ou `null` |
| `getUserDisplayName` | leitura | Lê `users/{uid}.displayName`; `undefined` (nunca string vazia) se ausente |
| `searchWorkspaceContent` | leitura | Carrega projetos+tarefas do workspace e filtra em memória por substring (case-insensitive) |
| `createProjectDoc` | escrita | Gera `id: 'proj_' + Date.now()`, grava com `createdAt` |
| `createTaskDoc` | escrita | Gera `id: 'task_' + Date.now()`, zera `subtasksCount/completedSubtasksCount/progress` |
| `createSubtaskDoc` | escrita | Gera `id: 'sub_' + Date.now() + '_' + rand`; sempre chama `syncSubtaskStats` depois |
| `updateTaskDoc` | escrita | `tasks/{id}.update(updates)` — só os campos passados pela tool |
| `updateSubtaskDoc` | escrita | `subtasks/{id}.update(updates)`; se `updates.status` foi informado, chama `syncSubtaskStats` em seguida |

`syncSubtaskStats` (privada do módulo) espelha `dbService._syncSubtaskStats`/`toggleSubtask`: relê todas as subtarefas da tarefa-pai, recalcula `subtasksCount`, `completedSubtasksCount` e `progress` (arredondado; 100 se a própria tarefa já estiver "Concluído" e não houver subtarefas) e grava na tarefa via `update()`. É a única forma de manter esses contadores corretos quando a subtarefa é criada ou tem o status alterado por uma tool MCP, já que esse caminho não passa pelo `dbService.ts` do frontend.

> Nenhuma função de escrita aqui aceita nem propaga `undefined`: cada tool só inclui no objeto de atualização os campos efetivamente informados (via atribuição condicional, não `stripUndefined`), então um campo omitido nunca chega ao `.set()`/`.update()` do Admin SDK.

## 27. Tools de consulta (somente leitura)

Nenhuma delas exige `workspaceId` ou `firebaseUid` como parâmetro — ambos são resolvidos no servidor a partir do access token OAuth (§24). Todas aceitam qualquer papel (Owner/Admin/Member/Viewer).

| Tool | Parâmetros | Retorno |
|---|---|---|
| `get_workspace_info` | nenhum | `{ name, description, role }` |
| `list_projects` | nenhum | `{ projects[] }` |
| `list_tasks` | `projectId?` | `{ projectId, tasks[] }` |
| `get_task` | `taskId` | `{ task, role }` |
| `list_subtasks` | `taskId` | `{ taskId, subtasks[] }` |
| `search` | `query` | `{ query, projects[], tasks[] }` |

### get_workspace_info
Sem parâmetros. Resolve o workspace do usuário via `resolveUserWorkspace` e devolve `name`/`description` do documento `workspaces/{id}` mais o `role` já obtido na resolução. Se o usuário não pertence a nenhum workspace, devolve um erro orientando a pedir convite ou criar um workspace pelo app — **não** cria nada automaticamente.

### list_projects
Sem parâmetros. `resolveUserWorkspace` → `getProjectsByWorkspace(workspaceId)` — todos os projetos do workspace, sem paginação nem filtro adicional.

### list_tasks
`projectId` (opcional, uso interno — obtido via `list_projects`). `resolveUserWorkspace` → `getTasksByWorkspace(workspaceId, projectId?)`; sem `projectId`, devolve todas as tarefas do workspace.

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
| `create_task` | `projectId, title, description?, status?, priority?, assigneeId?, tags?, startDate?, dueDate?` | workspace real do `projectId` |
| `create_subtask` | `taskId, title, status?, priority?, assigneeId?, dueDate?` | workspace real do `taskId` |
| `update_task` | `taskId, title?, description?, status?, priority?, assigneeId?, startDate?, dueDate?` | workspace real do `taskId` |
| `update_subtask` | `subtaskId, title?, status?, priority?, assigneeId?, dueDate?` | workspace real do `subtaskId` (via sua tarefa-pai) |

### create_project
Workspace resolvido pelo próprio usuário (não há recurso-pai). Defaults quando omitidos: `description: ''`, `color: '#3B82F6'`, `status: 'Planejamento'`, `priority: 'Média'`, `memberIds: []`; `leadId` ausente vira o próprio usuário autenticado. `leadName` é resolvido via `getUserDisplayName(leadId)` e só incluído se encontrado. Grava via `createProjectDoc`.

### create_task
`projectId` obrigatório (uso interno, via `list_projects`) — o projeto é buscado por ID e seu `workspaceId` real vira o da tarefa (nunca um valor à parte). `creatorId` é sempre o usuário autenticado (nunca um parâmetro); `creatorName` resolvido via `getUserDisplayName`, com `'Usuário'` como fallback. `assigneeId` opcional (uso interno) resolve `assigneeName` do mesmo jeito, omitido se não encontrado. Defaults: `status: 'Backlog'`, `priority: 'Média'`, `tags: []`, `collaboratorIds: []`. Grava via `createTaskDoc` (contadores de subtarefa zerados).

### create_subtask
`taskId` obrigatório (uso interno) — a tarefa é buscada por ID; `workspaceId` e `projectId` da subtarefa vêm **dela**, nunca de parâmetros (o modelo não precisa nem pode informá-los). Default `status: 'Pendente'`. Grava via `createSubtaskDoc`, que sempre recalcula `subtasksCount/completedSubtasksCount/progress` da tarefa-pai depois (§26).

### update_task
`taskId` obrigatório; todos os demais campos são opcionais e só os informados são alterados — os demais permanecem exatamente como estavam (atualização parcial via `.update()`, nunca um `.set()` que sobrescreveria o documento inteiro). `workspaceId`, `creatorId` e `projectId` nunca fazem parte do payload de atualização — permanecem imutáveis, no mesmo espírito das restrições de `firestore.rules` para `tasks` (§17), mesmo essas regras não se aplicando ao Admin SDK. Informar `assigneeId` resolve `assigneeName` de novo; nenhum campo informado → erro ("nenhum campo para atualizar"). `status` aceita qualquer string não vazia (mesmo campo livre do `Task.status` do domínio, §07) — a tool não valida contra a lista de status do workspace.

### update_subtask
`subtaskId` obrigatório; mesmo padrão de atualização parcial do `update_task`, mas sobre os campos que `Subtask` realmente tem: `title`, `status` (enum `'Pendente' | 'Concluído'`), `priority`, `assigneeId` e `dueDate` — não existem `description` nem `startDate` em subtarefa. `workspaceId` e `taskId` nunca são alterados. Quando `status` está entre os campos atualizados, `updateSubtaskDoc` automaticamente recalcula os contadores/progresso da tarefa-pai (§26) — o mesmo efeito que `dbService.toggleSubtask` tem no client SDK (§09).

## 29. O que o MCP ainda não faz

As 11 tools registradas em `server/mcp/server.ts` hoje são exatamente as listadas em §27/§28 — nenhuma outra. Em particular, o MCP **não** implementa, para nenhuma entidade do domínio:

> **Não implementado:** **create_workspace** (ou qualquer criação/edição de workspace) — um agente MCP só pode operar dentro do workspace já resolvido para o usuário autenticado (§25); não há como criar um novo workspace, renomear o existente, nem gerenciar membros/convites por essa via.

> **Não implementado:** **Exclusão** de qualquer entidade — não existem `delete_project`, `delete_task` nem `delete_subtask`. Uma vez criado por uma tool MCP, um registro só pode ser removido pela UI do TaskFlow (client SDK).

> **Não implementado:** nenhuma outra mutação de domínio: sem tools para comentários (§10), status/tags personalizados (§11), anexos, notificações, convites/membros (§06) ou duplicação de tarefa. Também não há uma tool de listagem de membros do workspace — por isso `leadId`/`assigneeId` são sempre opcionais e de uso interno: o modelo só consegue atribuí-los quando já conhece o `uid` por outro meio da conversa, nunca "escolhendo" um membro por nome através do MCP.

Qualquer uma dessas capacidades, se adicionada no futuro, seguiria o mesmo padrão descrito em §23–§26: um novo arquivo em `server/mcp/tools/`, autorização via `workspaceAuthz.ts` e acesso ao Firestore via `dataAccess.ts` — nunca importando `src/firebase/dbService.ts` do frontend.

---

*Documento gerado por leitura direta do código-fonte em `/home/user/Exitus-Tasks` — nenhum arquivo de aplicação foi alterado, nenhum commit foi criado para produzi-lo. commit `408b440` · branch `main` · 14/09/2026.*
