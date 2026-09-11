import React from 'react';
import { AuthProvider } from '../../contexts/AuthContext.tsx';
import { NotificationProvider } from '../../contexts/NotificationContext.tsx';
import { OAuthAuthorizePage } from './OAuthAuthorizePage.tsx';

/**
 * Ponto de entrada de /authorize. Monta apenas o AuthProvider (Firebase Auth
 * existente) e o NotificationProvider (usado pelo AuthModal reaproveitado) —
 * sem o WorkspaceProvider, já que esta página não precisa carregar
 * workspaces/projetos/tarefas.
 */
export const OAuthAuthorizeRoute: React.FC = () => (
  <AuthProvider>
    <NotificationProvider>
      <OAuthAuthorizePage />
    </NotificationProvider>
  </AuthProvider>
);
