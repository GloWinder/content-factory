import Link from "next/link";
import { NavLinks } from "@/components/nav-links";
import { ProjectSwitcher } from "@/components/project-switcher";
import { getActiveProjectId, listProjects } from "@/lib/project";
import { ENVIRONMENT_META, normalizeEnvironment } from "@/lib/environments";

function LogoMark() {
  return (
    <div className="relative grid h-9 w-9 place-items-center rounded-lg border border-lime/30 bg-lime/10">
      <div className="grid grid-cols-2 gap-0.5">
        <span className="h-1.5 w-1.5 rounded-[2px] bg-lime" />
        <span className="h-1.5 w-1.5 rounded-[2px] bg-lime/50" />
        <span className="h-1.5 w-1.5 rounded-[2px] bg-lime/50" />
        <span className="h-1.5 w-1.5 rounded-[2px] bg-lime" />
      </div>
      <span className="absolute -right-1 -top-1 h-2 w-2 rounded-full border border-ink bg-cyan" />
    </div>
  );
}

export async function AppShell({ children }: { children: React.ReactNode }) {
  const [projects, cookieProjectId] = await Promise.all([listProjects(), getActiveProjectId()]);
  const activeId =
    projects.find((project) => project.id === cookieProjectId)?.id ?? projects[0]?.id ?? null;
  const activeProject = projects.find((project) => project.id === activeId) ?? null;
  const environment = normalizeEnvironment(activeProject?.environment);

  return (
    <div className="min-h-screen lg:flex">
      <aside className="sticky top-0 z-30 hidden h-screen w-[248px] shrink-0 flex-col border-r border-line bg-ink-2/80 px-4 py-5 backdrop-blur lg:flex">
        <Link href="/" className="mb-4 flex items-center gap-3 px-1">
          <LogoMark />
          <div>
            <div className="font-mono text-[10px] uppercase tracking-[0.22em] text-lime">
              Content
            </div>
            <div className="text-[15px] font-semibold tracking-tight text-paper">
              Factory <span className="text-fog">/ {environment.toLowerCase()}</span>
            </div>
          </div>
        </Link>

        <div className="mb-5 rounded-xl border border-line bg-panel/40 p-2">
          <div className="mb-1 px-1 font-mono text-[8px] uppercase tracking-[0.18em] text-fog/60">
            Активный проект
          </div>
          <ProjectSwitcher projects={projects} activeId={activeId} />
        </div>

        <div className="mb-2 px-3 font-mono text-[9px] uppercase tracking-[0.2em] text-fog/60">
          Производство
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto pr-0.5">
          <NavLinks />
        </div>

        <div className="mt-3 space-y-3 px-1 pt-3">
          <div className="rounded-xl border border-line bg-panel/60 p-3">
            <div className="flex items-center gap-2 text-[11px] font-medium text-fog-2">
              <span className="h-1.5 w-1.5 rounded-full bg-lime shadow-[0_0_8px_var(--color-lime)]" />
              Environment: {environment}
            </div>
            <p className="mt-1.5 text-[10px] leading-relaxed text-fog/80">
              {ENVIRONMENT_META[environment].description}
            </p>
          </div>
          <div className="flex items-center justify-between px-1 font-mono text-[9px] uppercase tracking-wider text-fog/50">
            <span>v0.1.0</span>
            <span>SQLite</span>
          </div>
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-20 border-b border-line bg-ink/85 px-4 py-3 backdrop-blur lg:hidden">
          <div className="mb-2 flex items-center justify-between">
            <Link href="/" className="flex items-center gap-2">
              <LogoMark />
              <div>
                <div className="font-mono text-[9px] uppercase tracking-[0.2em] text-lime">
                  Content Factory
                </div>
                <div className="text-[11px] text-fog">локальный контур</div>
              </div>
            </Link>
            <span className="chip !text-[9px]">
              <span className="h-1.5 w-1.5 rounded-full bg-lime" /> {environment}
            </span>
          </div>
          <div className="mb-2">
            <ProjectSwitcher projects={projects} activeId={activeId} mobile />
          </div>
          <NavLinks mobile />
        </header>

        <main className="mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          {children}
        </main>

        <footer className="mx-auto flex w-full max-w-[1400px] flex-wrap items-center justify-between gap-2 border-t border-line-soft px-4 py-5 text-[10px] text-fog/50 sm:px-6 lg:px-8">
          <span>Content Factory · локальный MVP</span>
          <span className="font-mono uppercase tracking-wider">
            env: {environment} · publish: guarded · cms: draft-first · wordstat: browser skill
          </span>
        </footer>
      </div>
    </div>
  );
}
