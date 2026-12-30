// Datas de vencimento (dueDate) são datas de calendário no formato "YYYY-MM-DD"
// (o valor bruto de <input type="date">), não instantes no tempo. `new Date("2026-09-19")`
// é interpretado pelo motor JS como meia-noite UTC; ao formatar esse valor com
// toLocaleDateString() em um fuso horário atrás de UTC (ex.: Brasil, UTC-3), o
// resultado exibido "volta" um dia (18/09 em vez de 19/09). Estas funções tratam a
// string sempre como componentes de data local, nunca como um instante UTC.

export function parseCalendarDate(dateString: string): Date {
  // Aceita também um ISO com horário ("2026-12-11T00:00:00Z"): usa só a data.
  const [year, month, day] = dateString.slice(0, 10).split('-').map(Number);
  return new Date(year, (month || 1) - 1, day || 1);
}

export function formatCalendarDate(
  dateString: string,
  options: Intl.DateTimeFormatOptions = { day: '2-digit', month: '2-digit' }
): string {
  return parseCalendarDate(dateString).toLocaleDateString('pt-BR', options);
}

// Compara uma data de calendário com "hoje" (ou outra data de referência),
// ignorando o horário, para checagens de atraso (overdue).
export function isCalendarDateBefore(dateString: string, reference: Date = new Date()): boolean {
  const ref = new Date(reference.getFullYear(), reference.getMonth(), reference.getDate());
  return parseCalendarDate(dateString) < ref;
}

// ---- Filtro por mês (Kanban) ----
// Valores do filtro: um mês "YYYY-MM", todos os meses ou tarefas sem prazo.
export const ALL_MONTHS = 'all';
export const NO_DUE_DATE = 'none';

export function matchesMonthFilter(dueDate: string | undefined, filter: string): boolean {
  if (filter === ALL_MONTHS) return true;
  if (filter === NO_DUE_DATE) return !dueDate;
  return !!dueDate && dueDate.slice(0, 7) === filter;
}

// Meses com algum prazo, mais o mês atual, em ordem cronológica.
export function listDueMonths(dueDates: (string | undefined)[], today: Date = new Date()): string[] {
  const current = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
  const months = dueDates.filter((d): d is string => !!d).map((d) => d.slice(0, 7));
  return [...new Set([current, ...months])].sort();
}

// "2026-12" → "Dezembro de 2026"
export function formatMonth(month: string): string {
  const label = formatCalendarDate(`${month}-01`, { month: 'long', year: 'numeric' });
  return label.charAt(0).toUpperCase() + label.slice(1);
}
