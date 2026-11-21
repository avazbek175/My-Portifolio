import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';

import { ThemeContext, type Theme } from './ThemeContext';

const STORAGE_KEY = 'portfolio-theme';

const parseHex = (value: string): [number, number, number] | null => {
  const raw = value.trim().replace('#', '');
  const full = raw.length === 3 ? raw.split('').map((char) => char + char).join('') : raw;
  if (!/^[0-9a-f]{6}$/i.test(full)) return null;
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
};

const relativeLuminance = ([r, g, b]: [number, number, number]): number => {
  const channel = (value: number) => {
    const normalized = value / 255;
    return normalized <= 0.03928
      ? normalized / 12.92
      : Math.pow((normalized + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
};

const toHex = ([r, g, b]: [number, number, number]): string =>
  `#${[r, g, b].map((value) => Math.round(value).toString(16).padStart(2, '0')).join('')}`;

const darken = (rgb: [number, number, number], amount: number): [number, number, number] =>
  rgb.map((value) => value * (1 - amount)) as [number, number, number];

const readStoredTheme = (): Theme | null => {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY);
    return value === 'dark' || value === 'light' ? value : null;
  } catch {
    return null;
  }
};

const systemTheme = (): Theme =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: light)').matches
    ? 'light'
    : 'dark';

const initialTheme = (defaultTheme: Theme): Theme => {
  if (typeof window === 'undefined') return defaultTheme;
  return readStoredTheme() ?? (defaultTheme === 'light' ? 'light' : systemTheme());
};

export const ThemeProvider = ({
  children,
  defaultTheme = 'dark',
  accentColor = '#4ade80',
  fontFamily,
}: {
  children: ReactNode;
  defaultTheme?: Theme;
  accentColor?: string;
  fontFamily?: string;
}) => {
  const [theme, setThemeState] = useState<Theme>(() => initialTheme(defaultTheme));

  useEffect(() => {
    if (readStoredTheme()) return;
    const next = defaultTheme === 'light' ? 'light' : systemTheme();
    queueMicrotask(() => setThemeState(next));
  }, [defaultTheme]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    document.documentElement.classList.toggle('dark', theme === 'dark');
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute(
      'content',
      theme === 'dark' ? '#080b0d' : '#f5f6f2',
    );
  }, [theme]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const rgb = parseHex(accentColor) ?? [74, 222, 128];
    const root = document.documentElement;
    root.style.setProperty('--brand', toHex(rgb));
    root.style.setProperty('--brand-strong', toHex(darken(rgb, 0.42)));
    root.style.setProperty('--brand-ink', relativeLuminance(rgb) > 0.42 ? '#07100b' : '#ffffff');
    if (fontFamily) root.style.setProperty('--font-display', fontFamily);
  }, [accentColor, fontFamily]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia || readStoredTheme()) return;
    const media = window.matchMedia('(prefers-color-scheme: light)');
    const onChange = (event: MediaQueryListEvent) => setThemeState(event.matches ? 'light' : 'dark');
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  const setTheme = useCallback((next: Theme) => {
    setThemeState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      return;
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((current) => {
      const next = current === 'dark' ? 'light' : 'dark';
      try {
        window.localStorage.setItem(STORAGE_KEY, next);
      } catch {
        return next;
      }
      return next;
    });
  }, []);

  const value = useMemo(() => ({ theme, setTheme, toggleTheme }), [theme, setTheme, toggleTheme]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};
