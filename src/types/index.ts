export type WorkspaceRole = 'Owner' | 'Admin' | 'Member' | 'Viewer';
export type UserRole = WorkspaceRole;

// Rótulos em pt-BR apenas para exibição — o valor de WorkspaceRole armazenado
// no Firestore e usado nas regras de segurança permanece em inglês.
export const ROLE_LABELS: Record<WorkspaceRole, string> = {
  Owner: 'Proprietário',
  Admin: 'Admin',
  Member: 'Membro',
  Viewer: 'Visualizador',
};

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  createdAt: string;
}

export interface Workspace {
  id: string;
  name: string;
  description: string;
  ownerId: string;
  createdAt: string;
  updatedAt?: string;
}

export interface WorkspaceMember {
  id: string;
  workspaceId: string;
  userId: string;
  email: string;
  displayName: string;
  role: WorkspaceRole;
  photoURL?: string;
  joinedAt: string;
}

export type ProjectStatus = 'Planejamento' | 'Em andamento' | 'Em pausa' | 'Concluído' | 'Cancelado';
export type PriorityLevel = 'Baixa' | 'Média' | 'Alta' | 'Urgente';

export interface Project {
  id: string;
  workspaceId: string;
  name: string;
  description: string;
  color: string;
  leadId: string;
  leadName?: string;
  memberIds: string[];
  status: ProjectStatus;
  priority: PriorityLevel;
  startDate?: string;
  dueDate?: string;
  createdAt: string;
  updatedAt?: string;
}

export type TaskStatus = string;

// Modelo usado UMA vez para inicializar os status de um projeto novo (ver
// buildInitialProjectStatuses). Depois de criados, esses status são
// documentos comuns em /statuses: podem ser renomeados, excluídos e
// reordenados. Nenhum nome é regra de negócio — os papéis especiais vêm
// apenas dos marcadores `isDone` e `isDefault` do StatusItem.
export const INITIAL_STATUS_TEMPLATE: readonly {
  name: TaskStatus;
  color: string;
  isDone?: boolean;
  isDefault?: boolean;
}[] = [
  { name: 'Backlog', color: '#94A3B8' },
  { name: 'A fazer', color: '#3B82F6', isDefault: true },
  { name: 'Em andamento', color: '#F59E0B' },
  { name: 'Em revisão', color: '#A855F7' },
  { name: 'Concluído', color: '#10B981', isDone: true },
];

export interface TaskAttachment {
  id: string;
  name: string;
  url: string;
  size?: string;
  type?: string;
  uploadedAt: string;
}

export interface Task {
  id: string;
  workspaceId: string;
  projectId: string;
  title: string;
  description: string;
  assigneeId?: string;
  assigneeName?: string;
  assigneePhoto?: string;
  creatorId: string;
  creatorName?: string;
  collaboratorIds: string[];
  status: TaskStatus;
  priority: PriorityLevel;
  createdAt: string;
  startDate?: string;
  dueDate?: string;
  tags: string[];
  subtasksCount: number;
  completedSubtasksCount: number;
  progress: number; // 0 to 100
  attachments?: TaskAttachment[];
  // Registro da conclusão (histórico). Preenchidos quando a tarefa entra no
  // status de conclusão (isDone) do projeto e limpos (null) ao ser reaberta.
  // Ausentes em tarefas concluídas antes deste registro existir — o histórico
  // usa o log de atividades como fallback (ver utils/completion.ts).
  completedAt?: string | null;
  completedById?: string | null;
  completedByName?: string | null;
  // Fluxo de etapas (P-002). Presente apenas em tarefas de projetos com fluxo
  // ativo. Gravado SOMENTE pelo servidor (ver server/workflow) — as regras do
  // Firestore impedem o app de alterá-lo diretamente.
  workflow?: TaskWorkflow | null;
  // Sprint (P-006) a que a tarefa pertence (no máximo uma). É o único vínculo
  // entre tarefa e sprint. Gravado SOMENTE pelo servidor (server/sprints) —
  // as regras do Firestore impedem o app de alterá-lo diretamente.
  sprintId?: string | null;
}

// ---------------------------------------------------------------------------
// Sprints (P-006)
// ---------------------------------------------------------------------------

// Camada de planejamento sobre as tarefas: a sprint não guarda tarefas nem
// cópias delas. As demandas são as tarefas com `sprintId` igual ao id da sprint.
export interface Sprint {
  id: string;
  workspaceId: string;
  name: string;
  description: string;
  // Datas de calendário "YYYY-MM-DD".
  startDate: string;
  endDate: string;
  creatorId: string;
  creatorName: string;
  participantIds: string[];
  // Projetos (setores) envolvidos.
  projectIds: string[];
  // Encerramento manual. Sem closedAt, a fase vem das datas (planejada/em andamento).
  closedAt?: string | null;
  closedById?: string | null;
  closedByName?: string | null;
  createdAt: string;
  updatedAt?: string;
}

export type SprintPhase = 'planned' | 'active' | 'closed';

// ---------------------------------------------------------------------------
// Fluxo de etapas (P-002)
// ---------------------------------------------------------------------------

export interface WorkflowStage {
  id: string;
  name: string;
  roleId: string;
  // Coluna do Kanban (StatusItem.id) para onde o card vai ao entrar nesta
  // etapa. Ausente, ou se a coluna não existir mais: o card não se move.
  statusId?: string;
}

export interface WorkflowRole {
  id: string;
  name: string;
  // Ordem importa: o primeiro da lista é o titular, que recebe as tarefas.
  memberIds: string[];
}

// Um fluxo de etapas de um projeto: /projectWorkflows/{id}. Um projeto pode
// ter vários fluxos (ex.: "Post" e "Campanha", com responsáveis diferentes);
// cada tarefa escolhe o seu ou fica sem fluxo.
export interface ProjectWorkflow {
  id: string;
  name: string;
  projectId: string;
  workspaceId: string;
  enabled: boolean;
  version: number;
  stages: WorkflowStage[];
  roles: WorkflowRole[];
  createdAt?: string;
  updatedAt: string;
  updatedById?: string;
}

export type WorkflowState = 'in_progress' | 'adjustment' | 'awaiting_review' | 'done';

export interface WorkflowAdjustment {
  round: number;
  requestedById: string;
  requestedByName: string;
  // Etapa em que o ajuste foi pedido (registro; depois do ajuste o fluxo segue normalmente).
  fromStageId: string;
  targetStageId: string;
  note: string;
  requestedAt: string;
  // Quem pediu podia concluir a etapa de origem (responsável, gerente, Admin
  // ou Owner)? Se sim, aprovar o ajuste avança o fluxo; se não (participante),
  // a tarefa volta para o responsável da etapa de origem.
  requesterCanAdvance: boolean;
}

export interface TaskWorkflow {
  // Fluxo (ProjectWorkflow.id) que a tarefa segue.
  workflowId: string;
  stageId: string;
  state: WorkflowState;
  revision: number;
  configVersion: number;
  stageEnteredAt: string;
  participantIds: string[];
  adjustment: WorkflowAdjustment | null;
  // Responsável escolhido só para esta tarefa, por etapa (id da etapa → uid),
  // quando o papel tem mais de uma pessoa. Sem escolha: o titular do papel.
  stageAssignees?: Record<string, string>;
}

export interface Subtask {
  id: string;
  taskId: string;
  workspaceId: string;
  projectId: string;
  title: string;
  status: 'Pendente' | 'Concluído';
  assigneeId?: string;
  assigneeName?: string;
  dueDate?: string;
  priority?: PriorityLevel;
  createdAt: string;
}

export interface TaskComment {
  id: string;
  taskId: string;
  workspaceId: string;
  userId: string;
  userName: string;
  userPhoto?: string;
  text: string;
  createdAt: string;
}

export interface TagItem {
  id: string;
  workspaceId: string;
  name: string;
  color: string;
}

export interface StatusItem {
  id: string;
  workspaceId: string;
  // Projeto dono do status. Ausente apenas na lista legada do workspace (antes
  // dos status por projeto), usada como modelo herdado pelos projetos ainda não
  // inicializados — ver resolveProjectStatuses.
  projectId?: string;
  name: string;
  color: string;
  // Posição da coluna no Kanban (0..n). Ausente apenas em workspaces ainda não
  // inicializados (formato legado) — ver dbService.ensureWorkspaceStatuses.
  order?: number;
  // Status que representa "tarefa concluída" (progresso, atraso, dashboard...).
  isDone?: boolean;
  // Status atribuído às novas tarefas criadas sem status explícito.
  isDefault?: boolean;
}

export type NotificationType =
  | 'assignment'
  | 'project_added'
  | 'comment'
  | 'mention'
  | 'deadline_near'
  | 'overdue'
  | 'task_completed'
  | 'workflow';

export interface AppNotification {
  id: string;
  userId: string;
  workspaceId: string;
  title: string;
  message: string;
  type: NotificationType;
  taskId?: string;
  projectId?: string;
  read: boolean;
  createdAt: string;
  // Autor da ação que originou a notificação (ex.: quem mencionou o usuário).
  // Exigido pela regra do Firestore para notificar outro membro do workspace.
  createdBy?: string;
}

export interface ActivityLog {
  id: string;
  taskId: string;
  workspaceId: string;
  userId: string;
  userName: string;
  action: string;
  details: string;
  createdAt: string;
  // Registros do fluxo de etapas (P-002): `kind: 'workflow'` e dados
  // estruturados da transição (quem agiu, em que condição, em nome de quem).
  kind?: 'workflow';
  meta?: Record<string, unknown>;
}

export interface TaskFilters {
  status?: TaskStatus | 'ALL';
  priority?: PriorityLevel | 'ALL';
  assigneeId?: string | 'ALL';
  projectId?: string | 'ALL';
  tag?: string | 'ALL';
  overdueOnly?: boolean;
  completedOnly?: boolean;
  searchQuery?: string;
}

// Workspace Invitation Types
export type InvitationStatus = 'pending' | 'accepted' | 'expired' | 'cancelled';

export interface WorkspaceInvitation {
  id: string;
  workspaceId: string;
  workspaceName: string;
  inviterId: string;
  inviterName: string;
  inviterEmail: string;
  email: string;
  role: WorkspaceRole;
  status: InvitationStatus;
  tokenHash: string;
  createdAt: string;
  expiresAt: string;
  acceptedAt?: string | null;
  acceptedByUserId?: string | null;
  resendCount?: number;
  lastResentAt?: string | null;
}

export interface PublicInvitationInfo {
  valid: boolean;
  workspaceName?: string;
  inviterName?: string;
  email?: string;
  role?: WorkspaceRole;
  expiresAt?: string;
  error?: string;
}

export interface CreateInvitationDTO {
  workspaceId: string;
  email: string;
  role: WorkspaceRole;
}

export interface AcceptInvitationDTO {
  token: string;
}
