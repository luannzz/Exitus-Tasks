import React, { useState, useEffect } from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  Loader2,
  LogOut,
  Building2,
  ShieldCheck,
  X,
  UserCheck,
  Mail,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext.tsx';
import {
  invitationApiService,
  ValidateInvitationResponse,
} from '../../services/invitationApiService.ts';
import { ROLE_LABELS } from '../../types/index.ts';

interface AcceptInviteModalProps {
  token: string | null;
  onAccepted: (workspaceId: string, workspaceName: string) => void;
  onDismiss: () => void;
}

export const AcceptInviteModal: React.FC<AcceptInviteModalProps> = ({
  token,
  onAccepted,
  onDismiss,
}) => {
  const { user, signOut } = useAuth();

  const [loading, setLoading] = useState<boolean>(true);
  const [invitation, setInvitation] = useState<ValidateInvitationResponse | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [accepting, setAccepting] = useState<boolean>(false);
  const [acceptError, setAcceptError] = useState<string | null>(null);
  // Conta ainda sem e-mail verificado (criada pelo admin no console do Firebase):
  // o servidor exige a verificação para aceitar convites.
  const [needsVerification, setNeedsVerification] = useState<boolean>(() =>
    invitationApiService.isCurrentEmailUnverified()
  );
  const [verificationSent, setVerificationSent] = useState(false);
  const [verificationBusy, setVerificationBusy] = useState<null | 'send' | 'check'>(null);
  const [verificationMsg, setVerificationMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!token) {
      setLoading(false);
      return;
    }

    let isMounted = true;
    setLoading(true);
    setValidationError(null);

    invitationApiService
      .validateInvitation(token)
      .then((res) => {
        if (!isMounted) return;
        if (res.valid) {
          setInvitation(res);
        } else {
          setValidationError(res.error || 'Convite inválido ou expirado.');
        }
      })
      .catch(() => {
        if (!isMounted) return;
        setValidationError('Não foi possível verificar o convite. Verifique sua conexão de rede.');
      })
      .finally(() => {
        if (isMounted) setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [token]);

  if (!token) return null;

  const handleAccept = async () => {
    if (!token) return;
    setAccepting(true);
    setAcceptError(null);

    try {
      const res = await invitationApiService.acceptInvitation(token);
      if (res.success) {
        onAccepted(res.workspaceId || '', res.workspaceName || invitation?.workspaceName || '');
      } else {
        setAcceptError(res.error || 'Falha ao aceitar o convite.');
      }
    } catch (err: any) {
      if (err?.code === 'email_not_verified') {
        setNeedsVerification(true);
        return;
      }
      let friendlyMsg = err?.message || 'Falha ao aceitar o convite. Tente novamente.';
      if (friendlyMsg.includes('401') || friendlyMsg.includes('não autenticado')) {
        friendlyMsg = 'Sua sessão expirou. Por favor, faça login novamente.';
      } else if (friendlyMsg.includes('403') || friendlyMsg.includes('outro e-mail')) {
        friendlyMsg = 'Acesso negado: o e-mail da sua conta não coincide com o convite.';
      } else if (friendlyMsg.includes('expirado')) {
        friendlyMsg = 'Este convite expirou. Solicite um novo envio ao administrador.';
      } else if (friendlyMsg.includes('cancelado')) {
        friendlyMsg = 'Este convite foi cancelado pelo administrador do workspace.';
      } else if (friendlyMsg.includes('já aceito')) {
        friendlyMsg = 'Este convite já foi aceito anteriormente.';
      }
      setAcceptError(friendlyMsg);
    } finally {
      setAccepting(false);
    }
  };

  const handleSendVerification = async () => {
    setVerificationBusy('send');
    setVerificationMsg(null);
    try {
      await invitationApiService.sendVerificationEmail();
      setVerificationSent(true);
    } catch (err: any) {
      setVerificationMsg(err?.message || 'Não foi possível enviar o e-mail de verificação.');
    } finally {
      setVerificationBusy(null);
    }
  };

  const handleCheckVerification = async () => {
    setVerificationBusy('check');
    setVerificationMsg(null);
    try {
      const verified = await invitationApiService.refreshEmailVerification();
      if (!verified) {
        setVerificationMsg('Ainda não identificamos a confirmação. Abra o link do e-mail e tente de novo.');
        return;
      }
      setNeedsVerification(false);
      await handleAccept();
    } catch {
      setVerificationMsg('Não foi possível conferir a verificação. Tente novamente.');
    } finally {
      setVerificationBusy(null);
    }
  };

  const handleSwitchAccount = async () => {
    try {
      await signOut();
    } catch (err) {
      console.warn('Erro ao sair da conta:', err);
    }
  };

  const userEmail = (user?.email || '').trim().toLowerCase();
  const invitedEmail = (invitation?.email || '').trim().toLowerCase();
  const isEmailMismatch = Boolean(
    invitation &&
    invitedEmail &&
    userEmail &&
    userEmail !== invitedEmail
  );

  return (
    <div
      id="modal-accept-invite-backdrop"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
    >
      <div
        id="modal-accept-invite-card"
        className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden relative animate-in fade-in zoom-in-95 duration-200"
      >
        {/* Close Button */}
        <button
          type="button"
          onClick={onDismiss}
          className="absolute top-4 right-4 p-1.5 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors z-10"
          title="Fechar"
        >
          <X className="w-5 h-5" />
        </button>

        {/* LOADING STATE */}
        {loading && (
          <div className="p-8 text-center space-y-4">
            <div className="w-12 h-12 rounded-xl bg-brand-50 text-brand-600 flex items-center justify-center mx-auto shadow-xs">
              <Loader2 className="w-6 h-6 animate-spin" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">Verificando convite...</h3>
              <p className="text-xs text-slate-500 mt-1">
                Aguarde um momento enquanto validamos as informações do convite.
              </p>
            </div>
          </div>
        )}

        {/* VALIDATION ERROR STATE */}
        {!loading && validationError && (
          <div className="p-8 text-center space-y-4">
            <div className="w-12 h-12 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto shadow-xs">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">Não foi possível aceitar o convite</h3>
              <p className="text-xs text-rose-600 font-medium mt-2 bg-rose-50 p-3 rounded-lg border border-rose-200/70">
                {validationError}
              </p>
            </div>
            <div className="pt-2">
              <button
                type="button"
                id="btn-dismiss-invalid-invite"
                onClick={onDismiss}
                className="w-full py-2.5 px-4 bg-slate-900 hover:bg-slate-800 text-white font-bold text-sm rounded-full transition-colors shadow-xs"
              >
                Fechar
              </button>
            </div>
          </div>
        )}

        {/* EMAIL MISMATCH STATE */}
        {!loading && !validationError && invitation && isEmailMismatch && (
          <div>
            <div className="p-6 border-b border-slate-100 bg-amber-50/50">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-lg sm:text-xl font-bold text-slate-900 tracking-[-0.01em]">Atenção: E-mail diferente</h3>
                  <p className="text-xs text-slate-500">
                    O convite foi emitido para um e-mail diferente da sessão atual.
                  </p>
                </div>
              </div>
            </div>

            <div className="p-6 space-y-4">
              <div className="p-3.5 bg-amber-50 border border-amber-200/80 rounded-xl text-xs space-y-2">
                <p className="text-slate-700 leading-relaxed">
                  Você está conectado com outro e-mail:
                </p>
                <div className="bg-white p-2 rounded-lg border border-amber-200 font-mono text-[11px] text-slate-800 break-all font-semibold">
                  {user?.email || 'Nenhum e-mail'}
                </div>
                <p className="text-slate-700 leading-relaxed pt-1">
                  Entre com a conta <strong>{invitation.email}</strong> para aceitar este convite.
                </p>
              </div>

              <div className="bg-slate-50 p-3 rounded-xl border border-slate-100 text-xs space-y-1 text-slate-600">
                <div className="flex justify-between">
                  <span className="text-slate-400">Workspace:</span>
                  <span className="font-semibold text-slate-800">{invitation.workspaceName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Cargo atribuído:</span>
                  <span className="font-semibold text-brand-600">{ROLE_LABELS[invitation.role] || invitation.role}</span>
                </div>
              </div>

              <div className="flex flex-col gap-2 pt-2">
                <button
                  type="button"
                  id="btn-switch-account-invite"
                  onClick={handleSwitchAccount}
                  className="w-full flex items-center justify-center gap-2 py-2.5 px-4 bg-brand-600 hover:bg-brand-700 text-white font-bold text-sm rounded-full transition-colors shadow-xs"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Trocar de Conta</span>
                </button>
                <button
                  type="button"
                  id="btn-cancel-mismatch-invite"
                  onClick={onDismiss}
                  className="w-full py-2 px-4 text-slate-600 hover:bg-slate-100 font-medium text-xs rounded-xl transition-colors"
                >
                  Dispensar este convite
                </button>
              </div>
            </div>
          </div>
        )}

        {/* SUCCESS/READY TO ACCEPT STATE */}
        {!loading && !validationError && invitation && !isEmailMismatch && (
          <div>
            <div className="p-6 border-b border-slate-100 bg-gradient-to-br from-brand-50/70 to-slate-50">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl bg-brand-600 text-white flex items-center justify-center shadow-md shadow-brand-200 shrink-0">
                  <Building2 className="w-6 h-6" />
                </div>
                <div>
                  <span className="inline-block px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-brand-100 text-brand-700 mb-0.5">
                    Convite Recebido
                  </span>
                  <h3 className="text-base font-bold text-slate-900 leading-tight">
                    Aceitar convite?
                  </h3>
                </div>
              </div>
            </div>

            <div className="p-6 space-y-4">
              <p className="text-sm text-slate-600 leading-relaxed">
                Você foi convidado para entrar no workspace{' '}
                <strong className="text-slate-900 font-semibold">{invitation.workspaceName || 'Prisma'}</strong>{' '}
                como <strong className="text-brand-600 font-semibold">{ROLE_LABELS[invitation.role] || invitation.role || ROLE_LABELS.Member}</strong>.
              </p>

              <div className="bg-slate-50 p-4 rounded-xl border border-slate-100 text-xs space-y-2 text-slate-600">
                {invitation.inviterName && (
                  <div className="flex justify-between items-center">
                    <span className="text-slate-400">Convidado por:</span>
                    <strong className="text-slate-800">{invitation.inviterName}</strong>
                  </div>
                )}
                <div className="flex justify-between items-center">
                  <span className="text-slate-400">Cargo atribuído:</span>
                  <span className="inline-flex items-center gap-1 font-semibold text-brand-700 bg-brand-50 px-2 py-0.5 rounded border border-brand-100">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    {ROLE_LABELS[invitation.role] || invitation.role}
                  </span>
                </div>
                <div className="flex justify-between items-center pt-1 border-t border-slate-200/60">
                  <span className="text-slate-400">Conectado como:</span>
                  <span className="inline-flex items-center gap-1 font-medium text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200/70 text-[11px]">
                    <UserCheck className="w-3 h-3 text-emerald-600" />
                    {user?.email}
                  </span>
                </div>
              </div>

              {needsVerification && (
                <div
                  id="invite-email-verification"
                  className="p-3.5 rounded-xl bg-amber-50 border border-amber-200/80 text-xs text-slate-700 space-y-2.5"
                >
                  <p className="flex items-start gap-2 leading-relaxed">
                    <Mail className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                    <span>
                      Antes de aceitar, confirme que o e-mail <strong>{user?.email}</strong> é seu.
                      {verificationSent
                        ? ' Enviamos um link para ele. Abra o e-mail (confira também o spam), clique no link e volte aqui.'
                        : ' Vamos enviar um link de confirmação para ele.'}
                    </span>
                  </p>
                  {verificationMsg && <p className="text-rose-700 font-medium">{verificationMsg}</p>}
                  <div className="flex flex-col sm:flex-row gap-2">
                    {verificationSent && (
                      <button
                        type="button"
                        id="btn-check-email-verification"
                        onClick={handleCheckVerification}
                        disabled={verificationBusy !== null}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 bg-brand-600 hover:bg-brand-700 disabled:bg-brand-400 text-white font-bold rounded-full transition-colors"
                      >
                        {verificationBusy === 'check' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                        Já confirmei, aceitar convite
                      </button>
                    )}
                    <button
                      type="button"
                      id="btn-send-email-verification"
                      onClick={handleSendVerification}
                      disabled={verificationBusy !== null}
                      className={`flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 font-bold rounded-full transition-colors disabled:opacity-60 ${
                        verificationSent
                          ? 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                          : 'bg-brand-600 hover:bg-brand-700 text-white'
                      }`}
                    >
                      {verificationBusy === 'send' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Mail className="w-3.5 h-3.5" />}
                      {verificationSent ? 'Reenviar e-mail' : 'Enviar e-mail de verificação'}
                    </button>
                  </div>
                </div>
              )}

              {acceptError && (
                <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{acceptError}</span>
                </div>
              )}

              <div className="flex flex-col gap-2 pt-2">
                {!needsVerification && (
                <button
                  type="button"
                  id="btn-confirm-accept-invite"
                  onClick={handleAccept}
                  disabled={accepting}
                  className="w-full flex items-center justify-center gap-2 py-3 px-4 bg-brand-600 hover:bg-brand-700 disabled:bg-brand-400 text-white font-bold text-sm rounded-full transition-all shadow-md shadow-brand-200 active:scale-[0.99]"
                >
                  {accepting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Aceitando convite...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Aceitar Convite</span>
                    </>
                  )}
                </button>
                )}

                <button
                  type="button"
                  id="btn-dismiss-accept-invite"
                  onClick={onDismiss}
                  disabled={accepting}
                  className="w-full py-2 px-4 text-slate-500 hover:bg-slate-100 hover:text-slate-700 font-medium text-xs rounded-xl transition-colors"
                >
                  Agora não
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
