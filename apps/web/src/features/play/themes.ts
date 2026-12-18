export interface BoardTheme {
  id: string;
  name: string;
  light: string;
  dark: string;
}

export const BOARD_THEMES: readonly BoardTheme[] = [
  { id: 'sage', name: 'Sálvia', light: '#e8e2d3', dark: '#6d7a70' },
  { id: 'walnut', name: 'Nogueira', light: '#ecd9bb', dark: '#9a6b45' },
  { id: 'slate', name: 'Ardósia', light: '#d9dfe2', dark: '#5f6e77' },
  { id: 'moss', name: 'Musgo', light: '#e2e6d3', dark: '#5c705b' },
];

const STORAGE_KEY = 'chesscoach:boardTheme';

export function loadThemeId(): string {
  try {
    return localStorage.getItem(STORAGE_KEY) ?? 'sage';
  } catch {
    return 'sage';
  }
}

export function saveThemeId(id: string): void {
  try {
    localStorage.setItem(STORAGE_KEY, id);
  } catch {
    // Armazenamento local indisponível: preferência vale só para esta sessão.
  }
}

export function getTheme(id: string): BoardTheme {
  return BOARD_THEMES.find((theme) => theme.id === id) ?? BOARD_THEMES[0]!;
}
