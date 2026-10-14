import React from 'react';
import { WorkspaceInvitation } from '../../types/index.ts';
import { Badge } from '../ui/Badge.tsx';
import { RotateCw, XCircle, Clock, Mail, ShieldAlert } from 'lucide-react';

interface InvitationsListProps {
  invitations: WorkspaceInvitation[];
  loading: boolean;
  canManage: boolean;
  onResend: (invitation: WorkspaceInvitation) => void;
  onCancel: (invitation: WorkspaceInvitation) => void;
  actionLoadingId: string | null;
}

const statusMap: Record<string, { label: string; variant: 'amber' | 'emerald' | 'rose' | 'slate' }> = {
  pending: { label: 'Pendente', variant: 'amber' },
  accepted: { label: 'Aceito', variant: 'emerald' },
  cancelled: { label: 'Cancelado', variant: 'rose' },
  expired: { label: 'Expirado', variant: 'slate' },
};

const roleMap: Record<string, { label: string; variant: 'blue' | 'emerald' | 'slate' }> = {
  Admin: { label: 'Admin', variant: 'blue' },
  Member: { label: 'Membro', variant: 'emerald' },
  Viewer: { label: 'Visualizador', variant: 'slate' },
};

export const InvitationsList: React.FC<InvitationsListProps> = ({
  invitations,
  loading,
  canManage,
  onResend,
  onCancel,
  actionLoadingId,
}) => {
  if (loading) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200/80 p-8 text-center shadow-2xs">
        <div className="inline-flex items-center gap-2 text-xs font-semibold text-slate-500">
          <RotateCw className="w-4 h-4 animate-spin text-brand-600" />
          <span>Carregando convites da equipe...</span>
        </div>
      </div>
    );
  }

  if (invitations.length === 0) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200/80 p-8 text-center shadow-2xs">
        <div className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center mx-auto mb-3 text-slate-400">
          <Mail className="w-5 h-5" />
        </div>
        <p className="text-xs font-semibold text-slate-700">Nenhum convite registrado</p>
        <p className="text-[11px] text-slate-500 mt-1 max-w-sm mx-auto">
          {canManage
            ? 'Convide novos membros para colaborar e visualize o status dos envios aqui.'
            : 'Não há convites pendentes ou registrados para este workspace.'}
        </p>
      </div>
    );
  }

  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
        <div>
          <h2 className="text-sm font-bold text-slate-900 tracking-tight flex items-center gap-2">
            <span>Convites do Workspace</span>
            <span className="text-[11px] font-semibold bg-slate-100 text-slate-600 px-2 py-0.5 rounded-full">
              {invitations.length}
            </span>
          </h2>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Acompanhe a entrega, expiração e status de aceite dos convites enviados.
          </p>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs text-slate-600 border-collapse">
          <thead>
            <tr className="bg-brand-100 border-b border-slate-200 text-brand-700 uppercase font-bold text-[12px] tracking-[0.08em] select-none whitespace-nowrap">
              <th className="py-3.5 px-5">E-mail Convidado</th>
              <th className="py-3.5 px-4">Cargo</th>
              <th className="py-3.5 px-4">Status</th>
              <th className="py-3.5 px-4">Enviado em</th>
              <th className="py-3.5 px-4">Expira em</th>
              {canManage && <th className="py-3.5 px-5 text-right">Ações</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {invitations.map((inv) => {
              const statusCfg = statusMap[inv.status] || { label: inv.status, variant: 'slate' };
              const roleCfg = roleMap[inv.role] || { label: inv.role, variant: 'slate' };
              const isActionLoading = actionLoadingId === inv.id;

              const isPending = inv.status === 'pending';
              const isExpired = inv.status === 'expired';
              const canResend = canManage && (isPending || isExpired);
              const canCancel = canManage && isPending;

              return (
                <tr key={inv.id} className="hover:bg-slate-50/50 transition-colors">
                  <td className="py-3.5 px-5">
                    <div className="flex items-center gap-2">
                      <div className="w-7 h-7 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center font-bold text-xs uppercase">
                        {inv.email.slice(0, 2)}
                      </div>
                      <div>
                        <p className="font-semibold text-slate-900 text-xs">{inv.email}</p>
                        {inv.inviterName && (
                          <p className="text-[10px] text-slate-400">
                            Convidado por {inv.inviterName}
                          </p>
                        )}
                      </div>
                    </div>
                  </td>

                  <td className="py-3.5 px-4">
                    <Badge variant={roleCfg.variant} size="sm">
                      {roleCfg.label}
                    </Badge>
                  </td>

                  <td className="py-3.5 px-4">
                    <Badge variant={statusCfg.variant} size="sm">
                      {statusCfg.label}
                    </Badge>
                  </td>

                  <td className="py-3.5 px-4 text-slate-500 font-mono text-[11px]">
                    {new Date(inv.createdAt).toLocaleDateString('pt-BR', {
                      day: '2-digit',
                      month: '2-digit',
                      year: 'numeric',
                    })}
                  </td>

                  <td className="py-3.5 px-4 text-slate-500 font-mono text-[11px]">
                    <div className="flex items-center gap-1">
                      <Clock className="w-3 h-3 text-slate-400" />
                      <span>
                        {new Date(inv.expiresAt).toLocaleDateString('pt-BR', {
                          day: '2-digit',
                          month: '2-digit',
                          year: 'numeric',
                        })}
                      </span>
                    </div>
                  </td>

                  {canManage && (
                    <td className="py-3.5 px-5 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {canResend && (
                          <button
                            type="button"
                            disabled={Boolean(actionLoadingId)}
                            onClick={() => onResend(inv)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-brand-700 bg-brand-50 hover:bg-brand-100 disabled:opacity-50 rounded-full transition-colors"
                            title="Reenviar convite com novo token seguro"
                          >
                            <RotateCw
                              className={`w-3 h-3 ${isActionLoading ? 'animate-spin' : ''}`}
                            />
                            <span>Reenviar</span>
                          </button>
                        )}

                        {canCancel && (
                          <button
                            type="button"
                            disabled={Boolean(actionLoadingId)}
                            onClick={() => onCancel(inv)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 disabled:opacity-50 rounded-lg transition-colors"
                            title="Cancelar este convite"
                          >
                            <XCircle className="w-3 h-3" />
                            <span>Cancelar</span>
                          </button>
                        )}

                        {!canResend && !canCancel && (
                          <span className="text-[11px] text-slate-400 italic">Sem ações</span>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
