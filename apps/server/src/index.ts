import { buildApp } from './app.js';
import { HOST, PORT } from './config.js';
import { openDatabase } from './db.js';
import { stockfish } from './engine/stockfish.js';

const db = openDatabase();
const app = await buildApp(db);

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  app.log.info({ signal }, 'Encerrando ChessCoach');
  stockfish.dispose();
  await app.close();
  db.close();
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

try {
  await app.listen({ host: HOST, port: PORT });
  app.log.info(`ChessCoach disponível em http://${HOST}:${PORT}`);
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
