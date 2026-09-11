/**
 * Testes unitários de resolveUserWorkspace (resolução automática do
 * workspace do usuário a partir do firebaseUid, sem exigir workspaceId).
 * `bun test server/workspaceAuthz.test.ts`
 */
import { describe, test, expect } from 'bun:test';
import type { Firestore } from 'firebase-admin/firestore';
import { getWorkspaceRole, resolveUserWorkspace } from './workspaceAuthz';

// ---------------------------------------------------------------------------
// Firestore fake (doc/get + where/limit) — mesmo padrão usado nos testes de OAuth
// ---------------------------------------------------------------------------

class FakeDocRef {
  constructor(
    private readonly docs: Map<string, any>,
    private readonly id: string
  ) {}
  async get() {
    const data = this.docs.get(this.id);
    return { id: this.id, exists: data !== undefined, data: () => data };
  }
  async set(data: any) {
    this.docs.set(this.id, data);
  }
}

class FakeQuery {
  constructor(
    private readonly docs: Map<string, any>,
    private readonly filters: Array<{ field: string; value: any }> = [],
    private readonly limitCount?: number
  ) {}
  where(field: string, _op: string, value: any) {
    return new FakeQuery(this.docs, [...this.filters, { field, value }], this.limitCount);
  }
  limit(n: number) {
    return new FakeQuery(this.docs, this.filters, n);
  }
  async get() {
    let matches = [...this.docs.entries()].filter(([, data]) =>
      this.filters.every(f => data?.[f.field] === f.value)
    );
    if (this.limitCount !== undefined) matches = matches.slice(0, this.limitCount);
    return { empty: matches.length === 0, docs: matches.map(([id, data]) => ({ id, data: () => data })) };
  }
}

class FakeCollectionRef {
  private readonly docs = new Map<string, any>();
  doc(id: string) {
    return new FakeDocRef(this.docs, id);
  }
  where(field: string, op: string, value: any) {
    return new FakeQuery(this.docs).where(field, op, value);
  }
}

class FakeFirestore {
  private readonly collections = new Map<string, FakeCollectionRef>();
  collection(name: string) {
    if (!this.collections.has(name)) this.collections.set(name, new FakeCollectionRef());
    return this.collections.get(name)!;
  }
}

function createFakeFirestore(): Firestore {
  return new FakeFirestore() as unknown as Firestore;
}

describe('resolveUserWorkspace', () => {
  test('resolve o workspace a partir de um doc em workspaceMembers, sem precisar de workspaceId informado', async () => {
    const firestore = createFakeFirestore();
    await firestore.collection('workspaceMembers').doc('ws_a_user_1').set({
      workspaceId: 'ws_a',
      userId: 'user_1',
      role: 'Member',
    });

    const resolved = await resolveUserWorkspace(firestore, 'user_1');
    expect(resolved).toEqual({ workspaceId: 'ws_a', role: 'Member' });
  });

  test('fallback: usuário dono de um workspace sem doc em workspaceMembers', async () => {
    const firestore = createFakeFirestore();
    await firestore.collection('workspaces').doc('ws_owned').set({ name: 'X', ownerId: 'user_owner' });

    const resolved = await resolveUserWorkspace(firestore, 'user_owner');
    expect(resolved).toEqual({ workspaceId: 'ws_owned', role: 'Owner' });
  });

  test('retorna null quando o usuário não pertence a nenhum workspace', async () => {
    const firestore = createFakeFirestore();
    const resolved = await resolveUserWorkspace(firestore, 'user_sem_workspace');
    expect(resolved).toBeNull();
  });

  test('retorna null quando o Firestore Admin está indisponível', async () => {
    const resolved = await resolveUserWorkspace(null, 'qualquer_uid');
    expect(resolved).toBeNull();
  });

  test('atalho autoritativo do Owner padrão continua funcionando sem Firestore', async () => {
    const resolved = await resolveUserWorkspace(null, 'ThtDGUr3ovXgive7aeY3LeGafYJ2');
    expect(resolved).toEqual({ workspaceId: 'ws_default_1', role: 'Owner' });
  });

  test('mantém consistência com getWorkspaceRole para o mesmo workspace/usuário resolvido', async () => {
    const firestore = createFakeFirestore();
    await firestore.collection('workspaceMembers').doc('ws_b_user_2').set({
      workspaceId: 'ws_b',
      userId: 'user_2',
      role: 'Admin',
    });

    const resolved = await resolveUserWorkspace(firestore, 'user_2');
    expect(resolved).not.toBeNull();
    const role = await getWorkspaceRole(firestore, resolved!.workspaceId, 'user_2');
    expect(role).toBe(resolved!.role);
  });
});
