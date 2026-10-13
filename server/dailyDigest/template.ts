import { escapeHtml } from '../emailService';
import type { DailyDigest, DigestItem } from './generator';

/**
 * Template do e-mail de resumo diário (HTML + texto). Recebe apenas a estrutura
 * já calculada por generator.ts — não acessa Firestore nem provedor de e-mail.
 * Visual alinhado ao e-mail de convite (server/emailService.ts): tabelas e
 * estilos inline, que é o que os clientes de e-mail suportam.
 */

export interface DigestEmailOptions {
  userName?: string;
  appUrl?: string;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

const MAX_ITEMS_PER_SECTION = 15;
// "Em andamento" lista todos os demais itens em aberto; o teto só protege o
// tamanho do e-mail (o Gmail corta mensagens acima de ~100 KB).
const MAX_OPEN_ITEMS = 50;

function formatDate(dateKey: string, withYear = false): string {
  const [y, m, d] = dateKey.split('-');
  return withYear ? `${d}/${m}/${y}` : `${d}/${m}`;
}

function formatLongDate(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  // Meio-dia UTC: evita que o fuso desloque o dia ao formatar.
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('pt-BR', {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function plural(n: number, singular: string, pluralForm: string): string {
  return `${n} ${n === 1 ? singular : pluralForm}`;
}

/** Linha de destaque do título: "2 atrasados · 1 vence hoje". */
export function buildHeadline(digest: DailyDigest): string {
  const parts: string[] = [];
  if (digest.overdue.length) parts.push(plural(digest.overdue.length, 'atrasado', 'atrasados'));
  if (digest.dueToday.length) parts.push(`${digest.dueToday.length} ${digest.dueToday.length === 1 ? 'vence' : 'vencem'} hoje`);
  return parts.length ? parts.join(' · ') : 'nada atrasado ou vencendo hoje';
}

export function buildSubject(digest: DailyDigest): string {
  return `Seu Resumo de Tarefas — ${formatDate(digest.date)} | Prisma`;
}

function buildOverview(digest: DailyDigest): string {
  const t = digest.totals;
  const open = plural(t.openTasks, 'tarefa em aberto', 'tarefas em aberto');
  const subs = t.openSubtasks ? ` e ${plural(t.openSubtasks, 'subtarefa pendente', 'subtarefas pendentes')}` : '';
  const upcoming = digest.upcoming.length
    ? ` Nos próximos dias, ${plural(digest.upcoming.length, 'item vence', 'itens vencem')}.`
    : '';
  const noDue = t.openWithoutDueDate
    ? ` ${plural(t.openWithoutDueDate, 'item está', 'itens estão')} sem prazo definido.`
    : '';
  return `Você tem ${open}${subs} sob sua responsabilidade.${upcoming}${noDue}`;
}

function itemLabel(item: DigestItem): string {
  return item.kind === 'subtask' && item.parentTaskTitle ? `${item.title} (subtarefa de ${item.parentTaskTitle})` : item.title;
}

function dueLabel(item: DigestItem, today: string): string {
  if (!item.dueDate) return 'Sem prazo';
  if (item.daysOverdue > 0) {
    return `Venceu em ${formatDate(item.dueDate)} · ${plural(item.daysOverdue, 'dia', 'dias')} de atraso`;
  }
  if (item.dueDate === today) return 'Vence hoje';
  // Prazos de outro ano levam o ano para não serem confundidos.
  return `Vence em ${formatDate(item.dueDate, item.dueDate.slice(0, 4) !== today.slice(0, 4))}`;
}

/**
 * Link para abrir o item no Prisma: ?task=&workspace= é tratado em src/App.tsx,
 * que só troca para workspaces dos quais o usuário é membro e só abre tarefas
 * já visíveis para ele — o link não concede acesso a nada. Subtarefas abrem a
 * tarefa-pai. Sem appUrl configurado, não há link.
 */
export function buildItemUrl(appUrl: string | undefined, item: DigestItem): string | undefined {
  if (!appUrl || !item.taskId || !item.workspaceId) return undefined;
  const params = new URLSearchParams({ task: item.taskId, workspace: item.workspaceId });
  return `${appUrl}/?${params.toString()}`;
}

function taskMeta(item: DigestItem): string {
  if (item.kind !== 'task' || !item.subtasksCount) return '';
  return `${item.completedSubtasksCount ?? 0}/${item.subtasksCount} subtarefas (${item.progress ?? 0}%)`;
}

function renderItemHtml(item: DigestItem, today: string, accent: string, appUrl?: string): string {
  const color = /^#[0-9a-fA-F]{3,8}$/.test(item.projectColor ?? '') ? item.projectColor! : '#94a3b8';
  const meta = [item.priority ? `Prioridade ${escapeHtml(item.priority)}` : '', taskMeta(item)]
    .filter(Boolean)
    .join(' · ');
  const url = buildItemUrl(appUrl, item);
  const label = escapeHtml(itemLabel(item));
  const title = url
    ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" style="color: #0f172a; text-decoration: none;">${label}</a>`
    : label;
  return `
              <tr>
                <td style="padding: 10px 0; border-bottom: 1px solid #f1f5f9;">
                  <div style="font-size: 12px; color: #64748b; margin-bottom: 2px;">
                    <span style="display: inline-block; width: 8px; height: 8px; border-radius: 2px; background-color: ${color}; margin-right: 6px;"></span>${escapeHtml(item.projectName)}
                  </div>
                  <div style="font-size: 14px; font-weight: 600; color: #0f172a; line-height: 1.4;">${title}</div>
                  <div style="font-size: 12px; margin-top: 2px;">
                    <span style="color: ${accent}; font-weight: 600;">${escapeHtml(dueLabel(item, today))}</span>${meta ? `<span style="color: #94a3b8;"> · ${meta}</span>` : ''}
                  </div>
                </td>
              </tr>`;
}

interface SectionOptions {
  appUrl?: string;
  limit?: number;
  // Parágrafo exibido entre o título e a lista (ex.: totais do andamento).
  intro?: string;
}

function renderSectionHtml(
  title: string,
  items: DigestItem[],
  today: string,
  accent: string,
  emptyText: string,
  { appUrl, limit = MAX_ITEMS_PER_SECTION, intro }: SectionOptions = {}
): string {
  const shown = items.slice(0, limit);
  const extra = items.length - shown.length;
  const rows = shown.length
    ? shown.map((i) => renderItemHtml(i, today, accent, appUrl)).join('')
    : `<tr><td style="padding: 8px 0; font-size: 13px; color: #94a3b8;">${emptyText}</td></tr>`;
  return `
          <tr>
            <td style="padding: 8px 32px 16px 32px;">
              <h2 style="margin: 0 0 4px 0; font-size: 15px; font-weight: 700; color: ${accent};">${title} (${items.length})</h2>${intro ? `
              <p style="margin: 0 0 4px 0; font-size: 13px; color: #475569; line-height: 1.5;">${intro}</p>` : ''}
              <table width="100%" border="0" cellspacing="0" cellpadding="0">${rows}
              </table>
              ${extra > 0 ? `<p style="margin: 8px 0 0 0; font-size: 12px; color: #64748b;">+ ${plural(extra, 'outro item', 'outros itens')} no Prisma.</p>` : ''}
            </td>
          </tr>`;
}

function buildProgressSummary(digest: DailyDigest): string {
  const t = digest.totals;
  const subs = t.completedSubtasks || t.openSubtasks
    ? ` Subtarefas: ${t.completedSubtasks} concluídas, ${t.openSubtasks} pendentes.`
    : '';
  return `${t.completedTasks} de ${t.assignedTasks} tarefas atribuídas a você concluídas (${t.completionRate}%).${subs}`;
}

function renderSectionText(
  title: string,
  items: DigestItem[],
  today: string,
  { appUrl, limit = MAX_ITEMS_PER_SECTION, intro }: SectionOptions = {}
): string {
  const header = `${title} (${items.length})${intro ? `\n${intro}` : ''}`;
  if (!items.length) return `${header}\n  —`;
  const lines = items.slice(0, limit).flatMap((i) => {
    const meta = taskMeta(i);
    const url = buildItemUrl(appUrl, i);
    return [
      `  • [${i.projectName}] ${itemLabel(i)} — ${dueLabel(i, today)}${meta ? ` · ${meta}` : ''}`,
      ...(url ? [`    ${url}`] : []),
    ];
  });
  const extra = items.length - limit;
  if (extra > 0) lines.push(`  + ${plural(extra, 'outro item', 'outros itens')} no Prisma.`);
  return `${header}\n${lines.join('\n')}`;
}

export function renderDailyDigestEmail(digest: DailyDigest, options: DigestEmailOptions = {}): RenderedEmail {
  const subject = buildSubject(digest);
  const headline = buildHeadline(digest);
  const overview = buildOverview(digest);
  const greeting = options.userName ? `Olá, ${options.userName.split(' ')[0]}!` : 'Olá!';
  const appUrl = options.appUrl?.replace(/\/+$/, '');
  const progressSummary = buildProgressSummary(digest);
  const openOptions: SectionOptions = { appUrl, limit: MAX_OPEN_ITEMS };

  const html = `
<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f8fafc; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1e293b;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f8fafc; padding: 40px 20px;">
    <tr>
      <td align="center">
        <table width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 600px; background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden;">
          <tr>
            <td style="padding: 28px 32px 20px 32px; border-bottom: 1px solid #f1f5f9;">
              <span style="font-size: 20px; font-weight: 700; color: #0f172a; letter-spacing: -0.5px;">Prisma</span>
            </td>
          </tr>
          <tr>
            <td style="padding: 28px 32px 8px 32px;">
              <p style="margin: 0 0 4px 0; font-size: 13px; color: #64748b; text-transform: capitalize;">${escapeHtml(formatLongDate(digest.date))}</p>
              <h1 style="margin: 0 0 16px 0; font-size: 22px; font-weight: 700; color: #0f172a; line-height: 1.3;">
                Resumo diário · ${escapeHtml(headline)}
              </h1>
              <p style="margin: 0 0 4px 0; font-size: 15px; color: #334155;">${escapeHtml(greeting)}</p>
              <p style="margin: 0 0 16px 0; font-size: 14px; line-height: 1.6; color: #475569;">${escapeHtml(overview)}</p>
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin-bottom: 12px;">
                <tr>
                  <td width="33%" style="padding: 12px; background-color: #fef2f2; border-radius: 8px; text-align: center;">
                    <div style="font-size: 22px; font-weight: 700; color: #dc2626;">${digest.overdue.length}</div>
                    <div style="font-size: 12px; color: #991b1b;">Atrasados</div>
                  </td>
                  <td width="8"></td>
                  <td width="33%" style="padding: 12px; background-color: #fffbeb; border-radius: 8px; text-align: center;">
                    <div style="font-size: 22px; font-weight: 700; color: #d97706;">${digest.dueToday.length}</div>
                    <div style="font-size: 12px; color: #92400e;">Vencem hoje</div>
                  </td>
                  <td width="8"></td>
                  <td width="33%" style="padding: 12px; background-color: #eff6ff; border-radius: 8px; text-align: center;">
                    <div style="font-size: 22px; font-weight: 700; color: #2955e8;">${digest.upcoming.length}</div>
                    <div style="font-size: 12px; color: #1e3a8a;">Próximos 7 dias</div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          ${renderSectionHtml('Atrasados', digest.overdue, digest.date, '#dc2626', 'Nenhum item atrasado. 🎉', { appUrl })}
          ${renderSectionHtml('Vencem hoje', digest.dueToday, digest.date, '#d97706', 'Nada vence hoje.', { appUrl })}
          ${renderSectionHtml('Próximos itens', digest.upcoming, digest.date, '#2955e8', 'Nada vence nos próximos 7 dias.', { appUrl })}
          ${renderSectionHtml('Em andamento', digest.openItems, digest.date, '#0f172a', 'Nenhum outro item em aberto.', {
            ...openOptions,
            intro: escapeHtml(progressSummary),
          })}
          ${
            appUrl
              ? `<tr>
            <td align="center" style="padding: 0 32px 28px 32px;">
              <a href="${escapeHtml(appUrl)}" target="_blank" rel="noopener noreferrer" style="display: inline-block; background-color: #2955e8; color: #ffffff; font-size: 14px; font-weight: 600; text-decoration: none; padding: 11px 24px; border-radius: 8px;">Abrir o Prisma</a>
            </td>
          </tr>`
              : ''
          }
          <tr>
            <td style="padding: 18px 32px; background-color: #f8fafc; border-top: 1px solid #f1f5f9; text-align: center;">
              <p style="margin: 0; font-size: 12px; color: #94a3b8;">
                Você recebe este resumo porque há tarefas atribuídas a você no Prisma.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
`;

  const text = [
    `Resumo diário — ${formatDate(digest.date, true)} — ${headline}`,
    '',
    greeting,
    overview,
    '',
    renderSectionText('Atrasados', digest.overdue, digest.date, { appUrl }),
    '',
    renderSectionText('Vencem hoje', digest.dueToday, digest.date, { appUrl }),
    '',
    renderSectionText('Próximos itens', digest.upcoming, digest.date, { appUrl }),
    '',
    renderSectionText('Em andamento', digest.openItems, digest.date, { ...openOptions, intro: progressSummary }),
    ...(appUrl ? ['', `Abrir o Prisma: ${appUrl}`] : []),
    '',
  ].join('\n');

  return { subject, html, text };
}
