export type WorkspaceRole = 'Owner' | 'Admin' | 'Member' | 'Viewer' | null;

// Canonical Default Workspace & Owner Configuration
// Mirrors the defaults enforced in server.ts (ensureDefaultWorkspaceAndOwner / verifyWorkspaceAdminOrOwner)
const DEFAULT_WORKSPACE_ID = 'ws_default_1';
const DEFAULT_OWNER_UID = 'ThtDGUr3ovXgive7aeY3LeGafYJ2';

/**
 * Resolves a user's role within a workspace, based strictly on the current
 * Firestore data model (workspaces.ownerId + workspaceMembers.role), the
 * same source of truth relied on by firestore.rules.
 */
export async function getWorkspaceRole(
  firestore: FirebaseFirestore.Firestore | null,
  workspaceId: string,
  userId: string
): Promise<WorkspaceRole> {
  // Authoritative shortcut for the default workspace owner, mirroring
  // verifyWorkspaceAdminOrOwner's handling of ws_default_1.
  if (workspaceId === DEFAULT_WORKSPACE_ID && userId === DEFAULT_OWNER_UID) {
    return 'Owner';
  }

  if (!firestore) {
    return null;
  }

  try {
    const memberDoc = await firestore.collection('workspaceMembers').doc(`${workspaceId}_${userId}`).get();
    if (memberDoc.exists) {
      const memData = memberDoc.data() || {};
      if (memData.role === 'Owner' || memData.role === 'Admin' || memData.role === 'Member' || memData.role === 'Viewer') {
        return memData.role;
      }
    }

    // Fallback: workspaces.ownerId identifies the Owner even without a
    // workspaceMembers document (same fallback used by isWorkspaceMember/
    // isWorkspaceOwner in firestore.rules).
    const wsDoc = await firestore.collection('workspaces').doc(workspaceId).get();
    if (wsDoc.exists) {
      const wsData = wsDoc.data() || {};
      if (wsData.ownerId === userId) {
        return 'Owner';
      }
    }
  } catch (err: any) {
    console.warn('[getWorkspaceRole Error]', err?.message || err);
    return null;
  }

  return null;
}

/**
 * Espelha `canWriteInWorkspace()` de firestore.rules: apenas Owner, Admin ou
 * Member podem criar/editar conteúdo — Viewer é somente leitura. Como as
 * tools de escrita do MCP usam Firebase Admin (que ignora as regras de
 * segurança do Firestore), essa checagem precisa ser replicada em código
 * para preservar a mesma política de permissão por papel.
 */
export function canWriteToWorkspace(role: WorkspaceRole): boolean {
  return role === 'Owner' || role === 'Admin' || role === 'Member';
}

export interface ResolvedUserWorkspace {
  workspaceId: string;
  role: 'Owner' | 'Admin' | 'Member' | 'Viewer';
}

/**
 * Resolve o workspace do usuário a partir apenas do firebaseUid — nenhum ID
 * técnico precisa ser informado pelo chamador (usuário/modelo). Usado pelas
 * tools do MCP para eliminar o parâmetro workspaceId por completo.
 *
 * Se o usuário pertencer a mais de um workspace, resolve para um único
 * membership de forma estável (sem exigir desambiguação do usuário). A
 * autorização por papel (role) continua sendo a mesma fonte de verdade de
 * `getWorkspaceRole`: workspaceMembers.role, com fallback para workspaces.ownerId.
 */
export async function resolveUserWorkspace(
  firestore: FirebaseFirestore.Firestore | null,
  userId: string
): Promise<ResolvedUserWorkspace | null> {
  // Mesmo atalho autoritativo usado por getWorkspaceRole para o Owner padrão.
  if (userId === DEFAULT_OWNER_UID) {
    return { workspaceId: DEFAULT_WORKSPACE_ID, role: 'Owner' };
  }

  if (!firestore) {
    return null;
  }

  try {
    const membershipSnap = await firestore
      .collection('workspaceMembers')
      .where('userId', '==', userId)
      .limit(1)
      .get();

    if (!membershipSnap.empty) {
      const memberData = membershipSnap.docs[0].data() || {};
      const { workspaceId, role } = memberData;
      if (
        typeof workspaceId === 'string' &&
        (role === 'Owner' || role === 'Admin' || role === 'Member' || role === 'Viewer')
      ) {
        return { workspaceId, role };
      }
    }

    // Fallback: workspace cujo ownerId é o usuário, mesmo sem doc em
    // workspaceMembers (mesmo fallback usado por getWorkspaceRole).
    const ownedSnap = await firestore.collection('workspaces').where('ownerId', '==', userId).limit(1).get();
    if (!ownedSnap.empty) {
      return { workspaceId: ownedSnap.docs[0].id, role: 'Owner' };
    }
  } catch (err: any) {
    console.warn('[resolveUserWorkspace Error]', err?.message || err);
    return null;
  }

  return null;
}
