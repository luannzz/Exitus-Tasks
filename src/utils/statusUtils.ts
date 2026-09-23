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

  const wsDocs = docs.filter((s) => !workspaceId || s.workspaceId === workspaceId);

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

// Itens da lista efetiva que ainda precisam ser gravados: sem documento ou sem `order`.
export function getPendingStatusWrites(
  docs: StatusItem[],
  tasks: { status: TaskStatus }[],
  workspaceId: string
): StatusItem[] {
  const byId = new Map(docs.map((d) => [d.id, d]));
  return resolveTaskStatuses(docs, tasks, workspaceId).filter((s) => {
    const existing = byId.get(s.id);
    return !existing || existing.order !== s.order;
  });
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
