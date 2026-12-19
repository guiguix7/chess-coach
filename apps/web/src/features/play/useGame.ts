import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type GameDetail } from '../../lib/api';
import { botDelayMs } from '../../lib/botTiming';
import { buildChess } from '../../lib/chess';
import type { PromotionPiece } from './PromotionDialog';

export type GameBusy = 'player' | 'engine' | null;

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : 'Erro inesperado.';
}

export function useGame(gameId: string) {
  const [detail, setDetail] = useState<GameDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<GameBusy>(null);
  const [error, setError] = useState<string | null>(null);

  const seqRef = useRef(0);
  const mountedRef = useRef(true);
  const engineKeyRef = useRef<string | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      seqRef.current += 1;
    };
  }, []);

  const reload = useCallback(async () => {
    const seq = ++seqRef.current;
    setLoading(true);
    try {
      const data = await api.getGame(gameId);
      if (mountedRef.current && seq === seqRef.current) setDetail(data);
    } catch (e) {
      if (mountedRef.current && seq === seqRef.current) setError(messageOf(e));
    } finally {
      if (mountedRef.current && seq === seqRef.current) setLoading(false);
    }
  }, [gameId]);

  useEffect(() => {
    engineKeyRef.current = null;
    setDetail(null);
    setError(null);
    setBusy(null);
    void reload();
  }, [reload]);

  const runEngine = useCallback(
    async (snapshot: GameDetail) => {
      const level = snapshot.game.engine_level;
      if (level == null) return;
      const seq = ++seqRef.current;
      setBusy('engine');
      try {
        // Pausa humana: o bot "pensa" antes de jogar. Cancelável por desfazer/saída.
        await new Promise<void>((resolve) => setTimeout(resolve, botDelayMs(level)));
        if (!mountedRef.current || seq !== seqRef.current) return;
        const chess = buildChess(snapshot.moves.map((move) => move.san));
        const { bestMove } = await api.engineMove(chess.fen(), level);
        if (!mountedRef.current || seq !== seqRef.current) return;
        const promotion = bestMove[4];
        const move = chess.move({
          from: bestMove.slice(0, 2),
          to: bestMove.slice(2, 4),
          ...(promotion ? { promotion } : {}),
        });
        if (!move) throw new Error('O motor retornou um lance ilegal.');
        const response = await api.move(gameId, { san: move.san, by: 'engine' });
        if (!mountedRef.current || seq !== seqRef.current) return;
        setDetail((prev) =>
          prev
            ? { game: response.game, moves: [...prev.moves, response.move], status: response.status }
            : prev,
        );
        setBusy(null);
      } catch (e) {
        if (!mountedRef.current || seq !== seqRef.current) return;
        setError(messageOf(e));
        setBusy(null);
        await reload();
      }
    },
    [gameId, reload],
  );

  // Vez do motor: dispara uma única vez por posição.
  useEffect(() => {
    if (!detail || busy) return;
    if (detail.game.mode !== 'vs-engine') return;
    if (detail.status.over || detail.game.result) return;
    if (detail.status.turn === detail.game.player_color) return;
    const key = `${detail.game.id}:${detail.moves.length}`;
    if (engineKeyRef.current === key) return;
    engineKeyRef.current = key;
    void runEngine(detail);
  }, [detail, busy, runEngine]);

  const playerMove = useCallback(
    async (from: string, to: string, promotion?: PromotionPiece) => {
      if (!detail || busy) return;
      if (detail.game.mode !== 'vs-engine') return;
      if (detail.status.over || detail.game.result) return;
      if (detail.status.turn !== detail.game.player_color) return;

      const chess = buildChess(detail.moves.map((move) => move.san));
      let move;
      try {
        move = chess.move({ from, to, ...(promotion ? { promotion } : {}) });
      } catch {
        return;
      }
      if (!move) return;

      const seq = ++seqRef.current;
      const startedAt = performance.now();
      setBusy('player');
      setError(null);
      try {
        const response = await api.move(gameId, {
          san: move.san,
          by: 'player',
          timeSpentMs: Math.max(0, Math.round(performance.now() - startedAt)),
        });
        if (!mountedRef.current || seq !== seqRef.current) return;
        engineKeyRef.current = null;
        setDetail((prev) =>
          prev
            ? { game: response.game, moves: [...prev.moves, response.move], status: response.status }
            : prev,
        );
        setBusy(null);
      } catch (e) {
        if (!mountedRef.current || seq !== seqRef.current) return;
        setError(messageOf(e));
        setBusy(null);
        await reload();
      }
    },
    [detail, busy, gameId, reload],
  );

  const undo = useCallback(async () => {
    if (!detail || busy) return;
    if (detail.game.result || detail.status.over || detail.moves.length === 0) return;
    const last = detail.moves[detail.moves.length - 1];
    const plies = Math.min(last?.by_side === 'engine' ? 2 : 1, detail.moves.length);
    const seq = ++seqRef.current;
    setBusy('player');
    setError(null);
    try {
      const next = await api.undo(gameId, plies);
      if (!mountedRef.current || seq !== seqRef.current) return;
      engineKeyRef.current = null;
      setDetail(next);
      setBusy(null);
    } catch (e) {
      if (!mountedRef.current || seq !== seqRef.current) return;
      setError(messageOf(e));
      setBusy(null);
    }
  }, [detail, busy, gameId]);

  const resign = useCallback(async () => {
    if (!detail || busy || detail.game.result || detail.status.over) return;
    const seq = ++seqRef.current;
    setBusy('player');
    setError(null);
    try {
      const result = detail.game.player_color === 'w' ? '0-1' : '1-0';
      const game = await api.setResult(gameId, { result, reason: 'resignation' });
      if (!mountedRef.current || seq !== seqRef.current) return;
      setDetail((prev) =>
        prev
          ? {
              ...prev,
              game,
              status: { ...prev.status, over: true, result: game.result, reason: 'resignation' },
            }
          : prev,
      );
      setBusy(null);
    } catch (e) {
      if (!mountedRef.current || seq !== seqRef.current) return;
      setError(messageOf(e));
      setBusy(null);
    }
  }, [detail, busy, gameId]);

  const claimDraw = useCallback(async () => {
    if (!detail || busy || detail.game.result || detail.status.over || !detail.status.canClaimDraw) return;
    const seq = ++seqRef.current;
    const reason = detail.status.claimReasons.includes('threefold') ? 'threefold-claim' : 'fifty-move-claim';
    setBusy('player');
    setError(null);
    try {
      const game = await api.setResult(gameId, { result: '1/2-1/2', reason });
      if (!mountedRef.current || seq !== seqRef.current) return;
      setDetail((prev) =>
        prev
          ? { ...prev, game, status: { ...prev.status, over: true, result: '1/2-1/2', reason } }
          : prev,
      );
      setBusy(null);
    } catch (e) {
      if (!mountedRef.current || seq !== seqRef.current) return;
      setError(messageOf(e));
      setBusy(null);
    }
  }, [detail, busy, gameId]);

  const retry = useCallback(async () => {
    engineKeyRef.current = null;
    setError(null);
    await reload();
  }, [reload]);

  const clearError = useCallback(() => setError(null), []);

  return {
    detail,
    loading,
    busy,
    error,
    playerMove,
    undo,
    resign,
    claimDraw,
    retry,
    clearError,
  };
}
