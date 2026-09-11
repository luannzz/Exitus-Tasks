import type { AuthenticatedUser } from '../authContext';

/**
 * Shared context passed to every MCP tool registration function: the
 * already-authenticated caller and the Firestore Admin handle for the
 * current stateless request.
 */
export interface McpToolContext {
  authUser: AuthenticatedUser;
  firestore: FirebaseFirestore.Firestore | null;
}
