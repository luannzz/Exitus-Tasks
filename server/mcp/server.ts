import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { McpToolContext, McpAuthenticatedUser } from './context';
import { registerGetWorkspaceInfoTool } from './tools/getWorkspaceInfo';
import { registerListProjectsTool } from './tools/listProjects';
import { registerListTasksTool } from './tools/listTasks';
import { registerGetTaskTool } from './tools/getTask';
import { registerListSubtasksTool } from './tools/listSubtasks';
import { registerSearchTool } from './tools/search';
import { registerCreateProjectTool } from './tools/createProject';
import { registerCreateTaskTool } from './tools/createTask';
import { registerCreateSubtaskTool } from './tools/createSubtask';
import { registerUpdateTaskTool } from './tools/updateTask';
import { registerUpdateSubtaskTool } from './tools/updateSubtask';
import { registerTaskWorkflowActionTool } from './tools/taskWorkflowAction';
import { registerSprintTools } from './tools/sprints';

/**
 * Builds a fresh, per-request MCP server bound to the already-authenticated
 * user. Used with a stateless StreamableHTTPServerTransport, so a new
 * instance is created for every /mcp request (see server.ts).
 */
export function createMcpServer(
  authUser: McpAuthenticatedUser,
  firestore: FirebaseFirestore.Firestore | null
): McpServer {
  const server = new McpServer({
    name: 'taskflow-mcp-server',
    version: '1.0.0',
  });

  const ctx: McpToolContext = { authUser, firestore };

  registerGetWorkspaceInfoTool(server, ctx);
  registerListProjectsTool(server, ctx);
  registerListTasksTool(server, ctx);
  registerGetTaskTool(server, ctx);
  registerListSubtasksTool(server, ctx);
  registerSearchTool(server, ctx);
  registerCreateProjectTool(server, ctx);
  registerCreateTaskTool(server, ctx);
  registerCreateSubtaskTool(server, ctx);
  registerUpdateTaskTool(server, ctx);
  registerUpdateSubtaskTool(server, ctx);
  registerTaskWorkflowActionTool(server, ctx);
  registerSprintTools(server, ctx);

  return server;
}
