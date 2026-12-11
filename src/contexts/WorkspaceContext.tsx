import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import {
  Workspace,
  WorkspaceMember,
  WorkspaceRole,
  Project,
  Task,
  TagItem,
  StatusItem,
  TaskStatus,
  PriorityLevel,
  ActivityLog,
  ROLE_LABELS,
  ProjectWorkflow,
  WorkflowStage,
  WorkflowRole,
  Sprint,
} from '../types/index.ts';
import { workflowApi } from '../firebase/workflowApi.ts';
import { sprintApi } from '../firebase/sprintApi.ts';
import type { SprintInput } from '../utils/sprints.ts';
import { isWorkflowActive, type WorkflowActionName, type WorkflowActionPayload } from '../utils/workflow.ts';
import { dbService } from '../firebase/dbService.ts';
import { useAuth } from './AuthContext.tsx';
import { useNotifications } from './NotificationContext.tsx';
import { isDoneStatus, resolveProjectStatuses, statusKey } from '../utils/statusUtils.ts';
import { completionPatch } from '../utils/completion.ts';

function dedupeById<T extends { id: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    if (!item?.id || seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}

interface WorkspaceContextType {
  workspaces: Workspace[];
  activeWorkspace: Workspace | null;
  setActiveWorkspace: (ws: Workspace | null) => void;
  setActiveWorkspaceId: (id: string) => void;
  members: WorkspaceMember[];
  userRole: WorkspaceRole;
  projects: Project[];
  activeProject: Project | null;
  setActiveProject: (proj: Project | null) => void;
  tasks: Task[];
  tags: TagItem[];
  statuses: StatusItem[];
  activityLogs: ActivityLog[];
  loading: boolean;
  createWorkspace: (name: string, description: string) => Promise<Workspace>;
  updateWorkspace: (id: string, data: Partial<Workspace>) => Promise<void>;
  deleteWorkspace: (id: string) => Promise<void>;
  createProject: (data: Omit<Project, 'id' | 'createdAt'>) => Promise<Project>;
  updateProject: (id: string, data: Partial<Project>) => Promise<void>;
  deleteProject: (id: string) => Promise<void>;
  // options.workflowId: fluxo escolhido (null = sem fluxo; ausente = primeiro fluxo ativo do projeto).
  // options.sprintId: sprint (P-006) à qual a tarefa nova é vinculada (pelo servidor).
  createTask: (
    data: Omit<Task, 'id' | 'createdAt' | 'subtasksCount' | 'completedSubtasksCount' | 'progress'>,
    options?: { workflowId?: string | null; sprintId?: string | null }
  ) => Promise<Task>;
  updateTask: (id: string, data: Partial<Task>) => Promise<void>;
  updateTaskStatus: (taskId: string, newStatus: TaskStatus) => Promise<void>;
  updateTaskPriority: (taskId: string, newPriority: PriorityLevel) => Promise<void>;
  deleteTask: (id: string) => Promise<void>;
  duplicateTask: (id: string) => Promise<Task | null>;
  addMember: (email: string, name: string, role: WorkspaceRole) => Promise<WorkspaceMember>;
  updateMemberRole: (memberId: string, role: WorkspaceRole) => Promise<void>;
  removeMember: (memberId: string) => Promise<void>;
  createTag: (name: string, color: string) => Promise<TagItem>;
  deleteTag: (id: string) => Promise<void>;
  // Status são por projeto: toda operação afeta apenas o projeto informado.
  createStatus: (projectId: string, name: string, color?: string) => Promise<StatusItem>;
  renameStatus: (projectId: string, statusId: string, newName: string) => Promise<void>;
  deleteStatus: (
    projectId: string,
    statusId: string,
    options?: { moveTasksToId?: string; newDoneStatusId?: string | null; newDefaultStatusId?: string }
  ) => Promise<void>;
  reorderStatuses: (projectId: string, orderedIds: string[]) => Promise<void>;
  setStatusRole: (projectId: string, statusId: string, role: 'isDone' | 'isDefault') => Promise<void>;
  // Fluxo de etapas (P-002)
  workflows: ProjectWorkflow[];
  // Fluxos do projeto (todos, ativos e inativos), do mais antigo para o mais novo.
  getProjectWorkflows: (projectId: string) => ProjectWorkflow[];
  getWorkflow: (workflowId: string | null | undefined) => ProjectWorkflow | null;
  // Fluxo que a tarefa segue (null se estiver sem fluxo).
  getTaskWorkflow: (task: Pick<Task, 'projectId' | 'workflow'>) => ProjectWorkflow | null;
  runWorkflowAction: (taskId: string, action: WorkflowActionName, payload?: WorkflowActionPayload) => Promise<Task>;
  saveProjectWorkflow: (
    projectId: string,
    workflowId: string | undefined,
    input: { name: string; enabled: boolean; stages: WorkflowStage[]; roles: WorkflowRole[] }
  ) => Promise<{ config: ProjectWorkflow; transferred: number; removedFromFlow: number }>;
  deleteProjectWorkflow: (projectId: string, workflowId: string) => Promise<void>;
  // Sprints (P-006): leitura do Firestore; gravações validadas no servidor.
  sprints: Sprint[];
  createSprint: (data: SprintInput) => Promise<Sprint>;
  updateSprint: (sprintId: string, data: SprintInput) => Promise<Sprint>;
  deleteSprint: (sprintId: string) => Promise<void>;
  closeSprint: (sprintId: string, transfer: { toSprintId: string; taskIds: string[] } | null) => Promise<void>;
  reopenSprint: (sprintId: string) => Promise<void>;
  linkTasksToSprint: (sprintId: string, taskIds: string[]) => Promise<void>;
  unlinkTaskFromSprint: (sprintId: string, taskId: string) => Promise<void>;
  transferSprintTasks: (fromSprintId: string, toSprintId: string, taskIds: string[]) => Promise<void>;
  refreshData: (preferredWorkspaceId?: string) => Promise<void>;
}

const WorkspaceContext = createContext<WorkspaceContextType | undefined>(undefined);

export const WorkspaceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const { showToast, syncAccessibleWorkspaces } = useNotifications();

  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [activeWorkspace, setActiveWorkspace] = useState<Workspace | null>(null);
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [activeProject, setActiveProject] = useState<Project | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [tags, setTags] = useState<TagItem[]>([]);
  const [statuses, setStatuses] = useState<StatusItem[]>([]);
  const [activityLogs, setActivityLogs] = useState<ActivityLog[]>([]);
  const [workflows, setWorkflows] = useState<ProjectWorkflow[]>([]);
  const [sprints, setSprints] = useState<Sprint[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  // Rastreia para qual uid o carregamento inicial já ocorreu, para que recargas
  // reativas em segundo plano (disparadas por escritas/onSnapshot) não reativem
  // o estado global de "loading" — isso faz a árvore inteira do app (App.tsx)
  // desmontar/remontar a cada ação, resetando estado local de UI (ex.: aba ativa
  // de modais) sem necessidade, já que os dados já estão carregados.
  const loadedForUidRef = useRef<string | null>(null);

  // Load workspaces when user changes
  const loadWorkspaces = useCallback(async (preferredId?: string) => {
    if (!user) {
      loadedForUidRef.current = null;
      setWorkspaces([]);
      setActiveWorkspace(null);
      setMembers([]);
      setProjects([]);
      setTasks([]);
      setTags([]);
      setStatuses([]);
      setLoading(false);
      return;
    }
    const isInitialLoad = loadedForUidRef.current !== user.uid;
    if (isInitialLoad) setLoading(true);
    try {
      const wsList = await dbService.getWorkspaces(user.uid);
      const uniqueWs = dedupeById(wsList);
      setWorkspaces(uniqueWs);
      if (uniqueWs.length > 0) {
        if (preferredId && uniqueWs.some((w) => w.id === preferredId)) {
          const target = uniqueWs.find((w) => w.id === preferredId);
          setActiveWorkspace(target || uniqueWs[0]);
        } else {
          // Keep currently selected or fallback to first
          setActiveWorkspace((prev) => {
            if (prev && uniqueWs.some((w) => w.id === prev.id)) {
              return prev;
            }
            return uniqueWs[0];
          });
        }
      } else {
        setActiveWorkspace(null);
      }
    } catch (e) {
      console.error('Error loading workspaces', e);
      setWorkspaces([]);
      setActiveWorkspace(null);
    } finally {
      if (isInitialLoad) setLoading(false);
      loadedForUidRef.current = user.uid;
    }
  }, [user]);

  // Load active workspace details
  const loadWorkspaceDetails = useCallback(async () => {
    if (!activeWorkspace) {
      setMembers([]);
      setProjects([]);
      setTasks([]);
      setTags([]);
      setStatuses([]);
      setActivityLogs([]);
      setWorkflows([]);
      setSprints([]);
      setActiveProject(null);
      return;
    }
    try {
      const [membersData, projectsData, tasksData, tagsData, statusesData, activityLogsData, workflowsData, sprintsData] = await Promise.all([
        dbService.getMembers(activeWorkspace.id),
        dbService.getProjects(activeWorkspace.id),
        dbService.getTasks(activeWorkspace.id),
        dbService.getTags(activeWorkspace.id),
        dbService.getStatuses(activeWorkspace.id),
        dbService.getWorkspaceActivityLogs(activeWorkspace.id, 5),
        dbService.getProjectWorkflows(activeWorkspace.id),
        dbService.getSprints(activeWorkspace.id),
      ]);
      setWorkflows(workflowsData);
      setSprints(dedupeById(sprintsData));
      setMembers(dedupeById(membersData));
      setProjects(dedupeById(projectsData));
      setTasks(dedupeById(tasksData));
      setTags(dedupeById(tagsData));
      // Nada é gravado ao carregar: a lista de cada projeto é composta em memória
      // (resolveProjectStatuses) e só é materializada no Firestore quando alguém
      // altera os status daquele projeto.
      setStatuses(dedupeById(statusesData));
      setActivityLogs(dedupeById(activityLogsData));

      // Keep active project updated if it still exists
      setActiveProject((prev) => {
        if (!prev) return null;
        const found = projectsData.find((p) => p.id === prev.id);
        return found || null;
      });
    } catch (e) {
      console.error('Error loading workspace details', e);
    }
  }, [activeWorkspace, user?.uid]);

  useEffect(() => {
    loadWorkspaces();
  }, [loadWorkspaces]);

  // Informa o NotificationContext de quais workspaces o usuário acessa hoje,
  // para que ele filtre notificações órfãs (ex.: de um workspace já excluído
  // ou de onde o usuário foi removido). Só sincroniza após a carga inicial
  // (loading === false) para não zerar a lista de workspaces momentaneamente
  // vazia e esconder notificações válidas antes do primeiro fetch terminar.
  useEffect(() => {
    if (loading) return;
    syncAccessibleWorkspaces(workspaces.map((w) => w.id));
  }, [workspaces, loading, syncAccessibleWorkspaces]);

  useEffect(() => {
    loadWorkspaceDetails();
  }, [loadWorkspaceDetails]);

 // Reactive DB subscription
useEffect(() => {
  if (!activeWorkspace?.id) return;

  const unsub = dbService.subscribe(activeWorkspace.id, () => {
    loadWorkspaces();
    loadWorkspaceDetails();
  });

  return () => unsub();
}, [activeWorkspace?.id, loadWorkspaces, loadWorkspaceDetails]);

  // Determine user role in current workspace
  let userRole: WorkspaceRole = 'Viewer';
  if (user && activeWorkspace) {
    if (activeWorkspace.ownerId === user.uid) {
      userRole = 'Owner';
    } else {
      const m = members.find((mem) => mem.userId === user.uid || mem.email === user.email);
      if (m) userRole = m.role;
    }
  }

  // Action methods
  const setActiveWorkspaceId = (wsId: string) => {
    setWorkspaces((currentList) => {
      const ws = currentList.find((w) => w.id === wsId);
      if (ws) {
        setActiveWorkspace(ws);
      }
      return currentList;
    });
  };

  const createWorkspace = async (name: string, description: string) => {
    if (!user) throw new Error('Usuário não autenticado');
    const ws = await dbService.createWorkspace(name, description, {
      uid: user.uid,
      displayName: user.displayName,
      email: user.email,
      photoURL: user.photoURL,
    });
    setWorkspaces((prev) => dedupeById([ws, ...prev]));
    setActiveWorkspace(ws);
    showToast(`Workspace "${name}" criado com sucesso!`, 'success');
    return ws;
  };

  const updateWorkspace = async (id: string, data: Partial<Workspace>) => {
    await dbService.updateWorkspace(id, data);
    setWorkspaces((prev) => prev.map((w) => (w.id === id ? { ...w, ...data } : w)));
    if (activeWorkspace?.id === id) {
      setActiveWorkspace((prev) => (prev ? { ...prev, ...data } : null));
    }
    showToast('Workspace atualizado com sucesso!', 'success');
  };

  const deleteWorkspace = async (id: string) => {
    await dbService.deleteWorkspace(id);
    setWorkspaces((prev) => prev.filter((w) => w.id !== id));
    if (activeWorkspace?.id === id) {
      const remaining = workspaces.filter((w) => w.id !== id);
      setActiveWorkspace(remaining.length > 0 ? remaining[0] : null);
    }
    showToast('Workspace excluído com sucesso.', 'info');
  };

  const createProject = async (data: Omit<Project, 'id' | 'createdAt'>) => {
    const proj = await dbService.createProject(data);
    setProjects((prev) => dedupeById([proj, ...prev]));
    // Carrega os status iniciais gravados junto com o projeto.
    await reloadStatuses();
    showToast(`Projeto "${proj.name}" criado com sucesso!`, 'success');
    return proj;
  };

  const updateProject = async (id: string, data: Partial<Project>) => {
    await dbService.updateProject(id, data);
    setProjects((prev) => prev.map((p) => (p.id === id ? { ...p, ...data } : p)));
    if (activeProject?.id === id) {
      setActiveProject((prev) => (prev ? { ...prev, ...data } : null));
    }
    showToast('Projeto atualizado!', 'success');
  };

  const deleteProject = async (id: string) => {
    await dbService.deleteProject(id);
    setProjects((prev) => prev.filter((p) => p.id !== id));
    setTasks((prev) => prev.filter((t) => t.projectId !== id));
    setStatuses((prev) => prev.filter((s) => s.projectId !== id));
    if (activeProject?.id === id) {
      setActiveProject(null);
    }
    showToast('Projeto excluído com sucesso.', 'info');
  };

  // ---- Fluxo de etapas (P-002) ----
  const actorOf = () => ({ uid: user?.uid || '', displayName: user?.displayName || 'Usuário' });

  const getProjectWorkflows = (projectId: string) =>
    workflows
      .filter((w) => w.projectId === projectId)
      .sort((a, b) => (a.createdAt || a.updatedAt || '').localeCompare(b.createdAt || b.updatedAt || ''));
  const getWorkflow = (workflowId: string | null | undefined) =>
    (workflowId && workflows.find((w) => w.id === workflowId)) || null;
  // Tarefas do formato anterior (sem workflowId) usam o fluxo de id = projectId.
  const getTaskWorkflow = (task: Pick<Task, 'projectId' | 'workflow'>) =>
    task.workflow ? getWorkflow(task.workflow.workflowId || task.projectId) : null;
  const firstActiveWorkflow = (projectId: string) => getProjectWorkflows(projectId).find(isWorkflowActive) ?? null;

  const runWorkflowAction = async (taskId: string, action: WorkflowActionName, payload: WorkflowActionPayload = {}) => {
    const current = tasks.find((t) => t.id === taskId);
    try {
      const updated = await workflowApi.runAction(taskId, action, payload, current?.workflow?.revision ?? 0, actorOf());
      setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, ...updated } : t)));
      return updated;
    } catch (e: any) {
      showToast(e?.message || 'Não foi possível concluir a ação do fluxo.', 'error');
      // Conflito (outra pessoa avançou antes): recarrega para mostrar o estado atual.
      if (e?.status === 409) loadWorkspaceDetails();
      throw e;
    }
  };

  const saveProjectWorkflow = async (
    projectId: string,
    workflowId: string | undefined,
    input: { name: string; enabled: boolean; stages: WorkflowStage[]; roles: WorkflowRole[] }
  ) => {
    const result = await workflowApi.saveConfig(projectId, workflowId, input, actorOf());
    setWorkflows((prev) => [...prev.filter((w) => w.id !== result.config.id), result.config]);
    await loadWorkspaceDetails();
    return result;
  };

  const deleteProjectWorkflow = async (projectId: string, workflowId: string) => {
    await workflowApi.deleteConfig(projectId, workflowId);
    setWorkflows((prev) => prev.filter((w) => w.id !== workflowId));
  };

  // ---- Sprints (P-006) ----
  // Depois de cada gravação, recarrega do banco: as tarefas e a sprint
  // refletem exatamente o que o servidor gravou (sem estado duplicado).
  const sprintAction = async <T,>(fn: () => Promise<T>, success?: string): Promise<T> => {
    try {
      const result = await fn();
      await loadWorkspaceDetails();
      if (success) showToast(success, 'success');
      return result;
    } catch (e: any) {
      showToast(e?.message || 'Não foi possível concluir a operação da sprint.', 'error');
      if (e?.status === 409 || e?.status === 404) loadWorkspaceDetails();
      throw e;
    }
  };

  const createSprint = (data: SprintInput) => {
    if (!activeWorkspace) return Promise.reject(new Error('Nenhum workspace selecionado'));
    return sprintAction(() => sprintApi.create(activeWorkspace.id, data, actorOf()), `Sprint "${data.name.trim()}" criada!`);
  };
  const updateSprint = (sprintId: string, data: SprintInput) =>
    sprintAction(() => sprintApi.update(sprintId, data, actorOf()), 'Sprint atualizada.');
  const deleteSprint = async (sprintId: string) => {
    await sprintAction(() => sprintApi.remove(sprintId, actorOf()), 'Sprint excluída. As tarefas continuam nos projetos.');
  };
  const closeSprint = async (sprintId: string, transfer: { toSprintId: string; taskIds: string[] } | null) => {
    const res = await sprintAction(() => sprintApi.close(sprintId, transfer, actorOf()));
    showToast(
      res.transferred.length
        ? `Sprint encerrada. ${res.transferred.length} pendência(s) transferida(s).`
        : 'Sprint encerrada.',
      'success'
    );
  };
  const reopenSprint = async (sprintId: string) => {
    await sprintAction(() => sprintApi.reopen(sprintId, actorOf()), 'Sprint reaberta.');
  };
  const linkTasksToSprint = async (sprintId: string, taskIds: string[]) => {
    const res = await sprintAction(() => sprintApi.linkTasks(sprintId, taskIds, actorOf()));
    showToast(`${res.linked.length} tarefa(s) adicionada(s) à sprint.`, 'success');
  };
  const unlinkTaskFromSprint = async (sprintId: string, taskId: string) => {
    await sprintAction(() => sprintApi.unlinkTask(sprintId, taskId, actorOf()), 'Tarefa removida da sprint. Ela continua no projeto.');
  };
  const transferSprintTasks = async (fromSprintId: string, toSprintId: string, taskIds: string[]) => {
    const res = await sprintAction(() => sprintApi.transfer(fromSprintId, toSprintId, taskIds, actorOf()));
    const target = sprints.find((sp) => sp.id === toSprintId);
    showToast(`${res.transferred.length} tarefa(s) transferida(s) para "${target?.name || 'outra sprint'}".`, 'success');
  };

  // Tarefa está no status de conclusão (isDone) do próprio projeto?
  const isStatusDoneFor = (projectId: string, status: TaskStatus | undefined) =>
    isDoneStatus(resolveProjectStatuses(statuses, tasks, activeWorkspace?.id || '', projectId), status);

  const createTask = async (
    data: Omit<Task, 'id' | 'createdAt' | 'subtasksCount' | 'completedSubtasksCount' | 'progress'>,
    options: { workflowId?: string | null; sprintId?: string | null } = {}
  ) => {
    // O vínculo com a sprint só é gravado pelo servidor (depois de criada).
    const { sprintId: _ignoredSprint, ...taskData } = data as typeof data & { sprintId?: string | null };
    data = taskData;
    // Criada já concluída: entra no histórico com o criador como autor da conclusão.
    if (isStatusDoneFor(data.projectId, data.status)) {
      data = { ...data, ...completionPatch(false, true, user ? { uid: user.uid, displayName: user.displayName } : null) };
    }
    let task = await dbService.createTask(data);
    // Projeto com fluxo de etapas: a tarefa entra na etapa 1 do fluxo escolhido
    // (validado no servidor). null = o usuário escolheu "Sem fluxo".
    const chosen =
      options.workflowId === null
        ? null
        : options.workflowId
          ? getWorkflow(options.workflowId)
          : firstActiveWorkflow(task.projectId);
    if (isWorkflowActive(chosen) && user) {
      try {
        task = await workflowApi.runAction(task.id, 'start', { workflowId: chosen.id }, 0, actorOf());
      } catch (e: any) {
        showToast(`Tarefa criada, mas não entrou no fluxo: ${e?.message || e}`, 'error');
      }
    }
    // Demanda criada dentro de uma sprint (P-006): a tarefa é real, no projeto,
    // e o servidor grava o vínculo. Se o vínculo falhar, a tarefa continua no projeto.
    if (options.sprintId && user) {
      try {
        await sprintApi.linkTasks(options.sprintId, [task.id], actorOf());
        task = { ...task, sprintId: options.sprintId };
      } catch (e: any) {
        setTasks((prev) => dedupeById([task, ...prev]));
        showToast(`Tarefa criada no projeto, mas não entrou na sprint: ${e?.message || e}`, 'error');
        return task;
      }
    }
    setTasks((prev) => dedupeById([task, ...prev]));
    showToast(`Tarefa "${task.title}" criada com sucesso!`, 'success');
    return task;
  };

  const updateTask = async (id: string, rawData: Partial<Task>) => {
    // `sprintId` só muda pelas ações de sprint (servidor); nunca por aqui.
    const { sprintId: _ignoredSprint, ...cleanData } = rawData;
    let data: Partial<Task> = cleanData;
    // Tarefa no fluxo de etapas (P-002): status e responsável passam pelo
    // servidor, que valida a transição; os demais campos seguem direto.
    const current = tasks.find((t) => t.id === id);
    if (current?.workflow) {
      const { status, assigneeId, assigneeName, assigneePhoto, completedAt, completedById, completedByName, workflow, ...rest } = data;
      try {
        if (status !== undefined && status !== current.status) {
          await runWorkflowAction(id, 'changeStatus', { status });
        }
        if (assigneeId !== undefined && (assigneeId || null) !== (current.assigneeId || null)) {
          await runWorkflowAction(id, 'reassign', { assigneeId: assigneeId || null });
        }
      } catch {
        return; // runWorkflowAction já avisou o motivo
      }
      if (Object.keys(rest).length === 0) return;
      await dbService.updateTask(id, rest, user ? { uid: user.uid, displayName: user.displayName } : undefined);
      setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, ...rest } : t)));
      return;
    }
    // Histórico (P-003): ao entrar/sair do status de conclusão, grava/limpa
    // data e autor da conclusão na mesma escrita da mudança de status.
    const prev = tasks.find((t) => t.id === id);
    if (prev && data.status !== undefined) {
      const projectId = data.projectId ?? prev.projectId;
      data = {
        ...data,
        ...completionPatch(
          isStatusDoneFor(prev.projectId, prev.status),
          isStatusDoneFor(projectId, data.status),
          user ? { uid: user.uid, displayName: user.displayName } : null
        ),
      };
    }
    await dbService.updateTask(
      id,
      data,
      user ? { uid: user.uid, displayName: user.displayName } : undefined
    );
    setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, ...data } : t)));
  };

  const updateTaskStatus = async (taskId: string, newStatus: TaskStatus) => {
    await updateTask(taskId, { status: newStatus });
  };

  const updateTaskPriority = async (taskId: string, newPriority: PriorityLevel) => {
    await updateTask(taskId, { priority: newPriority });
  };

  const deleteTask = async (id: string) => {
    await dbService.deleteTask(id);
    setTasks((prev) => prev.filter((t) => t.id !== id));
    showToast('Tarefa excluída.', 'info');
  };

  const duplicateTask = async (id: string) => {
    if (!user) return null;
    let newTask: Task | null = null;
    try {
      newTask = await dbService.duplicateTask(id, { uid: user.uid, displayName: user.displayName });
    } catch (e) {
      console.error(e);
    }
    // A cópia segue o mesmo fluxo da original, recomeçando na etapa 1.
    const original = tasks.find((t) => t.id === id);
    const originalFlow = original ? getTaskWorkflow(original) : null;
    if (newTask && isWorkflowActive(originalFlow)) {
      try {
        newTask = await workflowApi.runAction(newTask.id, 'start', { workflowId: originalFlow.id }, 0, actorOf());
      } catch (e) {
        console.warn('Cópia não entrou no fluxo:', e);
      }
    }
    if (newTask) {
      setTasks((prev) => dedupeById([newTask, ...prev]));
      showToast('Tarefa duplicada com sucesso!', 'success');
    } else {
      showToast('Não foi possível duplicar a tarefa.', 'error');
    }
    return newTask;
  };

  const addMember = async (email: string, name: string, role: WorkspaceRole) => {
    if (!activeWorkspace) throw new Error('Nenhum workspace selecionado');
    const member = await dbService.addMember(activeWorkspace.id, email, name, role);
    setMembers((prev) => dedupeById([...prev, member]));
    showToast(`Membro ${name || email} adicionado como ${ROLE_LABELS[role] || role}!`, 'success');
    return member;
  };

  const updateMemberRole = async (memberId: string, role: WorkspaceRole) => {
    await dbService.updateMemberRole(memberId, role);
    setMembers((prev) => prev.map((m) => (m.id === memberId ? { ...m, role } : m)));
    showToast('Papel do membro atualizado.', 'success');
  };

  const removeMember = async (memberId: string) => {
    await dbService.removeMember(memberId);
    setMembers((prev) => prev.filter((m) => m.id !== memberId));
    showToast('Membro removido do workspace.', 'info');
  };

  const createTag = async (name: string, color: string) => {
    if (!activeWorkspace) throw new Error('Nenhum workspace selecionado');
    const tag = await dbService.createTag(activeWorkspace.id, name, color);
    setTags((prev) => dedupeById([...prev, tag]));
    showToast(`Tag "${name}" criada!`, 'success');
    return tag;
  };

  const deleteTag = async (id: string) => {
    if (!activeWorkspace) throw new Error('Nenhum workspace selecionado');
    const target = tags.find((t) => t.id === id);
    await dbService.deleteTag(activeWorkspace.id, id);
    setTags((prev) => prev.filter((t) => t.id !== id));
    if (target) {
      const key = target.name.trim().toLowerCase();
      setTasks((prev) =>
        prev.map((t) =>
          t.tags?.some((n) => n?.trim().toLowerCase() === key)
            ? { ...t, tags: t.tags.filter((n) => n?.trim().toLowerCase() !== key) }
            : t
        )
      );
    }
    showToast(`Tag "${target?.name ?? ''}" excluída.`, 'info');
  };

  const createStatus = async (projectId: string, name: string, color?: string) => {
    if (!activeWorkspace) throw new Error('Nenhum workspace selecionado');
    const existed = findResolvedStatus(projectId, (s) => statusKey(s.name) === statusKey(name));
    const status = await dbService.createStatus(activeWorkspace.id, projectId, name, color);
    await reloadStatuses();
    // Não avisa criação quando o status já existia no projeto (retornado sem duplicar)
    if (!existed) {
      showToast(`Status "${status.name}" criado!`, 'success');
    }
    return status;
  };

  // Busca na lista efetiva do projeto (inclui status ainda não materializados em documento).
  const findResolvedStatus = (projectId: string, predicate: (s: StatusItem) => boolean) =>
    resolveProjectStatuses(statuses, tasks, activeWorkspace?.id || '', projectId).find(predicate);

  const reloadStatuses = async () => {
    if (!activeWorkspace) return;
    // getStatuses() retorna [] em caso de erro de leitura; uma lista vazia não
    // substitui a atual (a lista legada e os projetos nunca ficam sem status).
    const list = await dbService.getStatuses(activeWorkspace.id);
    if (list.length > 0) setStatuses(dedupeById(list));
  };

  // Aplica localmente a migração de tarefas feita no rename/exclusão de um
  // status — somente nas tarefas do projeto — sem esperar o onSnapshot.
  const migrateLocalTaskStatus = (projectId: string, from: string, to: string) => {
    const key = statusKey(from);
    setTasks((prev) =>
      prev.map((t) => (t.projectId === projectId && statusKey(t.status) === key ? { ...t, status: to } : t))
    );
  };

  const renameStatus = async (projectId: string, statusId: string, newName: string) => {
    if (!activeWorkspace) throw new Error('Nenhum workspace selecionado');
    const previous = findResolvedStatus(projectId, (s) => s.id === statusId)?.name;
    await dbService.renameStatus(activeWorkspace.id, projectId, statusId, newName);
    if (previous) migrateLocalTaskStatus(projectId, previous, newName.trim());
    await reloadStatuses();
    showToast(`Status renomeado para "${newName.trim()}".`, 'success');
  };

  const deleteStatus = async (
    projectId: string,
    statusId: string,
    options?: { moveTasksToId?: string; newDoneStatusId?: string | null; newDefaultStatusId?: string }
  ) => {
    if (!activeWorkspace) throw new Error('Nenhum workspace selecionado');
    const target = findResolvedStatus(projectId, (s) => s.id === statusId);
    const destination = options?.moveTasksToId
      ? findResolvedStatus(projectId, (s) => s.id === options.moveTasksToId)
      : undefined;
    await dbService.deleteStatus(activeWorkspace.id, projectId, statusId, options);
    if (target && destination) migrateLocalTaskStatus(projectId, target.name, destination.name);
    await reloadStatuses();
    showToast(`Status "${target?.name ?? ''}" excluído.`, 'info');
  };

  const reorderStatuses = async (projectId: string, orderedIds: string[]) => {
    if (!activeWorkspace) throw new Error('Nenhum workspace selecionado');
    // Atualização otimista: a coluna já aparece na nova posição enquanto grava
    // (apenas para status já materializados do projeto).
    const snapshot = statuses;
    const position = new Map(orderedIds.map((id, i) => [id, i]));
    setStatuses((prev) =>
      prev.map((s) => (s.projectId === projectId && position.has(s.id) ? { ...s, order: position.get(s.id) } : s))
    );
    try {
      await dbService.reorderStatuses(activeWorkspace.id, projectId, orderedIds);
      await reloadStatuses();
    } catch (err) {
      setStatuses(snapshot);
      throw err;
    }
  };

  const setStatusRole = async (projectId: string, statusId: string, role: 'isDone' | 'isDefault') => {
    if (!activeWorkspace) throw new Error('Nenhum workspace selecionado');
    await dbService.setStatusRole(activeWorkspace.id, projectId, statusId, role);
    await reloadStatuses();
    const name = findResolvedStatus(projectId, (s) => s.id === statusId)?.name ?? '';
    showToast(
      role === 'isDone' ? `"${name}" agora é o status de conclusão.` : `"${name}" agora é o status inicial.`,
      'success'
    );
  };

  const refreshData = async (preferredWorkspaceId?: string) => {
    await loadWorkspaces(preferredWorkspaceId);
    await loadWorkspaceDetails();
  };

  return (
    <WorkspaceContext.Provider
      value={{
        workspaces,
        activeWorkspace,
        setActiveWorkspace,
        setActiveWorkspaceId,
        members,
        userRole,
        projects,
        activeProject,
        setActiveProject,
        tasks,
        tags,
        statuses,
        activityLogs,
        loading,
        createWorkspace,
        updateWorkspace,
        deleteWorkspace,
        createProject,
        updateProject,
        deleteProject,
        createTask,
        updateTask,
        updateTaskStatus,
        updateTaskPriority,
        deleteTask,
        duplicateTask,
        addMember,
        updateMemberRole,
        removeMember,
        createTag,
        deleteTag,
        createStatus,
        renameStatus,
        deleteStatus,
        reorderStatuses,
        setStatusRole,
        workflows,
        getProjectWorkflows,
        getWorkflow,
        getTaskWorkflow,
        runWorkflowAction,
        saveProjectWorkflow,
        deleteProjectWorkflow,
        sprints,
        createSprint,
        updateSprint,
        deleteSprint,
        closeSprint,
        reopenSprint,
        linkTasksToSprint,
        unlinkTaskFromSprint,
        transferSprintTasks,
        refreshData,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
};

export const useWorkspace = () => {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspace must be used within WorkspaceProvider');
  return ctx;
};
