/**
 * Testes unitários do helper stripUndefined(), usado como correção central
 * para o erro de produção `FirebaseError: ... Unsupported field value:
 * undefined`. `bun test src/firebase/dbService.test.ts`
 */
import { describe, test, expect } from 'bun:test';
import { stripUndefined } from './dbService.ts';

describe('stripUndefined', () => {
  test('remove propriedades com valor undefined no nível superior', () => {
    const input = { a: 1, b: undefined, c: 'x' };
    expect(stripUndefined(input) as any).toEqual({ a: 1, c: 'x' });
  });

  test('remove propriedades undefined recursivamente em objetos aninhados', () => {
    const input = { a: { b: undefined, c: 2 }, d: undefined };
    expect(stripUndefined(input) as any).toEqual({ a: { c: 2 } });
  });

  test('preserva valores null (não trata null como undefined)', () => {
    const input = { a: null, b: undefined };
    expect(stripUndefined(input) as any).toEqual({ a: null });
  });

  test('preserva arrays e recursa em objetos internos, removendo apenas elementos undefined', () => {
    const input = {
      tags: ['a', undefined, 'b'],
      items: [{ x: 1, y: undefined }],
    };
    expect(stripUndefined(input) as any).toEqual({
      tags: ['a', 'b'],
      items: [{ x: 1 }],
    });
  });

  test('não remove valores "falsy" válidos como string vazia, zero ou false', () => {
    const input = { a: '', b: 0, c: false };
    expect(stripUndefined(input)).toEqual({ a: '', b: 0, c: false });
  });

  test('preserva instâncias de classe (ex.: Date) sem recursar nelas', () => {
    const date = new Date('2024-01-01T00:00:00.000Z');
    const input = { createdAt: date, note: undefined };
    const result = stripUndefined(input);
    expect(result.createdAt).toBe(date);
    expect(result as any).toEqual({ createdAt: date });
  });

  test('não modifica o objeto original (imutabilidade)', () => {
    const input: { a: number; b?: number } = { a: 1, b: undefined };
    const result = stripUndefined(input);
    expect(input).toEqual({ a: 1, b: undefined });
    expect(result).toEqual({ a: 1 });
  });

  test('retorna valores que não são objetos simples inalterados', () => {
    expect(stripUndefined('x')).toBe('x');
    expect(stripUndefined(5)).toBe(5);
    expect(stripUndefined(null)).toBe(null);
    expect(stripUndefined(undefined)).toBe(undefined);
    expect(stripUndefined(true)).toBe(true);
  });

  test('reproduz o caso real de produção: startDate/dueDate ausentes na criação de projeto', () => {
    const projectPayload = {
      workspaceId: 'ws_1',
      name: 'Projeto X',
      description: '',
      color: '#3B82F6',
      status: 'Planejamento',
      priority: 'Média',
      leadId: 'user_1',
      leadName: undefined,
      startDate: undefined,
      dueDate: undefined,
      memberIds: ['user_1'],
    };
    const sanitized = stripUndefined(projectPayload);
    expect('startDate' in sanitized).toBe(false);
    expect('dueDate' in sanitized).toBe(false);
    expect('leadName' in sanitized).toBe(false);
    expect(sanitized as any).toEqual({
      workspaceId: 'ws_1',
      name: 'Projeto X',
      description: '',
      color: '#3B82F6',
      status: 'Planejamento',
      priority: 'Média',
      leadId: 'user_1',
      memberIds: ['user_1'],
    });
  });

  test('reproduz o caso real de produção: photoURL ausente ao criar membership do workspace', () => {
    const memberPayload = {
      id: 'ws_1_uid1',
      workspaceId: 'ws_1',
      userId: 'uid1',
      email: 'user@example.com',
      displayName: 'Usuário',
      role: 'Owner',
      photoURL: undefined,
      joinedAt: '2024-01-01T00:00:00.000Z',
    };
    const sanitized = stripUndefined(memberPayload);
    expect('photoURL' in sanitized).toBe(false);
  });
});
