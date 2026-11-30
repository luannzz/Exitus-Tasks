// Gera o "banco" local de demonstração do Prisma (modo local / localStorage).
// Todos os nomes e e-mails são fictícios.
import fs from 'fs';

const TODAY = new Date(2026, 10, 30, 10, 0, 0); // 30/11/2026 (segunda)
const d = (n) => {
  const x = new Date(TODAY.getTime() + n * 86400000);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};
const ts = (daysAgo, hoursAgo = 0) => new Date(TODAY.getTime() - daysAgo * 86400000 - hoursAgo * 3600000).toISOString();

const WS = 'ws_geral';
const WS2 = 'ws_dir';

export const USERS = {
  ana: { uid: 'u_ana', name: 'Ana Ribeiro', email: 'ana.ribeiro@px.com.br' },
  bruno: { uid: 'u_bruno', name: 'Bruno Costa', email: 'bruno.costa@px.com.br' },
  carla: { uid: 'u_carla', name: 'Carla Mendes', email: 'carla.mendes@px.com.br' },
  diego: { uid: 'u_diego', name: 'Diego Martins', email: 'diego.martins@px.com.br' },
  elisa: { uid: 'u_elisa', name: 'Elisa Rocha', email: 'elisa.rocha@px.com.br' },
};
const U = USERS;

const workspaces = [
  { id: WS, name: 'Geral', description: 'Espaço de trabalho geral, com todos os setores da empresa.', ownerId: U.ana.uid, createdAt: ts(60) },
  { id: WS2, name: 'Diretoria', description: 'Planejamento estratégico e pautas da diretoria.', ownerId: U.bruno.uid, createdAt: ts(45) },
];

const roles = { ana: 'Owner', bruno: 'Admin', carla: 'Member', diego: 'Member', elisa: 'Viewer' };
const workspaceMembers = Object.entries(roles).map(([k, role], i) => ({
  id: `${WS}_${U[k].uid}`, workspaceId: WS, userId: U[k].uid, email: U[k].email,
  displayName: U[k].name, role, photoURL: '', joinedAt: ts(60 - i * 5),
}));
workspaceMembers.push(
  { id: `${WS2}_${U.bruno.uid}`, workspaceId: WS2, userId: U.bruno.uid, email: U.bruno.email, displayName: U.bruno.name, role: 'Owner', photoURL: '', joinedAt: ts(45) },
  { id: `${WS2}_${U.ana.uid}`, workspaceId: WS2, userId: U.ana.uid, email: U.ana.email, displayName: U.ana.name, role: 'Member', photoURL: '', joinedAt: ts(40) },
);

const P = { mkt: 'proj_mkt', com: 'proj_com', traf: 'proj_traf', des: 'proj_des', endo: 'proj_endo', plan: 'proj_plan' };
const projects = [
  { id: P.mkt, workspaceId: WS, name: 'Marketing', description: 'Tarefas e subtarefas do setor de Marketing: campanhas, design, conteúdo, site e redes sociais.', color: '#A855F7', leadId: U.ana.uid, leadName: U.ana.name, memberIds: [U.ana.uid, U.carla.uid, U.diego.uid], status: 'Em andamento', priority: 'Alta', createdAt: ts(55) },
  { id: P.com, workspaceId: WS, name: 'Comercial', description: 'Tarefas e subtarefas do setor Comercial: propostas, prospecção e relacionamento com clientes.', color: '#EF4444', leadId: U.bruno.uid, leadName: U.bruno.name, memberIds: [U.bruno.uid, U.ana.uid, U.diego.uid], status: 'Em andamento', priority: 'Alta', createdAt: ts(55) },
  { id: P.traf, workspaceId: WS, name: 'Tráfego Pago', description: 'Tarefas e subtarefas do setor de Tráfego: Google Ads, Meta Ads, SEO e relatórios de mídia.', color: '#F59E0B', leadId: U.diego.uid, leadName: U.diego.name, memberIds: [U.diego.uid, U.ana.uid], status: 'Em andamento', priority: 'Urgente', createdAt: ts(50) },
  { id: P.endo, workspaceId: WS, name: 'Endomarketing', description: 'Setor desativado: as ações internas passaram para o Marketing.', color: '#64748B', leadId: U.ana.uid, leadName: U.ana.name, memberIds: [U.ana.uid], status: 'Concluído', priority: 'Baixa', createdAt: ts(95), isArchived: true },
  { id: P.plan, workspaceId: WS2, name: 'Planejamento 2027', description: 'Metas e orçamento do próximo ano.', color: '#10B981', leadId: U.bruno.uid, leadName: U.bruno.name, memberIds: [U.bruno.uid, U.ana.uid], status: 'Em andamento', priority: 'Alta', createdAt: ts(5) },
];

const TEMPLATE = [
  { name: 'Backlog', color: '#94A3B8' },
  { name: 'A fazer', color: '#3B82F6', isDefault: true },
  { name: 'Em andamento', color: '#F59E0B' },
  { name: 'Em revisão', color: '#A855F7' },
  { name: 'Concluído', color: '#10B981', isDone: true },
];
const statuses = [];
for (const p of projects) {
  let list = TEMPLATE.map((s) => ({ ...s }));
  if (p.id === P.mkt) {
    list = [list[0], list[1], list[2], { name: 'Aguardando aprovação', color: '#EC4899' }, list[3], list[4]];
  }
  list.forEach((s, i) => statuses.push({ id: `st_${p.id}_${i}`, workspaceId: p.workspaceId, projectId: p.id, name: s.name, color: s.color, order: i, ...(s.isDone ? { isDone: true } : {}), ...(s.isDefault ? { isDefault: true } : {}) }));
}

const tags = [
  ['Campanha', '#EC4899'], ['Conteúdo', '#8B5CF6'], ['Mídia Paga', '#F59E0B'], ['SEO', '#10B981'], ['Vídeo', '#EF4444'], ['Cliente', '#0EA5E9'],
].map(([name, color], i) => ({ id: `tag_${i}`, workspaceId: WS, name, color }));

let tasks = [];
const T = (id, projectId, title, status, priority, who, opts = {}) => {
  const p = projects.find((x) => x.id === projectId);
  tasks.push({
    id, workspaceId: p.workspaceId, projectId, title, description: opts.desc || '', status, priority,
    assigneeId: who ? U[who].uid : undefined, assigneeName: who ? U[who].name : undefined,
    creatorId: U[opts.by || 'ana'].uid, creatorName: U[opts.by || 'ana'].name, collaboratorIds: [],
    createdAt: ts(opts.created ?? 12), startDate: opts.start, dueDate: opts.due, tags: opts.tags || [],
    subtasksCount: 0, completedSubtasksCount: 0, progress: 0,
  });
};

// Marketing
T('t_kv', P.mkt, 'Criar key visual da campanha', 'Aguardando aprovação', 'Alta', 'carla', { due: d(2), start: d(-8), tags: ['Campanha'], desc: 'Desenvolver o conceito visual principal da campanha de verão.\n\n- Paleta de cores e tipografia\n- 3 opções de layout para aprovação\n- Versões para feed, stories e banner' });
T('t_lp', P.mkt, 'Landing page da campanha', 'Em andamento', 'Urgente', 'ana', { due: d(-2), start: d(-10), tags: ['Campanha', 'SEO'], desc: 'Página de captura de leads com formulário integrado ao CRM.' });
T('t_email', P.mkt, 'Sequência de e-mail marketing', 'A fazer', 'Média', 'ana', { due: d(9), tags: ['Conteúdo'] });
T('t_dez', P.mkt, 'Pauta de posts de dezembro', 'A fazer', 'Alta', 'carla', { due: d(2), tags: ['Conteúdo'] });
T('t_video', P.mkt, 'Roteiro do vídeo institucional', 'Em revisão', 'Média', 'carla', { due: d(1), tags: ['Vídeo', 'Conteúdo'] });
T('t_brief', P.mkt, 'Briefing da campanha aprovado', 'Concluído', 'Alta', 'ana', { due: d(-12), tags: ['Campanha'] });
T('t_reels', P.mkt, 'Gravar reels de bastidores', 'Backlog', 'Baixa', 'diego', { due: d(16), tags: ['Vídeo'] });
T('t_publico', P.mkt, 'Definir público-alvo e personas', 'Concluído', 'Média', 'carla', { due: d(-15) });
// Comercial
T('t_modelo', P.com, 'Atualizar modelo de proposta', 'Em andamento', 'Alta', 'ana', { due: d(6), by: 'bruno', tags: ['Cliente'] });
T('t_follow', P.com, 'Follow-up com leads da feira', 'A fazer', 'Urgente', 'bruno', { due: d(-1), by: 'bruno', tags: ['Cliente'] });
T('t_precos', P.com, 'Revisar tabela de preços 2027', 'Em revisão', 'Alta', 'bruno', { due: d(5), by: 'bruno' });
T('t_prosp', P.com, 'Lista de prospecção do 1º trimestre', 'Backlog', 'Média', 'diego', { due: d(20), by: 'bruno' });
// Tráfego Pago
T('t_midia', P.traf, 'Planejar verba de mídia paga', 'A fazer', 'Alta', 'diego', { due: d(4), tags: ['Mídia Paga'], by: 'diego' });
T('t_gads', P.traf, 'Configurar campanhas no Google Ads', 'Em andamento', 'Urgente', 'diego', { due: d(3), tags: ['Mídia Paga'], by: 'diego' });
T('t_seo', P.traf, 'Auditoria de SEO técnico', 'A fazer', 'Média', 'ana', { due: d(11), tags: ['SEO'], by: 'diego' });
T('t_rel', P.traf, 'Relatório mensal de resultados', 'Concluído', 'Média', 'diego', { due: d(-6), tags: ['Mídia Paga'], by: 'diego' });
// Marketing (design)
T('t_homolog', P.mkt, 'Homologar versão mobile do site', 'Backlog', 'Urgente', 'ana', { due: d(8), by: 'bruno' });
T('t_textos', P.mkt, 'Revisar textos da página Sobre', 'Em andamento', 'Média', 'ana', { due: d(3), tags: ['Conteúdo'], by: 'carla' });
// Endomarketing (arquivado)
T('t_nps', P.endo, 'Relatório da pesquisa de clima', 'Concluído', 'Média', 'ana', { due: d(-32) });
// Diretoria
T('t_plan', P.plan, 'Consolidar metas de 2027', 'Em andamento', 'Alta', 'ana', { due: d(6), by: 'bruno' });

const subtasks = [];
const S = (taskId, title, done, who, prio = 'Média', due) => {
  const t = tasks.find((x) => x.id === taskId);
  subtasks.push({ id: `sub_${subtasks.length + 1}`, taskId, workspaceId: t.workspaceId, projectId: t.projectId, title, status: done ? 'Concluído' : 'Pendente', assigneeId: who ? U[who].uid : undefined, assigneeName: who ? U[who].name : undefined, priority: prio, dueDate: due, createdAt: ts(8) });
};
S('t_kv', 'Pesquisa de referências visuais', true, 'carla', 'Média', d(-5));
S('t_kv', 'Definir paleta e tipografia', true, 'carla', 'Alta', d(-3));
S('t_kv', 'Montar 3 propostas de layout', true, 'carla', 'Alta', d(0));
S('t_kv', 'Adaptar para stories e banners', false, 'diego', 'Média', d(3));
S('t_lp', 'Estrutura e copy da página', true, 'ana', 'Alta', d(-6));
S('t_lp', 'Layout desktop e mobile', true, 'carla', 'Alta', d(-4));
S('t_lp', 'Integrar formulário ao CRM', false, 'diego', 'Urgente', d(-2));
S('t_lp', 'Testes de conversão', false, 'ana', 'Média', d(2));
S('t_textos', 'Coletar histórico da empresa', true, 'ana');
S('t_textos', 'Escrever primeira versão', false, 'ana', 'Alta', d(2));
S('t_dez', 'Datas comemorativas de dezembro', true, 'carla');
S('t_dez', 'Rascunho dos 12 posts', false, 'carla', 'Alta', d(1));
S('t_dez', 'Aprovação com a liderança', false, 'ana', 'Média', d(2));
S('t_modelo', 'Incluir novos cases de clientes', false, 'ana', 'Alta', d(3));
S('t_gads', 'Criar públicos de remarketing', true, 'diego', 'Alta');
S('t_gads', 'Subir anúncios da campanha', false, 'diego', 'Urgente', d(2));
for (const t of tasks) {
  const subs = subtasks.filter((s) => s.taskId === t.id);
  const done = subs.filter((s) => s.status === 'Concluído').length;
  t.subtasksCount = subs.length; t.completedSubtasksCount = done;
  const isDone = statuses.find((s) => s.projectId === t.projectId && s.name === t.status)?.isDone;
  t.progress = subs.length ? Math.round((done / subs.length) * 100) : isDone ? 100 : 0;
}

const comments = [
  { id: 'c1', taskId: 't_kv', workspaceId: WS, userId: U.carla.uid, userName: U.carla.name, text: 'Subi as **3 opções de layout** nos anexos. Gosto mais da opção 2 pela leitura no mobile.', createdAt: ts(1, 5) },
  { id: 'c2', taskId: 't_kv', workspaceId: WS, userId: U.ana.uid, userName: U.ana.name, text: 'Ficou ótimo! @Diego Martins, consegue adaptar a opção 2 para stories até quinta?', createdAt: ts(1, 2) },
  { id: 'c3', taskId: 't_kv', workspaceId: WS, userId: U.diego.uid, userName: U.diego.name, text: 'Consigo sim. Vou precisar de:\n- logo em alta\n- fotos da sessão de verão', createdAt: ts(0, 20) },
  { id: 'c4', taskId: 't_lp', workspaceId: WS, userId: U.diego.uid, userName: U.diego.name, text: '@Ana Ribeiro a integração com o CRM está travada esperando o token de API. Pode me ajudar?', createdAt: ts(0, 3) },
];

const notifications = [
  { id: 'n1', userId: U.ana.uid, workspaceId: WS, title: 'Você foi mencionado em um comentário', message: 'Diego Martins mencionou você em "Landing page da campanha".', type: 'mention', taskId: 't_lp', projectId: P.mkt, read: false, createdAt: ts(0, 3), createdBy: U.diego.uid },
  { id: 'n2', userId: U.ana.uid, workspaceId: WS, title: 'Tarefa atrasada', message: 'A tarefa "Landing page da campanha" passou do prazo.', type: 'overdue', taskId: 't_lp', projectId: P.mkt, read: false, createdAt: ts(0, 6) },
  { id: 'n3', userId: U.ana.uid, workspaceId: WS, title: 'Nova tarefa atribuída', message: 'Bruno Costa atribuiu "Homologar versão mobile do site" a você.', type: 'assignment', taskId: 't_homolog', projectId: P.mkt, read: false, createdAt: ts(0, 9) },
  { id: 'n4', userId: U.ana.uid, workspaceId: WS, title: 'Prazo próximo', message: '"Revisar textos da página Sobre" vence em 3 dias.', type: 'deadline_near', taskId: 't_textos', projectId: P.mkt, read: true, createdAt: ts(1, 1) },
  { id: 'n5', userId: U.ana.uid, workspaceId: WS, title: 'Novo comentário', message: 'Carla Mendes comentou em "Criar key visual da campanha".', type: 'comment', taskId: 't_kv', projectId: P.mkt, read: true, createdAt: ts(1, 5) },
  { id: 'n6', userId: U.ana.uid, workspaceId: WS, title: 'Tarefa concluída', message: 'Diego Martins concluiu "Relatório mensal de resultados".', type: 'task_completed', taskId: 't_rel', projectId: P.traf, read: true, createdAt: ts(2) },
];

const activityLogs = [
  ['t_lp', 'diego', 'Comentou', 'Pediu ajuda com o token do CRM', 0, 3],
  ['t_kv', 'carla', 'Concluiu subtarefa', 'Montar 3 propostas de layout', 0, 5],
  ['t_dez', 'carla', 'Adicionou subtarefa', 'Rascunho dos 12 posts', 0, 8],
  ['t_textos', 'ana', 'Concluiu subtarefa', 'Coletar histórico da empresa', 1, 2],
  ['t_kv', 'ana', 'Comentou', 'Mencionou Diego Martins', 1, 2],
  ['t_lp', 'carla', 'Concluiu subtarefa', 'Layout desktop e mobile', 2, 0],
].map(([taskId, who, action, details, da, ha], i) => ({ id: `log_${i}`, taskId, workspaceId: WS, userId: U[who].uid, userName: U[who].name, action, details, createdAt: ts(da, ha) }));

const invitations = [
  { id: 'inv_1', workspaceId: WS, workspaceName: 'Geral', inviterId: U.ana.uid, inviterName: U.ana.name, inviterEmail: U.ana.email, email: 'fernanda.lima@px.com.br', role: 'Member', status: 'pending', tokenHash: 'x', createdAt: ts(1), expiresAt: new Date(TODAY.getTime() + 6 * 86400000).toISOString() },
  { id: 'inv_2', workspaceId: WS, workspaceName: 'Geral', inviterId: U.ana.uid, inviterName: U.ana.name, inviterEmail: U.ana.email, email: 'elisa.rocha@px.com.br', role: 'Viewer', status: 'accepted', tokenHash: 'y', createdAt: ts(20), expiresAt: ts(13), acceptedAt: ts(19) },
];

const store = { workspaces, workspaceMembers, workspaceInvitations: invitations, projects, tasks: JSON.parse(JSON.stringify(tasks)), subtasks, comments, tags, statuses, notifications, activityLogs };

const registered = {};
for (const u of Object.values(U)) registered[u.email] = { profile: { uid: u.uid, email: u.email, displayName: u.name, createdAt: ts(60) }, passwordHash: 'prisma123' };

fs.writeFileSync(new URL('./seed.json', import.meta.url), JSON.stringify({ store, registered, users: U }, null, 1));
console.log('tasks', tasks.length, 'subtasks', subtasks.length, 'statuses', statuses.length);
