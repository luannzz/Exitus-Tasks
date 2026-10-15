import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { useWorkspace } from '../../contexts/WorkspaceContext.tsx';
import { useNotifications } from '../../contexts/NotificationContext.tsx';
import { Tag as TagIcon, Plus, Check, X, Settings2 } from 'lucide-react';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';
import { TagItem } from '../../types/index.ts';

interface TagPickerProps {
  selectedTags: string[];
  onChange: (tags: string[]) => void;
  className?: string;
}

// Paleta simples para novas tags criadas pelo usuário
const NEW_TAG_COLORS = ['#2563EB', '#EC4899', '#EF4444', '#8B5CF6', '#10B981', '#F59E0B', '#0EA5E9', '#64748B'];

export const TagPicker: React.FC<TagPickerProps> = ({ selectedTags, onChange, className = '' }) => {
  const { tags, tasks, createTag, deleteTag, userRole } = useWorkspace();
  const { showToast } = useNotifications();
  const canManage = userRole !== 'Viewer';

  const [creating, setCreating] = useState(false);
  const [newTagName, setNewTagName] = useState('');
  const [saving, setSaving] = useState(false);
  const [managing, setManaging] = useState(false);
  const [tagToDelete, setTagToDelete] = useState<TagItem | null>(null);

  const tagUsage = (name: string) => {
    const key = name.trim().toLowerCase();
    return tasks.filter((t) => t.tags?.some((n) => n?.trim().toLowerCase() === key)).length;
  };

  const handleDeleteTag = async (tag: TagItem) => {
    try {
      await deleteTag(tag.id);
      if (selectedTags.includes(tag.name)) {
        onChange(selectedTags.filter((t) => t !== tag.name));
      }
    } catch (err) {
      showToast('Erro ao excluir tag.', 'error');
    }
  };

  const toggleTag = (name: string) => {
    const isSelected = selectedTags.includes(name);
    onChange(isSelected ? selectedTags.filter((t) => t !== name) : [...selectedTags, name]);
  };

  const handleCreateTag = async () => {
    const trimmed = newTagName.trim();
    if (!trimmed) return;

    // Se já existe uma tag com esse nome (case-insensitive), apenas seleciona ao invés de duplicar
    const existing = tags.find((t) => t.name.trim().toLowerCase() === trimmed.toLowerCase());
    if (existing) {
      if (!selectedTags.includes(existing.name)) {
        onChange([...selectedTags, existing.name]);
      }
      setCreating(false);
      setNewTagName('');
      return;
    }

    setSaving(true);
    try {
      const color = NEW_TAG_COLORS[tags.length % NEW_TAG_COLORS.length];
      const tag = await createTag(trimmed, color);
      onChange([...selectedTags, tag.name]);
      setCreating(false);
      setNewTagName('');
    } catch (err) {
      showToast('Erro ao criar tag.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={className}>
      <label className="block text-xs font-semibold text-slate-700 mb-1.5 flex items-center gap-1">
        <TagIcon className="w-3 h-3 text-slate-400" />
        <span>Tags</span>
      </label>
      <div className="flex flex-wrap items-center gap-1.5">
        {tags.map((tg) => {
          const isSelected = selectedTags.includes(tg.name);
          if (managing) {
            return (
              <span
                key={tg.id}
                className="inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-full text-xs font-medium text-white shadow-2xs"
                style={{ backgroundColor: tg.color }}
              >
                {tg.name}
                <button
                  type="button"
                  onClick={() => setTagToDelete(tg)}
                  title={`Excluir tag "${tg.name}"`}
                  aria-label={`Excluir tag ${tg.name}`}
                  className="p-0.5 rounded-full hover:bg-black/20 transition-colors"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            );
          }
          return (
            <button
              key={tg.id}
              type="button"
              onClick={() => toggleTag(tg.name)}
              className={`px-2 py-0.5 rounded-full text-xs font-medium transition-all ${
                isSelected ? 'text-white shadow-2xs' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
              style={{ backgroundColor: isSelected ? tg.color : undefined }}
            >
              {tg.name}
            </button>
          );
        })}

        {!creating && !managing && (
          <button
            type="button"
            onClick={() => setCreating(true)}
            className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-xs font-medium bg-brand-50 text-brand-600 hover:bg-brand-100 transition-colors"
          >
            <Plus className="w-3 h-3" />
            <span>Nova tag</span>
          </button>
        )}

        {canManage && !creating && tags.length > 0 && (
          <button
            type="button"
            onClick={() => setManaging((m) => !m)}
            title={managing ? 'Concluir gerenciamento de tags' : 'Gerenciar tags'}
            className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-xs font-medium transition-colors ${
              managing ? 'bg-slate-700 text-white hover:bg-slate-800' : 'text-slate-500 hover:bg-slate-100'
            }`}
          >
            {managing ? <Check className="w-3 h-3" /> : <Settings2 className="w-3 h-3" />}
            <span>{managing ? 'Concluir' : 'Gerenciar'}</span>
          </button>
        )}
      </div>

      {creating && (
        <div className="flex items-center gap-1.5 mt-2">
          <input
            type="text"
            autoFocus
            value={newTagName}
            onChange={(e) => setNewTagName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleCreateTag();
              } else if (e.key === 'Escape') {
                setCreating(false);
                setNewTagName('');
              }
            }}
            placeholder="Nome da nova tag..."
            className="flex-1 text-xs border border-brand-300 rounded-lg p-2 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
          />
          <button
            type="button"
            disabled={saving || !newTagName.trim()}
            onClick={handleCreateTag}
            title="Salvar nova tag"
            className="p-1.5 text-emerald-600 hover:bg-emerald-50 rounded-full transition-colors disabled:opacity-50"
          >
            <Check className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setCreating(false);
              setNewTagName('');
            }}
            title="Cancelar"
            className="p-1.5 text-slate-400 hover:bg-slate-100 rounded-full transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {createPortal(
        <ConfirmDialog
          isOpen={!!tagToDelete}
          onClose={() => setTagToDelete(null)}
          onConfirm={() => tagToDelete && handleDeleteTag(tagToDelete)}
          title="Excluir tag"
          message={(() => {
            if (!tagToDelete) return '';
            const count = tagUsage(tagToDelete.name);
            return count > 0
              ? `A tag "${tagToDelete.name}" será excluída e removida de ${count} ${count === 1 ? 'tarefa' : 'tarefas'}. Esta ação não pode ser desfeita.`
              : `A tag "${tagToDelete.name}" será excluída. Esta ação não pode ser desfeita.`;
          })()}
          confirmText="Excluir"
          isDanger
        />,
        document.body,
      )}
    </div>
  );
};
