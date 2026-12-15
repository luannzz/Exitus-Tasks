import {
  collection,
  doc,
  getDocs,
  getDoc,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  onSnapshot,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, isFirebaseConfigured } from './config.ts';
import {
  Workspace,
  WorkspaceMember,
  WorkspaceInvitation,
  InvitationStatus,
  Project,
  Task,
  Subtask,
  TaskComment,
  TagItem,
  StatusItem,
  AppNotification,
  ActivityLog,
  TaskStatus,
  PriorityLevel,
  WorkspaceRole,
  UserProfile,
  ProjectWorkflow,
  WorkflowStage,
  WorkflowRole,
  Sprint,
} from '../types/index.ts';
import {
  SPRINT_ERROR_STATUS,
  canCreateSprint,
  checkSprintLifecycle,
  newSprintId,
  planLinkTasks,
  planTransferTasks,
  planUnlinkTask,
  todayKey,
  validateSprintInput,
  type SprintActor,
  type SprintDenied,
  type SprintInput,
  type SprintLinkPlan,
} from '../utils/sprints.ts';
import {
  canManageProjectWorkflow,
  decideWorkflowAction,
  openTasksByStage,
  planHolderTransfers,
  normalizeStages,
  validateWorkflowConfig,
  type WorkflowActionName,
  type WorkflowActionPayload,
} from '../utils/workflow.ts';
import {
  DEFAULT_STATUS_COLOR,
  buildInitialProjectStatuses,
  findStatus,
  getInitialStatus,
  getPendingProjectStatusWrites,
  isDoneStatus,
  resolveProjectStatuses,
  statusKey,
} from '../utils/statusUtils.ts';

// Local storage persistent keys
const LOCAL_DB_PREFIX = 'taskflow_data_';

type StoreType = {
  workspaces: Workspace[];
  workspaceMembers: WorkspaceMember[];
  workspaceInvitations: WorkspaceInvitation[];
  projects: Project[];
  tasks: Task[];
  subtasks: Subtask[];
  comments: TaskComment[];
  tags: TagItem[];
  statuses: StatusItem[];
  notifications: AppNotification[];
  activityLogs: ActivityLog[];
  projectWorkflows: ProjectWorkflow[];
  sprints: Sprint[];
};

function getLocalStore(): StoreType {
  try {
    const raw = localStorage.getItem(LOCAL_DB_PREFIX + 'store');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (!parsed.workspaceInvitations) {
        parsed.workspaceInvitations = [];
      }
      if (!parsed.statuses) {
        parsed.statuses = [];
      }
      if (!parsed.projectWorkflows) {
        parsed.projectWorkflows = [];
      }
      if (!parsed.sprints) {
        parsed.sprints = [];
      }
      return parsed;
    }
  } catch (e) {
    console.error('Failed to parse local store', e);
  }
  return initDefaultStore();
}

function saveLocalStore(store: StoreType) {
  try {
    localStorage.setItem(LOCAL_DB_PREFIX + 'store', JSON.stringify(store));
    notifyLocalListeners();
  } catch (e) {
    console.error('Failed to save local store', e);
  }
}

// Verdadeiro apenas para um objeto "plano" (literal `{}` ou `Object.create(null)`),
// nunca para instâncias de classe. Isso é o que permite ao stripUndefined()
// recursar com segurança em objetos de dados comuns, ao mesmo tempo em que
// preserva intocados valores especiais do Firestore que também são `object`
// mas têm outro protótipo — Timestamp, GeoPoint, DocumentReference e os
// sentinels de FieldValue (serverTimestamp(), arrayUnion(), deleteField()...).
function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') return false;
  if (Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

// Remove recursivamente apenas as propriedades com valor `undefined` (nunca
// `null`) de objetos simples e arrays, antes de gravar no Firestore.
//
// O SDK do Firestore rejeita `undefined` em setDoc()/updateDoc() com
// "Unsupported field value: undefined" — mas campos opcionais vindos de
// formulários (ex.: `startDate: startDate || undefined`) ou de authService
// (ex.: `photoURL: user.photoURL || undefined`) frequentemente chegam com
// esse valor. Diferente de "excluir" um campo (que exige o sentinel
// deleteField() em updateDoc), aqui o campo é apenas omitido do payload —
// equivalente a nunca tê-lo definido, o comportamento correto para create().
//
// `null`, arrays, Timestamps, GeoPoints, DocumentReferences e sentinels de
// FieldValue (incluindo deleteField()) são preservados como estão: não são
// objetos "planos" (ou, no caso de `null`, nem passam pela recursão), então
// nunca são percorridos nem alterados.
export function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => stripUndefined(item)) as unknown as T;
  }

  if (isPlainObject(value)) {
    const result: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value)) {
      if (val === undefined) continue;
      result[key] = stripUndefined(val);
    }
    return result as T;
  }

  return value;
}

function dedupeById<T extends { id: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  const result: T[] = [];
  for (const item of items) {
    if (!item?.id || seen.has(item.id)) continue;
    seen.add(item.id);
    result.push(item);
  }
  return result;
}

// Usuário autenticado de fato via Firebase Auth (sessão real), diferente de
// um uid "demo"/local usado sem login. Para esses usuários, Firestore é a
// única fonte de verdade em operações de escrita: erros de persistência
// devem propagar para a UI em vez de degradar silenciosamente para o
// localStorage (o que mascarava falhas, como em createWorkspace/createProject).
function isAuthenticatedFirestoreUser(): boolean {
  return !!(auth && auth.currentUser);
}

// Local snapshot event listeners
type Listener = () => void;
const localListeners = new Set<Listener>();

function notifyLocalListeners() {
  localListeners.forEach((fn) => {
    try {
      fn();
    } catch (err) {
      console.error(err);
    }
  });
}

export const DEFAULT_WORKSPACE_ID = 'ws_default_1';
export const DEFAULT_OWNER_UID = 'ThtDGUr3ovXgive7aeY3LeGafYJ2';

function initDefaultStore(): StoreType {
  const wsId = DEFAULT_WORKSPACE_ID;
  const userId = DEFAULT_OWNER_UID;
  const ownerEmail = 'luangaspar2016@gmail.com';
  const ownerName = 'Luan Gaspar';
  const proj1Id = 'proj_core_1';
  const proj2Id = 'proj_marketing_2';

  const defaultWorkspaces: Workspace[] = [
    {
      id: wsId,
      name: 'TaskFlow HQ',
      description: 'Workspace principal para operações, produto e engenharia',
      ownerId: userId,
      createdAt: new Date(Date.now() - 30 * 86400000).toISOString(),
    },
  ];

  const defaultMembers: WorkspaceMember[] = [
    {
      id: `${wsId}_${userId}`,
      workspaceId: wsId,
      userId: userId,
      email: ownerEmail,
      displayName: ownerName,
      role: 'Owner',
      photoURL: '',
      joinedAt: new Date(Date.now() - 30 * 86400000).toISOString(),
    },
    {
      id: 'member_2',
      workspaceId: wsId,
      userId: 'user_mariana',
      email: 'mariana.costa@taskflow.io',
      displayName: 'Mariana Costa',
      role: 'Admin',
      photoURL: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=150&auto=format&fit=crop&q=80',
      joinedAt: new Date(Date.now() - 25 * 86400000).toISOString(),
    },
    {
      id: 'member_3',
      workspaceId: wsId,
      userId: 'user_carlos',
      email: 'carlos.dev@taskflow.io',
      displayName: 'Carlos Eduardo',
      role: 'Member',
      photoURL: 'https://images.unsplash.com/photo-1570295999919-56ceb5ecca61?w=150&auto=format&fit=crop&q=80',
      joinedAt: new Date(Date.now() - 20 * 86400000).toISOString(),
    },
    {
      id: 'member_4',
      workspaceId: wsId,
      userId: 'user_beatriz',
      email: 'beatriz.design@taskflow.io',
      displayName: 'Beatriz Lima',
      role: 'Member',
      photoURL: 'https://images.unsplash.com/photo-1580489944761-15a19d654956?w=150&auto=format&fit=crop&q=80',
      joinedAt: new Date(Date.now() - 15 * 86400000).toISOString(),
    },
  ];

  const now = new Date();
  const plusDays = (days: number) => new Date(now.getTime() + days * 86400000).toISOString().split('T')[0];
  const minusDays = (days: number) => new Date(now.getTime() - days * 86400000).toISOString().split('T')[0];

  const defaultProjects: Project[] = [
    {
      id: proj1Id,
      workspaceId: wsId,
      name: 'Lançamento da Plataforma v2.0',
      description: 'Refatoração da arquitetura, implementação do Kanban e inteligência artificial Gemini.',
      color: '#3B82F6', // Blue
      leadId: userId,
      leadName: 'Alexandre Silva',
      memberIds: [userId, 'user_mariana', 'user_carlos', 'user_beatriz'],
      status: 'Em andamento',
      priority: 'Alta',
      startDate: minusDays(14),
      dueDate: plusDays(10),
      createdAt: minusDays(20),
    },
    {
      id: proj2Id,
      workspaceId: wsId,
      name: 'Campanha de Crescimento Q3',
      description: 'Estratégias de marketing de conteúdo, landing page e parcerias com influenciadores.',
      color: '#10B981', // Emerald
      leadId: 'user_mariana',
      leadName: 'Mariana Costa',
      memberIds: ['user_mariana', 'user_beatriz', userId],
      status: 'Planejamento',
      priority: 'Média',
      startDate: minusDays(5),
      dueDate: plusDays(24),
      createdAt: minusDays(10),
    },
  ];

  const defaultTags: TagItem[] = [
    { id: 'tag_1', workspaceId: wsId, name: 'Desenvolvimento', color: '#2563EB' },
    { id: 'tag_2', workspaceId: wsId, name: 'Design & UI', color: '#EC4899' },
    { id: 'tag_3', workspaceId: wsId, name: 'Bug Crítico', color: '#EF4444' },
    { id: 'tag_4', workspaceId: wsId, name: 'Inteligência Artificial', color: '#8B5CF6' },
    { id: 'tag_5', workspaceId: wsId, name: 'Marketing', color: '#10B981' },
    { id: 'tag_6', workspaceId: wsId, name: 'Reunião', color: '#F59E0B' },
  ];

  const task1Id = 'task_1';
  const task2Id = 'task_2';
  const task3Id = 'task_3';
  const task4Id = 'task_4';
  const task5Id = 'task_5';

  const defaultTasks: Task[] = [
    {
      id: task1Id,
      workspaceId: wsId,
      projectId: proj1Id,
      title: 'Integrar endpoint Gemini para quebra automática de subtarefas',
      description: 'Implementar chamada com @google/genai na rota /api/ai/subtasks garantindo parsing seguro do JSON e feedback em tempo real.',
      assigneeId: userId,
      assigneeName: 'Alexandre Silva',
      assigneePhoto: 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=150&auto=format&fit=crop&q=80',
      creatorId: userId,
      creatorName: 'Alexandre Silva',
      collaboratorIds: ['user_carlos'],
      status: 'Em andamento',
      priority: 'Alta',
      createdAt: minusDays(3),
      startDate: minusDays(2),
      dueDate: plusDays(1),
      tags: ['Desenvolvimento', 'Inteligência Artificial'],
      subtasksCount: 3,
      completedSubtasksCount: 2,
      progress: 67,
    },
    {
      id: task2Id,
      workspaceId: wsId,
      projectId: proj1Id,
      title: 'Finalizar design tokens e acessibilidade do modo claro/escuro',
      description: 'Garantir contraste de cores WCAG AA, tipografia com proporção harmônica e padding consistente nos cards.',
      assigneeId: 'user_beatriz',
      assigneeName: 'Beatriz Lima',
      assigneePhoto: 'https://images.unsplash.com/photo-1580489944761-15a19d654956?w=150&auto=format&fit=crop&q=80',
      creatorId: userId,
      creatorName: 'Alexandre Silva',
      collaboratorIds: [],
      status: 'Em revisão',
      priority: 'Média',
      createdAt: minusDays(5),
      startDate: minusDays(4),
      dueDate: plusDays(2),
      tags: ['Design & UI'],
      subtasksCount: 4,
      completedSubtasksCount: 3,
      progress: 75,
    },
    {
      id: task3Id,
      workspaceId: wsId,
      projectId: proj1Id,
      title: 'Corrigir latência no cálculo de progresso ao arrastar no Kanban',
      description: 'Otimizar o state local com updates otimistas enquanto persiste no Firestore em background.',
      assigneeId: 'user_carlos',
      assigneeName: 'Carlos Eduardo',
      assigneePhoto: 'https://images.unsplash.com/photo-1570295999919-56ceb5ecca61?w=150&auto=format&fit=crop&q=80',
      creatorId: 'user_mariana',
      creatorName: 'Mariana Costa',
      collaboratorIds: [userId],
      status: 'A fazer',
      priority: 'Urgente',
      createdAt: minusDays(2),
      startDate: minusDays(1),
      dueDate: minusDays(1), // Overdue for testing filters & indicators!
      tags: ['Bug Crítico', 'Desenvolvimento'],
      subtasksCount: 2,
      completedSubtasksCount: 0,
      progress: 0,
    },
    {
      id: task4Id,
      workspaceId: wsId,
      projectId: proj1Id,
      title: 'Definir regras de segurança Firestore para isolamento de Workspaces',
      description: 'Garantir que usuários só consigam ler/escrever documentos nos quais pertencem como membro verificado.',
      assigneeId: userId,
      assigneeName: 'Alexandre Silva',
      assigneePhoto: 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=150&auto=format&fit=crop&q=80',
      creatorId: userId,
      creatorName: 'Alexandre Silva',
      collaboratorIds: ['user_mariana'],
      status: 'Concluído',
      priority: 'Alta',
      createdAt: minusDays(8),
      startDate: minusDays(7),
      dueDate: minusDays(3),
      tags: ['Desenvolvimento'],
      subtasksCount: 3,
      completedSubtasksCount: 3,
      progress: 100,
    },
    {
      id: task5Id,
      workspaceId: wsId,
      projectId: proj2Id,
      title: 'Mapear canais de distribuição e cronograma editorial',
      description: 'Elaborar matriz de postagens no LinkedIn, newsletter para a base e briefing para parceiros.',
      assigneeId: 'user_mariana',
      assigneeName: 'Mariana Costa',
      assigneePhoto: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=150&auto=format&fit=crop&q=80',
      creatorId: 'user_mariana',
      creatorName: 'Mariana Costa',
      collaboratorIds: [],
      status: 'Backlog',
      priority: 'Baixa',
      createdAt: minusDays(4),
      dueDate: plusDays(15),
      tags: ['Marketing'],
      subtasksCount: 2,
      completedSubtasksCount: 0,
      progress: 0,
    },
  ];

  const defaultSubtasks: Subtask[] = [
    {
      id: 'sub_1',
      taskId: task1Id,
      workspaceId: wsId,
      projectId: proj1Id,
      title: 'Criar rota Express /api/ai/subtasks',
      status: 'Concluído',
      createdAt: minusDays(3),
    },
    {
      id: 'sub_2',
      taskId: task1Id,
      workspaceId: wsId,
      projectId: proj1Id,
      title: 'Configurar schema de retorno JSON estrito para o Gemini',
      status: 'Concluído',
      createdAt: minusDays(2),
    },
    {
      id: 'sub_3',
      taskId: task1Id,
      workspaceId: wsId,
      projectId: proj1Id,
      title: 'Interface do usuário para aceitar/descartar sugestões',
      status: 'Pendente',
      createdAt: minusDays(1),
    },
    {
      id: 'sub_4',
      taskId: task2Id,
      workspaceId: wsId,
      projectId: proj1Id,
      title: 'Auditar paleta de cores no Figma',
      status: 'Concluído',
      createdAt: minusDays(4),
    },
    {
      id: 'sub_5',
      taskId: task2Id,
      workspaceId: wsId,
      projectId: proj1Id,
      title: 'Ajustar contraste dos chips de prioridade',
      status: 'Concluído',
      createdAt: minusDays(3),
    },
    {
      id: 'sub_6',
      taskId: task2Id,
      workspaceId: wsId,
      projectId: proj1Id,
      title: 'Implementar focus-visible em todos os botões',
      status: 'Concluído',
      createdAt: minusDays(2),
    },
    {
      id: 'sub_7',
      taskId: task2Id,
      workspaceId: wsId,
      projectId: proj1Id,
      title: 'Validar em leitor de tela (NVDA)',
      status: 'Pendente',
      createdAt: minusDays(1),
    },
    {
      id: 'sub_8',
      taskId: task3Id,
      workspaceId: wsId,
      projectId: proj1Id,
      title: 'Identificar renders desnecessários no DnD Context',
      status: 'Pendente',
      createdAt: minusDays(1),
    },
    {
      id: 'sub_9',
      taskId: task3Id,
      workspaceId: wsId,
      projectId: proj1Id,
      title: 'Debounce na persistência de reordenação',
      status: 'Pendente',
      createdAt: minusDays(1),
    },
    {
      id: 'sub_10',
      taskId: task4Id,
      workspaceId: wsId,
      projectId: proj1Id,
      title: 'Escrever arquivo firestore.rules',
      status: 'Concluído',
      createdAt: minusDays(7),
    },
    {
      id: 'sub_11',
      taskId: task4Id,
      workspaceId: wsId,
      projectId: proj1Id,
      title: 'Testar acessos com emulador do Firebase',
      status: 'Concluído',
      createdAt: minusDays(6),
    },
    {
      id: 'sub_12',
      taskId: task4Id,
      workspaceId: wsId,
      projectId: proj1Id,
      title: 'Deploy das regras de segurança',
      status: 'Concluído',
      createdAt: minusDays(5),
    },
  ];

  const defaultComments: TaskComment[] = [
    {
      id: 'comm_1',
      taskId: task1Id,
      workspaceId: wsId,
      userId: 'user_carlos',
      userName: 'Carlos Eduardo',
      userPhoto: 'https://images.unsplash.com/photo-1570295999919-56ceb5ecca61?w=150&auto=format&fit=crop&q=80',
      text: 'Testei com o modelo Gemini 2.5 Flash e as sugestões de subtarefas retornam em menos de 1 segundo! Excelente resposta.',
      createdAt: new Date(Date.now() - 4 * 3600000).toISOString(),
    },
    {
      id: 'comm_2',
      taskId: task1Id,
      workspaceId: wsId,
      userId: userId,
      userName: 'Alexandre Silva',
      userPhoto: 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=150&auto=format&fit=crop&q=80',
      text: 'Maravilha! Já vou conectar a opção de adicionar individualmente ou em lote no modal de detalhes.',
      createdAt: new Date(Date.now() - 1 * 3600000).toISOString(),
    },
  ];

  const defaultNotifications: AppNotification[] = [
    {
      id: 'notif_1',
      userId: userId,
      workspaceId: wsId,
      title: 'Nova tarefa atribuída',
      message: 'Você foi atribuído à tarefa "Integrar endpoint Gemini para quebra automática de subtarefas".',
      type: 'assignment',
      taskId: task1Id,
      projectId: proj1Id,
      read: false,
      createdAt: new Date(Date.now() - 3 * 3600000).toISOString(),
    },
    {
      id: 'notif_2',
      userId: userId,
      workspaceId: wsId,
      title: 'Novo comentário',
      message: 'Carlos Eduardo comentou em "Integrar endpoint Gemini": "Testei com o modelo Gemini 2.5 Flash..."',
      type: 'comment',
      taskId: task1Id,
      projectId: proj1Id,
      read: false,
      createdAt: new Date(Date.now() - 2 * 3600000).toISOString(),
    },
    {
      id: 'notif_3',
      userId: userId,
      workspaceId: wsId,
      title: 'Atenção ao prazo',
      message: 'A tarefa "Corrigir latência no cálculo de progresso" está atrasada.',
      type: 'overdue',
      taskId: task3Id,
      projectId: proj1Id,
      read: true,
      createdAt: new Date(Date.now() - 24 * 3600000).toISOString(),
    },
  ];

  const defaultLogs: ActivityLog[] = [
    {
      id: 'log_1',
      taskId: task1Id,
      workspaceId: wsId,
      userId: userId,
      userName: 'Alexandre Silva',
      action: 'Criou a tarefa',
      details: 'Título inicial definido',
      createdAt: minusDays(3),
    },
    {
      id: 'log_2',
      taskId: task1Id,
      workspaceId: wsId,
      userId: userId,
      userName: 'Alexandre Silva',
      action: 'Alterou status',
      details: 'Movido de "A fazer" para "Em andamento"',
      createdAt: minusDays(2),
    },
  ];

  const initialStore: StoreType = {
    workspaces: defaultWorkspaces,
    workspaceMembers: defaultMembers,
    workspaceInvitations: [],
    projects: defaultProjects,
    tasks: defaultTasks,
    subtasks: defaultSubtasks,
    comments: defaultComments,
    tags: defaultTags,
    statuses: [],
    notifications: defaultNotifications,
    activityLogs: defaultLogs,
    projectWorkflows: [],
    sprints: [],
  };

  try {
    localStorage.setItem(LOCAL_DB_PREFIX + 'store', JSON.stringify(initialStore));
  } catch (err) {
    console.error(err);
  }
  return initialStore;
}

// Database Service Implementation
export const dbService = {
  // WORKSPACES
  async getWorkspaces(userId: string): Promise<Workspace[]> {
    // Modo demo local explícito (Alexandre Silva / demo_user_1) sem sessão Firebase Auth
    if (userId === 'demo_user_1' && (!auth || !auth.currentUser)) {
      const store = getLocalStore();
      return store.workspaces.filter(
        (workspace) =>
          workspace.ownerId === userId ||
          store.workspaceMembers.some(
            (member) =>
              member.workspaceId === workspace.id &&
              member.userId === userId
          )
      );
    }

    if (isFirebaseConfigured() && db) {
      try {
        // Busca os vínculos do usuário com workspaces no Firestore (membership).
        // Esta é a fonte primária e obrigatória: se ela falhar, a listagem
        // inteira falha (ver catch abaixo), como sempre foi.
        const membersQuery = query(
          collection(db, 'workspaceMembers'),
          where('userId', '==', userId)
        );

        const membersSnap = await getDocs(membersQuery);

        const workspaceIds = [
          ...new Set(
            membersSnap.docs
              .map((docSnap) => {
                const data = docSnap.data() as WorkspaceMember;
                return data.workspaceId;
              })
              .filter(Boolean)
          ),
        ];

        // Busca cada workspace vinculado por membership individualmente
        const workspaceResults = await Promise.all(
          workspaceIds.map(async (workspaceId) => {
            const workspaceRef = doc(db, 'workspaces', workspaceId);
            const workspaceSnap = await getDoc(workspaceRef);

            if (!workspaceSnap.exists()) {
              return null;
            }

            return {
              id: workspaceSnap.id,
              ...workspaceSnap.data(),
            } as Workspace;
          })
        );

        const membershipWorkspaces = workspaceResults.filter(
          (workspace): workspace is Workspace => workspace !== null
        );

        // Fallback best-effort: workspaces cujo ownerId aponta para o próprio
        // usuário, mesmo sem doc de membership (ex.: falha ao criar
        // workspaceMembers logo após a criação do workspace). Isolado em seu
        // próprio try/catch e tratado separadamente da busca por membership:
        // as regras atuais bloqueiam `list` em /workspaces
        // (allow list: if false — listagem global é intencionalmente
        // vedada), então esta consulta sempre nega com permission-denied.
        // Isso é esperado; uma falha aqui NUNCA deve derrubar o resultado de
        // membership, que é a fonte de verdade e já funciona corretamente.
        let ownedWorkspaces: Workspace[] = [];
        try {
          const ownedQuery = query(
            collection(db, 'workspaces'),
            where('ownerId', '==', userId)
          );
          const ownedSnap = await getDocs(ownedQuery);
          ownedWorkspaces = ownedSnap.docs.map(
            (docSnap) => ({ id: docSnap.id, ...docSnap.data() } as Workspace)
          );
        } catch (ownedErr) {
          console.warn(
            'TaskFlow: Firestore getWorkspaces ownerId fallback query notice (esperado enquanto "list" em /workspaces permanecer bloqueado pelas regras):',
            ownedErr
          );
        }

        return dedupeById([...membershipWorkspaces, ...ownedWorkspaces]);
      } catch (err) {
        console.warn('TaskFlow: Firestore getWorkspaces query notice:', err);
        // Firestore é a fonte de verdade para usuários autenticados.
        // Nunca recorrer ao localStorage para conceder acesso artificial.
        return [];
      }
    }

    // Fallback para armazenamento local apenas se Firebase NÃO estiver configurado (modo offline/demo)
    const store = getLocalStore();
    return store.workspaces.filter(
      (workspace) =>
        workspace.ownerId === userId ||
        store.workspaceMembers.some(
          (member) =>
            member.workspaceId === workspace.id &&
            member.userId === userId
        )
    );
  },

  async seedInitialDataToFirestore(): Promise<void> {
    if (!isFirebaseConfigured() || !db) return;
    try {
      const store = initDefaultStore();
      for (const w of store.workspaces) {
        await setDoc(doc(db, 'workspaces', w.id), w);
      }
      for (const m of store.workspaceMembers) {
        await setDoc(doc(db, 'workspaceMembers', m.id), m);
      }
      for (const p of store.projects) {
        await setDoc(doc(db, 'projects', p.id), p);
      }
      for (const t of store.tasks) {
        await setDoc(doc(db, 'tasks', t.id), t);
      }
      for (const s of store.subtasks) {
        await setDoc(doc(db, 'subtasks', s.id), s);
      }
      for (const c of store.comments) {
        await setDoc(doc(db, 'comments', c.id), c);
      }
      for (const tg of store.tags) {
        await setDoc(doc(db, 'tags', tg.id), tg);
      }
      for (const st of store.statuses) {
        await setDoc(doc(db, 'statuses', st.id), st);
      }
      console.log('TaskFlow: Initial data synchronized to Firestore.');
    } catch (e) {
      console.warn('TaskFlow: Notice during Firestore initialization sync:', e);
    }
  },

  /**
   * Sincroniza o perfil em /users/{uid} e retorna o nome a exibir. O nome
   * salvo no Firestore é a fonte de verdade (pode ser alterado no banco); o do
   * Firebase Auth só é gravado quando o documento ainda não tem nome.
   */
  async ensureUserWorkspaceAccess(user: UserProfile): Promise<string | undefined> {
    if (!isFirebaseConfigured() || !db) return undefined;
    let storedName: string | undefined;
    try {
      // 1. Sync user profile to Firestore /users/{uid}
      const userRef = doc(db, 'users', user.uid);
      const userSnap = await getDoc(userRef);
      storedName = (userSnap.data()?.displayName as string | undefined)?.trim() || undefined;
      await setDoc(
        userRef,
        {
          uid: user.uid,
          email: user.email,
          ...(storedName ? {} : { displayName: user.displayName }),
          photoURL: user.photoURL || '',
          lastLoginAt: new Date().toISOString(),
          ...(userSnap.exists() ? {} : { createdAt: user.createdAt || new Date().toISOString() }),
        },
        { merge: true }
      );

      // 2. Garante o workspace padrão e o vínculo de Owner SOMENTE para o proprietário legítimo (DEFAULT_OWNER_UID)
      if (user.uid === DEFAULT_OWNER_UID) {
        const memberDocId = `${DEFAULT_WORKSPACE_ID}_${user.uid}`;
        try {
          const memberRef = doc(db, 'workspaceMembers', memberDocId);
          const memberSnap = await getDoc(memberRef);

          if (!memberSnap.exists()) {
            if (auth && auth.currentUser) {
              const token = await auth.currentUser.getIdToken();
              if (token) {
                await fetch('/api/workspaces/ensure-owner', {
                  method: 'POST',
                  headers: {
                    Authorization: `Bearer ${token}`,
                    'Content-Type': 'application/json',
                  },
                }).catch(() => {});
              }
            }
          }
        } catch (err) {
          console.warn('TaskFlow: Notice checking workspace member in Firestore:', err);
        }

        // Mantém sincronizado no localStore estritamente para o proprietário legítimo
        const store = getLocalStore();
        const existingMem = store.workspaceMembers.find(
          (m) => m.workspaceId === DEFAULT_WORKSPACE_ID && m.userId === user.uid
        );
        if (!existingMem) {
          store.workspaceMembers.push({
            id: memberDocId,
            workspaceId: DEFAULT_WORKSPACE_ID,
            userId: user.uid,
            email: user.email,
            displayName: user.displayName,
            role: 'Owner',
            photoURL: user.photoURL || '',
            joinedAt: new Date().toISOString(),
          });
          saveLocalStore(store);
          notifyLocalListeners();
        }
      } else {
        // Para qualquer outro usuário (ex: Conta B ou usuário convidado),
        // limpa qualquer membership artificial ao workspace padrão no localStore
        const store = getLocalStore();
        const initialCount = store.workspaceMembers.length;
        store.workspaceMembers = store.workspaceMembers.filter(
          (m) => !(m.workspaceId === DEFAULT_WORKSPACE_ID && m.userId === user.uid)
        );
        if (store.workspaceMembers.length !== initialCount) {
          saveLocalStore(store);
          notifyLocalListeners();
        }
      }
    } catch (err) {
      console.warn('TaskFlow: Notice during ensureUserWorkspaceAccess:', err);
    }
    return storedName;
  },

  async createWorkspace(name: string, description: string, user: { uid: string; displayName: string; email: string; photoURL?: string }): Promise<Workspace> {
    const wsId = 'ws_' + Date.now();
    const newWs: Workspace = {
      id: wsId,
      name,
      description,
      ownerId: user.uid,
      createdAt: new Date().toISOString(),
    };

    if (isFirebaseConfigured() && db) {
      try {
        await setDoc(doc(db, 'workspaces', wsId), stripUndefined(newWs));
        const memberId = `${wsId}_${user.uid}`;
        const newMember: WorkspaceMember = {
          id: memberId,
          workspaceId: wsId,
          userId: user.uid,
          email: user.email,
          displayName: user.displayName,
          role: 'Owner',
          photoURL: user.photoURL,
          joinedAt: new Date().toISOString(),
        };
        await setDoc(doc(db, 'workspaceMembers', memberId), stripUndefined(newMember));
        return newWs;
      } catch (e) {
        console.error('TaskFlow: Firestore createWorkspace error:', e);
        // Para usuários autenticados, Firestore é a fonte de verdade: um erro
        // real de persistência deve chegar à UI, em vez de cair silenciosamente
        // para o localStorage (o que fazia a UI exibir "sucesso" para um
        // workspace que, na prática, nunca ficou visível/consistente).
        if (isAuthenticatedFirestoreUser()) {
          throw e;
        }
      }
    }

    const store = getLocalStore();
    store.workspaces.unshift(newWs);
    const newMember: WorkspaceMember = {
      id: 'mem_' + Date.now(),
      workspaceId: wsId,
      userId: user.uid,
      email: user.email,
      displayName: user.displayName,
      role: 'Owner',
      photoURL: user.photoURL,
      joinedAt: new Date().toISOString(),
    };
    store.workspaceMembers.push(newMember);
    saveLocalStore(store);
    return newWs;
  },

  async updateWorkspace(workspaceId: string, data: Partial<Workspace>): Promise<void> {
    if (isFirebaseConfigured() && db) {
      try {
        await updateDoc(
          doc(db, 'workspaces', workspaceId),
          stripUndefined({ ...data, updatedAt: new Date().toISOString() })
        );
        return;
      } catch (e) {
        console.warn(e);
      }
    }
    const store = getLocalStore();
    const idx = store.workspaces.findIndex((w) => w.id === workspaceId);
    if (idx >= 0) {
      store.workspaces[idx] = { ...store.workspaces[idx], ...data, updatedAt: new Date().toISOString() };
      saveLocalStore(store);
    }
  },

  // Exclui o workspace e tudo que pertence a ele. Só apagar o doc do
  // workspace (como era feito antes) deixava projetos/tarefas/subtarefas/
  // comentários/tags/status/membros e notificações órfãos no Firestore —
  // por exemplo, notificações de workspaces de teste já excluídos
  // continuavam aparecendo indefinidamente na Caixa de Entrada de quem as
  // recebeu. A ordem importa: tudo que depende do workspace ainda existir
  // (ou da membership do Owner) é apagado ANTES do próprio workspace.
  //
  // Limite conhecido das regras de segurança: `notifications` só pode ser
  // apagada pelo próprio destinatário (resource.data.userId == auth.uid),
  // então só conseguimos limpar aqui as notificações de quem está excluindo
  // o workspace — as de outros membros ficam órfãs no Firestore e por isso
  // também são filtradas na leitura (ver accessibleWorkspaceIds em
  // NotificationContext), que é a defesa real contra notificações órfãs já
  // existentes (inclusive as de deleções feitas fora do app, ex.: console).
  // `workspaceInvitations` e `activityLogs` são geridos pelo backend / são
  // propositalmente imutáveis e por isso não são apagados pelo cliente.
  async deleteWorkspace(workspaceId: string): Promise<void> {
    if (isFirebaseConfigured() && db) {
      try {
        const deleteByWorkspace = async (
          collectionName: string,
          extraConstraints: ReturnType<typeof where>[] = []
        ) => {
          try {
            const q = query(
              collection(db!, collectionName),
              where('workspaceId', '==', workspaceId),
              ...extraConstraints
            );
            const snap = await getDocs(q);
            await Promise.allSettled(snap.docs.map((d) => deleteDoc(d.ref)));
          } catch (err) {
            console.warn(`TaskFlow: Falha ao limpar "${collectionName}" do workspace ${workspaceId}:`, err);
          }
        };

        const currentUid = auth?.currentUser?.uid;

        await Promise.all([
          deleteByWorkspace('tasks'),
          deleteByWorkspace('subtasks'),
          deleteByWorkspace('comments'),
          deleteByWorkspace('projects'),
          deleteByWorkspace('tags'),
          deleteByWorkspace('statuses'),
          deleteByWorkspace('workspaceMembers'),
          currentUid
            ? deleteByWorkspace('notifications', [where('userId', '==', currentUid)])
            : Promise.resolve(),
        ]);

        await deleteDoc(doc(db, 'workspaces', workspaceId));
        notifyLocalListeners();
        return;
      } catch (e) {
        console.warn(e);
      }
    }
    const store = getLocalStore();
    store.workspaces = store.workspaces.filter((w) => w.id !== workspaceId);
    store.workspaceMembers = store.workspaceMembers.filter((m) => m.workspaceId !== workspaceId);
    store.projects = store.projects.filter((p) => p.workspaceId !== workspaceId);
    store.tasks = store.tasks.filter((t) => t.workspaceId !== workspaceId);
    store.subtasks = store.subtasks.filter((s) => s.workspaceId !== workspaceId);
    store.comments = store.comments.filter((c) => c.workspaceId !== workspaceId);
    store.tags = store.tags.filter((t) => t.workspaceId !== workspaceId);
    store.statuses = store.statuses.filter((s) => s.workspaceId !== workspaceId);
    store.notifications = store.notifications.filter((n) => n.workspaceId !== workspaceId);
    store.activityLogs = store.activityLogs.filter((l) => l.workspaceId !== workspaceId);
    saveLocalStore(store);
  },

  // MEMBERS
  async getMembers(workspaceId: string): Promise<WorkspaceMember[]> {
    if (isFirebaseConfigured() && db) {
      try {
        const q = query(collection(db, 'workspaceMembers'), where('workspaceId', '==', workspaceId));
        const snap = await getDocs(q);
        const list: WorkspaceMember[] = [];
        const seenIds = new Set<string>();
        snap.forEach((d) => {
          const item = { id: d.id, ...d.data() } as WorkspaceMember;
          if (!seenIds.has(item.id)) {
            seenIds.add(item.id);
            list.push(item);
          }
        });

        // Workspaces criados pelo cliente (fora do fluxo de seed/backend) nunca têm
        // o documento de membership do Owner em workspaceMembers, pois sua criação
        // direta é bloqueada pelas regras (allow create: if false — apenas o backend
        // cria membros). O próprio isWorkspaceMember() já trata isso via fallback
        // no workspaces.ownerId; replicamos aqui para que o Owner também apareça
        // na lista de membros (necessário para poder ser selecionado/mencionado).
        if (!list.some((m) => m.role === 'Owner')) {
          try {
            const wsSnap = await getDoc(doc(db, 'workspaces', workspaceId));
            if (wsSnap.exists()) {
              const ownerId = (wsSnap.data() as Workspace).ownerId;
              if (ownerId && !list.some((m) => m.userId === ownerId)) {
                const ownerSnap = await getDoc(doc(db, 'users', ownerId));
                const ownerData = ownerSnap.exists() ? ownerSnap.data() : null;
                list.unshift({
                  id: `${workspaceId}_${ownerId}`,
                  workspaceId,
                  userId: ownerId,
                  email: ownerData?.email || '',
                  displayName: ownerData?.displayName || 'Owner',
                  role: 'Owner',
                  photoURL: ownerData?.photoURL || '',
                  joinedAt: (wsSnap.data() as Workspace).createdAt || new Date().toISOString(),
                });
              }
            }
          } catch (err) {
            console.warn('TaskFlow: Notice ensuring workspace owner in members list:', err);
          }
        }

        // O nome em /users/{uid} prevalece sobre a cópia guardada na membership,
        // para que uma renomeação no perfil apareça em todo o workspace.
        await Promise.all(
          list.map(async (m) => {
            try {
              const userSnap = await getDoc(doc(db!, 'users', m.userId));
              const name = (userSnap.data()?.displayName as string | undefined)?.trim();
              if (name) m.displayName = name;
            } catch {
              // mantém o nome da membership
            }
          })
        );

        return list;
      } catch (e) {
        console.warn('TaskFlow: Firestore getMembers error:', e);
        return [];
      }
    }
    const store = getLocalStore();
    const seen = new Set<string>();
    return store.workspaceMembers
      .filter((m) => m.workspaceId === workspaceId)
      .filter((m) => {
        if (seen.has(m.id)) return false;
        seen.add(m.id);
        return true;
      });
  },

  async addMember(workspaceId: string, email: string, displayName: string, role: WorkspaceRole): Promise<WorkspaceMember> {
    const member: WorkspaceMember = {
      id: 'mem_' + Date.now(),
      workspaceId,
      userId: 'user_' + Date.now(),
      email,
      displayName: displayName || email.split('@')[0],
      role,
      photoURL: `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(displayName || email)}`,
      joinedAt: new Date().toISOString(),
    };

    if (isFirebaseConfigured() && db) {
      try {
        await setDoc(doc(db, 'workspaceMembers', member.id), stripUndefined(member));
        return member;
      } catch (e) {
        console.warn(e);
      }
    }

    const store = getLocalStore();
    store.workspaceMembers.push(member);
    saveLocalStore(store);
    return member;
  },

  async updateMemberRole(memberId: string, role: WorkspaceRole): Promise<void> {
    if (isFirebaseConfigured() && db) {
      try {
        await updateDoc(doc(db, 'workspaceMembers', memberId), stripUndefined({ role }));
        return;
      } catch (e) {
        console.warn(e);
      }
    }
    const store = getLocalStore();
    const idx = store.workspaceMembers.findIndex((m) => m.id === memberId);
    if (idx >= 0) {
      store.workspaceMembers[idx].role = role;
      saveLocalStore(store);
    }
  },

  async removeMember(memberId: string): Promise<void> {
    if (isFirebaseConfigured() && db) {
      try {
        await deleteDoc(doc(db, 'workspaceMembers', memberId));
        return;
      } catch (e) {
        console.warn(e);
      }
    }
    const store = getLocalStore();
    store.workspaceMembers = store.workspaceMembers.filter((m) => m.id !== memberId);
    saveLocalStore(store);
  },

  // INVITATIONS
  async getWorkspaceInvitations(workspaceId: string): Promise<WorkspaceInvitation[]> {
    const now = new Date();
    if (isFirebaseConfigured() && db) {
      try {
        const q = query(collection(db, 'workspaceInvitations'), where('workspaceId', '==', workspaceId));
        const snap = await getDocs(q);
        const list: WorkspaceInvitation[] = [];
        const seenIds = new Set<string>();
        snap.forEach((d) => {
          const item = { id: d.id, ...d.data() } as WorkspaceInvitation;
          if (item.status === 'pending' && new Date(item.expiresAt) < now) {
            item.status = 'expired';
          }
          if (!seenIds.has(item.id)) {
            seenIds.add(item.id);
            list.push(item);
          }
        });
        return list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      } catch (e) {
        console.warn('TaskFlow: Firestore getWorkspaceInvitations error:', e);
        return [];
      }
    }
    const store = getLocalStore();
    const list = (store.workspaceInvitations || []).filter((inv) => inv.workspaceId === workspaceId);
    return list
      .map((item) => {
        if (item.status === 'pending' && new Date(item.expiresAt) < now) {
          return { ...item, status: 'expired' as const };
        }
        return item;
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  },

  async getInvitationByTokenHash(tokenHash: string): Promise<WorkspaceInvitation | null> {
    const now = new Date();
    if (isFirebaseConfigured() && db) {
      try {
        const q = query(collection(db, 'workspaceInvitations'), where('tokenHash', '==', tokenHash));
        const snap = await getDocs(q);
        if (!snap.empty) {
          const d = snap.docs[0];
          const item = { id: d.id, ...d.data() } as WorkspaceInvitation;
          if (item.status === 'pending' && new Date(item.expiresAt) < now) {
            item.status = 'expired';
          }
          return item;
        }
        return null;
      } catch (e) {
        console.warn('TaskFlow: Firestore getInvitationByTokenHash error:', e);
        return null;
      }
    }
    const store = getLocalStore();
    const found = (store.workspaceInvitations || []).find((inv) => inv.tokenHash === tokenHash);
    if (found) {
      if (found.status === 'pending' && new Date(found.expiresAt) < now) {
        return { ...found, status: 'expired' as const };
      }
      return found;
    }
    return null;
  },

  async createInvitation(invitationData: Omit<WorkspaceInvitation, 'id'>): Promise<WorkspaceInvitation> {
    const id = 'inv_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7);
    const invitation: WorkspaceInvitation = {
      ...invitationData,
      id,
    };

    if (isFirebaseConfigured() && db) {
      try {
        await setDoc(doc(db, 'workspaceInvitations', id), invitation);
        return invitation;
      } catch (e) {
        console.warn(e);
      }
    }

    const store = getLocalStore();
    if (!store.workspaceInvitations) store.workspaceInvitations = [];
    store.workspaceInvitations.push(invitation);
    saveLocalStore(store);
    return invitation;
  },

  async updateInvitationStatus(
    id: string,
    status: InvitationStatus,
    extraData?: Partial<WorkspaceInvitation>
  ): Promise<void> {
    const updates = {
      status,
      ...extraData,
    };

    if (isFirebaseConfigured() && db) {
      try {
        await updateDoc(doc(db, 'workspaceInvitations', id), updates);
        return;
      } catch (e) {
        console.warn(e);
      }
    }

    const store = getLocalStore();
    if (!store.workspaceInvitations) store.workspaceInvitations = [];
    const idx = store.workspaceInvitations.findIndex((inv) => inv.id === id);
    if (idx >= 0) {
      store.workspaceInvitations[idx] = {
        ...store.workspaceInvitations[idx],
        ...updates,
      };
      saveLocalStore(store);
    }
  },

  async cancelInvitation(id: string): Promise<void> {
    return this.updateInvitationStatus(id, 'cancelled');
  },

  async resendInvitation(id: string, newTokenHash: string, newExpiresAt: string): Promise<void> {
    const store = getLocalStore();
    const existing = store.workspaceInvitations?.find((i) => i.id === id);
    const count = (existing?.resendCount || 0) + 1;

    const updates = {
      tokenHash: newTokenHash,
      expiresAt: newExpiresAt,
      status: 'pending' as InvitationStatus,
      resendCount: count,
      lastResentAt: new Date().toISOString(),
    };

    if (isFirebaseConfigured() && db) {
      try {
        await updateDoc(doc(db, 'workspaceInvitations', id), updates);
        return;
      } catch (e) {
        console.warn(e);
      }
    }

    if (existing) {
      Object.assign(existing, updates);
      saveLocalStore(store);
    }
  },

  // PROJECTS
  async getProjects(workspaceId: string): Promise<Project[]> {
    if (isFirebaseConfigured() && db) {
      try {
        const q = query(collection(db, 'projects'), where('workspaceId', '==', workspaceId));
        const snap = await getDocs(q);
        const list: Project[] = [];
        const seenIds = new Set<string>();
        snap.forEach((d) => {
          const item = { id: d.id, ...d.data() } as Project;
          if (!seenIds.has(item.id)) {
            seenIds.add(item.id);
            list.push(item);
          }
        });
        return list;
      } catch (e) {
        console.warn('TaskFlow: Firestore getProjects error:', e);
        return [];
      }
    }
    const store = getLocalStore();
    const seen = new Set<string>();
    return store.projects
      .filter((p) => p.workspaceId === workspaceId)
      .filter((p) => {
        if (seen.has(p.id)) return false;
        seen.add(p.id);
        return true;
      });
  },

  async createProject(projectData: Omit<Project, 'id' | 'createdAt'>): Promise<Project> {
    const id = 'proj_' + Date.now();
    const newProj: Project = {
      ...projectData,
      id,
      createdAt: new Date().toISOString(),
    };
    // Todo projeto novo nasce com o próprio conjunto de status (modelo padrão).
    const initialStatuses = buildInitialProjectStatuses(newProj.workspaceId, id);

    if (isFirebaseConfigured() && db) {
      try {
        // Projeto e status no mesmo lote: nunca existe projeto novo sem status próprios.
        const batch = writeBatch(db);
        batch.set(doc(db, 'projects', id), stripUndefined(newProj));
        initialStatuses.forEach((st) => batch.set(doc(db!, 'statuses', st.id), stripUndefined(st)));
        await batch.commit();
        return newProj;
      } catch (e) {
        console.error('TaskFlow: Firestore createProject error:', e);
        if (isAuthenticatedFirestoreUser()) {
          throw e;
        }
      }
    }

    const store = getLocalStore();
    store.projects.unshift(newProj);
    store.statuses.push(...initialStatuses);
    saveLocalStore(store);
    return newProj;
  },

  async updateProject(projectId: string, data: Partial<Project>): Promise<void> {
    if (isFirebaseConfigured() && db) {
      try {
        await updateDoc(
          doc(db, 'projects', projectId),
          stripUndefined({ ...data, updatedAt: new Date().toISOString() })
        );
        return;
      } catch (e) {
        console.warn(e);
      }
    }
    const store = getLocalStore();
    const idx = store.projects.findIndex((p) => p.id === projectId);
    if (idx >= 0) {
      store.projects[idx] = { ...store.projects[idx], ...data, updatedAt: new Date().toISOString() };
      saveLocalStore(store);
    }
  },

  async deleteProject(projectId: string): Promise<void> {
    if (isFirebaseConfigured() && db) {
      try {
        await deleteDoc(doc(db, 'projects', projectId));
        return;
      } catch (e) {
        console.warn(e);
      }
    }
    const store = getLocalStore();
    store.projects = store.projects.filter((p) => p.id !== projectId);
    store.tasks = store.tasks.filter((t) => t.projectId !== projectId);
    store.subtasks = store.subtasks.filter((s) => s.projectId !== projectId);
    store.statuses = store.statuses.filter((s) => s.projectId !== projectId);
    saveLocalStore(store);
  },

  // TASKS
  async getTasks(workspaceId: string, projectId?: string): Promise<Task[]> {
    if (isFirebaseConfigured() && db) {
      try {
        let q = query(collection(db, 'tasks'), where('workspaceId', '==', workspaceId));
        if (projectId) {
          q = query(collection(db, 'tasks'), where('workspaceId', '==', workspaceId), where('projectId', '==', projectId));
        }
        const snap = await getDocs(q);
        const list: Task[] = [];
        const seenIds = new Set<string>();
        snap.forEach((d) => {
          const item = { id: d.id, ...d.data() } as Task;
          if (!seenIds.has(item.id)) {
            seenIds.add(item.id);
            list.push(item);
          }
        });
        return list;
      } catch (e) {
        console.warn('TaskFlow: Firestore getTasks error:', e);
        return [];
      }
    }
    const store = getLocalStore();
    const seen = new Set<string>();
    return store.tasks
      .filter((t) => {
        if (t.workspaceId !== workspaceId) return false;
        if (projectId && t.projectId !== projectId) return false;
        return true;
      })
      .filter((t) => {
        if (seen.has(t.id)) return false;
        seen.add(t.id);
        return true;
      });
  },

  async createTask(taskData: Omit<Task, 'id' | 'createdAt' | 'subtasksCount' | 'completedSubtasksCount' | 'progress'>): Promise<Task> {
    const id = 'task_' + Date.now();
    const newTask: Task = {
      ...taskData,
      id,
      createdAt: new Date().toISOString(),
      subtasksCount: 0,
      completedSubtasksCount: 0,
      progress: 0,
    };

    if (isFirebaseConfigured() && db) {
      try {
        await setDoc(doc(db, 'tasks', id), stripUndefined(newTask));
        await this._logActivity({
          taskId: id,
          workspaceId: taskData.workspaceId,
          userId: taskData.creatorId,
          userName: taskData.creatorName || 'Usuário',
          action: 'Criou a tarefa',
          details: `Tarefa "${taskData.title}" criada.`,
        });
        notifyLocalListeners();
        return newTask;
      } catch (e) {
        console.error('TaskFlow: Firestore createTask error:', e);
        if (isAuthenticatedFirestoreUser()) {
          throw e;
        }
      }
    }

    const store = getLocalStore();
    store.tasks.unshift(newTask);

    // Add activity log
    store.activityLogs.unshift({
      id: 'log_' + Date.now(),
      taskId: id,
      workspaceId: taskData.workspaceId,
      userId: taskData.creatorId,
      userName: taskData.creatorName || 'Usuário',
      action: 'Criou a tarefa',
      details: `Tarefa "${taskData.title}" criada.`,
      createdAt: new Date().toISOString(),
    });

    // Notify assignee if assigned to someone else
    if (taskData.assigneeId && taskData.assigneeId !== taskData.creatorId) {
      store.notifications.unshift({
        id: 'notif_' + Date.now(),
        userId: taskData.assigneeId,
        workspaceId: taskData.workspaceId,
        title: 'Nova tarefa atribuída',
        message: `Você foi atribuído à tarefa "${taskData.title}".`,
        type: 'assignment',
        taskId: id,
        projectId: taskData.projectId,
        read: false,
        createdAt: new Date().toISOString(),
      });
    }

    saveLocalStore(store);
    return newTask;
  },

  async updateTask(taskId: string, data: Partial<Task>, author?: { uid: string; displayName: string }): Promise<void> {
    if (isFirebaseConfigured() && db) {
      try {
        const taskRef = doc(db, 'tasks', taskId);
        let prev: Task | null = null;
        if (author) {
          const prevSnap = await getDoc(taskRef);
          if (prevSnap.exists()) prev = { id: prevSnap.id, ...prevSnap.data() } as Task;
        }

        await updateDoc(taskRef, stripUndefined(data));

        if (author && prev) {
          const changes = this._describeTaskChanges(prev, data);
          for (const change of changes) {
            await this._logActivity({
              taskId,
              workspaceId: prev.workspaceId,
              userId: author.uid,
              userName: author.displayName,
              action: change.action,
              details: change.details,
            });
          }
        }

        notifyLocalListeners();
        return;
      } catch (e) {
        console.warn(e);
      }
    }

    const store = getLocalStore();
    const idx = store.tasks.findIndex((t) => t.id === taskId);
    if (idx >= 0) {
      const prev = store.tasks[idx];
      store.tasks[idx] = { ...prev, ...data };

      // Log meaningful changes
      if (author) {
        const changes = this._describeTaskChanges(prev, data);
        changes.forEach((change) => {
          store.activityLogs.unshift({
            id: 'log_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8),
            taskId,
            workspaceId: prev.workspaceId,
            userId: author.uid,
            userName: author.displayName,
            action: change.action,
            details: change.details,
            createdAt: new Date().toISOString(),
          });
        });

        // If completed notification
        const wsStatuses = resolveProjectStatuses(
          store.statuses.filter((s) => s.workspaceId === prev.workspaceId),
          store.tasks.filter((t) => t.workspaceId === prev.workspaceId),
          prev.workspaceId,
          prev.projectId
        );
        if (
          data.status !== undefined &&
          isDoneStatus(wsStatuses, data.status) &&
          !isDoneStatus(wsStatuses, prev.status) &&
          prev.creatorId &&
          prev.creatorId !== author.uid
        ) {
          store.notifications.unshift({
            id: 'notif_' + Date.now(),
            userId: prev.creatorId,
            workspaceId: prev.workspaceId,
            title: 'Tarefa concluída',
            message: `${author.displayName} concluiu a tarefa "${prev.title}".`,
            type: 'task_completed',
            taskId,
            projectId: prev.projectId,
            read: false,
            createdAt: new Date().toISOString(),
          });
        }
      }

      saveLocalStore(store);
    }
  },

  // Computes a human-readable list of activity log entries for a task update.
  _describeTaskChanges(prev: Task, data: Partial<Task>): { action: string; details: string }[] {
    const changes: { action: string; details: string }[] = [];

    if (data.title !== undefined && data.title !== prev.title) {
      changes.push({ action: 'Alterou o título', details: `De "${prev.title}" para "${data.title}"` });
    }
    if (data.description !== undefined && data.description !== prev.description) {
      changes.push({ action: 'Alterou a descrição', details: 'Descrição da tarefa foi atualizada' });
    }
    if (data.status !== undefined && data.status !== prev.status) {
      changes.push({ action: 'Alterou status', details: `De "${prev.status}" para "${data.status}"` });
    }
    if (data.priority !== undefined && data.priority !== prev.priority) {
      changes.push({ action: 'Alterou prioridade', details: `De "${prev.priority}" para "${data.priority}"` });
    }
    if (data.assigneeId !== undefined && data.assigneeId !== prev.assigneeId) {
      const prevName = prev.assigneeName || 'Não atribuído';
      const nextName = data.assigneeName || (data.assigneeId ? data.assigneeId : 'Não atribuído');
      changes.push({ action: 'Alterou responsável', details: `De "${prevName}" para "${nextName}"` });
    }
    if (data.dueDate !== undefined && data.dueDate !== prev.dueDate) {
      changes.push({
        action: 'Alterou prazo',
        details: `De "${prev.dueDate || 'sem prazo'}" para "${data.dueDate || 'sem prazo'}"`,
      });
    }
    if (data.startDate !== undefined && data.startDate !== prev.startDate) {
      changes.push({
        action: 'Alterou data de início',
        details: `De "${prev.startDate || 'sem data'}" para "${data.startDate || 'sem data'}"`,
      });
    }
    if (data.tags !== undefined) {
      const prevTags = prev.tags || [];
      const nextTags = data.tags || [];
      const added = nextTags.filter((t) => !prevTags.includes(t));
      const removed = prevTags.filter((t) => !nextTags.includes(t));
      if (added.length || removed.length) {
        const parts: string[] = [];
        if (added.length) parts.push(`+ ${added.join(', ')}`);
        if (removed.length) parts.push(`- ${removed.join(', ')}`);
        changes.push({ action: 'Alterou tags', details: parts.join(' | ') });
      }
    }
    if (data.collaboratorIds !== undefined) {
      const prevC = prev.collaboratorIds || [];
      const nextC = data.collaboratorIds || [];
      const changed = prevC.length !== nextC.length || prevC.some((c) => !nextC.includes(c));
      if (changed) {
        changes.push({ action: 'Alterou colaboradores', details: `${nextC.length} colaborador(es) na tarefa` });
      }
    }
    if (data.attachments !== undefined) {
      const prevLen = (prev.attachments || []).length;
      const nextLen = data.attachments.length;
      if (nextLen > prevLen) {
        changes.push({ action: 'Anexou arquivo(s)', details: `${nextLen - prevLen} novo(s) anexo(s)` });
      } else if (nextLen < prevLen) {
        changes.push({ action: 'Removeu anexo(s)', details: `${prevLen - nextLen} anexo(s) removido(s)` });
      }
    }

    return changes;
  },

  // Persists a single activity log entry, respecting the current storage mode.
  async _logActivity(entry: Omit<ActivityLog, 'id' | 'createdAt'>): Promise<void> {
    const log: ActivityLog = {
      ...entry,
      id: 'log_' + Date.now() + '_' + Math.random().toString(36).substring(2, 8),
      createdAt: new Date().toISOString(),
    };

    if (isFirebaseConfigured() && db) {
      try {
        await setDoc(doc(db, 'activityLogs', log.id), log);
        return;
      } catch (e) {
        console.warn('TaskFlow: Firestore log activity error:', e);
      }
    }

    const store = getLocalStore();
    store.activityLogs.unshift(log);
    saveLocalStore(store);
  },

  async deleteTask(taskId: string): Promise<void> {
    if (isFirebaseConfigured() && db) {
      try {
        await deleteDoc(doc(db, 'tasks', taskId));
        notifyLocalListeners();
        return;
      } catch (e) {
        console.warn(e);
      }
    }
    const store = getLocalStore();
    store.tasks = store.tasks.filter((t) => t.id !== taskId);
    store.subtasks = store.subtasks.filter((s) => s.taskId !== taskId);
    store.comments = store.comments.filter((c) => c.taskId !== taskId);
    store.activityLogs = store.activityLogs.filter((l) => l.taskId !== taskId);
    saveLocalStore(store);
  },

  async duplicateTask(taskId: string, user: { uid: string; displayName: string }): Promise<Task | null> {
    if (isFirebaseConfigured() && db) {
      try {
        const origSnap = await getDoc(doc(db, 'tasks', taskId));
        if (!origSnap.exists()) return null;
        const orig = { ...origSnap.data(), id: origSnap.id } as Task;

        const [{ docs, tasks }, subtasksToCopy] = await Promise.all([
          this._loadStatusState(orig.workspaceId),
          this.getSubtasks(taskId, orig.workspaceId),
        ]);
        const initialStatus =
          getInitialStatus(resolveProjectStatuses(docs, tasks, orig.workspaceId, orig.projectId)) || orig.status;

        const newId = 'task_' + Date.now();
        const now = new Date().toISOString();
        const duplicatedTask: Task = {
          ...orig,
          id: newId,
          title: `${orig.title} (Cópia)`,
          creatorId: user.uid,
          creatorName: user.displayName,
          createdAt: now,
          status: initialStatus,
          progress: 0,
          subtasksCount: subtasksToCopy.length,
          completedSubtasksCount: 0,
          // A cópia nasce no status inicial: não herda a conclusão da original.
          completedAt: undefined,
          completedById: undefined,
          completedByName: undefined,
          // O fluxo de etapas (P-002) é gravado só pelo servidor: a cópia nasce
          // fora dele e entra na etapa 1 depois (WorkspaceContext.duplicateTask).
          workflow: undefined,
          // Sprint (P-006): a cópia nasce fora da sprint (vínculo só pelo servidor).
          sprintId: undefined,
        };

        const batch = writeBatch(db);
        batch.set(doc(db, 'tasks', newId), stripUndefined(duplicatedTask));
        subtasksToCopy.forEach((st, i) => {
          const subId = 'sub_' + Date.now() + '_' + i;
          batch.set(
            doc(db!, 'subtasks', subId),
            stripUndefined({ ...st, id: subId, taskId: newId, status: 'Pendente', createdAt: now })
          );
        });
        await batch.commit();

        await this._logActivity({
          taskId: newId,
          workspaceId: orig.workspaceId,
          userId: user.uid,
          userName: user.displayName,
          action: 'Criou a tarefa',
          details: `Tarefa "${duplicatedTask.title}" duplicada de "${orig.title}".`,
        });
        notifyLocalListeners();
        return duplicatedTask;
      } catch (e) {
        console.error('TaskFlow: Firestore duplicateTask error:', e);
        if (isAuthenticatedFirestoreUser()) {
          throw e;
        }
      }
    }

    const store = getLocalStore();
    const orig = store.tasks.find((t) => t.id === taskId);
    if (!orig) return null;

    const newId = 'task_' + Date.now();
    const initialStatus =
      getInitialStatus(
        resolveProjectStatuses(
          store.statuses.filter((s) => s.workspaceId === orig.workspaceId),
          store.tasks.filter((t) => t.workspaceId === orig.workspaceId),
          orig.workspaceId,
          orig.projectId
        )
      ) || orig.status;
    const duplicatedTask: Task = {
      ...orig,
      id: newId,
      title: `${orig.title} (Cópia)`,
      creatorId: user.uid,
      creatorName: user.displayName,
      createdAt: new Date().toISOString(),
      status: initialStatus,
      progress: 0,
      subtasksCount: 0,
      completedSubtasksCount: 0,
      completedAt: undefined,
      completedById: undefined,
      completedByName: undefined,
      workflow: undefined,
      sprintId: undefined,
    };

    store.tasks.unshift(duplicatedTask);

    // Duplicate subtasks
    const subtasksToCopy = store.subtasks.filter((s) => s.taskId === taskId);
    subtasksToCopy.forEach((st, i) => {
      store.subtasks.push({
        ...st,
        id: 'sub_' + Date.now() + '_' + i,
        taskId: newId,
        status: 'Pendente',
        createdAt: new Date().toISOString(),
      });
    });

    duplicatedTask.subtasksCount = subtasksToCopy.length;
    duplicatedTask.completedSubtasksCount = 0;
    duplicatedTask.progress = 0;

    saveLocalStore(store);
    return duplicatedTask;
  },

  // SUBTASKS
  async getSubtasks(taskId: string, workspaceId?: string): Promise<Subtask[]> {
    if (isFirebaseConfigured() && db) {
      try {
        // workspaceId é exigido na query para satisfazer a regra de segurança
        // (allow read: if isWorkspaceMember(resource.data.workspaceId)), que não pode
        // ser validada em uma listagem filtrada apenas por taskId.
        const constraints = [where('taskId', '==', taskId)];
        if (workspaceId) constraints.push(where('workspaceId', '==', workspaceId));
        const q = query(collection(db, 'subtasks'), ...constraints);
        const snap = await getDocs(q);
        const list: Subtask[] = [];
        snap.forEach((d) => list.push({ id: d.id, ...d.data() } as Subtask));
        return list;
      } catch (e) {
        console.warn('TaskFlow: Firestore getSubtasks error:', e);
        return [];
      }
    }
    const store = getLocalStore();
    return store.subtasks.filter((s) => s.taskId === taskId);
  },

  async createSubtask(
    data: Omit<Subtask, 'id' | 'createdAt'>,
    author?: { uid: string; displayName: string }
  ): Promise<Subtask> {
    const id = 'sub_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6);
    const newSub: Subtask = {
      ...data,
      id,
      createdAt: new Date().toISOString(),
    };

    if (isFirebaseConfigured() && db) {
      try {
        await setDoc(doc(db, 'subtasks', id), stripUndefined(newSub));
        await this._syncSubtaskStats(data.taskId);
        if (author) {
          await this._logActivity({
            taskId: data.taskId,
            workspaceId: data.workspaceId,
            userId: author.uid,
            userName: author.displayName,
            action: 'Adicionou subtarefa',
            details: `"${data.title}"`,
          });
        }
        notifyLocalListeners();
        return newSub;
      } catch (e) {
        console.error('TaskFlow: Firestore createSubtask error:', e);
        if (isAuthenticatedFirestoreUser()) {
          throw e;
        }
      }
    }

    const store = getLocalStore();
    store.subtasks.push(newSub);

    // Recalculate parent task progress
    this._recalculateTaskProgress(store, data.taskId);
    if (author) {
      store.activityLogs.unshift({
        id: 'log_' + Date.now() + '_' + Math.random().toString(36).substring(2, 8),
        taskId: data.taskId,
        workspaceId: data.workspaceId,
        userId: author.uid,
        userName: author.displayName,
        action: 'Adicionou subtarefa',
        details: `"${data.title}"`,
        createdAt: new Date().toISOString(),
      });
    }
    saveLocalStore(store);
    return newSub;
  },

  async updateSubtask(
    subtaskId: string,
    data: Partial<Pick<Subtask, 'title' | 'priority' | 'assigneeId' | 'assigneeName' | 'dueDate'>>,
    author?: { uid: string; displayName: string }
  ): Promise<void> {
    if (isFirebaseConfigured() && db) {
      try {
        const subRef = doc(db, 'subtasks', subtaskId);
        let prev: Subtask | null = null;
        if (author) {
          const prevSnap = await getDoc(subRef);
          if (prevSnap.exists()) prev = { id: prevSnap.id, ...prevSnap.data() } as Subtask;
        }

        await updateDoc(subRef, stripUndefined(data));

        if (author && prev && data.title !== undefined && data.title !== prev.title) {
          await this._logActivity({
            taskId: prev.taskId,
            workspaceId: prev.workspaceId,
            userId: author.uid,
            userName: author.displayName,
            action: 'Editou subtarefa',
            details: `De "${prev.title}" para "${data.title}"`,
          });
        }

        notifyLocalListeners();
        return;
      } catch (e) {
        console.warn('TaskFlow: Firestore updateSubtask error:', e);
      }
    }

    const store = getLocalStore();
    const idx = store.subtasks.findIndex((s) => s.id === subtaskId);
    if (idx >= 0) {
      const prev = store.subtasks[idx];
      store.subtasks[idx] = { ...prev, ...data };
      if (author && data.title !== undefined && data.title !== prev.title) {
        store.activityLogs.unshift({
          id: 'log_' + Date.now() + '_' + Math.random().toString(36).substring(2, 8),
          taskId: prev.taskId,
          workspaceId: prev.workspaceId,
          userId: author.uid,
          userName: author.displayName,
          action: 'Editou subtarefa',
          details: `De "${prev.title}" para "${data.title}"`,
          createdAt: new Date().toISOString(),
        });
      }
      saveLocalStore(store);
    }
  },

  async toggleSubtask(
    subtaskId: string,
    status: 'Pendente' | 'Concluído',
    author?: { uid: string; displayName: string }
  ): Promise<void> {
    if (isFirebaseConfigured() && db) {
      try {
        const subRef = doc(db, 'subtasks', subtaskId);
        const prevSnap = await getDoc(subRef);
        const prev = prevSnap.exists() ? ({ id: prevSnap.id, ...prevSnap.data() } as Subtask) : null;

        await updateDoc(subRef, { status });

        if (prev) {
          await this._syncSubtaskStats(prev.taskId);
          if (author) {
            await this._logActivity({
              taskId: prev.taskId,
              workspaceId: prev.workspaceId,
              userId: author.uid,
              userName: author.displayName,
              action: status === 'Concluído' ? 'Concluiu subtarefa' : 'Reabriu subtarefa',
              details: `"${prev.title}"`,
            });
          }
        }

        notifyLocalListeners();
        return;
      } catch (e) {
        console.warn('TaskFlow: Firestore toggleSubtask error:', e);
      }
    }

    const store = getLocalStore();
    const st = store.subtasks.find((s) => s.id === subtaskId);
    if (st) {
      st.status = status;
      this._recalculateTaskProgress(store, st.taskId);
      if (author) {
        store.activityLogs.unshift({
          id: 'log_' + Date.now() + '_' + Math.random().toString(36).substring(2, 8),
          taskId: st.taskId,
          workspaceId: st.workspaceId,
          userId: author.uid,
          userName: author.displayName,
          action: status === 'Concluído' ? 'Concluiu subtarefa' : 'Reabriu subtarefa',
          details: `"${st.title}"`,
          createdAt: new Date().toISOString(),
        });
      }
      saveLocalStore(store);
    }
  },

  async deleteSubtask(subtaskId: string, author?: { uid: string; displayName: string }): Promise<void> {
    if (isFirebaseConfigured() && db) {
      try {
        const subRef = doc(db, 'subtasks', subtaskId);
        const prevSnap = await getDoc(subRef);
        const prev = prevSnap.exists() ? ({ id: prevSnap.id, ...prevSnap.data() } as Subtask) : null;

        await deleteDoc(subRef);

        if (prev) {
          await this._syncSubtaskStats(prev.taskId);
          if (author) {
            await this._logActivity({
              taskId: prev.taskId,
              workspaceId: prev.workspaceId,
              userId: author.uid,
              userName: author.displayName,
              action: 'Removeu subtarefa',
              details: `"${prev.title}"`,
            });
          }
        }

        notifyLocalListeners();
        return;
      } catch (e) {
        console.warn('TaskFlow: Firestore deleteSubtask error:', e);
      }
    }
    const store = getLocalStore();
    const st = store.subtasks.find((s) => s.id === subtaskId);
    if (st) {
      const taskId = st.taskId;
      store.subtasks = store.subtasks.filter((s) => s.id !== subtaskId);
      this._recalculateTaskProgress(store, taskId);
      if (author) {
        store.activityLogs.unshift({
          id: 'log_' + Date.now() + '_' + Math.random().toString(36).substring(2, 8),
          taskId,
          workspaceId: st.workspaceId,
          userId: author.uid,
          userName: author.displayName,
          action: 'Removeu subtarefa',
          details: `"${st.title}"`,
          createdAt: new Date().toISOString(),
        });
      }
      saveLocalStore(store);
    }
  },

  // Recomputes and persists the parent task's subtask counters/progress in Firestore.
  async _syncSubtaskStats(taskId: string): Promise<void> {
    if (isFirebaseConfigured() && db) {
      try {
        const q = query(collection(db, 'subtasks'), where('taskId', '==', taskId));
        const snap = await getDocs(q);
        let total = 0;
        let completed = 0;
        snap.forEach((d) => {
          total += 1;
          if ((d.data() as Subtask).status === 'Concluído') completed += 1;
        });

        const taskRef = doc(db, 'tasks', taskId);
        const taskSnap = await getDoc(taskRef);
        const taskData = taskSnap.exists() ? (taskSnap.data() as Task) : undefined;
        let taskIsDone = false;
        if (total === 0 && taskData) {
          const wsStatuses = resolveProjectStatuses(
            await this.getStatuses(taskData.workspaceId),
            [],
            taskData.workspaceId,
            taskData.projectId
          );
          taskIsDone = isDoneStatus(wsStatuses, taskData.status);
        }
        const progress = total > 0 ? Math.round((completed / total) * 100) : taskIsDone ? 100 : 0;

        await updateDoc(taskRef, {
          subtasksCount: total,
          completedSubtasksCount: completed,
          progress,
        });
        return;
      } catch (e) {
        console.warn('TaskFlow: Firestore sync subtask stats error:', e);
      }
    }

    const store = getLocalStore();
    this._recalculateTaskProgress(store, taskId);
    saveLocalStore(store);
  },

  _recalculateTaskProgress(store: StoreType, taskId: string) {
    const parent = store.tasks.find((t) => t.id === taskId);
    if (!parent) return;

    const taskSubs = store.subtasks.filter((s) => s.taskId === taskId);
    const total = taskSubs.length;
    const completed = taskSubs.filter((s) => s.status === 'Concluído').length;

    parent.subtasksCount = total;
    parent.completedSubtasksCount = completed;
    const wsStatuses = resolveProjectStatuses(
      store.statuses.filter((s) => s.workspaceId === parent.workspaceId),
      [],
      parent.workspaceId,
      parent.projectId
    );
    parent.progress =
      total > 0 ? Math.round((completed / total) * 100) : isDoneStatus(wsStatuses, parent.status) ? 100 : 0;
  },

  // COMMENTS
  async getComments(taskId: string, workspaceId?: string): Promise<TaskComment[]> {
    if (isFirebaseConfigured() && db) {
      try {
        // workspaceId é exigido na query para satisfazer a regra de segurança
        // (allow read: if isWorkspaceMember(resource.data.workspaceId)), que não pode
        // ser validada em uma listagem filtrada apenas por taskId.
        const constraints = [where('taskId', '==', taskId)];
        if (workspaceId) constraints.push(where('workspaceId', '==', workspaceId));
        const q = query(collection(db, 'comments'), ...constraints);
        const snap = await getDocs(q);
        const list: TaskComment[] = [];
        snap.forEach((d) => list.push({ id: d.id, ...d.data() } as TaskComment));
        return list.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
      } catch (e) {
        console.warn('TaskFlow: Firestore getComments error:', e);
        return [];
      }
    }
    const store = getLocalStore();
    return store.comments
      .filter((c) => c.taskId === taskId)
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  },

  async addComment(data: Omit<TaskComment, 'id' | 'createdAt'>): Promise<TaskComment> {
    const id = 'comm_' + Date.now();
    const newComment: TaskComment = {
      ...data,
      id,
      createdAt: new Date().toISOString(),
    };
    const shortText = data.text.length > 80 ? `${data.text.slice(0, 80)}...` : data.text;

    if (isFirebaseConfigured() && db) {
      try {
        await setDoc(doc(db, 'comments', id), newComment);
        await this._logActivity({
          taskId: data.taskId,
          workspaceId: data.workspaceId,
          userId: data.userId,
          userName: data.userName,
          action: 'Comentou',
          details: shortText,
        });
        notifyLocalListeners();
        return newComment;
      } catch (e) {
        console.warn('TaskFlow: Firestore addComment error:', e);
      }
    }

    const store = getLocalStore();
    store.comments.push(newComment);
    store.activityLogs.unshift({
      id: 'log_' + Date.now() + '_' + Math.random().toString(36).substring(2, 8),
      taskId: data.taskId,
      workspaceId: data.workspaceId,
      userId: data.userId,
      userName: data.userName,
      action: 'Comentou',
      details: shortText,
      createdAt: new Date().toISOString(),
    });

    // Notify task assignee if someone else commented
    const parentTask = store.tasks.find((t) => t.id === data.taskId);
    if (parentTask && parentTask.assigneeId && parentTask.assigneeId !== data.userId) {
      store.notifications.unshift({
        id: 'notif_' + Date.now(),
        userId: parentTask.assigneeId,
        workspaceId: data.workspaceId,
        title: 'Novo comentário na tarefa',
        message: `${data.userName} comentou em "${parentTask.title}": "${data.text.slice(0, 60)}..."`,
        type: 'comment',
        taskId: data.taskId,
        projectId: parentTask.projectId,
        read: false,
        createdAt: new Date().toISOString(),
      });
    }

    saveLocalStore(store);
    return newComment;
  },

  async deleteComment(commentId: string, author?: { uid: string; displayName: string }): Promise<void> {
    if (isFirebaseConfigured() && db) {
      try {
        const commRef = doc(db, 'comments', commentId);
        let prev: TaskComment | null = null;
        if (author) {
          const prevSnap = await getDoc(commRef);
          if (prevSnap.exists()) prev = { id: prevSnap.id, ...prevSnap.data() } as TaskComment;
        }

        await deleteDoc(commRef);

        if (author && prev) {
          await this._logActivity({
            taskId: prev.taskId,
            workspaceId: prev.workspaceId,
            userId: author.uid,
            userName: author.displayName,
            action: 'Removeu comentário',
            details: prev.text.length > 80 ? `${prev.text.slice(0, 80)}...` : prev.text,
          });
        }

        notifyLocalListeners();
        return;
      } catch (e) {
        console.warn('TaskFlow: Firestore deleteComment error:', e);
      }
    }
    const store = getLocalStore();
    const prev = store.comments.find((c) => c.id === commentId);
    store.comments = store.comments.filter((c) => c.id !== commentId);
    if (author && prev) {
      store.activityLogs.unshift({
        id: 'log_' + Date.now() + '_' + Math.random().toString(36).substring(2, 8),
        taskId: prev.taskId,
        workspaceId: prev.workspaceId,
        userId: author.uid,
        userName: author.displayName,
        action: 'Removeu comentário',
        details: prev.text.length > 80 ? `${prev.text.slice(0, 80)}...` : prev.text,
        createdAt: new Date().toISOString(),
      });
    }
    saveLocalStore(store);
  },

  // TAGS
  async getTags(workspaceId: string): Promise<TagItem[]> {
    if (isFirebaseConfigured() && db) {
      try {
        const q = query(collection(db, 'tags'), where('workspaceId', '==', workspaceId));
        const snap = await getDocs(q);
        const list: TagItem[] = [];
        snap.forEach((d) => list.push({ id: d.id, ...d.data() } as TagItem));
        return list;
      } catch (e) {
        console.warn('TaskFlow: Firestore getTags error:', e);
        return [];
      }
    }
    const store = getLocalStore();
    return store.tags.filter((t) => t.workspaceId === workspaceId);
  },

  async createTag(workspaceId: string, name: string, color: string): Promise<TagItem> {
    const trimmed = name.trim();

    // Evita duplicados (case-insensitive) dentro do workspace atual
    const existing = await this.getTags(workspaceId);
    const dup = existing.find((t) => t.name.trim().toLowerCase() === trimmed.toLowerCase());
    if (dup) return dup;

    const id = 'tag_' + Date.now();
    const newTag: TagItem = { id, workspaceId, name: trimmed, color };

    if (isFirebaseConfigured() && db) {
      try {
        await setDoc(doc(db, 'tags', id), newTag);
        return newTag;
      } catch (e) {
        console.error('TaskFlow: Firestore createTag error:', e);
        if (isAuthenticatedFirestoreUser()) {
          throw e;
        }
      }
    }

    const store = getLocalStore();
    store.tags.push(newTag);
    saveLocalStore(store);
    return newTag;
  },

  // task.tags guarda o NOME da tag, então excluir a tag também a remove das
  // tarefas do workspace que a usam (mesmo esquema de lotes de deleteStatus).
  async deleteTag(workspaceId: string, tagId: string): Promise<void> {
    if (isFirebaseConfigured() && db) {
      const firestore = db;
      const tagSnap = await getDoc(doc(firestore, 'tags', tagId));
      if (!tagSnap.exists()) return;
      const tagKey = String(tagSnap.data().name ?? '').trim().toLowerCase();

      const taskSnap = await getDocs(query(collection(firestore, 'tasks'), where('workspaceId', '==', workspaceId)));
      const taskUpdates: { id: string; tags: string[] }[] = [];
      taskSnap.forEach((d) => {
        const current: string[] = (d.data().tags || []).filter(Boolean);
        const next = current.filter((t) => t.trim().toLowerCase() !== tagKey);
        if (next.length !== current.length) taskUpdates.push({ id: d.id, tags: next });
      });

      const CHUNK = 450;
      const chunks: { id: string; tags: string[] }[][] = [];
      for (let i = 0; i < taskUpdates.length; i += CHUNK) chunks.push(taskUpdates.slice(i, i + CHUNK));
      if (chunks.length === 0) chunks.push([]);
      for (let i = 0; i < chunks.length; i++) {
        const batch = writeBatch(firestore);
        chunks[i].forEach((t) => batch.update(doc(firestore, 'tasks', t.id), { tags: t.tags }));
        if (i === chunks.length - 1) batch.delete(doc(firestore, 'tags', tagId));
        await batch.commit();
      }
      notifyLocalListeners();
      return;
    }

    const store = getLocalStore();
    const target = store.tags.find((t) => t.id === tagId);
    if (target) {
      const tagKey = target.name.trim().toLowerCase();
      store.tasks = store.tasks.map((t) =>
        t.workspaceId === workspaceId && t.tags?.some((n) => n?.trim().toLowerCase() === tagKey)
          ? { ...t, tags: t.tags.filter((n) => n?.trim().toLowerCase() !== tagKey) }
          : t
      );
    }
    store.tags = store.tags.filter((t) => t.id !== tagId);
    saveLocalStore(store);
  },

  // STATUSES
  // Cada projeto tem a própria lista de status: documentos em /statuses com
  // `projectId` (ver resolveProjectStatuses). Documentos sem `projectId` são a
  // lista legada do workspace, mantida intacta e usada apenas como modelo
  // herdado pelos projetos ainda não inicializados. task.status continua
  // guardando o NOME do status (compatível com MCP/busca/IA), resolvido dentro
  // do projeto da tarefa; por isso renomear/excluir migra, na mesma operação,
  // apenas as tarefas do projeto.
  async getStatuses(workspaceId: string): Promise<StatusItem[]> {
    if (isFirebaseConfigured() && db) {
      try {
        const q = query(collection(db, 'statuses'), where('workspaceId', '==', workspaceId));
        const snap = await getDocs(q);
        const list: StatusItem[] = [];
        snap.forEach((d) => list.push({ id: d.id, ...d.data() } as StatusItem));
        return list;
      } catch (e) {
        console.warn('TaskFlow: Firestore getStatuses error:', e);
        return [];
      }
    }
    const store = getLocalStore();
    return store.statuses.filter((s) => s.workspaceId === workspaceId);
  },

  // Lê status + tarefas do workspace direto da fonte de verdade. Diferente de
  // getStatuses()/getTasks(), propaga erros: uma contagem de tarefas "zerada"
  // por falha de leitura não pode liberar a exclusão de um status em uso.
  async _loadStatusState(workspaceId: string): Promise<{ docs: StatusItem[]; tasks: Task[] }> {
    if (isFirebaseConfigured() && db) {
      const [statusSnap, taskSnap] = await Promise.all([
        getDocs(query(collection(db, 'statuses'), where('workspaceId', '==', workspaceId))),
        getDocs(query(collection(db, 'tasks'), where('workspaceId', '==', workspaceId))),
      ]);
      const docs: StatusItem[] = [];
      statusSnap.forEach((d) => docs.push({ id: d.id, ...d.data() } as StatusItem));
      const tasks: Task[] = [];
      taskSnap.forEach((d) => tasks.push({ id: d.id, ...d.data() } as Task));
      return { docs, tasks };
    }
    const store = getLocalStore();
    return {
      docs: store.statuses.filter((s) => s.workspaceId === workspaceId),
      tasks: store.tasks.filter((t) => t.workspaceId === workspaceId),
    };
  },

  // Aplica, em lotes do Firestore (limite de 500 operações), as alterações de
  // tarefas e de status. As escritas de status vão sempre no ÚLTIMO lote, junto
  // com as últimas tarefas: até ~450 tarefas afetadas tudo é atômico; acima
  // disso, uma falha parcial deixa tarefas com o nome antigo, que continuam
  // visíveis (coluna de fallback) e são migradas ao repetir a ação.
  async _commitStatusChanges(
    workspaceId: string,
    projectId: string,
    taskUpdates: { id: string; status: TaskStatus }[],
    statusSets: StatusItem[],
    statusDeletes: string[] = []
  ): Promise<void> {
    if (isFirebaseConfigured() && db) {
      const firestore = db;
      const CHUNK = 450;
      const taskChunks: { id: string; status: TaskStatus }[][] = [];
      for (let i = 0; i < taskUpdates.length; i += CHUNK) taskChunks.push(taskUpdates.slice(i, i + CHUNK));
      if (taskChunks.length === 0) taskChunks.push([]);

      for (let i = 0; i < taskChunks.length; i++) {
        const batch = writeBatch(firestore);
        taskChunks[i].forEach((t) => batch.update(doc(firestore, 'tasks', t.id), { status: t.status }));
        if (i === taskChunks.length - 1) {
          statusSets.forEach((st) =>
            batch.set(doc(firestore, 'statuses', st.id), stripUndefined({ ...st, workspaceId, projectId }), {
              merge: true,
            })
          );
          statusDeletes.forEach((id) => batch.delete(doc(firestore, 'statuses', id)));
        }
        await batch.commit();
      }
      notifyLocalListeners();
      return;
    }

    const store = getLocalStore();
    const newStatusById = new Map(taskUpdates.map((t) => [t.id, t.status]));
    store.tasks = store.tasks.map((t) => (newStatusById.has(t.id) ? { ...t, status: newStatusById.get(t.id)! } : t));
    statusSets.forEach((st) => {
      const idx = store.statuses.findIndex((s) => s.id === st.id);
      const merged = { ...(idx >= 0 ? store.statuses[idx] : {}), ...st, workspaceId, projectId } as StatusItem;
      if (idx >= 0) store.statuses[idx] = merged;
      else store.statuses.push(merged);
    });
    store.statuses = store.statuses.filter((s) => !statusDeletes.includes(s.id));
    saveLocalStore(store);
  },

  // Garante que todos os status exibidos no projeto existam como documentos do
  // próprio projeto, com `order`. Num projeto ainda não inicializado, grava a
  // cópia herdada da lista legada do workspace (+ status em uso nas tarefas do
  // projeto); depois disso apenas registra status usados em tarefas que ainda
  // não têm documento (ex.: criados via MCP). Chamado somente antes de uma
  // alteração feita pelo usuário — nunca ao abrir o quadro.
  async ensureProjectStatuses(workspaceId: string, projectId: string): Promise<StatusItem[]> {
    const { docs, tasks } = await this._loadStatusState(workspaceId);
    const pending = getPendingProjectStatusWrites(docs, tasks, workspaceId, projectId);
    if (pending.length === 0) return docs;
    await this._commitStatusChanges(workspaceId, projectId, [], pending);
    const byId = new Map<string, StatusItem>(docs.map((d) => [d.id, d]));
    pending.forEach((p) => byId.set(p.id, { ...byId.get(p.id), ...p }));
    return Array.from(byId.values());
  },

  // Estado já inicializado (todos os itens persistidos) para as operações de
  // gerenciamento; `tasks` contém apenas as tarefas do projeto.
  async _loadResolvedStatuses(
    workspaceId: string,
    projectId: string
  ): Promise<{ list: StatusItem[]; tasks: Task[] }> {
    if (!projectId) throw new Error('Projeto não informado.');
    await this.ensureProjectStatuses(workspaceId, projectId);
    const { docs, tasks } = await this._loadStatusState(workspaceId);
    const projectTasks = tasks.filter((t) => t.projectId === projectId);
    return { list: resolveProjectStatuses(docs, projectTasks, workspaceId, projectId), tasks: projectTasks };
  },

  async createStatus(
    workspaceId: string,
    projectId: string,
    name: string,
    color: string = DEFAULT_STATUS_COLOR
  ): Promise<StatusItem> {
    const trimmed = name.trim();
    if (!trimmed) throw new Error('Nome do status é obrigatório.');

    const { list } = await this._loadResolvedStatuses(workspaceId, projectId);
    // Evita duplicados no projeto (case-insensitive): retorna o status já existente
    const dup = findStatus(list, trimmed);
    if (dup) return dup;

    const order = list.reduce((max, s) => Math.max(max, s.order ?? -1), -1) + 1;
    const newStatus: StatusItem = { id: 'status_' + Date.now(), workspaceId, projectId, name: trimmed, color, order };
    await this._commitStatusChanges(workspaceId, projectId, [], [newStatus]);
    return newStatus;
  },

  async renameStatus(workspaceId: string, projectId: string, statusId: string, newName: string): Promise<void> {
    const trimmed = newName.trim();
    if (!trimmed) throw new Error('Nome do status é obrigatório.');

    const { list, tasks } = await this._loadResolvedStatuses(workspaceId, projectId);
    const target = list.find((s) => s.id === statusId);
    if (!target) throw new Error('Status não encontrado.');
    const conflict = findStatus(list, trimmed);
    if (conflict && conflict.id !== statusId) throw new Error(`Já existe um status chamado "${conflict.name}".`);
    if (target.name === trimmed) return;

    const affected = tasks
      .filter((t) => statusKey(t.status) === statusKey(target.name))
      .map((t) => ({ id: t.id, status: trimmed }));
    await this._commitStatusChanges(workspaceId, projectId, affected, [{ ...target, name: trimmed }]);
  },

  async deleteStatus(
    workspaceId: string,
    projectId: string,
    statusId: string,
    options: { moveTasksToId?: string; newDoneStatusId?: string | null; newDefaultStatusId?: string } = {}
  ): Promise<void> {
    const { list, tasks } = await this._loadResolvedStatuses(workspaceId, projectId);
    const target = list.find((s) => s.id === statusId);
    if (!target) throw new Error('Status não encontrado.');
    if (list.length <= 1) throw new Error('É necessário manter ao menos um status no projeto.');

    const others = list.filter((s) => s.id !== statusId);
    const pick = (id?: string | null) => (id ? others.find((s) => s.id === id) : undefined);

    const affectedTasks = tasks.filter((t) => statusKey(t.status) === statusKey(target.name));
    const destination = pick(options.moveTasksToId);
    if (affectedTasks.length > 0 && !destination) {
      throw new Error('Escolha um status de destino para as tarefas deste status.');
    }

    const statusSets: StatusItem[] = [];
    if (target.isDefault) {
      const newDefault = pick(options.newDefaultStatusId);
      if (!newDefault) throw new Error('Escolha o novo status inicial.');
      statusSets.push({ ...newDefault, isDefault: true });
    }
    if (target.isDone && options.newDoneStatusId) {
      const newDone = pick(options.newDoneStatusId);
      if (!newDone) throw new Error('Status de conclusão inválido.');
      const existing = statusSets.find((s) => s.id === newDone.id);
      if (existing) existing.isDone = true;
      else statusSets.push({ ...newDone, isDone: true });
    }

    const taskUpdates = destination ? affectedTasks.map((t) => ({ id: t.id, status: destination.name })) : [];
    await this._commitStatusChanges(workspaceId, projectId, taskUpdates, statusSets, [statusId]);
  },

  async reorderStatuses(workspaceId: string, projectId: string, orderedIds: string[]): Promise<void> {
    const { list } = await this._loadResolvedStatuses(workspaceId, projectId);
    const byId = new Map<string, StatusItem>(list.map((s) => [s.id, s]));
    // Ids desconhecidos são ignorados e status ausentes da lista recebida
    // (ex.: criados por outro usuário nesse meio tempo) vão para o fim.
    const ordered = [
      ...orderedIds.filter((id) => byId.has(id)),
      ...list.filter((s) => !orderedIds.includes(s.id)).map((s) => s.id),
    ];
    const changed = ordered
      .map((id, index) => ({ ...byId.get(id)!, order: index }))
      .filter((s) => byId.get(s.id)!.order !== s.order);
    if (changed.length === 0) return;
    await this._commitStatusChanges(workspaceId, projectId, [], changed);
  },

  // Define qual status do projeto exerce um papel especial (conclusão ou
  // inicial). O papel é exclusivo: os demais status do projeto perdem o marcador.
  async setStatusRole(
    workspaceId: string,
    projectId: string,
    statusId: string,
    role: 'isDone' | 'isDefault'
  ): Promise<void> {
    const { list } = await this._loadResolvedStatuses(workspaceId, projectId);
    if (!list.some((s) => s.id === statusId)) throw new Error('Status não encontrado.');
    const changed = list
      .filter((s) => (s.id === statusId) !== !!s[role])
      .map((s) => ({ ...s, [role]: s.id === statusId }));
    if (changed.length === 0) return;
    await this._commitStatusChanges(workspaceId, projectId, [], changed);
  },

  // FLUXO DE ETAPAS (P-002)
  // Leitura da configuração do fluxo dos projetos. A gravação (configuração e
  // transições) é feita pelo servidor — ver src/firebase/workflowApi.ts. As
  // funções local* abaixo existem só para o modo local (sem Firebase), usado
  // em demonstração e testes no navegador: lá não há servidor validando.
  async getProjectWorkflows(workspaceId: string): Promise<ProjectWorkflow[]> {
    if (isFirebaseConfigured() && db) {
      try {
        const snap = await getDocs(query(collection(db, 'projectWorkflows'), where('workspaceId', '==', workspaceId)));
        // Documentos do formato anterior (um fluxo por projeto) não tinham id/nome.
        return snap.docs.map((d) => {
          const data = d.data() as ProjectWorkflow;
          return { ...data, id: data.id || d.id, name: data.name || 'Fluxo principal' };
        });
      } catch (e) {
        console.warn('Prisma: Firestore getProjectWorkflows error:', e);
        return [];
      }
    }
    return getLocalStore().projectWorkflows.filter((w) => w.workspaceId === workspaceId);
  },

  _localActor(store: StoreType, workspaceId: string, projectId: string, uid: string) {
    const ws = store.workspaces.find((w) => w.id === workspaceId);
    const member = store.workspaceMembers.find((m) => m.workspaceId === workspaceId && m.userId === uid);
    const role: WorkspaceRole | null = ws?.ownerId === uid ? 'Owner' : member?.role ?? null;
    const project = store.projects.find((p) => p.id === projectId);
    const names = new Map<string, string>();
    store.workspaceMembers
      .filter((m) => m.workspaceId === workspaceId)
      .forEach((m) => names.set(m.userId, m.displayName || m.email));
    return { role, isLead: project?.leadId === uid, names };
  },

  _localProjectStatuses(store: StoreType, workspaceId: string, projectId: string): StatusItem[] {
    return resolveProjectStatuses(
      store.statuses.filter((s) => s.workspaceId === workspaceId),
      store.tasks.filter((t) => t.workspaceId === workspaceId),
      workspaceId,
      projectId
    );
  },

  _localProjectStatus(store: StoreType, workspaceId: string, projectId: string, flag: 'isDone' | 'isDefault') {
    return this._localProjectStatuses(store, workspaceId, projectId).find((s) => s[flag])?.name ?? null;
  },

  async localWorkflowAction(
    taskId: string,
    action: WorkflowActionName,
    payload: WorkflowActionPayload,
    expectedRevision: number | undefined,
    actor: { uid: string; displayName: string }
  ): Promise<Task> {
    const store = getLocalStore();
    const idx = store.tasks.findIndex((t) => t.id === taskId);
    if (idx < 0) throw new Error('Tarefa não encontrada.');
    const task = store.tasks[idx];
    if (expectedRevision !== undefined && (task.workflow?.revision ?? 0) !== expectedRevision) {
      throw new Error('Esta tarefa já avançou no fluxo. Atualize e tente de novo.');
    }
    const choosing = action === 'start' || action === 'switchWorkflow';
    const workflowId = choosing ? payload.workflowId ?? null : task.workflow?.workflowId ?? null;
    const config =
      store.projectWorkflows.find((w) => w.id === workflowId && w.projectId === task.projectId) ?? null;
    if (choosing && workflowId && !config) throw new Error('Fluxo não encontrado neste projeto.');
    const { role, isLead, names } = this._localActor(store, task.workspaceId, task.projectId, actor.uid);
    const now = new Date().toISOString();
    const decision = decideWorkflowAction(
      task,
      config,
      action,
      payload,
      { uid: actor.uid, name: names.get(actor.uid) || actor.displayName, role, isLead },
      {
        doneStatus: this._localProjectStatus(store, task.workspaceId, task.projectId, 'isDone'),
        initialStatus: this._localProjectStatus(store, task.workspaceId, task.projectId, 'isDefault'),
        statuses: this._localProjectStatuses(store, task.workspaceId, task.projectId),
        now,
        nameOf: (uid) => names.get(uid),
      }
    );
    if (decision.ok === false) throw new Error(decision.message);
    const updated = { ...task, ...decision.taskPatch } as Task;
    store.tasks[idx] = updated;
    const revision = updated.workflow?.revision ?? 0;
    store.activityLogs.unshift({
      id: `${taskId}_wf_${revision}`,
      taskId,
      workspaceId: task.workspaceId,
      userId: actor.uid,
      userName: names.get(actor.uid) || actor.displayName,
      action: decision.log.action,
      details: decision.log.details,
      createdAt: now,
      kind: 'workflow',
      meta: decision.log.meta,
    });
    decision.notifications.forEach((n, i) =>
      store.notifications.unshift({
        id: `notif_wf_${taskId}_${revision}_${i}`,
        userId: n.userId,
        workspaceId: task.workspaceId,
        title: n.title,
        message: n.message,
        type: 'workflow',
        taskId,
        projectId: task.projectId,
        read: false,
        createdAt: now,
        createdBy: actor.uid,
      })
    );
    saveLocalStore(store);
    return updated;
  },

  async localSaveProjectWorkflow(
    projectId: string,
    workflowId: string | undefined,
    input: { name: string; enabled: boolean; stages: WorkflowStage[]; roles: WorkflowRole[] },
    actor: { uid: string; displayName: string }
  ): Promise<{ config: ProjectWorkflow; transferred: number; removedFromFlow: number }> {
    const store = getLocalStore();
    const project = store.projects.find((p) => p.id === projectId);
    if (!project) throw new Error('Projeto não encontrado.');
    const { role, isLead, names } = this._localActor(store, project.workspaceId, projectId, actor.uid);
    if (!role || !canManageProjectWorkflow({ role, isLead })) {
      throw new Error('Só o gerente do projeto, Admins e o Proprietário configuram o fluxo.');
    }
    const tasks = store.tasks.filter((t) => t.projectId === projectId);
    const writerIds = new Set(
      store.workspaceMembers
        .filter((m) => m.workspaceId === project.workspaceId && m.role !== 'Viewer')
        .map((m) => m.userId)
    );
    const ws = store.workspaces.find((w) => w.id === project.workspaceId);
    if (ws?.ownerId) writerIds.add(ws.ownerId);
    const prev = workflowId ? store.projectWorkflows.find((w) => w.id === workflowId && w.projectId === projectId) ?? null : null;
    if (workflowId && !prev) throw new Error('Fluxo não encontrado neste projeto.');
    const id = prev?.id ?? `wf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    const errors = validateWorkflowConfig(input, {
      writerIds,
      hasDoneStatus: !!this._localProjectStatus(store, project.workspaceId, projectId, 'isDone'),
      openTaskStageIds: input.enabled ? openTasksByStage(tasks, id) : undefined,
    });
    if (errors.length) throw new Error(errors[0]);

    const now = new Date().toISOString();
    const config: ProjectWorkflow = {
      id,
      name: input.name.trim(),
      projectId,
      workspaceId: project.workspaceId,
      enabled: input.enabled,
      version: (prev?.version ?? 0) + 1,
      stages: normalizeStages(input.stages, this._localProjectStatuses(store, project.workspaceId, projectId)),
      roles: input.roles,
      createdAt: prev?.createdAt ?? now,
      updatedAt: now,
      updatedById: actor.uid,
    };
    store.projectWorkflows = [...store.projectWorkflows.filter((w) => w.id !== id), config];

    let transferred = 0;
    let removedFromFlow = 0;
    if (input.enabled) {
      for (const tr of planHolderTransfers(prev, config, tasks)) {
        const i = store.tasks.findIndex((t) => t.id === tr.taskId);
        const t = store.tasks[i];
        const revision = (t.workflow!.revision ?? 0) + 1;
        store.tasks[i] = {
          ...t,
          assigneeId: tr.toUid ?? undefined,
          assigneeName: tr.toUid ? names.get(tr.toUid) : undefined,
          workflow: { ...t.workflow!, revision, configVersion: config.version },
        };
        store.activityLogs.unshift({
          id: `${t.id}_wf_${revision}`,
          taskId: t.id,
          workspaceId: t.workspaceId,
          userId: actor.uid,
          userName: actor.displayName,
          action: 'Fluxo: titular alterado',
          details: `Tarefa passou de ${names.get(tr.fromUid) ?? 'membro'} para ${tr.toUid ? names.get(tr.toUid) : 'ninguém (etapa sem pessoas)'}.`,
          createdAt: now,
          kind: 'workflow',
        });
        transferred++;
      }
    } else if (prev?.enabled) {
      store.tasks = store.tasks.map((t) => {
        if (t.projectId !== projectId || t.workflow?.workflowId !== id) return t;
        removedFromFlow++;
        return { ...t, workflow: null };
      });
    }
    saveLocalStore(store);
    return { config, transferred, removedFromFlow };
  },

  async localDeleteProjectWorkflow(projectId: string, workflowId: string): Promise<void> {
    const store = getLocalStore();
    const using = store.tasks.filter((t) => t.projectId === projectId && t.workflow?.workflowId === workflowId).length;
    if (using > 0) throw new Error(`${using} tarefa(s) usam este fluxo. Desative-o em vez de excluir.`);
    store.projectWorkflows = store.projectWorkflows.filter((w) => w.id !== workflowId);
    saveLocalStore(store);
  },

  // NOTIFICATIONS
  // SPRINTS (P-006)
  // Leitura das sprints do workspace. Toda gravação (sprints e vínculos
  // tarefa ↔ sprint) é feita pelo servidor — ver src/firebase/sprintApi.ts.
  // As funções localSprint* existem só para o modo local (sem Firebase), com
  // as mesmas regras de src/utils/sprints.ts.
  async getSprints(workspaceId: string): Promise<Sprint[]> {
    const normalize = (sp: Sprint): Sprint => ({
      ...sp,
      participantIds: Array.isArray(sp.participantIds) ? sp.participantIds : [],
      projectIds: Array.isArray(sp.projectIds) ? sp.projectIds : [],
    });
    if (isFirebaseConfigured() && db) {
      try {
        const snap = await getDocs(query(collection(db, 'sprints'), where('workspaceId', '==', workspaceId)));
        return snap.docs.map((d) => normalize({ ...(d.data() as Sprint), id: d.id }));
      } catch (e) {
        console.warn('Prisma: Firestore getSprints error:', e);
        return [];
      }
    }
    return getLocalStore().sprints.filter((sp) => sp.workspaceId === workspaceId).map(normalize);
  },

  _localSprintFail(denied: SprintDenied): never {
    const err: any = new Error(denied.message);
    err.status = SPRINT_ERROR_STATUS[denied.code];
    throw err;
  },

  _localSprintActor(store: StoreType, workspaceId: string, actor: { uid: string; displayName: string }): SprintActor {
    const ws = store.workspaces.find((w) => w.id === workspaceId);
    const member = store.workspaceMembers.find((m) => m.workspaceId === workspaceId && m.userId === actor.uid);
    const role: WorkspaceRole | null = ws?.ownerId === actor.uid ? 'Owner' : member?.role ?? null;
    return { uid: actor.uid, name: member?.displayName || actor.displayName, role };
  },

  _localSprintContext(store: StoreType, workspaceId: string) {
    const memberIds = new Set(store.workspaceMembers.filter((m) => m.workspaceId === workspaceId).map((m) => m.userId));
    const owner = store.workspaces.find((w) => w.id === workspaceId)?.ownerId;
    if (owner) memberIds.add(owner);
    return { memberIds, projectIds: new Set(store.projects.filter((p) => p.workspaceId === workspaceId).map((p) => p.id)) };
  },

  _localFindSprint(store: StoreType, sprintId: string): Sprint {
    const sprint = store.sprints.find((sp) => sp.id === sprintId);
    if (!sprint) this._localSprintFail({ ok: false, code: 'not_found', message: 'Sprint não encontrada.' });
    return sprint!;
  },

  _localApplyLinkPlan(store: StoreType, plan: SprintLinkPlan, target: Sprint | null, actor: SprintActor, now: string) {
    plan.taskIds.forEach((id) => {
      const t = store.tasks.find((x) => x.id === id);
      if (t) t.sprintId = plan.sprintId;
    });
    if (target && plan.addProjectIds.length) {
      target.projectIds = [...target.projectIds, ...plan.addProjectIds];
      target.updatedAt = now;
    }
    plan.logs.forEach((l, i) => {
      const t = store.tasks.find((x) => x.id === l.taskId);
      if (!t) return;
      store.activityLogs.unshift({
        id: `${t.id}_sprint_${Date.parse(now)}_${i}`,
        taskId: t.id,
        workspaceId: t.workspaceId,
        userId: actor.uid,
        userName: actor.name,
        action: l.action,
        details: l.details,
        createdAt: now,
      });
    });
  },

  _localIsTaskDone(store: StoreType, task: Task): boolean {
    return isDoneStatus(
      resolveProjectStatuses(
        store.statuses.filter((st) => st.workspaceId === task.workspaceId),
        store.tasks.filter((t) => t.workspaceId === task.workspaceId),
        task.workspaceId,
        task.projectId
      ),
      task.status
    );
  },

  async localSprintCreate(workspaceId: string, data: Partial<SprintInput>, actorRef: { uid: string; displayName: string }): Promise<Sprint> {
    const store = getLocalStore();
    const actor = this._localSprintActor(store, workspaceId, actorRef);
    if (!canCreateSprint(actor.role)) {
      this._localSprintFail({ ok: false, code: 'forbidden', message: 'Seu papel no workspace não permite criar sprints.' });
    }
    const valid = validateSprintInput(data, this._localSprintContext(store, workspaceId));
    if (valid.ok === false) this._localSprintFail(valid);
    const now = new Date().toISOString();
    const sprint: Sprint = {
      id: newSprintId(),
      workspaceId,
      ...(valid as any).value,
      creatorId: actor.uid,
      creatorName: actor.name,
      closedAt: null,
      closedById: null,
      closedByName: null,
      createdAt: now,
      updatedAt: now,
    };
    store.sprints.unshift(sprint);
    saveLocalStore(store);
    return sprint;
  },

  async localSprintUpdate(sprintId: string, data: Partial<SprintInput>, actorRef: { uid: string; displayName: string }): Promise<Sprint> {
    const store = getLocalStore();
    const sprint = this._localFindSprint(store, sprintId);
    const actor = this._localSprintActor(store, sprint.workspaceId, actorRef);
    const denied = checkSprintLifecycle(sprint, actor, 'update');
    if (denied) this._localSprintFail(denied);
    const valid = validateSprintInput(data, this._localSprintContext(store, sprint.workspaceId));
    if (valid.ok === false) this._localSprintFail(valid);
    const value = (valid as any).value;
    if (store.tasks.some((t) => t.sprintId === sprint.id && !value.projectIds.includes(t.projectId))) {
      this._localSprintFail({
        ok: false,
        code: 'conflict',
        message: 'Há demandas de um projeto que você tirou da sprint. Remova ou transfira essas demandas antes.',
      });
    }
    Object.assign(sprint, value, { updatedAt: new Date().toISOString() });
    saveLocalStore(store);
    return { ...sprint };
  },

  async localSprintDelete(sprintId: string, actorRef: { uid: string; displayName: string }): Promise<{ unlinked: number }> {
    const store = getLocalStore();
    const sprint = this._localFindSprint(store, sprintId);
    const actor = this._localSprintActor(store, sprint.workspaceId, actorRef);
    const denied = checkSprintLifecycle(sprint, actor, 'delete');
    if (denied) this._localSprintFail(denied);
    const now = new Date().toISOString();
    const linked = store.tasks.filter((t) => t.sprintId === sprint.id);
    this._localApplyLinkPlan(
      store,
      {
        ok: true,
        taskIds: linked.map((t) => t.id),
        sprintId: null,
        addProjectIds: [],
        logs: linked.map((t) => ({
          taskId: t.id,
          action: 'Removeu da sprint',
          details: `A sprint "${sprint.name}" foi excluída por ${actor.name}. A tarefa continua no projeto.`,
        })),
      },
      null,
      actor,
      now
    );
    store.sprints = store.sprints.filter((sp) => sp.id !== sprint.id);
    saveLocalStore(store);
    return { unlinked: linked.length };
  },

  async localSprintLink(sprintId: string, taskIds: string[], actorRef: { uid: string; displayName: string }): Promise<{ linked: string[] }> {
    const store = getLocalStore();
    const sprint = this._localFindSprint(store, sprintId);
    const actor = this._localSprintActor(store, sprint.workspaceId, actorRef);
    const tasks = taskIds.map((id) => store.tasks.find((t) => t.id === id)).filter(Boolean) as Task[];
    if (tasks.length !== taskIds.length) {
      this._localSprintFail({ ok: false, code: 'not_found', message: 'Uma das tarefas não existe mais. Atualize a página.' });
    }
    const plan = planLinkTasks(sprint, tasks, actor, {
      today: todayKey(),
      sprintNameOf: (id) => store.sprints.find((sp) => sp.id === id)?.name,
    });
    if (plan.ok === false) this._localSprintFail(plan);
    const now = new Date().toISOString();
    this._localApplyLinkPlan(store, plan as SprintLinkPlan, sprint, actor, now);
    saveLocalStore(store);
    return { linked: (plan as SprintLinkPlan).taskIds };
  },

  async localSprintUnlink(sprintId: string, taskId: string, actorRef: { uid: string; displayName: string }): Promise<void> {
    const store = getLocalStore();
    const sprint = this._localFindSprint(store, sprintId);
    const actor = this._localSprintActor(store, sprint.workspaceId, actorRef);
    const task = store.tasks.find((t) => t.id === taskId);
    if (!task) this._localSprintFail({ ok: false, code: 'not_found', message: 'Tarefa não encontrada.' });
    const plan = planUnlinkTask(sprint, task!, actor);
    if (plan.ok === false) this._localSprintFail(plan);
    this._localApplyLinkPlan(store, plan as SprintLinkPlan, null, actor, new Date().toISOString());
    saveLocalStore(store);
  },

  async localSprintTransfer(
    fromSprintId: string,
    toSprintId: string,
    taskIds: string[],
    actorRef: { uid: string; displayName: string }
  ): Promise<{ transferred: string[] }> {
    const store = getLocalStore();
    const from = this._localFindSprint(store, fromSprintId);
    const to = this._localFindSprint(store, toSprintId);
    const actor = this._localSprintActor(store, from.workspaceId, actorRef);
    const tasks = taskIds.map((id) => store.tasks.find((t) => t.id === id)).filter(Boolean) as Task[];
    const plan = planTransferTasks(from, to, tasks, actor, (t) => this._localIsTaskDone(store, t), { today: todayKey() });
    if (plan.ok === false) this._localSprintFail(plan);
    this._localApplyLinkPlan(store, plan as SprintLinkPlan, to, actor, new Date().toISOString());
    saveLocalStore(store);
    return { transferred: (plan as SprintLinkPlan).taskIds };
  },

  async localSprintClose(
    sprintId: string,
    transferToSprintId: string | null,
    taskIds: string[],
    actorRef: { uid: string; displayName: string }
  ): Promise<{ sprint: Sprint; transferred: string[] }> {
    const store = getLocalStore();
    const sprint = this._localFindSprint(store, sprintId);
    const actor = this._localSprintActor(store, sprint.workspaceId, actorRef);
    const denied = checkSprintLifecycle(sprint, actor, 'close');
    if (denied) this._localSprintFail(denied);
    const now = new Date().toISOString();
    let transferred: string[] = [];
    if (transferToSprintId && taskIds.length) {
      const to = this._localFindSprint(store, transferToSprintId);
      const tasks = taskIds.map((id) => store.tasks.find((t) => t.id === id)).filter(Boolean) as Task[];
      const plan = planTransferTasks(sprint, to, tasks, actor, (t) => this._localIsTaskDone(store, t), { today: todayKey() });
      if (plan.ok === false) this._localSprintFail(plan);
      this._localApplyLinkPlan(store, plan as SprintLinkPlan, to, actor, now);
      transferred = (plan as SprintLinkPlan).taskIds;
    }
    Object.assign(sprint, { closedAt: now, closedById: actor.uid, closedByName: actor.name, updatedAt: now });
    saveLocalStore(store);
    return { sprint: { ...sprint }, transferred };
  },

  async localSprintReopen(sprintId: string, actorRef: { uid: string; displayName: string }): Promise<Sprint> {
    const store = getLocalStore();
    const sprint = this._localFindSprint(store, sprintId);
    const actor = this._localSprintActor(store, sprint.workspaceId, actorRef);
    const denied = checkSprintLifecycle(sprint, actor, 'reopen');
    if (denied) this._localSprintFail(denied);
    Object.assign(sprint, { closedAt: null, closedById: null, closedByName: null, updatedAt: new Date().toISOString() });
    saveLocalStore(store);
    return { ...sprint };
  },

  async createNotification(
    data: Omit<AppNotification, 'id' | 'createdAt' | 'read'>
  ): Promise<AppNotification> {
    const id = 'notif_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6);
    const newNotif: AppNotification = {
      ...data,
      id,
      read: false,
      createdAt: new Date().toISOString(),
    };

    if (isFirebaseConfigured() && db) {
      try {
        await setDoc(doc(db, 'notifications', id), newNotif);
        return newNotif;
      } catch (e) {
        console.warn('TaskFlow: Firestore createNotification error:', e);
        if (isAuthenticatedFirestoreUser()) {
          throw e;
        }
      }
    }

    const store = getLocalStore();
    store.notifications.unshift(newNotif);
    saveLocalStore(store);
    return newNotif;
  },

  async getNotifications(userId: string): Promise<AppNotification[]> {
    if (isFirebaseConfigured() && db) {
      try {
        const q = query(collection(db, 'notifications'), where('userId', '==', userId));
        const snap = await getDocs(q);
        const list: AppNotification[] = [];
        snap.forEach((d) => list.push({ id: d.id, ...d.data() } as AppNotification));
        return list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      } catch (e) {
        console.warn('TaskFlow: Firestore getNotifications error:', e);
        return [];
      }
    }
    const store = getLocalStore();
    return store.notifications
      .filter((n) => n.userId === userId)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  },

  async markNotificationAsRead(id: string): Promise<void> {
    if (isFirebaseConfigured() && db) {
      try {
        await updateDoc(doc(db, 'notifications', id), { read: true });
        return;
      } catch (e) {
        console.warn(e);
      }
    }
    const store = getLocalStore();
    const n = store.notifications.find((item) => item.id === id);
    if (n) {
      n.read = true;
      saveLocalStore(store);
    }
  },

  async markAllNotificationsAsRead(userId: string): Promise<void> {
    if (isFirebaseConfigured() && db) {
      try {
        const q = query(
          collection(db, 'notifications'),
          where('userId', '==', userId),
          where('read', '==', false)
        );
        const snap = await getDocs(q);
        await Promise.all(snap.docs.map((d) => updateDoc(d.ref, { read: true })));
        return;
      } catch (e) {
        console.warn('TaskFlow: Firestore markAllNotificationsAsRead error:', e);
      }
    }
    const store = getLocalStore();
    store.notifications.forEach((n) => {
      if (n.userId === userId) n.read = true;
    });
    saveLocalStore(store);
  },

  async deleteNotification(id: string): Promise<void> {
    if (isFirebaseConfigured() && db) {
      try {
        await deleteDoc(doc(db, 'notifications', id));
        notifyLocalListeners();
        return;
      } catch (e) {
        console.warn('TaskFlow: Firestore deleteNotification error:', e);
      }
    }
    const store = getLocalStore();
    store.notifications = store.notifications.filter((n) => n.id !== id);
    saveLocalStore(store);
  },

  async clearNotifications(userId: string): Promise<void> {
    if (isFirebaseConfigured() && db) {
      try {
        const q = query(collection(db, 'notifications'), where('userId', '==', userId));
        const snap = await getDocs(q);
        await Promise.all(snap.docs.map((d) => deleteDoc(d.ref)));
        notifyLocalListeners();
        return;
      } catch (e) {
        console.warn('TaskFlow: Firestore clearNotifications error:', e);
      }
    }
    const store = getLocalStore();
    store.notifications = store.notifications.filter((n) => n.userId !== userId);
    saveLocalStore(store);
  },

  // Ouve em tempo real as notificações do usuário. Quando o Firestore está
  // configurado ele é a ÚNICA fonte de verdade (onSnapshot) — diferente de
  // dbService.subscribe() (usado por tarefas/projetos), aqui o handler local
  // lê diretamente de getLocalStore() em vez de re-buscar do Firestore, então
  // ele nunca reflete notificações criadas por OUTRO usuário/sessão. Manter os
  // dois listeners ativos ao mesmo tempo criava uma corrida: qualquer escrita
  // local do próprio usuário em qualquer parte do app (ex.: criar uma tarefa)
  // dispara notifyLocalListeners() e o localHandler sobrescrevia o estado com
  // a lista (incompleta) do localStorage, apagando menções recém-recebidas em
  // tempo real até a próxima recarga da página. Por isso o fallback local só
  // é usado quando o Firestore de fato não está disponível.
  subscribeToNotifications(userId: string, onChange: (list: AppNotification[]) => void): () => void {
    if (isFirebaseConfigured() && db && userId) {
      try {
        const q = query(collection(db, 'notifications'), where('userId', '==', userId));
        const unsubFs = onSnapshot(
          q,
          (snap) => {
            const list: AppNotification[] = [];
            snap.forEach((d) => list.push({ id: d.id, ...d.data() } as AppNotification));
            list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
            onChange(list);
          },
          (err) => console.warn('TaskFlow: Firestore notifications snapshot error:', err)
        );
        return () => unsubFs();
      } catch (err) {
        console.warn('TaskFlow: Could not attach Firestore notifications listener:', err);
      }
    }

    const localHandler = () => {
      const store = getLocalStore();
      const list = store.notifications
        .filter((n) => n.userId === userId)
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      onChange(list);
    };
    localListeners.add(localHandler);
    localHandler();

    return () => {
      localListeners.delete(localHandler);
    };
  },

  // ACTIVITY LOGS
  async getActivityLogs(taskId: string, workspaceId?: string): Promise<ActivityLog[]> {
    if (isFirebaseConfigured() && db) {
      try {
        // workspaceId é exigido na query para satisfazer a regra de segurança
        // (allow read: if isWorkspaceMember(resource.data.workspaceId)), que não pode
        // ser validada em uma listagem filtrada apenas por taskId.
        const constraints = [where('taskId', '==', taskId)];
        if (workspaceId) constraints.push(where('workspaceId', '==', workspaceId));
        const q = query(collection(db, 'activityLogs'), ...constraints);
        const snap = await getDocs(q);
        const list: ActivityLog[] = [];
        snap.forEach((d) => list.push({ id: d.id, ...d.data() } as ActivityLog));
        return list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      } catch (e) {
        console.warn('TaskFlow: Firestore getActivityLogs error:', e);
        return [];
      }
    }
    const store = getLocalStore();
    return store.activityLogs
      .filter((l) => l.taskId === taskId)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  },

  // Atividades recentes de TODO o workspace (não escopadas a uma tarefa específica),
  // usadas pelo card "Team Activity" do Dashboard.
  async getWorkspaceActivityLogs(workspaceId: string, limitCount: number = 5): Promise<ActivityLog[]> {
    if (isFirebaseConfigured() && db) {
      try {
        const q = query(collection(db, 'activityLogs'), where('workspaceId', '==', workspaceId));
        const snap = await getDocs(q);
        const list: ActivityLog[] = [];
        snap.forEach((d) => list.push({ id: d.id, ...d.data() } as ActivityLog));
        return list
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
          .slice(0, limitCount);
      } catch (e) {
        console.warn('TaskFlow: Firestore getWorkspaceActivityLogs error:', e);
        return [];
      }
    }
    const store = getLocalStore();
    return store.activityLogs
      .filter((l) => l.workspaceId === workspaceId)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, limitCount);
  },

  // SUBSCRIPTIONS
subscribe(workspaceId: string, onChange: () => void): () => void {
  localListeners.add(onChange);

  let unsubFsProjects: (() => void) | null = null;
  let unsubFsTasks: (() => void) | null = null;
  let unsubFsStatuses: (() => void) | null = null;
  let unsubFsWorkflows: (() => void) | null = null;
  let unsubFsSprints: (() => void) | null = null;

  if (isFirebaseConfigured() && db && workspaceId) {
    try {
      // Ouve apenas os projetos do workspace atual
      const projectsQuery = query(
        collection(db, 'projects'),
        where('workspaceId', '==', workspaceId)
      );

      unsubFsProjects = onSnapshot(
        projectsQuery,
        () => {
          onChange();
        },
        (err) => console.warn('Firestore projects snapshot error:', err)
      );

      // Ouve apenas as tarefas do workspace atual
      const tasksQuery = query(
        collection(db, 'tasks'),
        where('workspaceId', '==', workspaceId)
      );

      unsubFsTasks = onSnapshot(
        tasksQuery,
        () => {
          onChange();
        },
        (err) => console.warn('Firestore tasks snapshot error:', err)
      );

      // Ouve os status do workspace (nome, ordem e papéis das colunas do Kanban)
      const statusesQuery = query(
        collection(db, 'statuses'),
        where('workspaceId', '==', workspaceId)
      );

      unsubFsStatuses = onSnapshot(
        statusesQuery,
        () => {
          onChange();
        },
        (err) => console.warn('Firestore statuses snapshot error:', err)
      );

      // Configuração do fluxo de etapas dos projetos (P-002)
      unsubFsWorkflows = onSnapshot(
        query(collection(db, 'projectWorkflows'), where('workspaceId', '==', workspaceId)),
        () => {
          onChange();
        },
        (err) => console.warn('Firestore projectWorkflows snapshot error:', err)
      );

      // Sprints (P-006)
      unsubFsSprints = onSnapshot(
        query(collection(db, 'sprints'), where('workspaceId', '==', workspaceId)),
        () => {
          onChange();
        },
        (err) => console.warn('Firestore sprints snapshot error:', err)
      );
    } catch (err) {
      console.warn(
        'Could not attach Firestore onSnapshot listeners:',
        err
      );
    }
  }

  return () => {
    localListeners.delete(onChange);

    if (unsubFsProjects) unsubFsProjects();
    if (unsubFsTasks) unsubFsTasks();
    if (unsubFsStatuses) unsubFsStatuses();
    if (unsubFsWorkflows) unsubFsWorkflows();
    if (unsubFsSprints) unsubFsSprints();
  };
},
};
