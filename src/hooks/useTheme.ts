import { useCallback, useEffect, useState } from 'react';

/**
 * Tema da interface (claro/escuro). A escolha fica no navegador
 * (localStorage 'prisma:tema') e vira o atributo data-theme do <html>, que
 * troca os valores dos tokens (src/styles/tokens.css). O index.html aplica a
 * escolha salva antes da primeira pintura, para não piscar.
 */
export type Theme = 'light' | 'dark';

const STORAGE_KEY = 'prisma:tema';
const EVENT = 'prisma:tema-alterado';

function readTheme(): Theme {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

export function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // Sem localStorage (modo privado restrito): vale só nesta aba.
  }
  window.dispatchEvent(new Event(EVENT));
}

export function useTheme() {
  const [theme, setTheme] = useState<Theme>(readTheme);

  useEffect(() => {
    const sync = () => setTheme(readTheme());
    // Outra aba mudou a escolha: acompanha.
    const onStorage = (e: StorageEvent) => {
      if (e.key !== STORAGE_KEY) return;
      if (e.newValue === 'dark' || e.newValue === 'light') {
        document.documentElement.dataset.theme = e.newValue;
      }
      sync();
    };
    window.addEventListener(EVENT, sync);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const toggleTheme = useCallback(() => {
    applyTheme(readTheme() === 'dark' ? 'light' : 'dark');
  }, []);

  return { theme, toggleTheme, setTheme: applyTheme };
}
