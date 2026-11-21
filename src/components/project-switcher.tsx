import Link from "next/link";
import { setActiveProjectAction } from "@/actions/project";

export function ProjectSwitcher({
  projects,
  activeId,
  mobile = false,
}: {
  projects: { id: string; name: string }[];
  activeId: string | null;
  mobile?: boolean;
}) {
  if (projects.length === 0) {
    return (
      <Link
        href="/projects"
        className={mobile ? "chip !text-[10px]" : "block rounded-lg border border-dashed border-line px-3 py-2 text-[11px] text-fog hover:text-lime"}
      >
        Создать проект
      </Link>
    );
  }

  return (
    <div className={mobile ? "flex items-center gap-1.5" : "space-y-1"}>
      <form action={setActiveProjectAction} className="flex items-center gap-1">
        <select
          key={activeId ?? "no-project"}
          name="projectId"
          defaultValue={activeId ?? projects[0]?.id}
          aria-label="Активный проект"
          className={`field !py-1.5 !text-[11px] ${mobile ? "!w-[190px]" : ""}`}
        >
          {projects.map((project) => (
            <option key={project.id} value={project.id}>
              {project.name}
            </option>
          ))}
        </select>
        <button type="submit" className="btn !px-2 !py-1.5 !text-[10px]" title="Переключить проект">
          →
        </button>
      </form>
      {!mobile && (
        <Link
          href="/projects"
          className="block px-1 text-[10px] text-fog/70 transition hover:text-lime"
        >
          Все проекты и мастер →
        </Link>
      )}
    </div>
  );
}
