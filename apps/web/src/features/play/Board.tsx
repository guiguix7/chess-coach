import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Chess, type Square } from 'chess.js';
import {
  Chessboard,
  type Arrow,
  type PieceDropHandlerArgs,
  type SquareHandlerArgs,
} from 'react-chessboard';
import type { PlayerColor } from '../../lib/api';
import { PromotionDialog, type PromotionPiece } from './PromotionDialog';
import type { BoardTheme } from './themes';

interface BoardProps {
  fen: string;
  orientation: 'white' | 'black';
  playerColor: PlayerColor;
  interactive: boolean;
  onMove: (from: string, to: string, promotion?: PromotionPiece) => void;
  lastMoveUci?: string | null;
  theme: BoardTheme;
  showCoordinates: boolean;
}

interface PendingPromotion {
  from: string;
  to: string;
  color: PlayerColor;
}

const EMPTY_DOT = 'radial-gradient(circle at center, rgb(10 13 11 / 0.38) 0 16%, transparent 18%)';
const CAPTURE_RING = 'inset 0 0 0 4px rgb(214 164 86 / 0.85)';

export function Board({
  fen,
  orientation,
  playerColor,
  interactive,
  onMove,
  lastMoveUci,
  theme,
  showCoordinates,
}: BoardProps) {
  const [selected, setSelected] = useState<string | null>(null);
  const [promotion, setPromotion] = useState<PendingPromotion | null>(null);
  const [arrows, setArrows] = useState<Arrow[]>([]);

  const chess = useMemo(() => {
    try {
      return new Chess(fen);
    } catch {
      return new Chess();
    }
  }, [fen]);

  useEffect(() => {
    setSelected(null);
    setArrows([]);
  }, [fen]);

  useEffect(() => {
    if (!interactive) {
      setSelected(null);
      setPromotion(null);
    }
  }, [interactive]);

  useEffect(() => {
    if (!promotion) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPromotion(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [promotion]);

  const legalMoves = useMemo(() => {
    if (!selected) return [];
    try {
      return chess.moves({ square: selected as Square, verbose: true });
    } catch {
      return [];
    }
  }, [chess, selected]);

  const legalTargets = useMemo(
    () => new Map(legalMoves.map((move) => [move.to, move])),
    [legalMoves],
  );

  const checkSquare = useMemo(() => {
    if (!chess.inCheck()) return null;
    const turn = chess.turn();
    for (const row of chess.board()) {
      for (const cell of row) {
        if (cell && cell.type === 'k' && cell.color === turn) return cell.square;
      }
    }
    return null;
  }, [chess]);

  const squareStyles = useMemo<Record<string, CSSProperties>>(() => {
    const styles: Record<string, CSSProperties> = {};
    const merge = (square: string, style: CSSProperties) => {
      styles[square] = { ...styles[square], ...style };
    };

    if (lastMoveUci && lastMoveUci.length >= 4) {
      merge(lastMoveUci.slice(0, 2), { backgroundColor: 'rgb(229 185 115 / 0.30)' });
      merge(lastMoveUci.slice(2, 4), { backgroundColor: 'rgb(229 185 115 / 0.30)' });
    }
    if (checkSquare) {
      merge(checkSquare, {
        boxShadow: 'inset 0 0 0 3px rgb(201 111 95 / 0.9), inset 0 0 26px rgb(201 111 95 / 0.55)',
      });
    }
    if (selected) {
      merge(selected, { boxShadow: 'inset 0 0 0 3px rgb(240 207 152 / 0.95)' });
    }
    for (const [target, move] of legalTargets) {
      if (target === selected) continue;
      const isCapture = Boolean(move.captured) || move.flags.includes('e');
      merge(target, isCapture ? { boxShadow: CAPTURE_RING } : { backgroundImage: EMPTY_DOT });
    }
    return styles;
  }, [lastMoveUci, checkSquare, selected, legalTargets]);

  const attemptMove = (from: string, to: string): boolean => {
    if (!interactive || chess.turn() !== playerColor) return false;
    const candidates = chess
      .moves({ square: from as Square, verbose: true })
      .filter((move) => move.to === to);
    if (candidates.length === 0) return false;
    if (candidates.some((move) => move.promotion)) {
      setSelected(null);
      setPromotion({ from, to, color: chess.turn() });
      return false;
    }
    setSelected(null);
    onMove(from, to);
    return true;
  };

  const handleSquareClick = ({ piece, square }: SquareHandlerArgs) => {
    if (!interactive || promotion) return;
    if (selected) {
      if (square === selected) {
        setSelected(null);
        return;
      }
      if (legalTargets.has(square as Square)) {
        attemptMove(selected, square);
        return;
      }
    }
    if (piece && piece.pieceType.startsWith(playerColor) && chess.turn() === playerColor) {
      setSelected(square);
    } else {
      setSelected(null);
    }
  };

  const handlePieceDrop = ({ sourceSquare, targetSquare }: PieceDropHandlerArgs): boolean => {
    if (!interactive || promotion || !targetSquare) return false;
    return attemptMove(sourceSquare, targetSquare);
  };

  const choosePromotion = (piece: PromotionPiece) => {
    if (!promotion) return;
    const { from, to } = promotion;
    setPromotion(null);
    onMove(from, to, piece);
  };

  return (
    <div
      className="relative w-full select-none"
      title="Botão direito: segure e arraste para desenhar setas no tabuleiro"
    >
      <Chessboard
        options={{
          id: 'chesscoach-board',
          position: fen,
          boardOrientation: orientation,
          darkSquareStyle: { backgroundColor: theme.dark },
          lightSquareStyle: { backgroundColor: theme.light },
          squareStyles,
          dropSquareStyle: { boxShadow: 'inset 0 0 0 3px rgb(240 207 152 / 0.85)' },
          boardStyle: {
            borderRadius: '0.75rem',
            overflow: 'hidden',
            boxShadow: '0 30px 70px -35px rgb(0 0 0 / 0.9)',
          },
          showNotation: showCoordinates,
          squareStyle: { transition: 'background-color 180ms ease, box-shadow 160ms ease' },
          animationDurationInMs: 220,
          showAnimations: true,
          allowDragging: interactive,
          allowDragOffBoard: false,
          allowDrawingArrows: true,
          arrows,
          onArrowsChange: ({ arrows: next }) => setArrows(next),
          clearArrowsOnPositionChange: true,
          canDragPiece: ({ piece }) =>
            interactive &&
            !promotion &&
            chess.turn() === playerColor &&
            piece.pieceType.startsWith(playerColor),
          onPieceDrop: handlePieceDrop,
          onSquareClick: handleSquareClick,
        }}
      />
      {promotion && (
        <PromotionDialog
          color={promotion.color}
          onSelect={choosePromotion}
          onCancel={() => setPromotion(null)}
        />
      )}
    </div>
  );
}
