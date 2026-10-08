import { escapeHtml } from '../emailService';
import type { DailyDigest, DigestItem, DigestProgressItem } from './generator';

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
  return `Resumo diário ${formatDate(digest.date)} — ${buildHeadline(digest)} | Prisma`;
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
  if (item.daysOverdue > 0) {
    return `Venceu em ${formatDate(item.dueDate)} · ${plural(item.daysOverdue, 'dia', 'dias')} de atraso`;
  }
  if (item.dueDate === today) return 'Vence hoje';
  return `Vence em ${formatDate(item.dueDate)}`;
}

function renderItemHtml(item: DigestItem, today: string, accent: string): string {
  const color = /^#[0-9a-fA-F]{3,8}$/.test(item.projectColor ?? '') ? item.projectColor! : '#94a3b8';
  const meta = [item.priority ? `Prioridade ${escapeHtml(item.priority)}` : '', item.kind === 'task' && item.subtasksCount
    ? `${item.completedSubtasksCount ?? 0}/${item.subtasksCount} subtarefas`
    : '']
    .filter(Boolean)
    .join(' · ');
  return `
              <tr>
                <td style="padding: 10px 0; border-bottom: 1px solid #f1f5f9;">
                  <div style="font-size: 12px; color: #64748b; margin-bottom: 2px;">
                    <span style="display: inline-block; width: 8px; height: 8px; border-radius: 2px; background-color: ${color}; margin-right: 6px;"></span>${escapeHtml(item.projectName)}
                  </div>
                  <div style="font-size: 14px; font-weight: 600; color: #0f172a; line-height: 1.4;">${escapeHtml(itemLabel(item))}</div>
                  <div style="font-size: 12px; margin-top: 2px;">
                    <span style="color: ${accent}; font-weight: 600;">${escapeHtml(dueLabel(item, today))}</span>${meta ? `<span style="color: #94a3b8;"> · ${meta}</span>` : ''}
                  </div>
                </td>
              </tr>`;
}

function renderSectionHtml(title: string, items: DigestItem[], today: string, accent: string, emptyText: string): string {
  const shown = items.slice(0, MAX_ITEMS_PER_SECTION);
  const extra = items.length - shown.length;
  const rows = shown.length
    ? shown.map((i) => renderItemHtml(i, today, accent)).join('')
    : `<tr><td style="padding: 8px 0; font-size: 13px; color: #94a3b8;">${emptyText}</td></tr>`;
  return `
          <tr>
            <td style="padding: 8px 32px 16px 32px;">
              <h2 style="margin: 0 0 4px 0; font-size: 15px; font-weight: 700; color: ${accent};">${title} (${items.length})</h2>
              <table width="100%" border="0" cellspacing="0" cellpadding="0">${rows}
              </table>
              ${extra > 0 ? `<p style="margin: 8px 0 0 0; font-size: 12px; color: #64748b;">+ ${plural(extra, 'outro item', 'outros itens')} no Prisma.</p>` : ''}
            </td>
          </tr>`;
}

function renderProgressHtml(digest: DailyDigest): string {
  const t = digest.totals;
  const rows = digest.inProgress
    .slice(0, MAX_ITEMS_PER_SECTION)
    .map(
      (p: DigestProgressItem) => `
              <tr>
                <td style="padding: 8px 0; border-bottom: 1px solid #f1f5f9;">
                  <div style="font-size: 12px; color: #64748b;">${escapeHtml(p.projectName)}</div>
                  <div style="font-size: 14px; font-weight: 600; color: #0f172a;">${escapeHtml(p.title)}</div>
                  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin-top: 6px;"><tr>
                    <td style="background-color: #e2e8f0; border-radius: 4px; height: 6px;">
                      <div style="width: ${Math.max(0, Math.min(100, p.progress))}%; background-color: #2955e8; height: 6px; border-radius: 4px;"></div>
                    </td>
                    <td width="110" style="font-size: 12px; color: #475569; text-align: right; white-space: nowrap;">${p.progress}% · ${p.completedSubtasksCount}/${p.subtasksCount}</td>
                  </tr></table>
                </td>
              </tr>`
    )
    .join('');
  return `
          <tr>
            <td style="padding: 8px 32px 24px 32px;">
              <h2 style="margin: 0 0 8px 0; font-size: 15px; font-weight: 700; color: #0f172a;">Andamento</h2>
              <p style="margin: 0 0 8px 0; font-size: 13px; color: #475569; line-height: 1.5;">
                ${t.completedTasks} de ${t.assignedTasks} tarefas atribuídas a você concluídas (<strong>${t.completionRate}%</strong>).
                ${t.completedSubtasks || t.openSubtasks ? `Subtarefas: ${t.completedSubtasks} concluídas, ${t.openSubtasks} pendentes.` : ''}
              </p>
              ${rows ? `<table width="100%" border="0" cellspacing="0" cellpadding="0">${rows}</table>` : ''}
            </td>
          </tr>`;
}

function renderSectionText(title: string, items: DigestItem[], today: string): string {
  if (!items.length) return `${title} (0)\n  —`;
  const lines = items
    .slice(0, MAX_ITEMS_PER_SECTION)
    .map((i) => `  • [${i.projectName}] ${itemLabel(i)} — ${dueLabel(i, today)}`);
  const extra = items.length - MAX_ITEMS_PER_SECTION;
  if (extra > 0) lines.push(`  + ${plural(extra, 'outro item', 'outros itens')} no Prisma.`);
  return `${title} (${items.length})\n${lines.join('\n')}`;
}

export function renderDailyDigestEmail(digest: DailyDigest, options: DigestEmailOptions = {}): RenderedEmail {
  const subject = buildSubject(digest);
  const headline = buildHeadline(digest);
  const overview = buildOverview(digest);
  const greeting = options.userName ? `Olá, ${options.userName.split(' ')[0]}!` : 'Olá!';
  const appUrl = options.appUrl?.replace(/\/+$/, '');
  const t = digest.totals;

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
          ${renderSectionHtml('Atrasados', digest.overdue, digest.date, '#dc2626', 'Nenhum item atrasado. 🎉')}
          ${renderSectionHtml('Vencem hoje', digest.dueToday, digest.date, '#d97706', 'Nada vence hoje.')}
          ${renderSectionHtml('Próximos itens', digest.upcoming, digest.date, '#2955e8', 'Nada vence nos próximos 7 dias.')}
          ${renderProgressHtml(digest)}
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
    renderSectionText('Atrasados', digest.overdue, digest.date),
    '',
    renderSectionText('Vencem hoje', digest.dueToday, digest.date),
    '',
    renderSectionText('Próximos itens', digest.upcoming, digest.date),
    '',
    `Andamento: ${t.completedTasks} de ${t.assignedTasks} tarefas concluídas (${t.completionRate}%).`,
    ...digest.inProgress.slice(0, MAX_ITEMS_PER_SECTION).map(
      (p) => `  • [${p.projectName}] ${p.title} — ${p.progress}% (${p.completedSubtasksCount}/${p.subtasksCount} subtarefas)`
    ),
    ...(appUrl ? ['', `Abrir o Prisma: ${appUrl}`] : []),
    '',
  ].join('\n');

  return { subject, html, text };
}
