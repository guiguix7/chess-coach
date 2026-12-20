import { useEffect, useRef } from 'react';

/**
 * Navegação por setas do teclado: ← volta um lance, → avança um lance.
 * Ignora campos de texto e combinações com Alt/Ctrl/Meta.
 */
export function usePlyKeys(onPrev: () => void, onNext: () => void, enabled = true) {
  const handlers = useRef({ onPrev, onNext });
  handlers.current = { onPrev, onNext };

  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }
      event.preventDefault();
      if (event.key === 'ArrowLeft') handlers.current.onPrev();
      else handlers.current.onNext();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [enabled]);
}
