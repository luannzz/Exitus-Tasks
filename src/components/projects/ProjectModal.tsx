import React, { useState, useEffect } from 'react';
import { useWorkspace } from '../../contexts/WorkspaceContext.tsx';
import { useAuth } from '../../contexts/AuthContext.tsx';
import { useNotifications } from '../../contexts/NotificationContext.tsx';
import { Modal } from '../ui/Modal.tsx';
import { Project, ProjectStatus, PriorityLevel } from '../../types/index.ts';

interface ProjectModalProps {
  isOpen: boolean;
  onClose: () => void;
  projectToEdit?: Project | null;
}

const COLOR_PRESETS = [
  '#3B82F6', // Blue
  '#10B981', // Emerald
  '#8B5CF6', // Purple
  '#EC4899', // Pink
  '#F59E0B', // Amber
  '#EF4444', // Red
  '#06B6D4', // Cyan
  '#6366F1', // Indigo
];

export const ProjectModal: React.FC<ProjectModalProps> = ({
  isOpen,
  onClose,
  projectToEdit,
}) => {
  const { activeWorkspace, members, createProject, updateProject } = useWorkspace();
  const { user } = useAuth();
  const { showToast } = useNotifications();

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState(COLOR_PRESETS[0]);
  const [status, setStatus] = useState<ProjectStatus>('Planejamento');
  const [priority, setPriority] = useState<PriorityLevel>('Média');
  const [leadId, setLeadId] = useState('');
  const [startDate, setStartDate] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (projectToEdit) {
      setName(projectToEdit.name);
      setDescription(projectToEdit.description || '');
      setColor(projectToEdit.color || COLOR_PRESETS[0]);
      setStatus(projectToEdit.status);
      setPriority(projectToEdit.priority);
      setLeadId(projectToEdit.leadId || '');
      setStartDate(projectToEdit.startDate || '');
      setDueDate(projectToEdit.dueDate || '');
      setSelectedMemberIds(projectToEdit.memberIds || []);
    } else {
      setName('');
      setDescription('');
      setColor(COLOR_PRESETS[Math.floor(Math.random() * COLOR_PRESETS.length)]);
      setStatus('Planejamento');
      setPriority('Média');
      setLeadId(user?.uid || '');
      setStartDate('');
      setDueDate('');
      setSelectedMemberIds(user?.uid ? [user.uid] : []);
    }
  }, [projectToEdit, user]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspace) return;
    if (!name.trim()) {
      showToast('O nome do projeto é obrigatório.', 'error');
      return;
    }

    setLoading(true);
    try {
      const leadMember = members.find((m) => m.userId === leadId);

      if (projectToEdit) {
        await updateProject(projectToEdit.id, {
          name: name.trim(),
          description: description.trim(),
          color,
          status,
          priority,
          leadId,
          leadName: leadMember?.displayName,
          startDate: startDate || undefined,
          dueDate: dueDate || undefined,
          memberIds: selectedMemberIds,
        });
      } else {
        await createProject({
          workspaceId: activeWorkspace.id,
          name: name.trim(),
          description: description.trim(),
          color,
          status,
          priority,
          leadId: leadId || user?.uid || 'user_1',
          leadName: leadMember?.displayName || user?.displayName,
          startDate: startDate || undefined,
          dueDate: dueDate || undefined,
          memberIds: selectedMemberIds,
        });
      }
      onClose();
    } catch (err) {
      showToast('Erro ao salvar projeto.', 'error');
    } finally {
      setLoading(false);
    }
  };

  const toggleMember = (mId: string) => {
    setSelectedMemberIds((prev) =>
      prev.includes(mId) ? prev.filter((id) => id !== mId) : [...prev, mId]
    );
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={projectToEdit ? 'Editar Projeto' : 'Novo Projeto'}
      maxWidth="lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Project Name */}
        <div>
          <label className="block text-xs font-semibold text-fg-muted mb-1">
            Nome do Projeto <span className="text-danger">*</span>
          </label>
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ex: Refatoração do Aplicativo Móvel"
            className="ds-input font-medium p-2.5"
          />
        </div>

        {/* Description */}
        <div>
          <label className="block text-xs font-semibold text-fg-muted mb-1">Descrição</label>
          <textarea
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Objetivo principal, metas e escopo do projeto..."
            className="ds-input min-h-9 text-xs p-2.5"
          />
        </div>

        {/* Color presets */}
        <div>
          <label className="block text-xs font-semibold text-fg-muted mb-1.5">
            Identidade Visual / Cor
          </label>
          <div className="flex items-center gap-2">
            {COLOR_PRESETS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setColor(c)}
                className={`w-6 h-6 rounded-full transition-transform ${
                  color === c ? 'scale-125 ring-2 ring-offset-2 ring-brand-500' : 'hover:scale-110'
                }`}
                style={{ backgroundColor: c }}
              />
            ))}
          </div>
        </div>

        {/* Status & Priority (somente na edição — a criação usa os valores padrão) */}
        {projectToEdit && (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-fg-muted mb-1">Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as ProjectStatus)}
                className="ds-input min-h-9 text-xs p-2.5"
              >
                <option value="Planejamento">Planejamento</option>
                <option value="Em andamento">Em andamento</option>
                <option value="Em pausa">Em pausa</option>
                <option value="Concluído">Concluído</option>
                <option value="Cancelado">Cancelado</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-fg-muted mb-1">Prioridade</label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as PriorityLevel)}
                className="ds-input min-h-9 text-xs p-2.5"
              >
                <option value="Baixa">Baixa</option>
                <option value="Média">Média</option>
                <option value="Alta">Alta</option>
                <option value="Urgente">Urgente</option>
              </select>
            </div>
          </div>
        )}

        {/* Lead */}
        <div>
          <label className="block text-xs font-semibold text-fg-muted mb-1">Responsável / Lead</label>
          <select
            value={leadId}
            onChange={(e) => setLeadId(e.target.value)}
            className="ds-input min-h-9 text-xs p-2.5"
          >
            <option value="">Selecione o responsável</option>
            {members.map((m) => (
              <option key={m.id} value={m.userId}>
                {m.displayName} ({m.email})
              </option>
            ))}
          </select>
        </div>

        {/* Dates (somente na edição — a criação não coleta datas) */}
        {projectToEdit && (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-fg-muted mb-1">Data de Início</label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="ds-input min-h-9 text-xs p-2"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-fg-muted mb-1">Prazo Final</label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="ds-input min-h-9 text-xs p-2"
              />
            </div>
          </div>
        )}

        {/* Members selection */}
        <div>
          <label className="block text-xs font-semibold text-fg-muted mb-1.5">
            Membros da Equipe no Projeto
          </label>
          <div className="flex flex-wrap gap-2">
            {members.map((m) => {
              const isSelected = selectedMemberIds.includes(m.userId);
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => toggleMember(m.userId)}
                  className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors flex items-center gap-1.5 ${
                    isSelected
                      ? 'bg-brand-50 border-brand-300 text-brand-700'
                      : 'bg-surface border-line text-fg-muted hover:bg-hover'
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full ${
                      isSelected ? 'bg-brand-600' : 'bg-slate-300'
                    }`}
                  />
                  <span>{m.displayName}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Submit */}
        <div className="flex items-center justify-end gap-3 pt-4 border-t border-divider">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-fg-muted hover:bg-hover rounded-lg transition-colors"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={loading}
            className="px-5 py-2 text-xs font-bold text-on-primary bg-primary hover:bg-primary-hover rounded-full transition-colors"
          >
            {loading ? 'Salvando...' : projectToEdit ? 'Salvar Alterações' : 'Criar Projeto'}
          </button>
        </div>
      </form>
    </Modal>
  );
};
