import { Link, NavLink, Outlet } from 'react-router-dom';

export function AppShell() {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 border-b border-ink-800/80 bg-ink-950/75 backdrop-blur">
        <div className="mx-auto flex min-h-16 max-w-6xl flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-2 sm:flex-nowrap sm:px-5">
          <Link to="/" className="group flex items-center gap-3">
            <span
              className="grid h-9 w-9 place-items-center rounded-xl border border-amber-500/40 bg-amber-500/10 font-display text-xl text-amber-400 transition group-hover:bg-amber-500/20"
              aria-hidden="true"
            >
              ♞
            </span>
            <span className="font-display text-xl tracking-tight text-sand-50">
              Chess<span className="text-amber-400">Coach</span>
            </span>
          </Link>
          <nav aria-label="Navegação principal" className="flex max-w-full flex-wrap items-center gap-0.5 sm:gap-1">
            <NavLink
              to="/"
              end
              className={({ isActive }) =>
                `rounded-lg px-2.5 py-1.5 text-xs font-semibold transition sm:px-3 sm:text-sm ${
                  isActive ? 'bg-amber-500/15 text-amber-300' : 'text-sage-300 hover:text-sand-100'
                }`
              }
            >
              Jogar
            </NavLink>
            <NavLink
              to="/training"
              className={({ isActive }) =>
                `rounded-lg px-2.5 py-1.5 text-xs font-semibold transition sm:px-3 sm:text-sm ${
                  isActive ? 'bg-amber-500/15 text-amber-300' : 'text-sage-300 hover:text-sand-100'
                }`
              }
            >
              Treinar
            </NavLink>
            <NavLink
              to="/analysis"
              className={({ isActive }) =>
                `rounded-lg px-2.5 py-1.5 text-xs font-semibold transition sm:px-3 sm:text-sm ${
                  isActive ? 'bg-amber-500/15 text-amber-300' : 'text-sage-300 hover:text-sand-100'
                }`
              }
            >
              Histórico
            </NavLink>
            <NavLink
              to="/coach"
              className={({ isActive }) =>
                `rounded-lg px-2.5 py-1.5 text-xs font-semibold transition sm:px-3 sm:text-sm ${
                  isActive ? 'bg-amber-500/15 text-amber-300' : 'text-sage-300 hover:text-sand-100'
                }`
              }
            >
              Treinador
            </NavLink>
            <NavLink
              to="/stats"
              className={({ isActive }) =>
                `rounded-lg px-2.5 py-1.5 text-xs font-semibold transition sm:px-3 sm:text-sm ${
                  isActive ? 'bg-amber-500/15 text-amber-300' : 'text-sage-300 hover:text-sand-100'
                }`
              }
            >
              Estatísticas
            </NavLink>
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-5 py-8 sm:py-10">
        <Outlet />
      </main>

      <footer className="border-t border-ink-800/80 py-4">
        <p className="mx-auto max-w-6xl px-5 text-xs text-sage-500">
          Processamento local · Stockfish · seus dados ficam neste computador
        </p>
      </footer>
    </div>
  );
}
