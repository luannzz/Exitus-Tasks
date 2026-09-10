import React, { useMemo, useState } from 'react';
import { useWorkspace } from '../../contexts/WorkspaceContext.tsx';
import { useNotifications } from '../../contexts/NotificationContext.tsx';
import { composeTaskStatuses } from '../../utils/statusUtils.ts';
import { Check, X } from 'lucide-react';

const CREATE_NEW_VALUE = '__create_new__';

interface StatusSelectProps {
  value: string;
  onChange: (status: string) => void;
  className?: string;
}

export const StatusSelect: React.FC<StatusSelectProps> = ({ value, onChange, className = '' }) => {
  const { statuses, tasks, createStatus } = useWorkspace();
  const { showToast } = useNotifications();

  const [creating, setCreating] = useState(false);
  const [newStatusName, setNewStatusName] = useState('');
  const [saving, setSaving] = useState(false);

  // Combina status padrão + personalizados do workspace + status em uso nas tarefas (fallback)
  const options = useMemo(() => {
    const combined = composeTaskStatuses(statuses, tasks);
    // Garante que o valor atual sempre apareça (ex.: tarefa ainda não salva no workspace),
    // inserindo antes de "Concluído" para preservá-lo como a última opção.
    if (value && !combined.some((c) => c.toLowerCase() === value.trim().toLowerCase())) {
      combined.splice(combined.length - 1, 0, value);
    }
    return combined;
  }, [statuses, tasks, value]);

  const handleSelectChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    if (e.target.value === CREATE_NEW_VALUE) {
      setCreating(true);
      return;
    }
    onChange(e.target.value);
  };

  const handleCreateStatus = async () => {
    const trimmed = newStatusName.trim();
    if (!trimmed) return;

    setSaving(true);
    try {
      const status = await createStatus(trimmed);
      onChange(status.name);
      setCreating(false);
      setNewStatusName('');
    } catch (err) {
      showToast('Erro ao criar status.', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (creating) {
    return (
      <div className={`flex items-center gap-1.5 ${className}`}>
        <input
          type="text"
          autoFocus
          value={newStatusName}
          onChange={(e) => setNewStatusName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              handleCreateStatus();
            } else if (e.key === 'Escape') {
              setCreating(false);
              setNewStatusName('');
            }
          }}
          placeholder="Nome do novo status..."
          className="flex-1 text-xs border border-indigo-300 rounded-lg p-2.5 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
        />
        <button
          type="button"
          disabled={saving || !newStatusName.trim()}
          onClick={handleCreateStatus}
          title="Salvar novo status"
          className="p-2 text-emerald-600 hover:bg-emerald-50 rounded-lg transition-colors disabled:opacity-50"
        >
          <Check className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => {
            setCreating(false);
            setNewStatusName('');
          }}
          title="Cancelar"
          className="p-2 text-slate-400 hover:bg-slate-100 rounded-lg transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    );
  }

  return (
    <select
      value={value}
      onChange={handleSelectChange}
      className={`w-full text-xs font-medium border border-slate-200 rounded-lg p-2.5 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 ${className}`}
    >
      {options.map((s) => (
        <option key={s} value={s}>
          {s}
        </option>
      ))}
      <option value={CREATE_NEW_VALUE}>+ Criar novo status...</option>
    </select>
  );
};
