/**
 * Datas de calendário (prazos). `bun test src/utils/dateUtils.test.ts`
 */
import { describe, test, expect } from 'bun:test';
import {
  ALL_MONTHS,
  NO_DUE_DATE,
  formatCalendarDate,
  formatMonth,
  isCalendarDateBefore,
  listDueMonths,
  matchesMonthFilter,
  parseCalendarDate,
} from './dateUtils.ts';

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

describe('filtro por mês do Kanban', () => {
  test('primeiro e último dia ficam no próprio mês; o mesmo mês de outro ano, não', () => {
    expect(matchesMonthFilter('2026-12-01', '2026-12')).toBe(true);
    expect(matchesMonthFilter('2026-12-31', '2026-12')).toBe(true);
    expect(matchesMonthFilter('2027-01-01', '2026-12')).toBe(false);
    expect(matchesMonthFilter('2025-12-10', '2026-12')).toBe(false);
  });

  test('tarefa sem prazo só aparece em "todos" e em "sem prazo"', () => {
    expect(matchesMonthFilter(undefined, ALL_MONTHS)).toBe(true);
    expect(matchesMonthFilter(undefined, NO_DUE_DATE)).toBe(true);
    expect(matchesMonthFilter('', NO_DUE_DATE)).toBe(true);
    expect(matchesMonthFilter(undefined, '2026-12')).toBe(false);
    expect(matchesMonthFilter('2026-12-10', NO_DUE_DATE)).toBe(false);
  });

  test('lista os meses sem repetir, em ordem, sempre com o mês atual', () => {
    const today = new Date(2026, 11, 30);
    expect(listDueMonths(['2027-01-05', '2026-11-20', undefined, '2026-11-02'], today)).toEqual([
      '2026-11',
      '2026-12',
      '2027-01',
    ]);
    expect(listDueMonths([], today)).toEqual(['2026-12']);
  });

  test('nome do mês em português', () => {
    expect(formatMonth('2026-12')).toBe('Dezembro de 2026');
  });
});
