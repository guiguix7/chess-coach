import type { Db } from '../db.js';

export interface Achievement {
  id: string;
  title: string;
  description: string;
  progress: number;
  target: number;
  unlocked: boolean;
}

export interface HealthyGoal {
  id: string;
  title: string;
  description: string;
  progress: number;
  target: number;
  done: boolean;
}

export interface HealthyGamification {
  achievements: {
    disclaimer: string;
    unlocked: number;
    total: number;
    items: Achievement[];
  };
  healthyGoals: {
    disclaimer: string;
    weekStart: string;
    weekEnd: string;
    items: HealthyGoal[];
  };
}

const DAY_MS = 86_400_000;

/**
 * Marcos e metas semanais derivados apenas de dados reais. Sem pontos, ranking,
 * recompensa artificial, perda de progresso ou cobrança por inatividade.
 */
export function buildHealthyGamification(db: Db, now: Date = new Date()): HealthyGamification {
  const nowIso = now.toISOString();
  const totals = db
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM games WHERE result IS NOT NULL AND result <> '*' AND updated_at <= ?) AS finished_games,
         (SELECT COUNT(*) FROM analyses WHERE status = 'done' AND created_at <= ?) AS done_analyses,
         (SELECT COUNT(*) FROM game_reports WHERE created_at <= ?) AS reports,
         (SELECT COUNT(*) FROM puzzle_attempts WHERE created_at <= ?) AS attempts,
         (SELECT COALESCE(SUM(correct), 0) FROM puzzle_attempts WHERE created_at <= ?) AS correct,
         (SELECT COUNT(DISTINCT p.category) FROM puzzle_attempts a JOIN puzzles p ON p.id = a.puzzle_id WHERE a.created_at <= ?) AS categories`,
    )
    .get(nowIso, nowIso, nowIso, nowIso, nowIso, nowIso) as unknown as {
    finished_games: number;
    done_analyses: number;
    reports: number;
    attempts: number;
    correct: number;
    categories: number;
  };

  const items: Achievement[] = [
    {
      id: 'primeira-partida',
      title: 'Primeira partida finalizada',
      description: 'Finalize uma partida contra o Stockfish para registrar um resultado real.',
      progress: totals.finished_games,
      target: 1,
      unlocked: totals.finished_games >= 1,
    },
    {
      id: 'primeira-analise',
      title: 'Primeira análise concluída',
      description: 'Conclua uma análise do Stockfish para ter seus lances avaliados.',
      progress: totals.done_analyses,
      target: 1,
      unlocked: totals.done_analyses >= 1,
    },
    {
      id: 'primeiro-acerto',
      title: 'Primeiro exercício resolvido',
      description: 'Resolva um exercício de treino.',
      progress: totals.correct,
      target: 1,
      unlocked: totals.correct >= 1,
    },
    {
      id: 'tres-temas',
      title: 'Três temas praticados',
      description: 'Pratique exercícios de três temas táticos diferentes.',
      progress: totals.categories,
      target: 3,
      unlocked: totals.categories >= 3,
    },
    {
      id: 'primeiro-relatorio',
      title: 'Primeiro relatório pós-partida',
      description: 'Gere um relatório pós-partida para uma análise concluída.',
      progress: totals.reports,
      target: 1,
      unlocked: totals.reports >= 1,
    },
    {
      id: 'cinco-analises',
      title: 'Cinco análises concluídas',
      description: 'Analise cinco partidas diferentes.',
      progress: totals.done_analyses,
      target: 5,
      unlocked: totals.done_analyses >= 5,
    },
    {
      id: 'dez-partidas',
      title: 'Dez partidas finalizadas',
      description: 'Finalize dez partidas no seu ritmo.',
      progress: totals.finished_games,
      target: 10,
      unlocked: totals.finished_games >= 10,
    },
    {
      id: 'vinte-exercicios',
      title: 'Vinte exercícios praticados',
      description: 'Pratique vinte tentativas de treino.',
      progress: totals.attempts,
      target: 20,
      unlocked: totals.attempts >= 20,
    },
  ];

  const day = now.getUTCDay();
  const monday = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - ((day + 6) % 7)),
  );
  const sunday = new Date(monday.getTime() + 6 * DAY_MS);
  const weekFromIso = monday.toISOString();
  const week = db
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM games WHERE result IS NOT NULL AND result <> '*' AND updated_at >= ? AND updated_at <= ?) AS finished_games,
         (SELECT COUNT(*) FROM analyses WHERE status = 'done' AND created_at >= ? AND created_at <= ?) AS done_analyses,
         (SELECT COUNT(*) FROM game_reports WHERE created_at >= ? AND created_at <= ?) AS reports,
         (SELECT COUNT(*) FROM puzzle_attempts WHERE created_at >= ? AND created_at <= ?) AS attempts`,
    )
    .get(weekFromIso, nowIso, weekFromIso, nowIso, weekFromIso, nowIso, weekFromIso, nowIso) as unknown as {
    finished_games: number;
    done_analyses: number;
    reports: number;
    attempts: number;
  };

  const goals: HealthyGoal[] = [
    {
      id: 'jogar-duas',
      title: 'Jogar 2 partidas',
      description: 'Partidas finalizadas nesta semana; se não der, tudo bem.',
      progress: week.finished_games,
      target: 2,
      done: week.finished_games >= 2,
    },
    {
      id: 'analisar-uma',
      title: 'Analisar 1 partida',
      description: 'Uma análise concluída pelo Stockfish já basta para revisar seus erros.',
      progress: week.done_analyses,
      target: 1,
      done: week.done_analyses >= 1,
    },
    {
      id: 'praticar-cinco',
      title: 'Praticar 5 exercícios',
      description: 'Tentativas de treino contabilizadas; errar faz parte do aprendizado.',
      progress: week.attempts,
      target: 5,
      done: week.attempts >= 5,
    },
    {
      id: 'gerar-um-relatorio',
      title: 'Gerar 1 relatório pós-partida',
      description: 'Relatório gerado para qualquer análise concluída.',
      progress: week.reports,
      target: 1,
      done: week.reports >= 1,
    },
  ];

  return {
    achievements: {
      disclaimer: 'Marcos calculados a partir dos seus dados reais, sem pontos, ranking ou recompensas artificiais.',
      unlocked: items.filter((item) => item.unlocked).length,
      total: items.length,
      items,
    },
    healthyGoals: {
      disclaimer:
        'Metas semanais opcionais (segunda a domingo, UTC), calculadas dos seus dados reais. Não há punição, perda de progresso ou obrigação de concluir.',
      weekStart: monday.toISOString().slice(0, 10),
      weekEnd: sunday.toISOString().slice(0, 10),
      items: goals,
    },
  };
}
