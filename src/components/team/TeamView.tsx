import React, { useState, useEffect, useCallback } from 'react';
import { useWorkspace } from '../../contexts/WorkspaceContext.tsx';
import { useAuth } from '../../contexts/AuthContext.tsx';
import { useNotifications } from '../../contexts/NotificationContext.tsx';
import { WorkspaceMember, WorkspaceRole, WorkspaceInvitation, ROLE_LABELS } from '../../types/index.ts';
import { Avatar } from '../ui/Avatar.tsx';
import { Modal } from '../ui/Modal.tsx';
import { InvitationsList } from './InvitationsList.tsx';
import { dbService } from '../../firebase/dbService.ts';
import { invitationApiService } from '../../services/invitationApiService.ts';
import {
  Users,
  UserPlus,
  Shield,
  Trash2,
  Mail,
  CheckCircle2,
  ShieldAlert,
  Copy,
  Check,
  Link as LinkIcon,
  AlertTriangle,
} from 'lucide-react';

export const TeamView: React.FC = () => {
  const { activeWorkspace, members, userRole, updateMemberRole, removeMember } = useWorkspace();
  const { user } = useAuth();
  const { showToast } = useNotifications();

  // Invite modal state
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'Admin' | 'Member' | 'Viewer'>('Member');
  const [loading, setLoading] = useState(false);
  const [generatedInviteUrl, setGeneratedInviteUrl] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  // Resultado do envio por e-mail do link exibido no modal (null = só link, sem envio).
  const [emailStatus, setEmailStatus] = useState<{ sent: boolean; error?: string } | null>(null);
  const [submitMode, setSubmitMode] = useState<'email' | 'link' | null>(null);

  // Invitations list state
  const [invitations, setInvitations] = useState<WorkspaceInvitation[]>([]);
  const [loadingInvitations, setLoadingInvitations] = useState(false);
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);

  // Authorization check: only Owner or Admin can manage invitations
  const canManageTeam = userRole === 'Owner' || userRole === 'Admin';

  // Load invitations for active workspace
  const loadInvitations = useCallback(async () => {
    if (!activeWorkspace?.id) {
      setInvitations([]);
      return;
    }

    // Only fetch invitations if the user has permission according to Firestore rules
    if (!canManageTeam) {
      setInvitations([]);
      return;
    }

    setLoadingInvitations(true);
    try {
      const list = await dbService.getWorkspaceInvitations(activeWorkspace.id);
      setInvitations(list);
    } catch (err) {
      console.warn('Erro ao carregar convites do workspace:', err);
    } finally {
      setLoadingInvitations(false);
    }
  }, [activeWorkspace?.id, canManageTeam]);

  useEffect(() => {
    loadInvitations();
  }, [loadInvitations]);

  // Handle closing modal and resetting form state
  const handleCloseModal = () => {
    setShowInviteModal(false);
    setGeneratedInviteUrl(null);
    setCopiedLink(false);
    setEmailStatus(null);
    setInviteEmail('');
    setInviteRole('Member');
  };

  // Handle generating invitation link via backend POST /api/invitations (optionally sending it by e-mail)
  const handleCreateInvitation = async (sendEmail: boolean) => {
    if (!activeWorkspace?.id) {
      showToast('Nenhum workspace selecionado.', 'error');
      return;
    }

    const trimmedEmail = inviteEmail.trim().toLowerCase();
    if (!trimmedEmail) {
      showToast('Informe o e-mail do colaborador a ser convidado.', 'error');
      return;
    }

    // Basic email validation
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(trimmedEmail)) {
      showToast('Por favor, insira um e-mail válido.', 'error');
      return;
    }

    setLoading(true);
    setSubmitMode(sendEmail ? 'email' : 'link');
    try {
      const res = await invitationApiService.createInvitation(
        activeWorkspace.id,
        trimmedEmail,
        inviteRole,
        sendEmail
      );

      if (res.inviteUrl) {
        setGeneratedInviteUrl(res.inviteUrl);
        if (!sendEmail) {
          setEmailStatus(null);
          showToast('Link de convite gerado com sucesso!', 'success');
        } else if (res.emailSent) {
          setEmailStatus({ sent: true });
          showToast(`Convite enviado por e-mail para ${trimmedEmail}.`, 'success');
        } else {
          setEmailStatus({ sent: false, error: res.emailError });
          showToast('Link gerado, mas o e-mail não pôde ser enviado. Copie e compartilhe o link.', 'info');
        }
      } else {
        showToast(res.message || 'Convite registrado com sucesso.', 'success');
      }

      // Refresh invitations list in the background
      await loadInvitations();
    } catch (err: any) {
      showToast(err.message || 'Erro ao gerar link de convite.', 'error');
    } finally {
      setLoading(false);
      setSubmitMode(null);
    }
  };

  // Copy generated link to clipboard with visual feedback
  const handleCopyLink = async () => {
    if (!generatedInviteUrl) return;
    try {
      await navigator.clipboard.writeText(generatedInviteUrl);
      setCopiedLink(true);
      showToast('Link de convite copiado para a área de transferência!', 'success');
      setTimeout(() => setCopiedLink(false), 3000);
    } catch {
      // Fallback for clipboard
      const textArea = document.createElement('textarea');
      textArea.value = generatedInviteUrl;
      textArea.style.position = 'fixed';
      textArea.style.opacity = '0';
      document.body.appendChild(textArea);
      textArea.select();
      try {
        document.execCommand('copy');
        setCopiedLink(true);
        showToast('Link de convite copiado!', 'success');
        setTimeout(() => setCopiedLink(false), 3000);
      } catch {
        showToast('Selecione e copie o link manualmente.', 'info');
      }
      document.body.removeChild(textArea);
    }
  };

  // Handle resend invitation via backend POST /api/invitations/:id/resend
  const handleResendInvitation = async (invitation: WorkspaceInvitation) => {
    setActionLoadingId(invitation.id);
    try {
      const res = await invitationApiService.resendInvitation(invitation.id);
      if (res.inviteUrl) {
        // O link anterior foi invalidado: sempre exibe o novo, com ou sem e-mail enviado.
        setInviteEmail(invitation.email);
        setInviteRole(invitation.role === 'Admin' || invitation.role === 'Viewer' ? invitation.role : 'Member');
        setGeneratedInviteUrl(res.inviteUrl);
        setCopiedLink(false);
        setEmailStatus(res.emailSent ? { sent: true } : { sent: false, error: res.emailError });
        setShowInviteModal(true);
        if (res.emailSent) {
          showToast(`Convite reenviado por e-mail para ${invitation.email}.`, 'success');
        } else {
          showToast('Novo link gerado, mas o e-mail não pôde ser enviado. Copie e compartilhe o link.', 'info');
        }
      } else {
        showToast(`Convite renovado com sucesso para ${invitation.email}!`, 'success');
      }
      await loadInvitations();
    } catch (err: any) {
      showToast(err.message || 'Erro ao reenviar convite.', 'error');
    } finally {
      setActionLoadingId(null);
    }
  };

  // Handle cancel invitation via backend POST /api/invitations/:id/cancel
  const handleCancelInvitation = async (invitation: WorkspaceInvitation) => {
    if (!confirm(`Deseja realmente cancelar o convite enviado para ${invitation.email}?`)) {
      return;
    }

    setActionLoadingId(invitation.id);
    try {
      await invitationApiService.cancelInvitation(invitation.id);
      showToast(`Convite para ${invitation.email} foi cancelado.`, 'info');
      await loadInvitations();
    } catch (err: any) {
      showToast(err.message || 'Erro ao cancelar convite.', 'error');
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleRoleChange = async (memberId: string, role: WorkspaceRole) => {
    await updateMemberRole(memberId, role);
    showToast('Papel de acesso atualizado com sucesso.', 'success');
  };

  const handleRemove = async (member: WorkspaceMember) => {
    if (confirm(`Remover ${member.displayName} deste workspace?`)) {
      await removeMember(member.id);
      showToast('Membro removido do workspace.', 'info');
    }
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Membros e Permissões da Equipe
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Gerencie colaboradores ativos, níveis de acesso e convites com entrega segura por e-mail.
          </p>
        </div>

        {canManageTeam && (
          <button
            type="button"
            onClick={() => setShowInviteModal(true)}
            className="inline-flex items-center gap-2 px-4 py-2 bg-brand-600 hover:bg-brand-700 text-white rounded-xl text-xs font-semibold shadow-xs transition-colors"
          >
            <UserPlus className="w-4 h-4" />
            <span>Convidar Membro</span>
          </button>
        )}
      </div>

      {/* Permissions Guide Card */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="p-4 rounded-xl bg-white border border-slate-200/80 shadow-2xs space-y-1">
          <div className="flex items-center gap-2 text-brand-700 font-bold text-xs uppercase tracking-wider">
            <Shield className="w-3.5 h-3.5" />
            <span>Admin</span>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Acesso total ao workspace, criação/exclusão de projetos, gerenciamento de membros e
            convites com privilégios administrativos.
          </p>
        </div>

        <div className="p-4 rounded-xl bg-white border border-slate-200/80 shadow-2xs space-y-1">
          <div className="flex items-center gap-2 text-blue-700 font-bold text-xs uppercase tracking-wider">
            <Users className="w-3.5 h-3.5" />
            <span>Membro</span>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Cria, edita e conclui tarefas e subtarefas, adiciona comentários e anexa arquivos aos
            projetos participantes.
          </p>
        </div>

        <div className="p-4 rounded-xl bg-white border border-slate-200/80 shadow-2xs space-y-1">
          <div className="flex items-center gap-2 text-slate-700 font-bold text-xs uppercase tracking-wider">
            <Shield className="w-3.5 h-3.5 text-slate-400" />
            <span>Visualizador</span>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Acesso somente leitura a quadros, tarefas e relatórios. Ideal para clientes, auditores
            ou stakeholders externos.
          </p>
        </div>
      </div>

      {/* Active Members Section */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900 tracking-tight flex items-center gap-2">
            <span>Membros Ativos</span>
            <span className="text-[11px] font-semibold bg-slate-100 text-slate-600 px-2 py-0.5 rounded-full">
              {members.length}
            </span>
          </h2>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-600 border-collapse">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-500 uppercase font-semibold text-[11px] tracking-wider select-none">
                  <th className="py-3.5 px-5">Membro</th>
                  <th className="py-3.5 px-4">E-mail</th>
                  <th className="py-3.5 px-4">Função / Papel</th>
                  <th className="py-3.5 px-4">Entrou em</th>
                  {canManageTeam && <th className="py-3.5 px-5 text-right">Ações</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {members.map((member) => {
                  const isCurrentUser = user && user.uid === member.userId;
                  const isWorkspaceOwner = member.role === 'Owner';
                  const canEditMemberRole =
                    canManageTeam && !isWorkspaceOwner && !(userRole === 'Admin' && member.role === 'Admin');
                  const canRemoveThisMember =
                    canManageTeam && !isCurrentUser && !isWorkspaceOwner;

                  return (
                    <tr key={member.id} className="hover:bg-slate-50/50 transition-colors">
                      <td className="py-3.5 px-5">
                        <div className="flex items-center gap-3">
                          <Avatar
                            name={member.displayName}
                            photoURL={member.photoURL}
                            size="md"
                          />
                          <div>
                            <p className="font-semibold text-slate-900 text-xs flex items-center gap-1.5">
                              {member.displayName}
                              {isCurrentUser && (
                                <span className="text-[10px] bg-brand-100 text-brand-700 px-1.5 py-0.2 rounded font-bold">
                                  Você
                                </span>
                              )}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="py-3.5 px-4 text-slate-600 font-mono text-xs">
                        {member.email}
                      </td>

                      <td className="py-3.5 px-4">
                        {canEditMemberRole ? (
                          <select
                            value={member.role}
                            onChange={(e) =>
                              handleRoleChange(member.id, e.target.value as WorkspaceRole)
                            }
                            className="text-xs font-semibold bg-slate-50 border border-slate-200 rounded-lg p-1.5 text-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                          >
                            <option value="Admin">Admin</option>
                            <option value="Member">Membro</option>
                            <option value="Viewer">Visualizador</option>
                          </select>
                        ) : (
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-black uppercase tracking-wider ${
                              member.role === 'Owner'
                                ? 'bg-brand-100 text-brand-700'
                                : member.role === 'Admin'
                                ? 'bg-blue-100 text-blue-700'
                                : member.role === 'Member'
                                ? 'bg-emerald-100 text-emerald-700'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {ROLE_LABELS[member.role] || member.role}
                          </span>
                        )}
                      </td>

                      <td className="py-3.5 px-4 text-slate-400 font-mono text-[11px]">
                        {new Date(member.joinedAt).toLocaleDateString('pt-BR')}
                      </td>

                      {canManageTeam && (
                        <td className="py-3.5 px-5 text-right">
                          {canRemoveThisMember ? (
                            <button
                              type="button"
                              onClick={() => handleRemove(member)}
                              className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                              title="Remover do workspace"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          ) : (
                            <span className="text-[11px] text-slate-300 select-none">-</span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Invitations Section (Visible to Owner & Admin) */}
      {canManageTeam && (
        <div className="space-y-3">
          <InvitationsList
            invitations={invitations}
            loading={loadingInvitations}
            canManage={canManageTeam}
            onResend={handleResendInvitation}
            onCancel={handleCancelInvitation}
            actionLoadingId={actionLoadingId}
          />
        </div>
      )}

      {/* Invite Member Modal */}
      {showInviteModal && (
        <Modal
          isOpen={showInviteModal}
          onClose={handleCloseModal}
          title={
            generatedInviteUrl ? (emailStatus?.sent ? 'Convite Enviado' : 'Link de Convite Gerado') : 'Convidar Novo Membro'
          }
          description={
            generatedInviteUrl
              ? emailStatus?.sent
                ? 'O convite foi enviado por e-mail. Se preferir, você também pode copiar e compartilhar o link abaixo.'
                : 'Compartilhe o link abaixo diretamente com o colaborador. O acesso é exclusivo para o e-mail informado.'
              : 'Envie o convite por e-mail ou gere um link seguro e exclusivo vinculado ao e-mail do colaborador.'
          }
          maxWidth="md"
        >
          <div className="space-y-4">
            {/* Field: E-mail */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                E-mail do Convidado <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  disabled={Boolean(generatedInviteUrl) || loading}
                  autoFocus={!generatedInviteUrl}
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="colaborador@empresa.com"
                  className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg text-slate-900 disabled:bg-slate-50 disabled:text-slate-600 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                />
              </div>
              <p className="text-[11px] text-slate-500 mt-1">
                O convite será vinculado exclusivamente a este e-mail e terá validade de 7 dias.
              </p>
            </div>

            {/* Field: Role */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Nível de Permissão Inicial
              </label>
              <select
                value={inviteRole}
                disabled={Boolean(generatedInviteUrl) || loading}
                onChange={(e) => setInviteRole(e.target.value as 'Admin' | 'Member' | 'Viewer')}
                className="w-full text-xs border border-slate-200 rounded-lg p-2.5 bg-white text-slate-800 disabled:bg-slate-50 disabled:text-slate-600 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
              >
                <option value="Admin">Admin (Acesso total às configurações do workspace)</option>
                <option value="Member">Membro (Cria, edita e conclui tarefas)</option>
                <option value="Viewer">Visualizador (Apenas consulta e leitura)</option>
              </select>
            </div>

            {/* Generated Link Section */}
            {generatedInviteUrl ? (
              <div className="p-4 bg-brand-50/60 border border-brand-200 rounded-xl space-y-3 animate-in fade-in duration-200">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-brand-950 flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>Link gerado com sucesso</span>
                  </span>
                  <span className="text-[10px] font-semibold text-brand-700 bg-white px-2 py-0.5 rounded-full border border-brand-100 shadow-2xs">
                    Válido por 7 dias
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <LinkIcon className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      readOnly
                      value={generatedInviteUrl}
                      onFocus={(e) => e.target.select()}
                      className="w-full pl-8 pr-2.5 py-2 text-xs font-mono bg-white border border-brand-200 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-500/20 select-all"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyLink}
                    className={`px-3.5 py-2 text-xs font-semibold rounded-lg shadow-xs transition-all inline-flex items-center gap-1.5 shrink-0 ${
                      copiedLink
                        ? 'bg-emerald-600 hover:bg-emerald-700 text-white ring-2 ring-emerald-500/20'
                        : 'bg-brand-600 hover:bg-brand-700 text-white'
                    }`}
                  >
                    {copiedLink ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>Link copiado!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copiar link</span>
                      </>
                    )}
                  </button>
                </div>

                {emailStatus?.sent && (
                  <div className="flex items-start gap-2 p-2.5 text-[11px] text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg leading-relaxed">
                    <Mail className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                    <span>
                      E-mail de convite enviado para <strong>{inviteEmail}</strong>.
                    </span>
                  </div>
                )}

                {emailStatus && !emailStatus.sent && (
                  <div className="flex items-start gap-2 p-2.5 text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-lg leading-relaxed">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                    <span>
                      Não foi possível enviar o e-mail. O link acima é válido: copie e compartilhe-o diretamente com
                      o colaborador.
                      {emailStatus.error && <span className="block mt-1 text-amber-800/80">{emailStatus.error}</span>}
                    </span>
                  </div>
                )}

                <div className="flex items-start gap-2 pt-1 text-[11px] text-brand-900/90 leading-relaxed">
                  <ShieldAlert className="w-3.5 h-3.5 text-brand-600 shrink-0 mt-0.5" />
                  <span>
                    Envie este link para <strong>{inviteEmail}</strong>. Por segurança, o sistema exigirá que a conta autenticada corresponda exatamente a este e-mail para aceitar o convite.
                  </span>
                </div>
              </div>
            ) : (
              <div className="p-3 bg-slate-50 rounded-lg border border-slate-100 text-[11px] text-slate-600 flex items-start gap-2">
                <ShieldAlert className="w-4 h-4 text-brand-600 shrink-0 mt-0.5" />
                <span>
                  O link é gerado com criptografia segura no servidor e vinculado exclusivamente ao e-mail informado. O convidado precisará confirmar a conta correspondente antes de ingressar.
                </span>
              </div>
            )}

            {/* Modal Actions Footer */}
            <div className="flex items-center justify-between gap-3 pt-4 border-t border-slate-100">
              {generatedInviteUrl ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setGeneratedInviteUrl(null);
                      setCopiedLink(false);
                      setEmailStatus(null);
                      setInviteEmail('');
                      setInviteRole('Member');
                    }}
                    className="px-3.5 py-2 text-xs font-medium text-brand-600 hover:bg-brand-50 rounded-lg transition-colors"
                  >
                    Convidar outro colaborador
                  </button>
                  <button
                    type="button"
                    onClick={handleCloseModal}
                    className="px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
                  >
                    Concluir e fechar
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => handleCreateInvitation(false)}
                    className="px-3 py-2 text-xs font-medium text-brand-700 bg-white border border-brand-200 hover:bg-brand-50 rounded-lg disabled:opacity-50 inline-flex items-center gap-1.5 transition-colors"
                  >
                    {loading && submitMode === 'link' ? (
                      <>
                        <div className="w-3 h-3 border-2 border-brand-600 border-t-transparent rounded-full animate-spin" />
                        <span>Gerando link...</span>
                      </>
                    ) : (
                      <>
                        <LinkIcon className="w-3.5 h-3.5" />
                        <span>Gerar link de convite</span>
                      </>
                    )}
                  </button>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCloseModal}
                      className="px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
                    >
                      Cancelar
                    </button>

                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => handleCreateInvitation(true)}
                      className="px-4 py-2 text-xs font-semibold text-white bg-brand-600 hover:bg-brand-700 rounded-lg shadow-sm disabled:opacity-50 inline-flex items-center gap-1.5 transition-colors"
                    >
                      {loading && submitMode === 'email' ? (
                        <>
                          <div className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin" />
                          <span>Enviando...</span>
                        </>
                      ) : (
                        <>
                          <Mail className="w-3.5 h-3.5" />
                          <span>Enviar por e-mail</span>
                        </>
                      )}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};
