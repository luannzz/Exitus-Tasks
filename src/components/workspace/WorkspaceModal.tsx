import React, { useState } from 'react';
import { useWorkspace } from '../../contexts/WorkspaceContext.tsx';
import { useNotifications } from '../../contexts/NotificationContext.tsx';
import { Modal } from '../ui/Modal.tsx';
import { Building2 } from 'lucide-react';

interface WorkspaceModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const WorkspaceModal: React.FC<WorkspaceModalProps> = ({ isOpen, onClose }) => {
  const { createWorkspace } = useWorkspace();
  const { showToast } = useNotifications();

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [loading, setLoading] = useState(false);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      showToast('O nome do workspace é obrigatório.', 'error');
      return;
    }

    setLoading(true);
    try {
      await createWorkspace(name.trim(), description.trim());
      showToast('Workspace criado com sucesso!', 'success');
      onClose();
      setName('');
      setDescription('');
    } catch (err: any) {
      showToast('Erro ao criar workspace.', 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={
        <div className="flex items-center gap-2">
          <Building2 className="w-5 h-5 text-indigo-600" />
          <span>Criar Novo Espaço de Trabalho (Workspace)</span>
        </div>
      }
      description="Organize equipes, departamentos ou clientes em espaços isolados e dedicados."
      maxWidth="md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            Nome do Workspace <span className="text-rose-500">*</span>
          </label>
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ex: Tech Solutions Inc, Agência Digital..."
            className="w-full text-xs border border-slate-200 rounded-lg p-2.5 text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            Descrição / Propósito
          </label>
          <textarea
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Finalidade deste espaço, equipe responsável..."
            className="w-full text-xs border border-slate-200 rounded-lg p-2.5 text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />
        </div>

        <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={loading}
            className="px-5 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-sm"
          >
            {loading ? 'Criando...' : 'Criar Workspace'}
          </button>
        </div>
      </form>
    </Modal>
  );
};
