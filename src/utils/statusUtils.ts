import { INITIAL_STATUS_TEMPLATE, StatusItem, TaskStatus } from '../types/index.ts';

export const DEFAULT_STATUS_COLOR = '#6366F1';

// Chave de comparação de nomes de status (case-insensitive, sem espaços nas pontas).
export function statusKey(name: string | undefined | null): string {
  return (name || '').trim().toLowerCase();
}

// Id determinístico por workspace + nome. Usado ao materializar status que ainda
// não possuem documento (modelo inicial e status usados apenas em tarefas), para
// que duas sessões inicializando o mesmo workspace ao mesmo tempo gravem o mesmo
// documento em vez de criar duplicados.
export function buildStatusDocId(workspaceId: string, name: string): string {
  let hash = 0x811c9dc5;
  const key = statusKey(name);
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `${workspaceId}_st_${hash.toString(36)}`;
}

// Um workspace está inicializado quando ao menos um documento de status possui
// `order`. Como a exclusão nunca remove o último status, isso se mantém para
// sempre após a primeira inicialização.
export function isStatusListInitialized(docs: StatusItem[]): boolean {
  return docs.some((s) => typeof s.order === 'number');
}

/**
 * Lista efetiva e ordenada dos status do workspace (colunas do Kanban, filtros,
 * StatusSelect, Dashboard...). Sempre retorna todos os itens com `order`
 * definido; itens sem documento correspondente em `docs` são "virtuais" e devem
 * ser materializados por dbService.ensureWorkspaceStatuses.
 *
 * - Workspace inicializado: documentos ordenados por `order`, seguidos de
 *   documentos sem `order` e de status usados em tarefas mas sem documento.
 * - Workspace legado (nenhum `order`): reproduz a composição anterior — modelo
 *   inicial, status personalizados, status em uso nas tarefas e o status de
 *   conclusão do modelo por último — que é exatamente o que será gravado na
 *   inicialização.
 */
export function resolveTaskStatuses(
  docs: StatusItem[],
  tasks: { status: TaskStatus }[] = [],
  workspaceId: string = ''
): StatusItem[] {
  const seen = new Set<string>();
  const result: StatusItem[] = [];

  const add = (item: StatusItem) => {
    const name = item.name?.trim();
    const key = statusKey(name);
    if (!key || seen.has(key)) return;
    seen.add(key);
    result.push({ ...item, name });
  };

  const virtual = (name: string, extra: Partial<StatusItem> = {}): StatusItem => ({
    id: buildStatusDocId(workspaceId, name),
    workspaceId,
    name,
    color: DEFAULT_STATUS_COLOR,
    ...extra,
  });

  // Apenas a lista legada do workspace: status de projeto são resolvidos por resolveProjectStatuses.
  const wsDocs = docs.filter((s) => !s.projectId && (!workspaceId || s.workspaceId === workspaceId));

  if (isStatusListInitialized(wsDocs)) {
    [...wsDocs]
      .sort((a, b) => {
        const ao = typeof a.order === 'number' ? a.order : Number.POSITIVE_INFINITY;
        const bo = typeof b.order === 'number' ? b.order : Number.POSITIVE_INFINITY;
        return ao - bo || a.id.localeCompare(b.id);
      })
      .forEach(add);
  } else {
    const template = INITIAL_STATUS_TEMPLATE.map((t) =>
      virtual(t.name, {
        color: t.color,
        ...(t.isDone ? { isDone: true } : {}),
        ...(t.isDefault ? { isDefault: true } : {}),
      })
    );
    template.filter((t) => !t.isDone).forEach(add);
    [...wsDocs].sort((a, b) => a.id.localeCompare(b.id)).forEach(add);
    tasks.forEach((t) => add(virtual(t.status)));
    template.filter((t) => t.isDone).forEach((t) => {
      // O status de conclusão do modelo fica por último (comportamento legado),
      // mesmo que já tenha aparecido antes vindo de um documento ou tarefa.
      const idx = result.findIndex((r) => statusKey(r.name) === statusKey(t.name));
      if (idx !== -1) {
        const [existing] = result.splice(idx, 1);
        result.push({ ...existing, isDone: true });
      } else {
        add(t);
      }
    });
  }

  tasks.forEach((t) => add(virtual(t.status)));

  let next = 0;
  return result.map((s) => {
    const order = typeof s.order === 'number' && s.order >= next ? s.order : next;
    next = order + 1;
    return { ...s, order };
  });
}

// ---------------------------------------------------------------------------
// Status por projeto
//
// Cada projeto tem sua própria lista em /statuses (documentos com `projectId`).
// Um projeto está inicializado quando ao menos um documento dele possui `order`.
// Enquanto não estiver (projetos anteriores à separação por projeto), a lista
// do projeto é HERDADA da lista legada do workspace (documentos sem
// `projectId`), com ids determinísticos do projeto — assim o quadro continua
// idêntico ao de antes e a primeira alteração materializa a cópia do projeto
// sem tocar na lista legada nem nos demais projetos.
// ---------------------------------------------------------------------------

export function isProjectStatusListInitialized(docs: StatusItem[], projectId: string): boolean {
  return isStatusListInitialized(docs.filter((s) => s.projectId === projectId));
}

/**
 * Lista efetiva e ordenada dos status de UM projeto. `tasks` pode conter
 * tarefas de qualquer projeto: só as do próprio projeto entram (status em uso
 * sem documento aparecem no fim, como na lista do workspace).
 */
export function resolveProjectStatuses(
  docs: StatusItem[],
  tasks: { status: TaskStatus; projectId?: string }[],
  workspaceId: string,
  projectId: string
): StatusItem[] {
  const projectTasks = tasks.filter((t) => t.projectId === projectId);
  const projectDocs = docs.filter(
    (s) => s.projectId === projectId && (!workspaceId || s.workspaceId === workspaceId)
  );

  let base: StatusItem[];
  if (isStatusListInitialized(projectDocs)) {
    base = [...projectDocs].sort((a, b) => {
      const ao = typeof a.order === 'number' ? a.order : Number.POSITIVE_INFINITY;
      const bo = typeof b.order === 'number' ? b.order : Number.POSITIVE_INFINITY;
      return ao - bo || a.id.localeCompare(b.id);
    });
  } else {
    // Herança da lista legada (já ordenada); status em uso no workspace inteiro
    // não entram — só os das tarefas do próprio projeto, adicionados abaixo.
    base = resolveTaskStatuses(docs, [], workspaceId).map((s) => ({
      ...s,
      id: buildStatusDocId(projectId, s.name),
      projectId,
    }));
  }

  const seen = new Set<string>();
  const result: StatusItem[] = [];
  const add = (item: StatusItem) => {
    const name = item.name?.trim();
    const key = statusKey(name);
    if (!key || seen.has(key)) return;
    seen.add(key);
    result.push({ ...item, name, workspaceId, projectId });
  };
  base.forEach(add);
  projectTasks.forEach((t) =>
    add({ id: buildStatusDocId(projectId, t.status), workspaceId, projectId, name: t.status, color: DEFAULT_STATUS_COLOR })
  );

  let next = 0;
  return result.map((s) => {
    const order = typeof s.order === 'number' && s.order >= next ? s.order : next;
    next = order + 1;
    return { ...s, order };
  });
}

// Itens da lista efetiva do projeto que ainda precisam ser gravados.
export function getPendingProjectStatusWrites(
  docs: StatusItem[],
  tasks: { status: TaskStatus; projectId?: string }[],
  workspaceId: string,
  projectId: string
): StatusItem[] {
  const byId = new Map(docs.map((d) => [d.id, d]));
  return resolveProjectStatuses(docs, tasks, workspaceId, projectId).filter((s) => {
    const existing = byId.get(s.id);
    return !existing || existing.order !== s.order || existing.projectId !== projectId;
  });
}

// Conjunto inicial de status de um projeto NOVO (sempre o modelo padrão, nunca
// herdado da lista legada do workspace).
export function buildInitialProjectStatuses(workspaceId: string, projectId: string): StatusItem[] {
  return INITIAL_STATUS_TEMPLATE.map((t, order) => ({
    id: buildStatusDocId(projectId, t.name),
    workspaceId,
    projectId,
    name: t.name,
    color: t.color,
    order,
    ...(t.isDone ? { isDone: true } : {}),
    ...(t.isDefault ? { isDefault: true } : {}),
  }));
}

export function findStatus(list: StatusItem[], name: string | undefined | null): StatusItem | undefined {
  const key = statusKey(name);
  return key ? list.find((s) => statusKey(s.name) === key) : undefined;
}

// Nome do status de conclusão (marcador isDone), se houver.
export function getDoneStatus(list: StatusItem[]): TaskStatus | undefined {
  return list.find((s) => s.isDone)?.name;
}

// Nome do status inicial (marcador isDefault). Se nenhum estiver marcado (ex.:
// dados inconsistentes), usa o primeiro status não concluído como segurança.
export function getInitialStatus(list: StatusItem[]): TaskStatus | undefined {
  return (list.find((s) => s.isDefault) || list.find((s) => !s.isDone) || list[0])?.name;
}

export function isDoneStatus(list: StatusItem[], name: string | undefined | null): boolean {
  return !!findStatus(list, name)?.isDone;
}
