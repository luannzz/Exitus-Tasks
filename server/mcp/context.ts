/**
 * Identidade mínima repassada às tools do MCP a partir do access token OAuth
 * verificado (Etapa 5): apenas o firebaseUid (AuthInfo.extra.firebaseUid),
 * que é tudo que o token carrega e tudo que as tools efetivamente usam para
 * checar a role do usuário no workspace (getWorkspaceRole). Diferente de
 * `AuthenticatedUser` (server/authContext.ts, usado pelas rotas /api/* com
 * Firebase ID Token), que também expõe email/displayName/photoURL.
 */
export interface McpAuthenticatedUser {
  uid: string;
}

/**
 * Shared context passed to every MCP tool registration function: the
 * already-authenticated caller and the Firestore Admin handle for the
 * current stateless request.
 */
export interface McpToolContext {
  authUser: McpAuthenticatedUser;
  firestore: FirebaseFirestore.Firestore | null;
}
