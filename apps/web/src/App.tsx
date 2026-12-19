import { Link, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { AnalysisPage } from './features/analysis/AnalysisPage';
import { HistoryPage } from './features/analysis/HistoryPage';
import { CoachChatPage } from './features/coach/CoachChatPage';
import { PlayPage } from './features/play/PlayPage';
import { StatsPage } from './features/stats/StatsPage';
import { TrainingPage } from './features/training/TrainingPage';

function NotFoundPage() {
  return (
    <div className="card mx-auto max-w-md p-8 text-center animate-rise">
      <p className="eyebrow">404</p>
      <h1 className="display mt-2 text-2xl">Página não encontrada</h1>
      <p className="mt-2 text-sm text-sage-300">O endereço acessado não existe nesta plataforma.</p>
      <Link to="/" className="btn btn-primary mt-5">
        Ir para o tabuleiro
      </Link>
    </div>
  );
}

export function App() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<PlayPage />} />
        <Route path="/play/:gameId" element={<PlayPage />} />
        <Route path="/analysis" element={<HistoryPage />} />
        <Route path="/analysis/:gameId" element={<AnalysisPage />} />
        <Route path="/training" element={<TrainingPage />} />
        <Route path="/coach" element={<CoachChatPage />} />
        <Route path="/stats" element={<StatsPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
