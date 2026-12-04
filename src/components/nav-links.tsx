"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";
import { getStoredUiMode, UI_MODE_STORAGE_KEY, type UiMode } from "@/lib/ui-mode";

const NAV = [
  { href: "/", label: "Главная", icon: "grid" },
  { href: "/content/workspace", label: "Workspace", icon: "layers" },
  { href: "/inbox", label: "Operator Inbox", icon: "inbox" },
  { href: "/projects", label: "Проекты", icon: "folder" },
  { href: "/project", label: "Проект", icon: "building" },
  { href: "/planning", label: "Планирование", icon: "calendar" },
  { href: "/planning/plan", label: "Контент-план", icon: "list" },
  { href: "/planning/calendar", label: "Календарь", icon: "calendar" },
  { href: "/planning/queue", label: "Очередь материалов", icon: "layers" },
  { href: "/planning/campaigns", label: "Кампании", icon: "send" },
  { href: "/brand", label: "Основа контента", icon: "book" },
  { href: "/market", label: "Рынок", icon: "chart" },
  { href: "/opportunities", label: "Матрица", icon: "matrix" },
  { href: "/research", label: "Исследование аудитории и темы", icon: "search" },
  { href: "/research?view=results", label: "Результаты", icon: "file" },
  { href: "/wordstat", label: "Wordstat", icon: "wordstat" },
  { href: "/directions", label: "Направления", icon: "compass" },
  { href: "/topics", label: "Темы материалов", icon: "layers" },
  { href: "/articles", label: "Материалы", icon: "file" },
  { href: "/critic", label: "Критик", icon: "critic" },
  { href: "/critic/calibration", label: "Калибровка критика", icon: "sliders" },
  { href: "/critic/benchmark", label: "Ground Truth Benchmark", icon: "critic" },
  { href: "/models/arena", label: "Model Arena", icon: "cpu" },
  { href: "/preferences", label: "Предпочтения", icon: "sliders" },
  { href: "/token-efficiency", label: "Токены", icon: "sliders" },
  { href: "/settings/models", label: "Модели", icon: "cpu" },
  { href: "/images", label: "Изображения", icon: "image" },
  { href: "/publications", label: "Публикации", icon: "send" },
  { href: "/jobs", label: "Фоновые задания", icon: "cpu" },
  { href: "/log", label: "Журнал", icon: "list" },
  { href: "/settings", label: "Настройки", icon: "sliders" },
] as const;

const SIMPLE_HREFS = new Set([
  "/",
  "/content/workspace",
  "/projects",
  "/planning",
  "/planning/plan",
  "/planning/calendar",
  "/planning/queue",
  "/planning/campaigns",
  "/research",
  "/research?view=results",
  "/topics",
  "/articles",
  "/settings",
]);

function Icon({ name, className = "h-4 w-4" }: { name: string; className?: string }) {
  const common = {
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.6,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };
  switch (name) {
    case "grid":
      return (
        <svg viewBox="0 0 24 24" className={className} {...common}>
          <rect x="3" y="3" width="7" height="7" rx="1.5" />
          <rect x="14" y="3" width="7" height="7" rx="1.5" />
          <rect x="3" y="14" width="7" height="7" rx="1.5" />
          <rect x="14" y="14" width="7" height="7" rx="1.5" />
        </svg>
      );
    case "building":
      return (
        <svg viewBox="0 0 24 24" className={className} {...common}>
          <path d="M4 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16" />
          <path d="M16 9h2a2 2 0 0 1 2 2v10M8 7h4M8 11h4M8 15h4M2 21h20" />
        </svg>
      );
    case "inbox":
      return (
        <svg viewBox="0 0 24 24" className={className} {...common}>
          <path d="M4 4h16v16H4z" />
          <path d="M4 13h4l2 3h4l2-3h4" />
        </svg>
      );
    case "folder":
      return (        <svg viewBox="0 0 24 24" className={className} {...common}>
          <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" />
        </svg>
      );
    case "book":
      return (
        <svg viewBox="0 0 24 24" className={className} {...common}>
          <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
          <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z" />
          <path d="M8 7h8M8 11h6" />
        </svg>
      );
    case "chart":
      return (
        <svg viewBox="0 0 24 24" className={className} {...common}>
          <path d="M3 3v18h18" />
          <path d="M7 15l4-5 4 3 5-7" />
        </svg>
      );
    case "matrix":
      return (
        <svg viewBox="0 0 24 24" className={className} {...common}>
          <rect x="3" y="3" width="18" height="18" rx="2" />
          <path d="M3 9h18M3 15h18M9 3v18M15 3v18" />
        </svg>
      );
    case "search":
      return (
        <svg viewBox="0 0 24 24" className={className} {...common}>
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
      );
    case "wordstat":
      return (
        <svg viewBox="0 0 24 24" className={className} {...common}>
          <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
        </svg>
      );
    case "calendar":
      return (
        <svg viewBox="0 0 24 24" className={className} {...common}>
          <rect x="3" y="4" width="18" height="17" rx="2" />
          <path d="M8 2v4M16 2v4M3 10h18" />
        </svg>
      );
    case "compass":
      return (
        <svg viewBox="0 0 24 24" className={className} {...common}>
          <circle cx="12" cy="12" r="9" />
          <path d="m15.5 8.5-2 5-5 2 2-5 5-2Z" />
        </svg>
      );
    case "layers":
      return (
        <svg viewBox="0 0 24 24" className={className} {...common}>
          <path d="m12 3 9 5-9 5-9-5 9-5Z" />
          <path d="m3 13 9 5 9-5M3 17l9 5 9-5" />
        </svg>
      );
    case "critic":
      return (
        <svg viewBox="0 0 24 24" className={className} {...common}>
          <path d="M12 3 3 8v5c0 4.5 3.8 7.4 9 8 5.2-.6 9-3.5 9-8V8l-9-5Z" />
          <path d="m9 12 2 2 4-4" />
        </svg>
      );
    case "file":
      return (        <svg viewBox="0 0 24 24" className={className} {...common}>
          <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9l-6-6Z" />
          <path d="M14 3v6h6M8 13h8M8 17h5" />
        </svg>
      );
    case "image":
      return (
        <svg viewBox="0 0 24 24" className={className} {...common}>
          <rect x="3" y="4" width="18" height="16" rx="2" />
          <circle cx="9" cy="10" r="1.6" />
          <path d="m21 16-4.5-4.5L9 19" />
        </svg>
      );
    case "send":
      return (
        <svg viewBox="0 0 24 24" className={className} {...common}>
          <path d="m22 2-7 20-4-9-9-4 20-7Z" />
          <path d="M22 2 11 13" />
        </svg>
      );
    case "cpu":
      return (
        <svg viewBox="0 0 24 24" className={className} {...common}>
          <rect x="6" y="6" width="12" height="12" rx="2" />
          <path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3" />
          <rect x="10" y="10" width="4" height="4" rx="1" />
        </svg>
      );
    case "list":
      return (
        <svg viewBox="0 0 24 24" className={className} {...common}>
          <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />
        </svg>
      );
    case "sliders":
      return (
        <svg viewBox="0 0 24 24" className={className} {...common}>
          <path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3" />
          <path d="M1 14h6M9 8h6M17 16h6" />
        </svg>
      );
    default:
      return null;
  }
}

export function NavLinks({ mobile = false }: { mobile?: boolean }) {
  const pathname = usePathname();
  const mode = useSyncExternalStore(
    (onStoreChange) => {
      window.addEventListener("core-content-ui-mode-change", onStoreChange);
      return () => window.removeEventListener("core-content-ui-mode-change", onStoreChange);
    },
    () => getStoredUiMode(window.localStorage.getItem(UI_MODE_STORAGE_KEY)),
    () => "SIMPLE" as UiMode,
  );
  const isSimple = mode === "SIMPLE";
  const primary = isSimple ? NAV.filter((item) => SIMPLE_HREFS.has(item.href)) : NAV;
  const expert = isSimple ? NAV.filter((item) => !SIMPLE_HREFS.has(item.href)) : [];

  const link = (item: (typeof NAV)[number]) => {
    const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
    return (
      <Link
        key={item.href}
        href={item.href}
        className={`group flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] transition ${
          active
            ? "bg-lime/10 text-lime shadow-[inset_2px_0_0_var(--color-lime)]"
            : "text-fog hover:bg-white/[0.04] hover:text-paper"
        }`}
      >
        <Icon name={item.icon} className={`h-4 w-4 ${active ? "text-lime" : "text-fog/70 group-hover:text-fog"}`} />
        <span>{item.label}</span>
      </Link>
    );
  };

  if (mobile) {
    return (
      <div className="pb-1">
        <nav className="flex flex-wrap gap-1">
          {primary.map((item) => {
            const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs transition ${
                  active ? "bg-lime/10 text-lime" : "text-fog hover:bg-white/5 hover:text-paper"
                }`}
              >
                <Icon name={item.icon} className="h-3.5 w-3.5" />
                {item.label}
              </Link>
            );
          })}
        </nav>
        {expert.length > 0 && (
          <details className="mt-2">
            <summary className="min-h-10 cursor-pointer py-2 text-xs text-fog">Экспертные инструменты</summary>
            <nav className="mt-1 flex flex-wrap gap-1">
              {expert.map((item) => (
                <Link key={item.href} href={item.href} className="flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs text-fog hover:bg-white/5 hover:text-paper">
                  <Icon name={item.icon} className="h-3.5 w-3.5" />
                  {item.label}
                </Link>
              ))}
            </nav>
          </details>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-0.5">
      <nav className="flex flex-col gap-0.5">{primary.map(link)}</nav>
      {expert.length > 0 && (
        <details className="mt-2">
          <summary className="min-h-10 cursor-pointer rounded-lg px-3 py-2 text-[13px] text-fog">Экспертные инструменты</summary>
          <nav className="mt-1 flex flex-col gap-0.5">{expert.map(link)}</nav>
        </details>
      )}
    </div>
  );
}
