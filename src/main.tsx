import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import { OAuthAuthorizeRoute } from './components/auth/OAuthAuthorizeRoute.tsx';
import { PasswordResetPage } from './components/auth/PasswordResetPage.tsx';
import { EnvironmentBadge } from './components/ui/EnvironmentBadge.tsx';
import './index.css';

// /authorize é a tela de login + consentimento OAuth (Etapa 4). Sem um
// router no app, distinguimos pela rota antes de montar a árvore React —
// App.tsx permanece intocado para todas as demais rotas.
const isOAuthAuthorizeRoute = window.location.pathname === '/authorize';
// /redefinir-senha recebe o link de redefinição de senha enviado pelo
// Firebase (URL de ação personalizada configurada no Firebase Console).
const isPasswordResetRoute = window.location.pathname === '/redefinir-senha';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isOAuthAuthorizeRoute ? <OAuthAuthorizeRoute /> : isPasswordResetRoute ? <PasswordResetPage /> : <App />}
    <EnvironmentBadge />
  </StrictMode>,
);
