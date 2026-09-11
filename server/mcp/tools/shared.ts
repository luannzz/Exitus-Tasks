import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';

export function accessDeniedResult(workspaceId: string): CallToolResult {
  return {
    isError: true,
    content: [
      {
        type: 'text',
        text: `Acesso negado: o usuário não pertence ao workspace "${workspaceId}".`,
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

export function jsonResult(data: unknown): CallToolResult {
  return {
    content: [{ type: 'text', text: JSON.stringify(data) }],
  };
}

export const DATABASE_UNAVAILABLE_MESSAGE = 'Banco de dados indisponível no momento.';
