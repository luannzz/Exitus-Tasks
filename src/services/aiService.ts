import { getCurrentAuthToken } from './invitationApiService';

async function buildAuthHeaders(): Promise<Record<string, string>> {
  const token = await getCurrentAuthToken();
  return token ? { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` } : { 'Content-Type': 'application/json' };
}

export interface AISubtaskSuggestion {
  title: string;
  priority: 'Alta' | 'Média' | 'Baixa';
}

export interface AIProjectSummary {
  summary: string;
  currentSituation: string;
  keyPriorities: string[];
  recommendations: string[];
  source?: string;
}

export interface AIPrioritySuggestion {
  suggestedPriority: 'Urgente' | 'Alta' | 'Média' | 'Baixa';
  explanation: string;
  source?: string;
}

export const aiService = {
  async generateSubtasks(title: string, description?: string, projectName?: string): Promise<AISubtaskSuggestion[]> {
    try {
      const res = await fetch('/api/ai/subtasks', {
        method: 'POST',
        headers: await buildAuthHeaders(),
        body: JSON.stringify({ title, description, projectName }),
      });
      if (!res.ok) {
        throw new Error(`Servidor respondeu com status ${res.status}`);
      }
      const data = await res.json();
      return data.subtasks || [];
    } catch (err) {
      console.warn('AI subtasks request fallback:', err);
      return [
        { title: `Levantar requisitos e escopo de "${title}"`, priority: 'Alta' },
        { title: 'Desenvolver a estrutura e lógica principal', priority: 'Alta' },
        { title: 'Realizar testes e validação com o time', priority: 'Média' },
        { title: 'Concluir documentação e homologação', priority: 'Baixa' },
      ];
    }
  },

  // `isDone` identifica o status de conclusão do workspace (marcador isDone), usado no resumo local de fallback.
  async summarizeProject(
    projectName: string,
    description: string,
    tasks: any[],
    isDone: (status: string) => boolean = () => false
  ): Promise<AIProjectSummary> {
    try {
      const res = await fetch('/api/ai/summarize-project', {
        method: 'POST',
        headers: await buildAuthHeaders(),
        body: JSON.stringify({ projectName, description, tasks }),
      });
      if (!res.ok) {
        throw new Error(`Erro ao gerar resumo: ${res.status}`);
      }
      return await res.json();
    } catch (err) {
      console.warn('AI summarize fallback:', err);
      const total = tasks.length;
      const completed = tasks.filter((t) => isDone(t.status)).length;
      const pct = total > 0 ? Math.round((completed / total) * 100) : 0;
      return {
        summary: `Projeto "${projectName}" com ${total} tarefas no total, sendo ${completed} já entregues (${pct}% concluído).`,
        currentSituation: 'Em andamento ativo pela equipe com entregas contínuas.',
        keyPriorities: tasks.filter((t) => t.priority === 'Alta' || t.priority === 'Urgente').slice(0, 3).map((t) => t.title),
        recommendations: [
          'Focar no fechamento das tarefas prioritárias antes de iniciar novos blocos.',
          'Acompanhar os prazos estipulados com os colaboradores designados.',
        ],
      };
    }
  },

  async generateProjectSummary(
    project: { name: string; description?: string },
    tasks: any[],
    isDone?: (status: string) => boolean
  ): Promise<AIProjectSummary> {
    return this.summarizeProject(project.name, project.description || '', tasks, isDone);
  },

  async suggestPriority(taskTitle: string, description?: string, dueDate?: string, projectContext?: string): Promise<AIPrioritySuggestion> {
    try {
      const res = await fetch('/api/ai/suggest-priority', {
        method: 'POST',
        headers: await buildAuthHeaders(),
        body: JSON.stringify({ taskTitle, description, dueDate, projectContext }),
      });
      if (!res.ok) throw new Error('Falha ao sugerir prioridade');
      return await res.json();
    } catch (err) {
      return {
        suggestedPriority: dueDate ? 'Alta' : 'Média',
        explanation: 'Estimativa baseada nos parâmetros da tarefa.',
      };
    }
  },

  async enhanceTaskDescription(title: string, roughNotes?: string, projectName?: string): Promise<string> {
    try {
      const res = await fetch('/api/ai/task-description', {
        method: 'POST',
        headers: await buildAuthHeaders(),
        body: JSON.stringify({ title, roughNotes, projectName }),
      });
      if (!res.ok) throw new Error('Falha ao estruturar descrição');
      const data = await res.json();
      return data.enhancedDescription;
    } catch (err) {
      return `Objetivo:\nExecutar a atividade "${title}".\n\nEntregáveis:\n- Definição do escopo\n- Execução técnica\n- Homologação final`;
    }
  },
};
