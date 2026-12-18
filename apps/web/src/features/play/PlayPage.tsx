import { useParams } from 'react-router-dom';
import { GameScreen } from './GameScreen';
import { SetupScreen } from './SetupScreen';

export function PlayPage() {
  const { gameId } = useParams();
  if (gameId) return <GameScreen key={gameId} gameId={gameId} />;
  return <SetupScreen />;
}
