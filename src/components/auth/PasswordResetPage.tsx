import React, { useEffect, useState } from 'react';
import { authService } from '../../firebase/authService.ts';
import { LogoMark } from '../ui/Logo.tsx';
import { FormasDeFundo } from '../ui/Conexoes.tsx';
import { AlertTriangle, CheckCircle2, Lock } from 'lucide-react';

const MIN_PASSWORD_LENGTH = 6;

/**
 * Página de redefinição de senha, montada em /redefinir-senha. Substitui a
 * página padrão do Firebase: o link do e-mail ("URL de ação personalizada" no
 * Firebase Console) traz ?mode=resetPassword&oobCode=..., e a validação do
 * código e a troca de senha continuam sendo feitas pelo Firebase Auth.
 */
export const PasswordResetPage: React.FC = () => {
  // Lido uma única vez; em seguida o código é retirado da URL para não ficar
  // no histórico do navegador.
  const [params] = useState(() => {
    const search = new URLSearchParams(window.location.search);
    return { mode: search.get('mode'), oobCode: search.get('oobCode') };
  });

  const [status, setStatus] = useState<'checking' | 'ready' | 'invalid' | 'done'>('checking');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    window.history.replaceState({}, document.title, window.location.pathname);

    if (params.mode !== 'resetPassword' || !params.oobCode) {
      setError('Este link é inválido. Solicite um novo link na tela de login.');
      setStatus('invalid');
      return;
    }

    let cancelled = false;
    authService
      .verifyPasswordResetCode(params.oobCode)
      .then((accountEmail) => {
        if (cancelled) return;
        setEmail(accountEmail);
        setStatus('ready');
      })
      .catch((err: any) => {
        if (cancelled) return;
        setError(err.message || 'Não foi possível validar o link.');
        setStatus('invalid');
      });
    return () => {
      cancelled = true;
    };
  }, [params]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(`A senha deve conter no mínimo ${MIN_PASSWORD_LENGTH} caracteres.`);
      return;
    }
    if (password !== confirmation) {
      setError('As senhas não coincidem.');
      return;
    }

    setSaving(true);
    try {
      await authService.confirmPasswordReset(params.oobCode!, password);
      setStatus('done');
    } catch (err: any) {
      setError(err.message || 'Não foi possível definir a senha. Tente novamente.');
    } finally {
      setSaving(false);
    }
  };

  const inputClass =
    'w-full pl-11 pr-4 h-12 text-base text-slate-900 bg-white border-[1.5px] border-slate-300 rounded-[14px] focus:outline-none focus:ring-4 focus:ring-brand-600/15 focus:border-brand-600 transition-shadow';
  const primaryButtonClass =
    'w-full h-[46px] px-[22px] bg-brand-600 hover:bg-brand-700 text-white font-bold text-[15px] rounded-full shadow-acao hover:-translate-y-px transition-all';

  return (
    <div className="relative min-h-screen flex items-center justify-center p-4">
      <FormasDeFundo />
      <div className="w-full max-w-md my-auto bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden relative">
        <div className="p-8 pb-6 text-center border-b border-slate-200 bg-white">
          <LogoMark size="lg" rounded="xl" className="mx-auto mb-3 shadow-[0_4px_6px_-1px_var(--color-prisma-200),0_2px_4px_-2px_var(--color-prisma-200)]" />
          <h2 className="text-[28px] leading-[1.2] font-bold text-slate-900 tracking-[-0.015em]">Prisma</h2>
          <p className="text-[15px] text-slate-600 mt-1.5 leading-snug">Defina sua nova senha de acesso.</p>
        </div>

        <div className="p-8 pt-6">
          {status === 'checking' && (
            <div className="py-6 flex flex-col items-center">
              <div className="w-8 h-8 rounded-full border-3 border-brand-100 border-t-brand-600 animate-spin" />
              <p className="text-sm text-slate-600 font-medium mt-3">Validando o link...</p>
            </div>
          )}

          {status === 'invalid' && (
            <div className="text-center py-4">
              <div className="w-10 h-10 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center mx-auto mb-3">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <h4 className="text-sm font-semibold text-slate-900">Link indisponível</h4>
              <p className="text-xs text-slate-500 mt-1">{error}</p>
              <a href="/" className={`${primaryButtonClass} mt-6 inline-flex items-center justify-center`}>
                Voltar para o Login
              </a>
            </div>
          )}

          {status === 'done' && (
            <div className="text-center py-4">
              <div className="w-10 h-10 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto mb-3">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <h4 className="text-sm font-semibold text-slate-900">Senha definida com sucesso</h4>
              <p className="text-xs text-slate-500 mt-1">Agora você já pode entrar no Prisma com seu e-mail e a nova senha.</p>
              <a href="/" className={`${primaryButtonClass} mt-6 inline-flex items-center justify-center`}>
                Entrar no Prisma
              </a>
            </div>
          )}

          {status === 'ready' && (
            <form onSubmit={handleSubmit} className="space-y-4">
              {error && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm font-semibold">
                  {error}
                </div>
              )}

              <p className="text-sm text-slate-600">
                Conta: <strong className="text-slate-900">{email}</strong>
              </p>

              {/* Campo oculto para gerenciadores de senha associarem a senha à conta */}
              <input type="email" value={email} autoComplete="username" readOnly hidden />

              <div>
                <label className="block text-sm font-bold text-slate-900 mb-1.5">Nova senha</label>
                <div className="relative">
                  <Lock className="w-[18px] h-[18px] text-slate-500 absolute left-4 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    required
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={`Mínimo de ${MIN_PASSWORD_LENGTH} caracteres`}
                    className={inputClass}
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-bold text-slate-900 mb-1.5">Confirmar nova senha</label>
                <div className="relative">
                  <Lock className="w-[18px] h-[18px] text-slate-500 absolute left-4 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    required
                    autoComplete="new-password"
                    value={confirmation}
                    onChange={(e) => setConfirmation(e.target.value)}
                    placeholder="Repita a nova senha"
                    className={inputClass}
                  />
                </div>
              </div>

              <button type="submit" disabled={saving} className={`${primaryButtonClass} mt-2`}>
                {saving ? 'Salvando...' : 'Salvar nova senha'}
              </button>
            </form>
          )}

          <div className="mt-6 pt-4 border-t border-slate-200 text-center text-sm text-slate-600">
            <p>Acesso exclusivo para contas @px.com.br. Precisa de acesso? Fale com o administrador do Prisma.</p>
          </div>
        </div>
      </div>
    </div>
  );
};
