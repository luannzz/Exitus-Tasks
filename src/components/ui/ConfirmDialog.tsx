import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { Modal } from './Modal.tsx';

interface ConfirmDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  isDanger?: boolean;
  isLoading?: boolean;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  isOpen,
  onClose,
  onConfirm,
  title,
  message,
  confirmText = 'Confirmar',
  cancelText = 'Cancelar',
  isDanger = false,
  isLoading = false,
}) => {
  return (
    <Modal isOpen={isOpen} onClose={onClose} maxWidth="sm">
      <div className="flex items-start gap-4">
        {isDanger && (
          <div className="w-11 h-11 rounded-[30%] bg-rose-50 flex items-center justify-center flex-shrink-0 text-rose-600">
            <AlertTriangle className="w-5 h-5" />
          </div>
        )}
        <div>
          <h4 className="text-lg font-bold text-slate-900 leading-snug">{title}</h4>
          <p className="text-sm text-slate-600 mt-1 leading-relaxed">{message}</p>
        </div>
      </div>

      <div className="flex items-center justify-end gap-3 mt-6 pt-4 border-t border-slate-200">
        <button
          type="button"
          onClick={onClose}
          disabled={isLoading}
          className="h-10 px-5 text-sm font-bold text-slate-900 bg-white border-[1.5px] border-slate-300 hover:border-brand-600 rounded-full transition-colors"
        >
          {cancelText}
        </button>
        <button
          type="button"
          onClick={() => {
            onConfirm();
            onClose();
          }}
          disabled={isLoading}
          className={`h-10 px-5 text-sm font-bold text-white rounded-full transition-colors ${
            isDanger
              ? 'bg-rose-600 hover:bg-rose-700 shadow-xs'
              : 'bg-brand-600 hover:bg-brand-700 shadow-acao'
          }`}
        >
          {isLoading ? 'Processando...' : confirmText}
        </button>
      </div>
    </Modal>
  );
};
