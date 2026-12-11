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
