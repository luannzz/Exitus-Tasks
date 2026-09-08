import React, { useState } from 'react';
import { useWorkspace } from '../../contexts/WorkspaceContext.tsx';
import { useAuth } from '../../contexts/AuthContext.tsx';
import { useNotifications } from '../../contexts/NotificationContext.tsx';
import { aiService } from '../../services/aiService.ts';
import { Modal } from '../ui/Modal.tsx';
import { TaskStatus, PriorityLevel } from '../../types/index.ts';
import { Sparkles, Calendar, User, Tag as TagIcon } from 'lucide-react';

interface TaskModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultProjectId?: string;
  defaultStatus?: TaskStatus;
}

export const TaskModal: React.FC<TaskModalProps> = ({
  isOpen,
  onClose,
  defaultProjectId,
  defaultStatus = 'A fazer',
}) => {
  const { activeWorkspace, projects, members, tags, createTask } = useWorkspace();
  const { user } = useAuth();
  const { showToast } = useNotifications();

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [projectId, setProjectId] = useState(defaultProjectId || (projects[0]?.id || ''));
  const [status, setStatus] = useState<TaskStatus>(defaultStatus);
  const [priority, setPriority] = useState<PriorityLevel>('Média');
  const [assigneeId, setAssigneeId] = useState('');
  const [startDate, setStartDate] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [aiSuggestingPriority, setAiSuggestingPriority] = useState(false);

  // Sync project when opens or projects load
  React.useEffect(() => {
    if (defaultProjectId) {
      setProjectId(defaultProjectId);
    } else if (projects.length > 0 && !projectId) {
      setProjectId(projects[0].id);
    }
  }, [defaultProjectId, projects]);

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
        status,
        priority,
        startDate: startDate || undefined,
        dueDate: dueDate || undefined,
        tags: selectedTags,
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
    <Modal isOpen={isOpen} onClose={onClose} title="Nova Tarefa" maxWidth="lg">
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Project Selector */}
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            Projeto <span className="text-rose-500">*</span>
          </label>
          <select
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            required
            className="w-full text-xs border border-slate-200 rounded-lg p-2.5 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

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
            className="w-full text-sm font-medium border border-slate-200 rounded-lg p-2.5 text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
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
            className="w-full text-xs border border-slate-200 rounded-lg p-2.5 text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />
        </div>

        {/* Status and Priority with AI helper */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Status</label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as TaskStatus)}
              className="w-full text-xs border border-slate-200 rounded-lg p-2.5 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            >
              <option value="Backlog">Backlog</option>
              <option value="A fazer">A fazer</option>
              <option value="Em andamento">Em andamento</option>
              <option value="Em revisão">Em revisão</option>
              <option value="Concluído">Concluído</option>
            </select>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-semibold text-slate-700">Prioridade</label>
              <button
                type="button"
                onClick={handleSuggestPriority}
                disabled={aiSuggestingPriority}
                className="text-[10px] text-indigo-600 font-bold hover:underline flex items-center gap-0.5"
              >
                <Sparkles className="w-2.5 h-2.5" />
                <span>{aiSuggestingPriority ? 'Analisando...' : 'IA Sugerir'}</span>
              </button>
            </div>
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value as PriorityLevel)}
              className="w-full text-xs border border-slate-200 rounded-lg p-2.5 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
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
          <select
            value={assigneeId}
            onChange={(e) => setAssigneeId(e.target.value)}
            className="w-full text-xs border border-slate-200 rounded-lg p-2.5 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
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
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1.5 flex items-center gap-1">
            <TagIcon className="w-3 h-3 text-slate-400" />
            <span>Tags</span>
          </label>
          <div className="flex flex-wrap gap-1.5">
            {tags.map((tg) => {
              const isSelected = selectedTags.includes(tg.name);
              return (
                <button
                  key={tg.id}
                  type="button"
                  onClick={() => {
                    setSelectedTags(
                      isSelected
                        ? selectedTags.filter((t) => t !== tg.name)
                        : [...selectedTags, tg.name]
                    );
                  }}
                  className={`px-2 py-0.5 rounded-full text-xs font-medium transition-all ${
                    isSelected
                      ? 'text-white shadow-2xs'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                  style={{ backgroundColor: isSelected ? tg.color : undefined }}
                >
                  {tg.name}
                </button>
              );
            })}
          </div>
        </div>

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
            className="px-5 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-sm transition-colors"
          >
            {loading ? 'Criando...' : 'Criar Tarefa'}
          </button>
        </div>
      </form>
    </Modal>
  );
};
