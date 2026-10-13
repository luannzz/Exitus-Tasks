/**
 * Testes do resumo diário: geração (status via isDone, subtarefas, datas),
 * isolamento entre usuários, template e disparo idempotente.
 * `bun test server/dailyDigest/dailyDigest.test.ts`
 */
import { describe, test, expect, beforeEach } from 'bun:test';
import type { Firestore } from 'firebase-admin/firestore';
import type { Project, StatusItem, Subtask, Task } from '../../src/types';
import {
  buildDailyDigest,
  generateDailyDigestForUser,
  getHourInTimeZone,
  hasPendingWork,
  isBusinessDay,
  normalizeDueDate,
  toCalendarDateKey,
} from './generator';
import { buildHeadline, buildItemUrl, renderDailyDigestEmail } from './template';
import { DELIVERIES_COLLECTION, isValidCronSecret, resolveDigestSettings, runDailyDigests } from './scheduler';
import { parseSender, type EmailProvider, type OutgoingEmail } from '../emailProvider';

// ---------------------------------------------------------------------------
// Firestore fake mínimo — mesmo padrão de server/mcp/createTaskStatus.test.ts
// ---------------------------------------------------------------------------

class FakeDocRef {
  constructor(private readonly docs: Map<string, any>, readonly id: string) {}
  async get() {
    const data = this.docs.get(this.id);
    return { exists: data !== undefined, id: this.id, data: () => data };
  }
  async set(data: any) {
    this.docs.set(this.id, data);
  }
  async create(data: any) {
    if (this.docs.has(this.id)) throw Object.assign(new Error('Document already exists'), { code: 6 });
    this.docs.set(this.id, data);
  }
  async update(partial: Record<string, any>) {
    const existing = this.docs.get(this.id);
    if (existing === undefined) throw new Error(`FakeDocRef.update: documento "${this.id}" não existe.`);
    this.docs.set(this.id, { ...existing, ...partial });
  }
  async delete() {
    this.docs.delete(this.id);
  }
}

class FakeQuery {
  constructor(private readonly docs: Map<string, any>, private readonly filters: Array<{ field: string; value: any }> = []) {}
  where(field: string, _op: string, value: any) {
    return new FakeQuery(this.docs, [...this.filters, { field, value }]);
  }
  async get() {
    const matches = [...this.docs.entries()].filter(([, data]) => this.filters.every((f) => data?.[f.field] === f.value));
    return { empty: matches.length === 0, docs: matches.map(([id, data]) => ({ id, data: () => data })) };
  }
}

class FakeCollectionRef {
  readonly docs = new Map<string, any>();
  doc(id: string) {
    return new FakeDocRef(this.docs, id);
  }
  where(field: string, op: string, value: any) {
    return new FakeQuery(this.docs).where(field, op, value);
  }
  get() {
    return new FakeQuery(this.docs).get();
  }
}

class FakeFirestore {
  private readonly collections = new Map<string, FakeCollectionRef>();
  collection(name: string) {
    if (!this.collections.has(name)) this.collections.set(name, new FakeCollectionRef());
    return this.collections.get(name)!;
  }
}

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const WS = 'ws_a';
const OTHER_WS = 'ws_b';
const ALICE = 'alice';
const BOB = 'bob';
const TODAY = '2026-10-08';

// Nomes propositalmente diferentes do modelo inicial: conclusão vem de isDone.
const STATUSES: StatusItem[] = [
  { id: 's1', workspaceId: WS, name: 'Fila', color: '#000', order: 0, isDefault: true },
  { id: 's2', workspaceId: WS, name: 'Fazendo', color: '#000', order: 1 },
  { id: 's3', workspaceId: WS, name: 'Entregue', color: '#000', order: 2, isDone: true },
  // "Concluído" existe mas NÃO é o status de conclusão neste workspace.
  { id: 's4', workspaceId: WS, name: 'Concluído', color: '#000', order: 3 },
];

const PROJECT: Project = {
  id: 'proj_1',
  workspaceId: WS,
  name: 'Site Novo',
  description: '',
  color: '#2955e8',
  leadId: ALICE,
  memberIds: [ALICE, BOB],
  status: 'Em andamento',
  priority: 'Alta',
  createdAt: '2026-01-01T00:00:00.000Z',
};

function task(id: string, overrides: Partial<Task> = {}): Task {
  return {
    id,
    workspaceId: WS,
    projectId: PROJECT.id,
    title: `Tarefa ${id}`,
    description: '',
    assigneeId: ALICE,
    creatorId: ALICE,
    collaboratorIds: [],
    status: 'Fila',
    priority: 'Média',
    createdAt: '2026-01-01T00:00:00.000Z',
    tags: [],
    subtasksCount: 0,
    completedSubtasksCount: 0,
    progress: 0,
    ...overrides,
  };
}

function subtask(id: string, taskId: string, overrides: Partial<Subtask> = {}): Subtask {
  return {
    id,
    taskId,
    workspaceId: WS,
    projectId: PROJECT.id,
    title: `Sub ${id}`,
    status: 'Pendente',
    assigneeId: ALICE,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function build(tasks: Task[], subtasks: Subtask[] = [], parentTasks: Task[] = []) {
  return buildDailyDigest({
    userId: ALICE,
    today: TODAY,
    tasks,
    subtasks,
    parentTasks,
    projects: [PROJECT],
    statusesByWorkspace: { [WS]: STATUSES },
  });
}

// ---------------------------------------------------------------------------
// buildDailyDigest
// ---------------------------------------------------------------------------

describe('buildDailyDigest', () => {
  test('classifica atrasados, vencendo hoje e próximos 7 dias', () => {
    const d = build([
      task('late', { dueDate: '2026-10-05' }),
      task('today', { dueDate: '2026-10-08' }),
      task('soon', { dueDate: '2026-10-15' }),
      task('far', { dueDate: '2026-10-16' }),
      task('nodate'),
    ]);
    expect(d.overdue.map((i) => i.id)).toEqual(['late']);
    expect(d.overdue[0].daysOverdue).toBe(3);
    expect(d.overdue[0].projectName).toBe('Site Novo');
    expect(d.dueToday.map((i) => i.id)).toEqual(['today']);
    expect(d.dueToday[0].daysOverdue).toBe(0);
    expect(d.upcoming.map((i) => i.id)).toEqual(['soon']);
    expect(d.totals.openWithoutDueDate).toBe(1);
    expect(d.totals.openTasks).toBe(5);
  });

  test('conclusão usa o marcador isDone, não o nome do status', () => {
    const d = build([
      task('done', { status: 'Entregue', dueDate: '2026-10-01' }),
      task('named-concluido', { status: 'Concluído', dueDate: '2026-10-01' }),
      task('case', { status: '  entregue ', dueDate: '2026-10-01' }),
    ]);
    expect(d.overdue.map((i) => i.id)).toEqual(['named-concluido']);
    expect(d.totals).toMatchObject({ assignedTasks: 3, completedTasks: 2, openTasks: 1, completionRate: 67 });
  });

  test('workspace legado sem status gravados usa o isDone do modelo inicial', () => {
    const d = buildDailyDigest({
      userId: ALICE,
      today: TODAY,
      tasks: [task('a', { status: 'Concluído', dueDate: '2026-10-01' }), task('b', { status: 'A fazer', dueDate: '2026-10-01' })],
      subtasks: [],
      parentTasks: [],
      projects: [PROJECT],
      statusesByWorkspace: {},
    });
    expect(d.overdue.map((i) => i.id)).toEqual(['b']);
    expect(d.totals.completedTasks).toBe(1);
  });

  test('inclui subtarefas atribuídas ao usuário, com tarefa-pai e projeto', () => {
    const parent = task('parent', { assigneeId: BOB, title: 'Landing page' });
    const d = build(
      [],
      [
        subtask('sub_late', 'parent', { dueDate: '2026-10-07' }),
        subtask('sub_done', 'parent', { dueDate: '2026-10-07', status: 'Concluído' }),
        subtask('sub_nodate', 'parent'),
      ],
      [parent]
    );
    expect(d.overdue).toHaveLength(1);
    expect(d.overdue[0]).toMatchObject({
      kind: 'subtask',
      id: 'sub_late',
      taskId: 'parent',
      parentTaskTitle: 'Landing page',
      projectName: 'Site Novo',
      daysOverdue: 1,
    });
    expect(d.totals).toMatchObject({ openSubtasks: 2, completedSubtasks: 1, openWithoutDueDate: 1, assignedTasks: 0 });
  });

  test('ignora subtarefas de tarefa concluída ou sem tarefa-pai', () => {
    const doneParent = task('p_done', { status: 'Entregue' });
    const d = build([doneParent], [subtask('x', 'p_done', { dueDate: '2026-10-01' }), subtask('orphan', 'missing', { dueDate: '2026-10-01' })]);
    expect(d.overdue).toHaveLength(0);
    expect(d.totals.openSubtasks).toBe(0);
  });

  test('nunca inclui tarefas ou subtarefas de outro responsável', () => {
    const d = build(
      [task('mine', { dueDate: TODAY }), task('bobs', { assigneeId: BOB, dueDate: TODAY }), task('nobody', { assigneeId: undefined, dueDate: TODAY })],
      [subtask('bob_sub', 'mine', { assigneeId: BOB, dueDate: TODAY })]
    );
    expect(d.dueToday.map((i) => i.id)).toEqual(['mine']);
    expect(d.totals.assignedTasks).toBe(1);
    expect(d.totals.openSubtasks).toBe(0);
  });

  test('ordena por prazo e prioridade e mantém o progresso das tarefas com subtarefas', () => {
    const d = build([
      task('b', { dueDate: '2026-10-01', priority: 'Baixa' }),
      task('a', { dueDate: '2026-10-01', priority: 'Urgente' }),
      task('c', { dueDate: '2026-09-30', priority: 'Baixa', subtasksCount: 4, completedSubtasksCount: 1, progress: 25 }),
    ]);
    expect(d.overdue.map((i) => i.id)).toEqual(['c', 'a', 'b']);
    expect(d.overdue[0]).toMatchObject({ progress: 25, subtasksCount: 4, completedSubtasksCount: 1 });
  });

  test('"Em andamento" lista tarefas e subtarefas abertas com prazo distante ou sem prazo', () => {
    const parent = task('parent', { assigneeId: BOB, title: 'Landing page', dueDate: '2027-03-01' });
    const d = build(
      [
        task('far', { dueDate: '2026-12-20', priority: 'Baixa' }),
        task('far_urgent', { dueDate: '2026-12-20', priority: 'Urgente' }),
        task('nodate', { priority: 'Alta' }),
        task('soon', { dueDate: '2026-10-15' }),
        task('done_far', { status: 'Entregue', dueDate: '2026-12-20' }),
        task('done_nodate', { status: 'Entregue' }),
      ],
      [
        subtask('sub_far', 'parent', { dueDate: '2027-01-10' }),
        subtask('sub_nodate', 'parent'),
        subtask('sub_done_nodate', 'parent', { status: 'Concluído' }),
        subtask('sub_bob_nodate', 'parent', { assigneeId: BOB }),
      ],
      [parent]
    );
    // Prazo mais próximo primeiro; sem prazo no fim (por prioridade, depois título).
    expect(d.openItems.map((i) => i.id)).toEqual(['far_urgent', 'far', 'sub_far', 'nodate', 'sub_nodate']);
    expect(d.openItems.find((i) => i.id === 'nodate')?.dueDate).toBeUndefined();
    expect(d.openItems.find((i) => i.id === 'sub_far')).toMatchObject({
      kind: 'subtask',
      taskId: 'parent',
      workspaceId: WS,
      parentTaskTitle: 'Landing page',
      dueDate: '2027-01-10',
    });
    expect(d.upcoming.map((i) => i.id)).toEqual(['soon']);
    expect(d.totals).toMatchObject({ openTasks: 4, openSubtasks: 2, openWithoutDueDate: 2 });
  });

  test('"Em andamento" não repete itens das seções de prazo', () => {
    const d = build(
      [
        task('late', { dueDate: '2026-10-05' }),
        task('today', { dueDate: TODAY }),
        task('soon', { dueDate: '2026-10-15' }),
        task('limit_plus_one', { dueDate: '2026-10-16' }),
        task('nodate'),
      ],
      [subtask('sub_today', 'today', { dueDate: TODAY }), subtask('sub_nodate', 'today')]
    );
    const sections = [d.overdue, d.dueToday, d.upcoming, d.openItems].map((list) => list.map((i) => i.id));
    const all = sections.flat();
    expect(new Set(all).size).toBe(all.length);
    expect(all.sort()).toEqual(['late', 'limit_plus_one', 'nodate', 'soon', 'sub_nodate', 'sub_today', 'today']);
    expect(d.openItems.map((i) => i.id)).toEqual(['limit_plus_one', 'sub_nodate', 'nodate']);
  });

  test('só itens sem prazo ainda contam como pendência', () => {
    const d = build([task('nodate')]);
    expect(d.openItems.map((i) => i.id)).toEqual(['nodate']);
    expect(hasPendingWork(d)).toBe(true);
  });

  test('projeto de outro workspace não é usado para nomear a tarefa', () => {
    const d = buildDailyDigest({
      userId: ALICE,
      today: TODAY,
      tasks: [task('t', { dueDate: TODAY })],
      subtasks: [],
      parentTasks: [],
      projects: [{ ...PROJECT, workspaceId: OTHER_WS }],
      statusesByWorkspace: { [WS]: STATUSES },
    });
    expect(d.dueToday[0].projectName).toBe('Sem projeto');
  });

  test('hasPendingWork é falso quando tudo está concluído', () => {
    expect(hasPendingWork(build([task('d', { status: 'Entregue' })]))).toBe(false);
    expect(hasPendingWork(build([task('o')]))).toBe(true);
  });
});

describe('datas', () => {
  test('"hoje" e a hora são calculados em America/Sao_Paulo, não em UTC', () => {
    // 01:30 UTC de 09/10 ainda é 22:30 de 08/10 em São Paulo (UTC-3).
    const now = new Date('2026-10-09T01:30:00Z');
    expect(toCalendarDateKey(now)).toBe('2026-10-08');
    expect(getHourInTimeZone(now)).toBe(22);
  });

  test('dia útil é avaliado em America/Sao_Paulo, não em UTC', () => {
    expect(isBusinessDay(new Date('2026-10-08T12:00:00Z'))).toBe(true); // quinta
    expect(isBusinessDay(new Date('2026-10-10T12:00:00Z'))).toBe(false); // sábado
    expect(isBusinessDay(new Date('2026-10-11T12:00:00Z'))).toBe(false); // domingo
    expect(isBusinessDay(new Date('2026-10-12T12:00:00Z'))).toBe(true); // segunda
    // 02:00 UTC de sábado ainda é sexta 23:00 em São Paulo.
    expect(isBusinessDay(new Date('2026-10-10T02:00:00Z'))).toBe(true);
    // 01:30 UTC de segunda ainda é domingo 22:30 em São Paulo.
    expect(isBusinessDay(new Date('2026-10-12T01:30:00Z'))).toBe(false);
  });

  test('normalizeDueDate aceita YYYY-MM-DD e ISO, rejeita inválidos', () => {
    expect(normalizeDueDate('2026-10-08')).toBe('2026-10-08');
    expect(normalizeDueDate('2026-10-08T12:00:00.000Z')).toBe('2026-10-08');
    expect(normalizeDueDate('')).toBeUndefined();
    expect(normalizeDueDate('08/10/2026')).toBeUndefined();
    expect(normalizeDueDate(undefined)).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// generateDailyDigestForUser (Firestore)
// ---------------------------------------------------------------------------

function seed(): FakeFirestore {
  const fs = new FakeFirestore();
  fs.collection('workspaces').doc(WS).set({ id: WS, ownerId: BOB });
  fs.collection('workspaces').doc(OTHER_WS).set({ id: OTHER_WS, ownerId: BOB });
  fs.collection('workspaceMembers').doc(`${WS}_${ALICE}`).set({ workspaceId: WS, userId: ALICE, role: 'Member' });
  fs.collection('workspaceMembers').doc(`${WS}_${BOB}`).set({ workspaceId: WS, userId: BOB, role: 'Owner' });
  fs.collection('projects').doc(PROJECT.id).set(PROJECT);
  STATUSES.forEach((s) => fs.collection('statuses').doc(s.id).set(s));

  const tasks = [
    task('alice_late', { dueDate: '2026-10-01', title: 'Revisar contrato' }),
    task('alice_today', { dueDate: TODAY }),
    task('bob_today', { assigneeId: BOB, dueDate: TODAY, title: 'Segredo do Bob' }),
    // Alice ainda é assignee, mas não é membro de OTHER_WS (ex.: removida do workspace).
    task('alice_other_ws', { workspaceId: OTHER_WS, dueDate: TODAY, title: 'Workspace alheio' }),
  ];
  tasks.forEach((t) => fs.collection('tasks').doc(t.id).set(t));
  fs.collection('subtasks').doc('sub_alice').set(subtask('sub_alice', 'bob_today', { dueDate: TODAY, title: 'Parte da Alice' }));
  fs.collection('subtasks').doc('sub_bob').set(subtask('sub_bob', 'alice_today', { assigneeId: BOB, dueDate: TODAY }));
  fs.collection('users').doc(ALICE).set({ uid: ALICE, email: 'alice@example.com', displayName: 'Alice Souza' });
  fs.collection('users').doc(BOB).set({ uid: BOB, email: 'bob@example.com', displayName: 'Bob Lima', dailyDigest: { hour: 7 } });
  return fs;
}

const NOW = new Date('2026-10-08T12:00:00Z'); // 09:00 em São Paulo

describe('generateDailyDigestForUser', () => {
  test('usa somente itens do usuário em workspaces dos quais é membro', async () => {
    const fs = seed();
    const d = await generateDailyDigestForUser(fs as unknown as Firestore, ALICE, NOW);
    expect(d.date).toBe(TODAY);
    expect(d.overdue.map((i) => i.id)).toEqual(['alice_late']);
    expect(d.dueToday.map((i) => i.id).sort()).toEqual(['alice_today', 'sub_alice']);
    const sub = d.dueToday.find((i) => i.id === 'sub_alice')!;
    // O título da tarefa-pai (de outro responsável) aparece só como contexto da subtarefa.
    expect(sub.parentTaskTitle).toBe('Segredo do Bob');
    const all = [...d.overdue, ...d.dueToday, ...d.upcoming].map((i) => i.id);
    expect(all).not.toContain('bob_today');
    expect(all).not.toContain('sub_bob');
    expect(all).not.toContain('alice_other_ws');
  });

  test('o resumo de outro usuário não contém itens da Alice', async () => {
    const fs = seed();
    const d = await generateDailyDigestForUser(fs as unknown as Firestore, BOB, NOW);
    const all = [...d.overdue, ...d.dueToday, ...d.upcoming].map((i) => i.id).sort();
    expect(all).toEqual(['bob_today', 'sub_bob']);
  });
});

// ---------------------------------------------------------------------------
// Template
// ---------------------------------------------------------------------------

describe('renderDailyDigestEmail', () => {
  test('título traz data e contagens; conteúdo é escapado', () => {
    const d = build([task('x', { dueDate: '2026-10-07', title: '<script>alert(1)</script>' }), task('y', { dueDate: TODAY })]);
    const email = renderDailyDigestEmail(d, { userName: 'Alice Souza', appUrl: 'https://prisma.example.com/' });
    expect(email.subject).toBe('Seu Resumo de Tarefas — 08/10 | Prisma');
    expect(email.html).not.toContain('<script>alert(1)</script>');
    expect(email.html).toContain('&lt;script&gt;');
    expect(email.html).toContain('1 dia de atraso');
    expect(email.html).toContain('href="https://prisma.example.com"');
    expect(email.text).toContain('Olá, Alice!');
    expect(email.text).toContain('[Site Novo]');
  });

  test('"Em andamento" mostra título, prazo ou "Sem prazo" e link de cada item', () => {
    const parent = task('parent', { title: 'Landing page' });
    const d = build(
      [parent, task('far', { dueDate: '2027-02-03', title: 'Planejar 2027' }), task('nodate', { title: 'Organizar arquivos' })],
      [subtask('sub_nodate', 'parent', { title: 'Revisar textos' })]
    );
    const email = renderDailyDigestEmail(d, { appUrl: 'https://prisma.example.com/' });
    expect(email.html).toContain('Em andamento (4)');
    expect(email.html).toContain('Planejar 2027');
    expect(email.html).toContain('Vence em 03/02/2027');
    expect(email.html).toContain('Organizar arquivos');
    expect(email.html).toContain('Sem prazo');
    expect(email.html).toContain('Revisar textos (subtarefa de Landing page)');
    expect(email.html).toContain('href="https://prisma.example.com/?task=far&amp;workspace=ws_a"');
    // Subtarefa abre a tarefa-pai.
    expect(email.html).toContain('href="https://prisma.example.com/?task=parent&amp;workspace=ws_a"');
    expect(email.text).toContain('Em andamento (4)');
    expect(email.text).toContain('[Site Novo] Planejar 2027 — Vence em 03/02/2027');
    expect(email.text).toContain('[Site Novo] Organizar arquivos — Sem prazo');
    expect(email.text).toContain('https://prisma.example.com/?task=nodate&workspace=ws_a');
    expect(email.text).toContain('0 de 3 tarefas atribuídas a você concluídas (0%).');
  });

  test('sem appUrl não há links por item', () => {
    const d = build([task('nodate')]);
    const email = renderDailyDigestEmail(d);
    expect(email.html).not.toContain('?task=');
    expect(email.text).not.toContain('?task=');
    expect(buildItemUrl(undefined, d.openItems[0])).toBeUndefined();
    expect(buildItemUrl('https://p.example.com', { ...d.openItems[0], taskId: 'a&b' })).toBe(
      'https://p.example.com/?task=a%26b&workspace=ws_a'
    );
  });

  test('headline sem pendências urgentes', () => {
    expect(buildHeadline(build([task('z', { dueDate: '2026-10-12' })]))).toBe('nada atrasado ou vencendo hoje');
  });
});

// ---------------------------------------------------------------------------
// Disparo (runDailyDigests)
// ---------------------------------------------------------------------------

class RecordingProvider implements EmailProvider {
  readonly name = 'fake';
  readonly sent: OutgoingEmail[] = [];
  fail = false;
  async send(email: OutgoingEmail) {
    if (this.fail) return { success: false, error: 'boom' };
    this.sent.push(email);
    return { success: true, messageId: `m${this.sent.length}` };
  }
}

const emailFromDoc = async (_uid: string, doc: Record<string, any>) => doc.email as string | undefined;

describe('runDailyDigests', () => {
  let fs: FakeFirestore;
  let provider: RecordingProvider;
  beforeEach(() => {
    fs = seed();
    provider = new RecordingProvider();
  });

  const run = (opts: Partial<Parameters<typeof runDailyDigests>[0]> = {}) =>
    runDailyDigests({ firestore: fs as unknown as Firestore, provider, now: NOW, resolveUserEmail: emailFromDoc, ...opts });

  test('cada usuário recebe apenas o próprio resumo, no próprio e-mail', async () => {
    const results = await run();
    expect(results.map((r) => r.outcome)).toEqual(['sent', 'sent']);
    const toAlice = provider.sent.find((e) => e.to === 'alice@example.com')!;
    const toBob = provider.sent.find((e) => e.to === 'bob@example.com')!;
    expect(toAlice.html).toContain('Revisar contrato');
    expect(toAlice.html).not.toContain(`Tarefa bob_today</div>`);
    expect(toBob.html).not.toContain('Revisar contrato');
    expect(toBob.text).not.toContain('Revisar contrato');
  });

  test('envia no máximo uma vez por dia', async () => {
    await run();
    const second = await run();
    expect(second.map((r) => r.outcome)).toEqual(['already_sent', 'already_sent']);
    expect(provider.sent).toHaveLength(2);
    expect(fs.collection(DELIVERIES_COLLECTION).docs.get(`${ALICE}_${TODAY}`)?.status).toBe('sent');
  });

  test('respeita horário preferido e preferência desligada', async () => {
    fs.collection('users').doc(ALICE).update({ dailyDigest: { enabled: false } });
    fs.collection('users').doc(BOB).update({ dailyDigest: { hour: 10 } });
    const results = await run();
    expect(results.map((r) => r.outcome)).toEqual(['disabled', 'not_yet']);
    expect(provider.sent).toHaveLength(0);
  });

  test('falha no envio libera o dia para nova tentativa', async () => {
    provider.fail = true;
    const first = await run({ onlyUserId: ALICE });
    expect(first[0]).toMatchObject({ outcome: 'failed', error: 'boom' });
    expect(fs.collection(DELIVERIES_COLLECTION).docs.has(`${ALICE}_${TODAY}`)).toBe(false);
    provider.fail = false;
    expect((await run({ onlyUserId: ALICE }))[0].outcome).toBe('sent');
  });

  test('force envia fora do horário sem registrar entrega; dryRun não envia', async () => {
    const early = new Date('2026-10-08T06:00:00Z'); // 03:00 em São Paulo
    expect((await run({ now: early, onlyUserId: ALICE }))[0].outcome).toBe('not_yet');
    expect((await run({ now: early, onlyUserId: ALICE, force: true }))[0].outcome).toBe('sent');
    expect(fs.collection(DELIVERIES_COLLECTION).docs.size).toBe(0);
    const dry = await run({ onlyUserId: ALICE, dryRun: true });
    expect(dry[0]).toMatchObject({ outcome: 'dry_run', counts: { overdue: 1, dueToday: 2, upcoming: 0 } });
    expect(provider.sent).toHaveLength(1);
  });

  // 09:00 em São Paulo; Alice usa o horário padrão (8h) e Bob, 7h.
  const SATURDAY = new Date('2026-10-10T12:00:00Z');
  const SUNDAY = new Date('2026-10-11T12:00:00Z');
  const MONDAY = new Date('2026-10-12T12:00:00Z');

  test('não envia aos sábados e domingos nem registra entrega', async () => {
    for (const now of [SATURDAY, SUNDAY]) {
      const results = await run({ now });
      expect(results.map((r) => r.outcome)).toEqual(['weekend', 'weekend']);
    }
    expect(provider.sent).toHaveLength(0);
    expect(fs.collection(DELIVERIES_COLLECTION).docs.size).toBe(0);
  });

  test('domingo à noite em São Paulo (já segunda em UTC) não envia', async () => {
    const results = await run({ now: new Date('2026-10-12T01:30:00Z') }); // domingo 22:30
    expect(results.map((r) => r.outcome)).toEqual(['weekend', 'weekend']);
    expect(provider.sent).toHaveLength(0);
  });

  test('após o fim de semana, segunda envia normalmente no horário de cada usuário', async () => {
    await run({ now: SUNDAY });
    const early = await run({ now: new Date('2026-10-12T10:30:00Z') }); // segunda 07:30
    expect(early.map((r) => r.outcome)).toEqual(['not_yet', 'sent']);
    const results = await run({ now: MONDAY });
    expect(results.map((r) => r.outcome)).toEqual(['sent', 'already_sent']);
    expect(provider.sent.map((e) => e.to).sort()).toEqual(['alice@example.com', 'bob@example.com']);
    expect(fs.collection(DELIVERIES_COLLECTION).docs.get(`${ALICE}_2026-10-12`)?.status).toBe('sent');
  });

  test('preferência desligada continua valendo no fim de semana', async () => {
    fs.collection('users').doc(ALICE).update({ dailyDigest: { enabled: false } });
    const results = await run({ now: SATURDAY });
    expect(results.map((r) => r.outcome)).toEqual(['disabled', 'weekend']);
  });

  test('execução manual com force envia no fim de semana; dryRun sem force segue a regra', async () => {
    expect((await run({ now: SATURDAY, onlyUserId: ALICE }))[0].outcome).toBe('weekend');
    expect((await run({ now: SATURDAY, onlyUserId: ALICE, dryRun: true }))[0].outcome).toBe('weekend');
    expect((await run({ now: SUNDAY, onlyUserId: ALICE, force: true, dryRun: true }))[0].outcome).toBe('dry_run');
    expect((await run({ now: SUNDAY, onlyUserId: ALICE, force: true }))[0].outcome).toBe('sent');
    expect(provider.sent).toHaveLength(1);
    expect(fs.collection(DELIVERIES_COLLECTION).docs.size).toBe(0);
  });

  test('não envia resumo vazio', async () => {
    fs.collection('users').doc('carol').set({ uid: 'carol', email: 'carol@example.com' });
    const results = await run({ onlyUserId: 'carol' });
    expect(results[0].outcome).toBe('empty');
    expect(provider.sent).toHaveLength(0);
  });
});

describe('utilitários', () => {
  test('resolveDigestSettings aplica padrões e valida hora', () => {
    expect(resolveDigestSettings(undefined)).toEqual({ enabled: true, hour: 8 });
    expect(resolveDigestSettings({ enabled: false, hour: 18 })).toEqual({ enabled: false, hour: 18 });
    expect(resolveDigestSettings({ hour: 25 })).toEqual({ enabled: true, hour: 8 });
    expect(resolveDigestSettings({ enabled: 'yes', hour: 7.5 })).toEqual({ enabled: true, hour: 8 });
  });

  test('isValidCronSecret', () => {
    expect(isValidCronSecret('abc', 'abc')).toBe(true);
    expect(isValidCronSecret('abd', 'abc')).toBe(false);
    expect(isValidCronSecret(undefined, 'abc')).toBe(false);
    expect(isValidCronSecret('abc', undefined)).toBe(false);
  });

  test('parseSender', () => {
    expect(parseSender('Prisma <a@b.com>')).toEqual({ name: 'Prisma', email: 'a@b.com' });
    expect(parseSender('"Prisma IA" <a@b.com>')).toEqual({ name: 'Prisma IA', email: 'a@b.com' });
    expect(parseSender('a@b.com')).toEqual({ email: 'a@b.com' });
  });
});
