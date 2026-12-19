import { useMemo } from 'react';
import type { TrainingLesson } from '../../lib/api';
import { Board } from '../play/Board';
import { getTheme, loadThemeId } from '../play/themes';

interface LessonsTabProps {
  lessons: TrainingLesson[];
}

const AREAS: { id: TrainingLesson['area']; label: string; description: string }[] = [
  {
    id: 'estrategia',
    label: 'Estratégia',
    description: 'Princípios de estrutura, planos e posicionamento para aplicar em qualquer partida.',
  },
  {
    id: 'final',
    label: 'Finais',
    description: 'Métodos e empates teóricos essenciais para converter e salvar posições.',
  },
];

export function LessonsTab({ lessons }: LessonsTabProps) {
  const theme = useMemo(() => getTheme(loadThemeId()), []);

  return (
    <div className="space-y-8">
      {AREAS.map((area) => {
        const items = lessons.filter((lesson) => lesson.area === area.id);
        if (items.length === 0) return null;
        return (
          <section key={area.id} aria-label={area.label}>
            <p className="eyebrow">{area.label}</p>
            <h2 className="display mt-1 text-2xl text-sand-50">
              {area.id === 'estrategia' ? 'Estratégia' : 'Fundamentos de final'}
            </h2>
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-sage-300">{area.description}</p>
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              {items.map((lesson) => (
                <article key={lesson.id} className="card p-5">
                  <h3 className="display text-lg text-sand-50">{lesson.title}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-sage-300">{lesson.summary}</p>
                  <ul className="mt-3 space-y-1.5 text-sm leading-relaxed text-sage-200">
                    {lesson.points.map((point) => (
                      <li key={point} className="flex gap-2">
                        <span
                          className="mt-2 h-1 w-1 shrink-0 rounded-full bg-amber-400"
                          aria-hidden="true"
                        />
                        <span>{point}</span>
                      </li>
                    ))}
                  </ul>
                  {lesson.exampleFen && (
                    <figure className="mt-4">
                      <div className="mx-auto w-full max-w-[300px]">
                        <Board
                          fen={lesson.exampleFen}
                          orientation="white"
                          playerColor="w"
                          interactive={false}
                          onMove={() => undefined}
                          theme={theme}
                          showCoordinates={false}
                        />
                      </div>
                      <figcaption className="mt-2 text-center text-[11px] text-sage-500">
                        Exemplo: rei à frente do peão, com casas-chave a conquistar.
                      </figcaption>
                    </figure>
                  )}
                </article>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
