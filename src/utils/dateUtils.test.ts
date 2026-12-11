/**
 * Datas de calendário (prazos). `bun test src/utils/dateUtils.test.ts`
 */
import { describe, test, expect } from 'bun:test';
import { formatCalendarDate, isCalendarDateBefore, parseCalendarDate } from './dateUtils.ts';

describe('isCalendarDateBefore (atraso de prazo)', () => {
  const ref = new Date(2026, 11, 11, 15, 30); // 11/12/2026, 15h30 local

  test('prazo para hoje não é atrasado, em qualquer horário do dia', () => {
    expect(isCalendarDateBefore('2026-12-11', ref)).toBe(false);
    expect(isCalendarDateBefore('2026-12-11', new Date(2026, 11, 11, 0, 1))).toBe(false);
    expect(isCalendarDateBefore('2026-12-11', new Date(2026, 11, 11, 23, 59))).toBe(false);
  });

  test('prazo de ontem é atrasado; de amanhã, não', () => {
    expect(isCalendarDateBefore('2026-12-10', ref)).toBe(true);
    expect(isCalendarDateBefore('2026-12-12', ref)).toBe(false);
  });

  test('aceita ISO com horário, usando só a data', () => {
    expect(parseCalendarDate('2026-12-11T00:00:00.000Z').getDate()).toBe(11);
    expect(isCalendarDateBefore('2026-12-11T00:00:00.000Z', ref)).toBe(false);
  });
});

describe('formatCalendarDate (exibição do prazo)', () => {
  test('mostra o mesmo dia salvo, sem voltar um dia por causa do fuso', () => {
    // Antes: new Date('2026-12-11').toLocaleDateString() dava 10/12 no Brasil (UTC-3).
    expect(formatCalendarDate('2026-12-11')).toBe('11/12');
    expect(formatCalendarDate('2026-12-11', { day: '2-digit', month: '2-digit', year: 'numeric' })).toBe('11/12/2026');
    expect(formatCalendarDate('2026-12-11T00:00:00.000Z')).toBe('11/12');
  });
});
