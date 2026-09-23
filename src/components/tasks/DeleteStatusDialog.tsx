import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { StatusItem } from '../../types/index.ts';
import { Modal } from '../ui/Modal.tsx';

const NO_DONE_STATUS = '__none__';

interface DeleteStatusDialogProps {
  isOpen: boolean;
  status: StatusItem | null;
  // Demais status do workspace (candidatos a destino / novo papel)
  otherStatuses: StatusItem[];
  taskCount: number;
  onClose: () => void;
  onConfirm: (options: { moveTasksToId?: string; newDoneStatusId?: string | null; newDefaultStatusId?: string }) => Promise<void>;
}

const selectClass =
  'w-full text-xs font-medium border border-slate-200 rounded-lg p-2.5 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-500/20';

export const DeleteStatusDialog: React.FC<DeleteStatusDialogProps> = ({
  isOpen,
  status,
  otherStatuses,
  taskCount,
  onClose,
  onConfirm,
}) => {
  const firstOtherId = otherStatuses[0]?.id ?? '';
  const [moveTasksToId, setMoveTasksToId] = useState(firstOtherId);
  const [newDefaultStatusId, setNewDefaultStatusId] = useState(firstOtherId);
  const [newDoneStatusId, setNewDoneStatusId] = useState(firstOtherId);
  const [saving, setSaving] = useState(false);

  // Reinicia as escolhas a cada abertura do diálogo
  useEffect(() => {
    if (!isOpen) return;
    setMoveTasksToId(firstOtherId);
    setNewDefaultStatusId(firstOtherId);
    setNewDoneStatusId(firstOtherId);
    setSaving(false);
  }, [isOpen, status?.id, firstOtherId]);

  const needsDestination = taskCount > 0;
  const needsDefault = !!status?.isDefault;
  const needsDone = !!status?.isDone;
  const canDelete = otherStatuses.length > 0 && (!needsDestination || !!moveTasksToId) && (!needsDefault || !!newDefaultStatusId);

  const options = useMemo(
    () =>
      otherStatuses.map((s) => (
        <option key={s.id} value={s.id}>
          {s.name}
        </option>
      )),
    [otherStatuses]
  );

  if (!status) return null;

  const handleConfirm = async () => {
    if (!canDelete) return;
    setSaving(true);
    try {
      await onConfirm({
        moveTasksToId: needsDestination ? moveTasksToId : undefined,
        newDefaultStatusId: needsDefault ? newDefaultStatusId : undefined,
        newDoneStatusId: needsDone ? (newDoneStatusId === NO_DONE_STATUS ? null : newDoneStatusId) : undefined,
      });
      onClose();
    } catch {
      // O erro já é exibido por quem chamou (toast); mantém o diálogo aberto.
      setSaving(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={saving ? () => {} : onClose} maxWidth="sm">
      <div className="flex items-start gap-4">
        <div className="w-10 h-10 rounded-full bg-rose-100 flex items-center justify-center flex-shrink-0 text-rose-600">
          <AlertTriangle className="w-5 h-5" />
        </div>
        <div className="min-w-0">
          <h4 className="text-base font-semibold text-slate-900">Excluir status "{status.name}"?</h4>
          <p className="text-sm text-slate-500 mt-1">
            {otherStatuses.length === 0
              ? 'Este é o único status do workspace e não pode ser excluído.'
              : needsDestination
                ? `${taskCount} ${taskCount === 1 ? 'tarefa usa' : 'tarefas usam'} este status. Elas serão movidas para o status escolhido abaixo — nenhuma tarefa será excluída.`
                : 'Nenhuma tarefa usa este status. Esta ação não pode ser desfeita.'}
          </p>
        </div>
      </div>

      {otherStatuses.length > 0 && (needsDestination || needsDefault || needsDone) && (
        <div className="mt-5 space-y-3.5">
          {needsDestination && (
            <label className="block">
              <span className="block text-xs font-semibold text-slate-700 mb-1.5">Mover tarefas para</span>
              <select value={moveTasksToId} onChange={(e) => setMoveTasksToId(e.target.value)} className={selectClass}>
                {options}
              </select>
            </label>
          )}
          {needsDefault && (
            <label className="block">
              <span className="block text-xs font-semibold text-slate-700 mb-1.5">Novo status inicial (novas tarefas)</span>
              <select value={newDefaultStatusId} onChange={(e) => setNewDefaultStatusId(e.target.value)} className={selectClass}>
                {options}
              </select>
            </label>
          )}
          {needsDone && (
            <label className="block">
              <span className="block text-xs font-semibold text-slate-700 mb-1.5">Novo status de conclusão</span>
              <select value={newDoneStatusId} onChange={(e) => setNewDoneStatusId(e.target.value)} className={selectClass}>
                {options}
                <option value={NO_DONE_STATUS}>Nenhum (sem status de conclusão)</option>
              </select>
              {newDoneStatusId === NO_DONE_STATUS && (
                <span className="block text-[11px] text-amber-700 mt-1.5">
                  Sem status de conclusão, nenhuma tarefa será contada como concluída até você marcar outro status.
                </span>
              )}
            </label>
          )}
        </div>
      )}

      <div className="flex items-center justify-end gap-3 mt-6 pt-4 border-t border-slate-100">
        <button
          type="button"
          onClick={onClose}
          disabled={saving}
          className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
        >
          Cancelar
        </button>
        <button
          type="button"
          onClick={handleConfirm}
          disabled={saving || !canDelete}
          className="px-4 py-2 text-sm font-medium text-white rounded-lg transition-colors bg-rose-600 hover:bg-rose-700 shadow-xs disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {saving ? 'Processando...' : needsDestination ? 'Mover e excluir' : 'Excluir status'}
        </button>
      </div>
    </Modal>
  );
};
