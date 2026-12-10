import React, { useMemo, useState } from 'react';
import { useWorkspace } from '../../contexts/WorkspaceContext.tsx';
import { useNotifications } from '../../contexts/NotificationContext.tsx';
import { useProjectStatuses } from '../../hooks/useTaskStatuses.ts';
import { statusKey } from '../../utils/statusUtils.ts';
import { Check, X } from 'lucide-react';

const CREATE_NEW_VALUE = '__create_new__';

interface StatusSelectProps {
  // Projeto da tarefa: as opções (e o status criado aqui) pertencem só a ele.
  projectId: string;
  value: string;
  onChange: (status: string) => void;
  className?: string;
  // 'inline': sem borda/fundo próprios, para uso dentro de um chip de propriedade
  // (ex.: cabeçalho do TaskDetailModal). Comportamento idêntico ao padrão.
  variant?: 'default' | 'inline';
  'aria-label'?: string;
}

export const StatusSelect: React.FC<StatusSelectProps> = ({
  projectId,
  value,
  onChange,
  className = '',
  variant = 'default',
  'aria-label': ariaLabel,
}) => {
  const { createStatus } = useWorkspace();
  const { names } = useProjectStatuses(projectId);
  const { showToast } = useNotifications();

  const [creating, setCreating] = useState(false);
  const [newStatusName, setNewStatusName] = useState('');
  const [saving, setSaving] = useState(false);

  // Status do projeto na ordem das colunas do Kanban
  const options = useMemo(() => {
    const combined = [...names];
    // Garante que o valor atual sempre apareça (ex.: tarefa ainda não salva no projeto)
    if (value && !combined.some((c) => statusKey(c) === statusKey(value))) {
      combined.push(value);
    }
    return combined;
  }, [names, value]);

  const handleSelectChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    if (e.target.value === CREATE_NEW_VALUE) {
      setCreating(true);
      return;
    }
    onChange(e.target.value);
  };

  const handleCreateStatus = async () => {
    const trimmed = newStatusName.trim();
    if (!trimmed || !projectId) return;

    setSaving(true);
    try {
      const status = await createStatus(projectId, trimmed);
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
          className={`flex-1 text-xs border border-brand-300 rounded-lg bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-500/20 ${
            variant === 'inline' ? 'min-w-[150px] px-2 py-1' : 'p-2.5'
          }`}
          aria-label="Nome do novo status"
        />
        <button
          type="button"
          disabled={saving || !newStatusName.trim()}
          onClick={handleCreateStatus}
          title="Salvar novo status"
          className="p-2 text-emerald-600 hover:bg-emerald-50 rounded-full transition-colors disabled:opacity-50"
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
          className="p-2 text-slate-400 hover:bg-slate-100 rounded-full transition-colors"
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
      aria-label={ariaLabel}
      className={
        variant === 'inline'
          ? `text-xs font-medium bg-transparent border-0 p-0 pr-1 text-slate-800 cursor-pointer field-sizing-content focus:outline-none focus:ring-0 ${className}`
          : `w-full text-xs font-medium border border-slate-200 rounded-lg p-2.5 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-500/20 ${className}`
      }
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
