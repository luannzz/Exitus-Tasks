import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import { OAuthAuthorizeRoute } from './components/auth/OAuthAuthorizeRoute.tsx';
import './index.css';

// /authorize é a tela de login + consentimento OAuth (Etapa 4). Sem um
// router no app, distinguimos pela rota antes de montar a árvore React —
// App.tsx permanece intocado para todas as demais rotas.
const isOAuthAuthorizeRoute = window.location.pathname === '/authorize';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isOAuthAuthorizeRoute ? <OAuthAuthorizeRoute /> : <App />}
  </StrictMode>,
);
