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
