import React, { useState } from 'react';
import { useProjectStatuses } from '../../hooks/useTaskStatuses.ts';
import { statusKey } from '../../utils/statusUtils.ts';
import { useWorkspace } from '../../contexts/WorkspaceContext.tsx';
import { isWorkflowActive, stageHolder } from '../../utils/workflow.ts';
import { useAuth } from '../../contexts/AuthContext.tsx';
import { useNotifications } from '../../contexts/NotificationContext.tsx';
import { aiService } from '../../services/aiService.ts';
import { Modal } from '../ui/Modal.tsx';
import { StatusSelect } from './StatusSelect.tsx';
import { TagPicker } from './TagPicker.tsx';
import { TaskStatus, PriorityLevel } from '../../types/index.ts';
import { Sparkles, Calendar, User } from 'lucide-react';

interface TaskModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultProjectId?: string;
  defaultStatus?: TaskStatus;
  // Sprint (P-006): a tarefa criada é vinculada a ela ("Nova demanda").
  sprintId?: string;
}

export const TaskModal: React.FC<TaskModalProps> = ({
  isOpen,
  onClose,
  defaultProjectId,
  defaultStatus,
  sprintId,
}) => {
  const { activeWorkspace, projects, members, createTask, getProjectWorkflows, sprints } = useWorkspace();
  const sprint = sprintId ? sprints.find((sp) => sp.id === sprintId) ?? null : null;
  // Na sprint, os projetos envolvidos vêm primeiro.
  const sprintProjects = sprint ? projects.filter((p) => sprint.projectIds.includes(p.id)) : [];
  const otherProjects = sprint ? projects.filter((p) => !sprint.projectIds.includes(p.id)) : projects;
  const { user } = useAuth();
  const { showToast } = useNotifications();

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [projectId, setProjectId] = useState(defaultProjectId || (projects[0]?.id || ''));
  // Status do projeto selecionado. Sem status explícito (ex.: "+" de uma
  // coluna), usa o status inicial (isDefault) desse projeto.
  const { initialStatus, names: projectStatusNames } = useProjectStatuses(projectId);
  const [status, setStatus] = useState<TaskStatus>(defaultStatus || initialStatus || '');
  const [priority, setPriority] = useState<PriorityLevel>('Média');
  const [assigneeId, setAssigneeId] = useState('');
  const [startDate, setStartDate] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [aiSuggestingPriority, setAiSuggestingPriority] = useState(false);
  // Fluxo de etapas (P-002): fluxos ativos do projeto; '' = "Sem fluxo".
  const activeFlows = getProjectWorkflows(projectId).filter(isWorkflowActive);
  const [workflowChoice, setWorkflowChoice] = useState<string>(activeFlows[0]?.id ?? '');
  const chosenFlow = activeFlows.find((f) => f.id === workflowChoice) ?? null;
  const firstHolderId = chosenFlow ? stageHolder(chosenFlow, chosenFlow.stages[0]?.id) : null;

  // Sync project when opens or projects load
  React.useEffect(() => {
    if (defaultProjectId) {
      setProjectId(defaultProjectId);
    } else if (sprint && sprintProjects.length > 0 && isOpen) {
      setProjectId(sprintProjects[0].id);
    } else if (projects.length > 0 && !projectId) {
      setProjectId(projects[0].id);
    }
  }, [defaultProjectId, projects, isOpen, sprintId]);

  // A cada abertura, aplica o status recebido ou o status inicial atual do projeto
  React.useEffect(() => {
    if (isOpen) setStatus(defaultStatus || initialStatus || '');
  }, [isOpen, defaultStatus]);

  // Ao abrir ou trocar de projeto, o fluxo sugerido é o primeiro fluxo ativo.
  React.useEffect(() => {
    if (isOpen) setWorkflowChoice(activeFlows[0]?.id ?? '');
  }, [isOpen, projectId, activeFlows.length]);

  // Ao trocar de projeto, um status que não existe no novo projeto volta para o
  // status inicial dele (status não são compartilhados entre projetos).
  React.useEffect(() => {
    if (!isOpen) return;
    setStatus((current) =>
      current && projectStatusNames.some((n) => statusKey(n) === statusKey(current))
        ? current
        : initialStatus || ''
    );
  }, [projectId]);

  if (!isOpen) return null;

  const handleSuggestPriority = async () => {
    if (!title.trim()) {
      showToast('Digite o título da tarefa primeiro.', 'info');
      return;
    }
    setAiSuggestingPriority(true);
    try {
      const proj = projects.find((p) => p.id === projectId);
      const res = await aiService.suggestPriority(title, description, dueDate, proj?.name);
      setPriority(res.suggestedPriority);
      showToast(`Prioridade sugerida pela IA: ${res.suggestedPriority}`, 'success');
    } catch (err) {
      showToast('Não foi possível sugerir prioridade agora.', 'error');
    } finally {
      setAiSuggestingPriority(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspace) return;
    if (!title.trim()) {
      showToast('O título da tarefa é obrigatório.', 'error');
      return;
    }
    if (!projectId) {
      showToast('Selecione um projeto para a tarefa.', 'error');
      return;
    }

    setLoading(true);
    try {
      const assignee = members.find((m) => m.userId === assigneeId);
      await createTask({
        workspaceId: activeWorkspace.id,
        projectId,
        title: title.trim(),
        description: description.trim(),
        assigneeId: assigneeId || undefined,
        assigneeName: assignee?.displayName,
        assigneePhoto: assignee?.photoURL,
        creatorId: user?.uid || 'user_1',
        creatorName: user?.displayName || 'Usuário',
        collaboratorIds: [],
        status: status || initialStatus || '',
        priority,
        startDate: startDate || undefined,
        dueDate: dueDate || undefined,
        tags: selectedTags,
      }, {
        workflowId: activeFlows.length > 0 ? workflowChoice || null : undefined,
        sprintId: sprint?.id,
      });

      onClose();
      // Reset form
      setTitle('');
      setDescription('');
      setSelectedTags([]);
    } catch (err: any) {
      showToast('Erro ao criar tarefa.', 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={sprint ? 'Nova demanda' : 'Nova Tarefa'} maxWidth="lg">
      <form onSubmit={handleSubmit} className="space-y-4">
        {sprint && (
          <p className="rounded-lg bg-brand-50 border border-brand-100 px-3 py-2 text-xs text-brand-800">
            A tarefa é criada no projeto escolhido e entra na sprint <strong>{sprint.name}</strong>.
          </p>
        )}
        {/* Project Selector */}
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            Projeto <span className="text-rose-500">*</span>
          </label>
          <select
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            required
            className="w-full text-xs border border-slate-200 rounded-lg p-2.5 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
          >
            {sprint && sprintProjects.length > 0 ? (
              <>
                <optgroup label="Projetos da sprint">
                  {sprintProjects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </optgroup>
                {otherProjects.length > 0 && (
                  <optgroup label="Outros projetos">
                    {otherProjects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </optgroup>
                )}
              </>
            ) : (
              projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))
            )}
          </select>
        </div>

        {/* Fluxo de etapas */}
        {activeFlows.length > 0 && (
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1" htmlFor="task-workflow">
              Fluxo de etapas
            </label>
            <select
              id="task-workflow"
              value={workflowChoice}
              onChange={(e) => setWorkflowChoice(e.target.value)}
              className="w-full text-xs border border-slate-200 rounded-lg p-2.5 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
            >
              {activeFlows.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name} ({f.stages.length} etapas)
                </option>
              ))}
              <option value="">Sem fluxo (tarefa simples)</option>
            </select>
            {chosenFlow && (
              <p className="mt-1 text-[11px] text-slate-500">
                {chosenFlow.stages.map((st) => st.name).join(' › ')}
              </p>
            )}
          </div>
        )}

        {/* Title */}
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            Título da Tarefa <span className="text-rose-500">*</span>
          </label>
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Ex: Desenvolver fluxo de checkout"
            className="w-full text-sm font-medium border border-slate-200 rounded-lg p-2.5 text-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-600"
          />
        </div>

        {/* Description */}
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">Descrição</label>
          <textarea
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Detalhes adicionais, critérios de aceitação..."
            className="w-full text-xs border border-slate-200 rounded-lg p-2.5 text-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
          />
        </div>

        {/* Status and Priority with AI helper */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Status</label>
            <StatusSelect projectId={projectId} value={status} onChange={(s) => setStatus(s)} />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-semibold text-slate-700">Prioridade</label>
              <button
                type="button"
                onClick={handleSuggestPriority}
                disabled={aiSuggestingPriority}
                className="text-[10px] text-brand-600 font-bold hover:underline flex items-center gap-0.5"
              >
                <Sparkles className="w-2.5 h-2.5" />
                <span>{aiSuggestingPriority ? 'Analisando...' : 'IA Sugerir'}</span>
              </button>
            </div>
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value as PriorityLevel)}
              className="w-full text-xs border border-slate-200 rounded-lg p-2.5 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
            >
              <option value="Baixa">Baixa</option>
              <option value="Média">Média</option>
              <option value="Alta">Alta</option>
              <option value="Urgente">Urgente</option>
            </select>
          </div>
        </div>

        {/* Assignee */}
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">Responsável</label>
          {chosenFlow && (
            <p className="mb-1 text-[11px] text-slate-500">
              Definido pelo fluxo: começa com{' '}
              <strong>{members.find((m) => m.userId === firstHolderId)?.displayName || 'o titular da etapa 1'}</strong>.
            </p>
          )}
          <select
            value={chosenFlow ? firstHolderId || '' : assigneeId}
            disabled={!!chosenFlow}
            onChange={(e) => setAssigneeId(e.target.value)}
            className="w-full text-xs border border-slate-200 rounded-lg p-2.5 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
          >
            <option value="">Não atribuído</option>
            {members.map((m) => (
              <option key={m.id} value={m.userId}>
                {m.displayName} ({m.email})
              </option>
            ))}
          </select>
        </div>

        {/* Dates */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Data de Início</label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full text-xs border border-slate-200 rounded-lg p-2 bg-white text-slate-800"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Prazo Final</label>
            <input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="w-full text-xs border border-slate-200 rounded-lg p-2 bg-white text-slate-800"
            />
          </div>
        </div>

        {/* Tags */}
        <TagPicker selectedTags={selectedTags} onChange={setSelectedTags} />

        {/* Action Buttons */}
        <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={loading}
            className="px-5 py-2 text-xs font-bold text-white bg-brand-600 hover:bg-brand-700 rounded-full shadow-sm transition-colors"
          >
            {loading ? 'Criando...' : sprint ? 'Criar demanda' : 'Criar Tarefa'}
          </button>
        </div>
      </form>
    </Modal>
  );
};
