import type { Project, Task, Subtask } from '../src/types';

/**
 * Read-only Firestore Admin data access for the MCP read-only tools.
 * Deliberately independent from src/firebase/dbService.ts (client SDK,
 * used by the frontend) — this module only ever reads via firebase-admin
 * and never writes.
 */

export async function getProjectsByWorkspace(
  firestore: FirebaseFirestore.Firestore,
  workspaceId: string
): Promise<Project[]> {
  const snap = await firestore.collection('projects').where('workspaceId', '==', workspaceId).get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Project);
}

export async function getTasksByWorkspace(
  firestore: FirebaseFirestore.Firestore,
  workspaceId: string,
  projectId?: string
): Promise<Task[]> {
  let q: FirebaseFirestore.Query = firestore.collection('tasks').where('workspaceId', '==', workspaceId);
  if (projectId) {
    q = q.where('projectId', '==', projectId);
  }
  const snap = await q.get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Task);
}

export async function getTaskById(
  firestore: FirebaseFirestore.Firestore,
  taskId: string
): Promise<Task | null> {
  const docSnap = await firestore.collection('tasks').doc(taskId).get();
  if (!docSnap.exists) return null;
  return { id: docSnap.id, ...docSnap.data() } as Task;
}

export async function getSubtasksByTask(
  firestore: FirebaseFirestore.Firestore,
  taskId: string
): Promise<Subtask[]> {
  const snap = await firestore.collection('subtasks').where('taskId', '==', taskId).get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Subtask);
}

export async function searchWorkspaceContent(
  firestore: FirebaseFirestore.Firestore,
  workspaceId: string,
  searchQuery: string
): Promise<{ projects: Project[]; tasks: Task[] }> {
  const normalized = searchQuery.trim().toLowerCase();
  if (!normalized) {
    return { projects: [], tasks: [] };
  }

  const [projects, tasks] = await Promise.all([
    getProjectsByWorkspace(firestore, workspaceId),
    getTasksByWorkspace(firestore, workspaceId),
  ]);

  const matchedProjects = projects.filter(
    (p) => p.name?.toLowerCase().includes(normalized) || p.description?.toLowerCase().includes(normalized)
  );
  const matchedTasks = tasks.filter(
    (t) => t.title?.toLowerCase().includes(normalized) || t.description?.toLowerCase().includes(normalized)
  );

  return { projects: matchedProjects, tasks: matchedTasks };
}
