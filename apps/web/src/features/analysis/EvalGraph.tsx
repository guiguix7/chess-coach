import type { MouseEvent } from 'react';
import type { PositionEval } from '../../lib/api';
import { winPercentEval } from './labels';

interface EvalGraphProps {
  evaluations: { ply: number; evalWhite: PositionEval }[];
  selectedPly: number;
  criticalPlies?: number[];
  onSelect: (ply: number) => void;
}

const WIDTH = 600;
const HEIGHT = 140;
const PAD_X = 10;
const PAD_Y = 12;

export function EvalGraph({ evaluations, selectedPly, criticalPlies = [], onSelect }: EvalGraphProps) {
  if (evaluations.length === 0) return null;
  const maxPly = Math.max(1, evaluations[evaluations.length - 1]!.ply);
  const xFor = (ply: number) => PAD_X + (ply / maxPly) * (WIDTH - 2 * PAD_X);
  const yFor = (value: PositionEval) =>
    PAD_Y + (1 - winPercentEval(value) / 100) * (HEIGHT - 2 * PAD_Y);

  const points = evaluations.map((entry) => ({
    x: xFor(entry.ply),
    y: yFor(entry.evalWhite),
    ply: entry.ply,
  }));
  const line = points.map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(' ');
  const first = points[0]!;
  const last = points[points.length - 1]!;
  const area = `${line} L ${last.x.toFixed(1)} ${HEIGHT - PAD_Y} L ${first.x.toFixed(1)} ${HEIGHT - PAD_Y} Z`;

  const selectedEntry = evaluations.find((entry) => entry.ply === selectedPly);
  const selectedPoint = selectedEntry
    ? { x: xFor(selectedPly), y: yFor(selectedEntry.evalWhite) }
    : null;

  const handleClick = (event: MouseEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width === 0) return;
    const fraction = (event.clientX - rect.left) / rect.width;
    const drawable = 1 - (2 * PAD_X) / WIDTH;
    const normalized = Math.max(0, Math.min(1, (fraction - PAD_X / WIDTH) / drawable));
    onSelect(Math.round(normalized * maxPly));
  };

  const critical = new Set(criticalPlies);

  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      className="h-36 w-full cursor-pointer select-none"
      role="img"
      aria-label="Gráfico de avaliação: expectativa de vitória das brancas ao longo da partida. Clique para navegar."
      onClick={handleClick}
    >
      {[0.25, 0.5, 0.75].map((ratio) => {
        const y = PAD_Y + ratio * (HEIGHT - 2 * PAD_Y);
        return (
          <line
            key={ratio}
            x1={PAD_X}
            x2={WIDTH - PAD_X}
            y1={y}
            y2={y}
            stroke={ratio === 0.5 ? 'rgb(135 148 138 / 0.45)' : 'rgb(48 58 50 / 0.55)'}
            strokeDasharray={ratio === 0.5 ? undefined : '3 5'}
            strokeWidth="1"
          />
        );
      })}
      <path d={area} fill="rgb(214 164 86 / 0.14)" />
      <path
        d={line}
        fill="none"
        stroke="var(--color-amber-400)"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {points
        .filter((point) => critical.has(point.ply))
        .map((point) => (
          <circle
            key={`critical-${point.ply}`}
            cx={point.x}
            cy={point.y}
            r="3"
            fill="var(--color-rust-400)"
          />
        ))}
      {selectedPoint && (
        <>
          <line
            x1={selectedPoint.x}
            x2={selectedPoint.x}
            y1={PAD_Y}
            y2={HEIGHT - PAD_Y}
            stroke="rgb(244 239 228 / 0.35)"
            strokeWidth="1"
          />
          <circle
            cx={selectedPoint.x}
            cy={selectedPoint.y}
            r="5"
            fill="var(--color-sand-50)"
            stroke="var(--color-amber-500)"
            strokeWidth="2"
          />
        </>
      )}
    </svg>
  );
}
