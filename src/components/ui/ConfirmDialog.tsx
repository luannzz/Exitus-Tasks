import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { Modal } from './Modal.tsx';
import { Button } from './Button.tsx';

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
          <div className="w-11 h-11 rounded-item bg-danger-soft flex items-center justify-center flex-shrink-0 text-danger">
            <AlertTriangle className="w-5 h-5" />
          </div>
        )}
        <div>
          <h4 className="text-section text-fg">{title}</h4>
          <p className="text-body-sm text-fg-muted mt-1">{message}</p>
        </div>
      </div>

      <div className="flex items-center justify-end gap-inline mt-6 pt-4 border-t border-line">
        <Button variant="secondary" onClick={onClose} disabled={isLoading}>
          {cancelText}
        </Button>
        <Button
          variant={isDanger ? 'danger' : 'primary'}
          onClick={() => {
            onConfirm();
            onClose();
          }}
          disabled={isLoading}
        >
          {isLoading ? 'Processando...' : confirmText}
        </Button>
      </div>
    </Modal>
  );
};
