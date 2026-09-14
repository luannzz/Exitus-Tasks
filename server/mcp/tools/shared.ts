import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';

/**
 * Nunca inclui o workspaceId (ou qualquer outro ID técnico) na mensagem —
 * apenas o fato de negócio: o usuário não tem acesso a este recurso.
 */
export function accessDeniedResult(): CallToolResult {
  return {
    isError: true,
    content: [
      {
        type: 'text',
        text: 'Acesso negado: o usuário autenticado não pertence ao workspace deste recurso.',
      },
    ],
  };
}

/**
 * Usado quando o usuário autenticado pertence ao workspace do recurso, mas
 * seu papel (Viewer) não permite criar ou editar conteúdo — apenas leitura.
 * Nunca inclui o workspaceId ou o papel técnico na mensagem.
 */
export function insufficientPermissionResult(): CallToolResult {
  return {
    isError: true,
    content: [
      {
        type: 'text',
        text: 'Ação não permitida: o papel do usuário autenticado neste workspace é somente leitura.',
      },
    ],
  };
}

export function errorResult(message: string): CallToolResult {
  return {
    isError: true,
    content: [{ type: 'text', text: message }],
  };
}

/**
 * Usado quando o workspace do usuário autenticado não pôde ser resolvido
 * automaticamente (ver resolveUserWorkspace em ../../workspaceAuthz). Nunca
 * menciona IDs técnicos — apenas orienta a próxima ação em termos de negócio.
 */
export function noWorkspaceResult(): CallToolResult {
  return {
    isError: true,
    content: [
      {
        type: 'text',
        text: 'Este usuário ainda não pertence a nenhum workspace do TaskFlow. Peça para ser convidado a um workspace existente ou crie um novo pelo aplicativo.',
      },
    ],
  };
}

export function jsonResult(data: unknown): CallToolResult {
  return {
    content: [{ type: 'text', text: JSON.stringify(data) }],
  };
}

export const DATABASE_UNAVAILABLE_MESSAGE = 'Banco de dados indisponível no momento.';
