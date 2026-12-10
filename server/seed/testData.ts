import type {
  ProjectWorkflow,
  ActivityLog,
  PriorityLevel,
  Project,
  StatusItem,
  Subtask,
  Task,
  TaskComment,
  Workspace,
  WorkspaceMember,
  WorkspaceRole,
} from '../../src/types';
import { buildInitialProjectStatuses, getDoneStatus } from '../../src/utils/statusUtils';

/**
 * Dados FICTÍCIOS para homologação e emulador (npm run seed:emulator /
 * seed:homolog). Nenhum dado real da produção é copiado. IDs fixos: rodar de
 * novo sobrescreve os mesmos documentos (idempotente).
 *
 * Estrutura espelha o uso real do Prisma: um workspace geral e um projeto por
 * setor (Marketing, Comercial, Tráfego).
 */
export const SEED_WORKSPACE_ID = 'ws_teste';

export interface SeedUser {
  key: string;
  email: string;
  displayName: string;
  role: WorkspaceRole;
  // Papel no time (só descritivo; útil para testar o fluxo de etapas, P-002).
  funcao: string;
}

export const SEED_USERS: SeedUser[] = [
  { key: 'ana', email: 'teste.ana@px.com.br', displayName: 'Ana Teste', role: 'Owner', funcao: 'Coordenação de Marketing' },
  { key: 'bia', email: 'teste.bia@px.com.br', displayName: 'Bia Teste', role: 'Member', funcao: 'Redação' },
  { key: 'caio', email: 'teste.caio@px.com.br', displayName: 'Caio Teste', role: 'Member', funcao: 'Design' },
  { key: 'duda', email: 'teste.duda@px.com.br', displayName: 'Duda Teste', role: 'Member', funcao: 'Design' },
  { key: 'edu', email: 'teste.edu@px.com.br', displayName: 'Edu Teste', role: 'Admin', funcao: 'Head Comercial' },
  { key: 'vera', email: 'teste.vera@px.com.br', displayName: 'Vera Teste', role: 'Viewer', funcao: 'Visualização' },
];

export interface SeedData {
  workspace: Workspace;
  users: { uid: string; email: string; displayName: string; createdAt: string }[];
  members: WorkspaceMember[];
  projects: Project[];
  statuses: StatusItem[];
  tasks: Task[];
  subtasks: Subtask[];
  comments: TaskComment[];
  activityLogs: ActivityLog[];
  // Fluxo de etapas (P-002) já configurado no projeto Marketing, para testar
  // em homologação sem precisar montar o fluxo antes.
  projectWorkflows: ProjectWorkflow[];
}

const DAY = 86_400_000;

// Data de calendário (YYYY-MM-DD) relativa a `now`, como os campos startDate/dueDate.
function day(now: Date, offsetDays: number): string {
  return new Date(now.getTime() + offsetDays * DAY).toISOString().slice(0, 10);
}

function iso(now: Date, offsetDays: number): string {
  return new Date(now.getTime() + offsetDays * DAY).toISOString();
}

interface TaskSpec {
  title: string;
  status: string; // nome de um status de INITIAL_STATUS_TEMPLATE
  priority: PriorityLevel;
  assignee?: string; // key de SEED_USERS
  dueIn?: number; // dias a partir de hoje (negativo = atrasada)
  subtasks?: { title: string; done: boolean; assignee?: string }[];
  comment?: { by: string; text: string };
}

const PROJECT_SPECS: { id: string; name: string; color: string; lead: string; members: string[]; tasks: TaskSpec[] }[] = [
  {
    id: 'proj_teste_marketing',
    name: 'Marketing',
    color: '#4f46e5',
    lead: 'ana',
    members: ['ana', 'bia', 'caio', 'duda', 'edu'],
    tasks: [
      {
        title: 'Campanha de lançamento do trimestre',
        status: 'Em andamento',
        priority: 'Alta',
        assignee: 'bia',
        dueIn: 5,
        subtasks: [
          { title: 'Definir público-alvo', done: true, assignee: 'ana' },
          { title: 'Escrever textos dos anúncios', done: false, assignee: 'bia' },
          { title: 'Criar peças para redes sociais', done: false, assignee: 'caio' },
        ],
        comment: { by: 'ana', text: 'Pauta aprovada, pode seguir com a redação.' },
      },
      { title: 'Post institucional de dezembro', status: 'Em revisão', priority: 'Média', assignee: 'caio', dueIn: 2 },
      { title: 'Banner do site — nova linha', status: 'A fazer', priority: 'Urgente', assignee: 'duda', dueIn: -2 },
      { title: 'Calendário editorial de janeiro', status: 'Backlog', priority: 'Baixa', dueIn: 20 },
      { title: 'Vídeo depoimento de cliente', status: 'Concluído', priority: 'Média', assignee: 'caio', dueIn: -5 },
      { title: 'Newsletter de novembro', status: 'Concluído', priority: 'Baixa', assignee: 'bia', dueIn: -12 },
    ],
  },
  {
    id: 'proj_teste_comercial',
    name: 'Comercial',
    color: '#059669',
    lead: 'edu',
    members: ['edu', 'ana'],
    tasks: [
      { title: 'Proposta para cliente fictício A', status: 'Em andamento', priority: 'Alta', assignee: 'edu', dueIn: 3 },
      { title: 'Follow-up de leads da feira', status: 'A fazer', priority: 'Média', dueIn: 1 },
      { title: 'Revisar tabela de preços', status: 'Concluído', priority: 'Alta', assignee: 'edu', dueIn: -3 },
    ],
  },
  {
    id: 'proj_teste_trafego',
    name: 'Tráfego',
    color: '#f59e0b',
    lead: 'ana',
    members: ['ana', 'duda'],
    tasks: [
      { title: 'Otimizar campanhas de busca', status: 'Em andamento', priority: 'Média', assignee: 'duda', dueIn: 7 },
      { title: 'Relatório mensal de mídia', status: 'A fazer', priority: 'Alta', assignee: 'ana', dueIn: -1 },
    ],
  },
];

/**
 * Monta todos os documentos de teste. `uids` mapeia SEED_USERS.key -> uid do
 * Firebase Auth (criados pelo script antes de chamar esta função).
 */
export function buildSeedData(uids: Record<string, string>, now: Date = new Date()): SeedData {
  const ws = SEED_WORKSPACE_ID;
  const owner = SEED_USERS.find((u) => u.role === 'Owner')!;
  const userOf = (key: string) => {
    const u = SEED_USERS.find((s) => s.key === key);
    const uid = uids[key];
    if (!u || !uid) throw new Error(`Usuário de teste desconhecido ou sem uid: ${key}`);
    return { ...u, uid };
  };

  const workspace: Workspace = {
    id: ws,
    name: 'Prisma (teste)',
    description: 'Workspace com dados fictícios para homologação e testes',
    ownerId: userOf(owner.key).uid,
    createdAt: iso(now, -30),
  };

  const users = SEED_USERS.map((u) => ({
    uid: userOf(u.key).uid,
    email: u.email,
    displayName: u.displayName,
    createdAt: iso(now, -30),
  }));

  const members: WorkspaceMember[] = SEED_USERS.map((u) => {
    const uid = userOf(u.key).uid;
    return {
      id: `${ws}_${uid}`,
      workspaceId: ws,
      userId: uid,
      email: u.email,
      displayName: u.displayName,
      role: u.role,
      photoURL: '',
      joinedAt: iso(now, -30),
    };
  });

  const projects: Project[] = [];
  const statuses: StatusItem[] = [];
  const tasks: Task[] = [];
  const subtasks: Subtask[] = [];
  const comments: TaskComment[] = [];
  const activityLogs: ActivityLog[] = [];

  PROJECT_SPECS.forEach((spec) => {
    const lead = userOf(spec.lead);
    projects.push({
      id: spec.id,
      workspaceId: ws,
      name: spec.name,
      description: `Projeto de teste do setor ${spec.name}.`,
      color: spec.color,
      leadId: lead.uid,
      leadName: lead.displayName,
      memberIds: spec.members.map((k) => userOf(k).uid),
      status: 'Em andamento',
      priority: 'Média',
      createdAt: iso(now, -30),
    });

    const projectStatuses = buildInitialProjectStatuses(ws, spec.id);
    statuses.push(...projectStatuses);
    const doneStatus = getDoneStatus(projectStatuses);

    spec.tasks.forEach((t, i) => {
      const taskId = `${spec.id}_t${i + 1}`;
      const assignee = t.assignee ? userOf(t.assignee) : null;
      const subs = t.subtasks ?? [];
      const completedSubs = subs.filter((s) => s.done).length;
      const isDone = t.status === doneStatus;
      const createdAt = iso(now, -20 + i);
      const progress = subs.length > 0 ? Math.round((completedSubs / subs.length) * 100) : isDone ? 100 : 0;

      tasks.push({
        id: taskId,
        workspaceId: ws,
        projectId: spec.id,
        title: t.title,
        description: 'Tarefa fictícia gerada para testes.',
        ...(assignee ? { assigneeId: assignee.uid, assigneeName: assignee.displayName } : {}),
        creatorId: lead.uid,
        creatorName: lead.displayName,
        collaboratorIds: [],
        status: t.status,
        priority: t.priority,
        createdAt,
        startDate: day(now, -10 + i),
        ...(t.dueIn !== undefined ? { dueDate: day(now, t.dueIn) } : {}),
        tags: [],
        subtasksCount: subs.length,
        completedSubtasksCount: completedSubs,
        progress,
        // Concluídas já com o registro de conclusão (data e autor).
        ...(isDone
          ? {
              completedAt: iso(now, (t.dueIn ?? 0) - 1),
              completedById: (assignee ?? lead).uid,
              completedByName: (assignee ?? lead).displayName,
            }
          : {}),
      });

      subs.forEach((s, j) => {
        const sa = s.assignee ? userOf(s.assignee) : null;
        subtasks.push({
          id: `${taskId}_s${j + 1}`,
          taskId,
          workspaceId: ws,
          projectId: spec.id,
          title: s.title,
          status: s.done ? 'Concluído' : 'Pendente',
          ...(sa ? { assigneeId: sa.uid, assigneeName: sa.displayName } : {}),
          priority: 'Média',
          createdAt,
        });
      });

      if (t.comment) {
        const by = userOf(t.comment.by);
        comments.push({
          id: `${taskId}_c1`,
          taskId,
          workspaceId: ws,
          userId: by.uid,
          userName: by.displayName,
          text: t.comment.text,
          createdAt: iso(now, -1),
        });
      }

      activityLogs.push({
        id: `${taskId}_log1`,
        taskId,
        workspaceId: ws,
        userId: lead.uid,
        userName: lead.displayName,
        action: 'Criou a tarefa',
        details: `Tarefa "${t.title}" criada.`,
        createdAt,
      });
    });
  });

  // Dois fluxos no Marketing, com responsáveis diferentes por etapa, para
  // testar a escolha do fluxo na tarefa.
  const marketing = PROJECT_SPECS[0];
  const base = { projectId: marketing.id, workspaceId: ws, enabled: true, version: 1, updatedById: userOf('ana').uid };
  const projectWorkflows: ProjectWorkflow[] = [
    {
      ...base,
      id: 'wf_teste_post',
      name: 'Post para redes sociais',
      roles: [
        { id: 'rol_coord', name: 'Coordenação de Marketing', memberIds: [userOf('ana').uid] },
        { id: 'rol_red', name: 'Redação', memberIds: [userOf('bia').uid] },
        { id: 'rol_des', name: 'Design', memberIds: [userOf('caio').uid, userOf('duda').uid] },
        { id: 'rol_head', name: 'Head Comercial', memberIds: [userOf('edu').uid] },
      ],
      stages: [
        { id: 'stg_pauta', name: 'Pauta/Estratégia', roleId: 'rol_coord' },
        { id: 'stg_redacao', name: 'Redação', roleId: 'rol_red' },
        { id: 'stg_design', name: 'Design', roleId: 'rol_des' },
        { id: 'stg_revisao', name: 'Revisão', roleId: 'rol_red' },
        { id: 'stg_aprovacao', name: 'Aprovação', roleId: 'rol_coord' },
        { id: 'stg_final', name: 'Aprovação final', roleId: 'rol_head' },
      ],
      createdAt: iso(now, -2),
      updatedAt: iso(now, -2),
    },
    {
      ...base,
      id: 'wf_teste_campanha',
      name: 'Campanha (Design lidera)',
      roles: [
        { id: 'rol_des', name: 'Design', memberIds: [userOf('duda').uid, userOf('caio').uid] },
        { id: 'rol_red', name: 'Redação', memberIds: [userOf('bia').uid] },
        { id: 'rol_aprov', name: 'Aprovação', memberIds: [userOf('edu').uid] },
      ],
      stages: [
        { id: 'stg_conceito', name: 'Conceito visual', roleId: 'rol_des' },
        { id: 'stg_textos', name: 'Textos', roleId: 'rol_red' },
        { id: 'stg_aprov', name: 'Aprovação', roleId: 'rol_aprov' },
      ],
      createdAt: iso(now, -1),
      updatedAt: iso(now, -1),
    },
  ];

  return { workspace, users, members, projects, statuses, tasks, subtasks, comments, activityLogs, projectWorkflows };
}
