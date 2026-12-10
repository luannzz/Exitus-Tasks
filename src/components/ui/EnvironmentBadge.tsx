import React, { useEffect } from 'react';
import { APP_ENV } from '../../config/appEnv.ts';

const LABELS: Record<string, { text: string; title: string; className: string }> = {
  homolog: {
    text: 'Homologação',
    title: 'Ambiente de homologação: dados de teste, separados do Prisma oficial.',
    className: 'bg-amber-400 text-amber-950',
  },
  emulator: {
    text: 'Emulador local',
    title: 'Firebase Emulator Suite: dados locais e temporários.',
    className: 'bg-violet-600 text-white',
  },
};

/**
 * Selo fixo que identifica ambientes de teste (VITE_APP_ENV = homolog ou
 * emulator) e marca o título da aba. Em produção não renderiza nada.
 */
export const EnvironmentBadge: React.FC = () => {
  const meta = LABELS[APP_ENV];

  useEffect(() => {
    if (!meta) return;
    const prefix = `[${meta.text}] `;
    const apply = () => {
      if (!document.title.startsWith(prefix)) document.title = prefix + document.title;
    };
    apply();
    // Mantém o prefixo se o app trocar o título depois.
    const observer = new MutationObserver(apply);
    const titleEl = document.querySelector('title');
    if (titleEl) observer.observe(titleEl, { childList: true });
    return () => observer.disconnect();
  }, [meta]);

  if (!meta) return null;
  return (
    <div
      role="status"
      title={meta.title}
      className={`fixed bottom-3 left-1/2 -translate-x-1/2 z-[100] px-3 py-1 rounded-full text-[11px] font-extrabold uppercase tracking-wider shadow-lg pointer-events-none select-none ${meta.className}`}
    >
      {meta.text} · dados de teste
    </div>
  );
};
