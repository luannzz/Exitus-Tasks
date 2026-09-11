import React, { useEffect, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext.tsx';
import { AuthModal } from './AuthModal.tsx';
import {
  oauthAuthorizeApiService,
  parseOAuthAuthorizeParamsFromLocation,
  OAuthAuthorizeDetails,
  OAuthAuthorizeParams,
} from '../../services/oauthAuthorizeApiService.ts';
import { CheckCircle2, ShieldCheck, AlertTriangle } from 'lucide-react';

/**
 * Tela de login + consentimento OAuth (Etapa 4), montada em /authorize.
 * Reutiliza AuthContext/AuthModal — o mesmo Firebase Auth e a mesma tela de
 * login usados pelo restante do app — em vez de duplicar autenticação.
 * O Firebase ID Token nunca é exposto ao cliente OAuth: ele só trafega entre
 * este componente e o próprio backend, via oauthAuthorizeApiService.
 */
export const OAuthAuthorizePage: React.FC = () => {
  const { user, loading: authLoading } = useAuth();
  const [params] = useState<OAuthAuthorizeParams>(() =>
    parseOAuthAuthorizeParamsFromLocation(window.location.search)
  );
  const [details, setDetails] = useState<OAuthAuthorizeDetails | null>(null);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [deciding, setDeciding] = useState<'approve' | 'deny' | null>(null);

  useEffect(() => {
    if (!user || !params.clientId || !params.redirectUri) return;
    let cancelled = false;
    setLoadingDetails(true);
    setLoadError(null);

    oauthAuthorizeApiService
      .fetchDetails(params)
      .then(result => {
        if (cancelled) return;
        if (result.redirectUrl) {
          window.location.href = result.redirectUrl;
          return;
        }
        if (result.error) {
          setLoadError(result.errorDescription || 'Não foi possível validar esta solicitação de autorização.');
          return;
        }
        setDetails(result.details ?? null);
      })
      .catch(err => {
        if (!cancelled) setLoadError(err.message || 'Erro ao carregar os detalhes da autorização.');
      })
      .finally(() => {
        if (!cancelled) setLoadingDetails(false);
      });

    return () => {
      cancelled = true;
    };
  }, [user, params]);

  const handleDecision = async (approve: boolean) => {
    setDeciding(approve ? 'approve' : 'deny');
    setLoadError(null);
    try {
      const result = await oauthAuthorizeApiService.submitDecision(params, approve);
      if (result.redirectUrl) {
        window.location.href = result.redirectUrl;
        return;
      }
      setLoadError(result.errorDescription || 'Não foi possível concluir a autorização.');
    } catch (err: any) {
      setLoadError(err.message || 'Erro ao processar sua decisão.');
    } finally {
      setDeciding(null);
    }
  };

  if (authLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="w-8 h-8 rounded-full border-3 border-indigo-200 border-t-indigo-600 animate-spin" />
      </div>
    );
  }

  // Não permite autorização sem autenticação: reutiliza a mesma tela de
  // login do restante do app (AuthModal), sem duplicar lógica de auth.
  if (!user) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-100 via-indigo-50/40 to-slate-100 flex items-center justify-center p-4">
        <AuthModal isOpen={true} />
      </div>
    );
  }

  if (!params.clientId || !params.redirectUri) {
    return (
      <ErrorCard title="Solicitação de autorização inválida">
        Faltam parâmetros obrigatórios (client_id, redirect_uri) para processar esta solicitação OAuth.
      </ErrorCard>
    );
  }

  if (loadingDetails) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="w-8 h-8 rounded-full border-3 border-indigo-200 border-t-indigo-600 animate-spin" />
      </div>
    );
  }

  if (loadError) {
    return <ErrorCard title="Não foi possível continuar">{loadError}</ErrorCard>;
  }

  if (!details) {
    return null;
  }

  const scopes = details.scope ? details.scope.split(' ').filter(Boolean) : [];

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-100 via-indigo-50/40 to-slate-100 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-xl border border-slate-200 p-8">
        <div className="w-12 h-12 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shadow-lg shadow-indigo-200 mb-5">
          <ShieldCheck className="w-7 h-7" />
        </div>

        <h1 className="text-xl font-bold text-slate-900">Autorizar acesso</h1>
        <p className="text-sm text-slate-600 mt-2 leading-relaxed">
          <span className="font-semibold text-slate-900">{details.clientName}</span> está solicitando acesso à sua
          conta do TaskFlow, conectada como{' '}
          <span className="font-medium text-slate-900">{details.userEmail}</span>.
        </p>

        {scopes.length > 0 && (
          <div className="mt-4 bg-slate-50 border border-slate-200 rounded-xl p-3">
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">
              Este aplicativo poderá:
            </p>
            <ul className="space-y-1.5">
              {scopes.map(scope => (
                <li key={scope} className="flex items-center gap-2 text-sm text-slate-700">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                  {scope}
                </li>
              ))}
            </ul>
          </div>
        )}

        <p className="text-xs text-slate-400 mt-4">
          Se você não reconhece este aplicativo, recuse a solicitação abaixo.
        </p>

        <div className="flex gap-3 mt-6">
          <button
            type="button"
            onClick={() => handleDecision(false)}
            disabled={deciding !== null}
            className="flex-1 py-2.5 px-4 rounded-xl border border-slate-300 text-slate-700 font-semibold text-sm hover:bg-slate-50 disabled:opacity-50 transition-colors"
          >
            {deciding === 'deny' ? 'Recusando...' : 'Recusar'}
          </button>
          <button
            type="button"
            onClick={() => handleDecision(true)}
            disabled={deciding !== null}
            className="flex-1 py-2.5 px-4 rounded-xl bg-indigo-600 text-white font-semibold text-sm hover:bg-indigo-700 disabled:opacity-50 transition-colors"
          >
            {deciding === 'approve' ? 'Autorizando...' : 'Autorizar'}
          </button>
        </div>
      </div>
    </div>
  );
};

const ErrorCard: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <div className="min-h-screen bg-gradient-to-br from-slate-100 via-indigo-50/40 to-slate-100 flex items-center justify-center p-4">
    <div className="w-full max-w-md bg-white rounded-2xl shadow-xl border border-slate-200 p-8">
      <div className="w-12 h-12 rounded-2xl bg-red-100 text-red-600 flex items-center justify-center mb-5">
        <AlertTriangle className="w-7 h-7" />
      </div>
      <h1 className="text-xl font-bold text-slate-900">{title}</h1>
      <p className="text-sm text-slate-600 mt-2 leading-relaxed">{children}</p>
    </div>
  </div>
);
