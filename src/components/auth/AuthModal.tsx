import React, { useState } from 'react';
import { useAuth } from '../../contexts/AuthContext.tsx';
import { useNotifications } from '../../contexts/NotificationContext.tsx';
import { ROLE_LABELS, WorkspaceRole } from '../../types/index.ts';
import { LogoMark } from '../ui/Logo.tsx';
import {
  CheckCircle2,
  Lock,
  Mail,
  User,
  Sparkles,
  AlertTriangle,
  Copy,
  Check,
  ExternalLink,
  RefreshCw,
} from 'lucide-react';

export interface InvitationContextInfo {
  workspaceName?: string;
  inviterName?: string;
  role?: string;
  email?: string;
}

interface AuthModalProps {
  isOpen: boolean;
  onClose?: () => void;
  initialMode?: 'login' | 'register';
  invitationContext?: InvitationContextInfo | null;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  initialMode = 'login',
  invitationContext = null,
}) => {
  const {
    signIn,
    signUp,
    signInWithGoogle,
    signInWithDemoGoogle,
    resetPassword,
  } = useAuth();
  const { showToast } = useNotifications();

  const [mode, setMode] = useState<'login' | 'register' | 'reset'>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState(invitationContext?.email || '');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadingGoogle, setLoadingGoogle] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unauthorizedDomainInfo, setUnauthorizedDomainInfo] = useState<{
    domain: string;
    projectId: string;
  } | null>(null);
  const [copiedDomain, setCopiedDomain] = useState(false);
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
    setUnauthorizedDomainInfo(null);
    setLoading(true);

    try {
      if (mode === 'login') {
        await signIn(email, password);
        showToast('Login realizado com sucesso!', 'success');
        if (onClose) onClose();
      } else if (mode === 'register') {
        if (!name.trim()) throw new Error('Por favor, informe seu nome.');
        if (password.length < 6) throw new Error('A senha deve conter no mínimo 6 caracteres.');
        await signUp(name, email, password);
        showToast('Conta criada com sucesso!', 'success');
        if (onClose) onClose();
      } else if (mode === 'reset') {
        if (!email.trim()) throw new Error('Informe o e-mail da sua conta.');
        await resetPassword(email);
        setResetSent(true);
        showToast('Instruções de redefinição enviadas para seu e-mail.', 'info');
      }
    } catch (err: any) {
      setError(err.message || 'Ocorreu um erro. Tente novamente.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    setError(null);
    setUnauthorizedDomainInfo(null);
    setLoading(true);
    setLoadingGoogle(true);
    try {
      await signInWithGoogle();
      showToast('Autenticado com sucesso com o Google!', 'success');
      if (onClose) onClose();
    } catch (err: any) {
      const isUnauthorized =
        err.code === 'auth/unauthorized-domain' ||
        (err.message && err.message.includes('auth/unauthorized-domain')) ||
        (err.message && err.message.includes('domínios autorizados'));

      if (isUnauthorized) {
        const currentDomain =
          typeof window !== 'undefined' ? window.location.hostname : 'ais-dev-....run.app';
        setUnauthorizedDomainInfo({
          domain: currentDomain,
          projectId: 'tasks-exitus',
        });
      } else {
        setError(err.message || 'Erro ao autenticar com o Google.');
      }
    } finally {
      setLoading(false);
      setLoadingGoogle(false);
    }
  };

  const handleContinueWithDemoGoogle = async () => {
    setError(null);
    setUnauthorizedDomainInfo(null);
    setLoading(true);
    setLoadingGoogle(true);
    try {
      await signInWithDemoGoogle('luangaspar2016@gmail.com', 'Luan Gaspar');
      showToast('Conectado com perfil Google!', 'success');
      if (onClose) onClose();
    } catch (err: any) {
      setError(err.message || 'Erro ao autenticar com perfil de teste.');
    } finally {
      setLoading(false);
      setLoadingGoogle(false);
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
            {mode === 'register' && 'Crie sua conta e comece a organizar sua equipe.'}
            {mode === 'reset' && 'Redefinição de senha de acesso.'}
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
                Faça login ou crie sua conta com o e-mail do convite para continuar.
              </p>
            </div>
          )}

          {unauthorizedDomainInfo && (
            <div className="mb-5 p-4 rounded-xl bg-amber-50 border border-amber-200 text-slate-800 text-xs space-y-3">
              <div className="flex items-start gap-2 text-amber-900 font-semibold">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                <span>Domínio precisa ser autorizado no Firebase</span>
              </div>
              <p className="text-slate-600 leading-relaxed text-xs">
                O Google requer que o domínio atual seja incluído nos <strong>Domínios autorizados</strong> do Firebase Console para permitir o login via pop-up.
              </p>
              <div>
                <div className="text-[11px] font-medium text-slate-500 mb-1">Domínio a autorizar:</div>
                <div className="flex items-center gap-1.5 p-2 bg-white border border-amber-200 rounded-lg text-slate-800 font-mono text-[11px] select-all">
                  <span className="flex-1 truncate">{unauthorizedDomainInfo.domain}</span>
                  <button
                    type="button"
                    onClick={() => {
                      if (typeof navigator !== 'undefined' && navigator.clipboard) {
                        navigator.clipboard.writeText(unauthorizedDomainInfo.domain);
                        setCopiedDomain(true);
                        setTimeout(() => setCopiedDomain(false), 2500);
                      }
                    }}
                    className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-full text-[11px] font-sans font-medium transition-colors shrink-0 flex items-center gap-1"
                  >
                    {copiedDomain ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                    {copiedDomain ? 'Copiado!' : 'Copiar'}
                  </button>
                </div>
              </div>
              <div className="flex flex-col sm:flex-row gap-2 pt-1">
                <a
                  href={`https://console.firebase.google.com/project/${unauthorizedDomainInfo.projectId}/authentication/settings`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-full bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs transition-colors shadow-xs"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Abrir Firebase Console</span>
                </a>
                <button
                  type="button"
                  onClick={handleContinueWithDemoGoogle}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-full bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 font-medium text-xs transition-colors shadow-xs"
                >
                  <Sparkles className="w-3.5 h-3.5 text-brand-600" />
                  <span>Entrar com Perfil Google</span>
                </button>
              </div>
            </div>
          )}

          {error && !unauthorizedDomainInfo && (
            <div className="mb-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm font-semibold">
              {error}
            </div>
          )}

          {resetSent ? (
            <div className="text-center py-6">
              <div className="w-10 h-10 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto mb-3">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <h4 className="text-sm font-semibold text-slate-900">E-mail de recuperação enviado</h4>
              <p className="text-xs text-slate-500 mt-1">
                Verifique sua caixa de entrada e siga o link para redefinir sua senha.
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
              {mode === 'register' && (
                <div>
                  <label className="block text-sm font-bold text-slate-900 mb-1.5">Nome completo</label>
                  <div className="relative">
                    <User className="w-[18px] h-[18px] text-slate-500 absolute left-4 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Ex: Ana Paula Ribeiro"
                      className="w-full pl-11 pr-4 h-12 text-base text-slate-900 bg-white border-[1.5px] border-slate-300 rounded-[14px] focus:outline-none focus:ring-4 focus:ring-brand-600/15 focus:border-brand-600 transition-shadow"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-sm font-bold text-slate-900 mb-1.5">E-mail</label>
                <div className="relative">
                  <Mail className="w-[18px] h-[18px] text-slate-500 absolute left-4 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="seu.email@empresa.com"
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
                ) : mode === 'register' ? (
                  'Criar minha conta'
                ) : (
                  'Enviar instruções'
                )}
              </button>

              {/* Alternative Google Sign-in button */}
              {mode !== 'reset' && (
                <button
                  type="button"
                  id="btn-google-auth"
                  onClick={handleGoogleLogin}
                  disabled={loading}
                  className="w-full h-[46px] px-[22px] bg-white border-[1.5px] border-slate-300 hover:border-brand-600 text-slate-900 font-bold text-[15px] rounded-full transition-colors flex items-center justify-center gap-2 mt-2 disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {loadingGoogle ? (
                    <div className="w-4 h-4 border-2 border-brand-600 border-t-transparent rounded-full animate-spin" />
                  ) : (
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24">
                      <path
                        fill="#4285F4"
                        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                      />
                    </svg>
                  )}
                  <span>{loadingGoogle ? 'Conectando com o Google...' : 'Continuar com Google'}</span>
                </button>
              )}
            </form>
          )}

          {/* Mode Switcher */}
          <div className="mt-6 pt-4 border-t border-slate-200 text-center text-sm text-slate-600">
            {mode === 'login' && (
              <p>
                Não tem uma conta?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setMode('register');
                  }}
                  className="text-brand-600 font-semibold hover:underline"
                >
                  Cadastre-se grátis
                </button>
              </p>
            )}
            {mode === 'register' && (
              <p>
                Já possui conta?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setMode('login');
                  }}
                  className="text-brand-600 font-semibold hover:underline"
                >
                  Fazer login
                </button>
              </p>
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
