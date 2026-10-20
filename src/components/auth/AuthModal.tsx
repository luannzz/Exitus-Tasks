import React, { useState } from 'react';
import { useAuth } from '../../contexts/AuthContext.tsx';
import { useNotifications } from '../../contexts/NotificationContext.tsx';
import { ROLE_LABELS, WorkspaceRole } from '../../types/index.ts';
import { LogoMark } from '../ui/Logo.tsx';
import { isAllowedEmail, EMAIL_DOMAIN_RESTRICTION_MESSAGE } from '../../utils/emailDomain.ts';
import { CheckCircle2, Lock, Mail } from 'lucide-react';

export interface InvitationContextInfo {
  workspaceName?: string;
  inviterName?: string;
  role?: string;
  email?: string;
}

interface AuthModalProps {
  isOpen: boolean;
  onClose?: () => void;
  invitationContext?: InvitationContextInfo | null;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  invitationContext = null,
}) => {
  const { signIn, resetPassword } = useAuth();
  const { showToast } = useNotifications();

  // Acesso somente por e-mail e senha: não há cadastro público nem login Google.
  const [mode, setMode] = useState<'login' | 'reset'>('login');
  const [email, setEmail] = useState(invitationContext?.email || '');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resetSent, setResetSent] = useState(false);

  React.useEffect(() => {
    if (invitationContext?.email && !email) {
      setEmail(invitationContext.email);
    }
  }, [invitationContext?.email]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    // Validação de domínio antes de qualquer tentativa de autenticação
    // (o authService e o backend repetem essa checagem).
    if (!isAllowedEmail(email)) {
      setError(EMAIL_DOMAIN_RESTRICTION_MESSAGE);
      return;
    }

    setLoading(true);
    try {
      if (mode === 'login') {
        await signIn(email, password);
        showToast('Login realizado com sucesso!', 'success');
        if (onClose) onClose();
      } else {
        await resetPassword(email);
        setResetSent(true);
        showToast('Se houver uma conta com este e-mail, você receberá as instruções.', 'info');
      }
    } catch (err: any) {
      setError(err.message || 'Ocorreu um erro. Tente novamente.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-md my-auto bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden relative">
        {/* Top Header */}
        <div className="p-8 pb-6 text-center border-b border-slate-200 bg-white">
          <LogoMark size="lg" rounded="xl" className="mx-auto mb-3 shadow-[0_4px_6px_-1px_var(--color-prisma-200),0_2px_4px_-2px_var(--color-prisma-200)]" />
          <h2 className="text-[28px] leading-[1.2] font-bold text-slate-900 tracking-[-0.015em]">Prisma</h2>
          <p className="text-[15px] text-slate-600 mt-1.5 leading-snug">
            {mode === 'login' && 'Acesse seu espaço de trabalho e gerencie projetos.'}
            {mode === 'reset' && 'Defina ou redefina sua senha de acesso.'}
          </p>
        </div>

        <div className="p-8 pt-6">
          {/* Invitation Contextual Banner if present */}
          {invitationContext && (
            <div className="mb-6 p-4 rounded-xl bg-brand-100 border border-brand-200 text-slate-800">
              <div className="flex items-center gap-2 mb-2">
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-brand-600 text-white">
                  Convite
                </span>
                <span className="text-xs font-semibold text-brand-900 truncate">
                  {invitationContext.workspaceName || 'Prisma'}
                </span>
              </div>
              <h3 className="text-lg sm:text-xl font-bold text-slate-900 tracking-[-0.01em] mb-2 leading-snug">
                Você foi convidado para participar do workspace{' '}
                <span className="text-brand-600">{invitationContext.workspaceName || 'Prisma'}</span>
              </h3>
              <div className="text-xs space-y-1 bg-white/90 p-3 rounded-lg border border-brand-100 mb-3 text-slate-600">
                {invitationContext.inviterName && (
                  <div className="flex justify-between items-center py-0.5">
                    <span className="text-slate-400">Quem convidou:</span>
                    <strong className="text-slate-800">{invitationContext.inviterName}</strong>
                  </div>
                )}
                {invitationContext.role && (
                  <div className="flex justify-between items-center py-0.5">
                    <span className="text-slate-400">Cargo:</span>
                    <span className="px-1.5 py-0.5 bg-slate-100 text-slate-700 font-semibold rounded text-[11px]">
                      {ROLE_LABELS[invitationContext.role as WorkspaceRole] || invitationContext.role}
                    </span>
                  </div>
                )}
                {invitationContext.email && (
                  <div className="flex justify-between items-center py-0.5">
                    <span className="text-slate-400">E-mail:</span>
                    <strong className="text-brand-700 font-mono text-[11px]">{invitationContext.email}</strong>
                  </div>
                )}
              </div>
              <p className="text-xs text-brand-950 font-medium leading-relaxed">
                Faça login com o e-mail do convite para continuar.
              </p>
            </div>
          )}

          {error && (
            <div className="mb-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm font-semibold">
              {error}
            </div>
          )}

          {resetSent ? (
            <div className="text-center py-6">
              <div className="w-10 h-10 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto mb-3">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <h4 className="text-sm font-semibold text-slate-900">Solicitação recebida</h4>
              <p className="text-xs text-slate-500 mt-1">
                Se houver uma conta do Prisma com este e-mail, você receberá um link para definir sua senha. Verifique sua caixa de entrada.
              </p>
              <button
                type="button"
                onClick={() => {
                  setResetSent(false);
                  setMode('login');
                }}
                className="mt-5 text-xs text-brand-600 font-semibold hover:underline"
              >
                Voltar para o Login
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-sm font-bold text-slate-900 mb-1.5">E-mail</label>
                <div className="relative">
                  <Mail className="w-[18px] h-[18px] text-slate-500 absolute left-4 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    required
                    autoComplete="username"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="seu.nome@px.com.br"
                    className="w-full pl-11 pr-4 h-12 text-base text-slate-900 bg-white border-[1.5px] border-slate-300 rounded-[14px] focus:outline-none focus:ring-4 focus:ring-brand-600/15 focus:border-brand-600 transition-shadow"
                  />
                </div>
              </div>

              {mode !== 'reset' && (
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-sm font-bold text-slate-900">Senha</label>
                    {mode === 'login' && (
                      <button
                        type="button"
                        onClick={() => {
                          setError(null);
                          setMode('reset');
                        }}
                        className="text-sm text-brand-600 hover:text-brand-700 font-semibold"
                      >
                        Esqueceu a senha?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Lock className="w-[18px] h-[18px] text-slate-500 absolute left-4 top-1/2 -translate-y-1/2" />
                    <input
                      type="password"
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full pl-11 pr-4 h-12 text-base text-slate-900 bg-white border-[1.5px] border-slate-300 rounded-[14px] focus:outline-none focus:ring-4 focus:ring-brand-600/15 focus:border-brand-600 transition-shadow"
                    />
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full h-[46px] px-[22px] bg-brand-600 hover:bg-brand-700 text-white font-bold text-[15px] rounded-full shadow-acao hover:-translate-y-px transition-all mt-2"
              >
                {loading ? (
                  'Processando...'
                ) : mode === 'login' ? (
                  'Entrar no Prisma'
                ) : (
                  'Enviar instruções'
                )}
              </button>
            </form>
          )}

          {/* Rodapé: aviso de acesso restrito / voltar ao login */}
          <div className="mt-6 pt-4 border-t border-slate-200 text-center text-sm text-slate-600">
            {mode === 'login' && (
              <p>Acesso exclusivo para contas @px.com.br. Precisa de acesso? Fale com o administrador do Prisma.</p>
            )}
            {mode === 'reset' && (
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setMode('login');
                }}
                className="text-brand-600 font-semibold hover:underline"
              >
                Voltar para o Login
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
