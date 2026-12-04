import Link from "next/link";
import type { ReactNode } from "react";
import {
  ARTICLE_STATUS_META,
  IMAGE_STATUS_META,
  JOB_STATUS_META,
  PUBLICATION_STATUS_META,
  RESEARCH_STATUS_META,
  TOPIC_STATUS_META,
} from "@/lib/statuses";

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow: string;
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-7 flex flex-col gap-4 border-b border-line-soft pb-6 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <div className="mb-2 flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.22em] text-lime">
          <span className="h-px w-6 bg-lime/60" />
          {eyebrow}
        </div>
        <h1 className="text-2xl font-semibold tracking-tight text-paper sm:text-[30px] break-words">
          {title}
        </h1>
        {description && (
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-fog">{description}</p>
        )}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Section({
  title,
  description,
  action,
  children,
  className = "",
  id,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <section id={id} className={`panel p-4 sm:p-5 ${className}`}>
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-paper">{title}</h2>
          {description && <p className="mt-0.5 text-xs text-fog">{description}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function StatCard({
  label,
  value,
  hint,
  accent = "lime",
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  accent?: "lime" | "cyan" | "amber" | "rose" | "violet";
}) {
  const accents: Record<string, string> = {
    lime: "from-lime/60",
    cyan: "from-cyan/60",
    amber: "from-amber/60",
    rose: "from-rose/60",
    violet: "from-violet/60",
  };
  return (
    <div className="panel relative overflow-hidden p-4">
      <div
        className={`absolute inset-x-0 top-0 h-px bg-gradient-to-r ${accents[accent]} to-transparent`}
      />
      <div className="font-mono text-[9px] uppercase tracking-[0.18em] text-fog/70">{label}</div>
      <div className="mt-2 text-2xl font-semibold tracking-tight text-paper">{value}</div>
      {hint && <div className="mt-1 text-[11px] leading-snug text-fog/80">{hint}</div>}
    </div>
  );
}

const ARTICLE_TONES: Record<string, string> = {
  idea: "border-violet/25 bg-violet/10 text-violet",
  "approved-topic": "border-violet/25 bg-violet/10 text-violet",
  brief: "border-violet/25 bg-violet/10 text-violet",
  "waiting-expert": "border-cyan/25 bg-cyan/10 text-cyan",
  draft: "border-cyan/25 bg-cyan/10 text-cyan",
  "fact-check": "border-amber/25 bg-amber/10 text-amber",
  "seo-review": "border-amber/25 bg-amber/10 text-amber",
  "human-review": "border-amber/25 bg-amber/10 text-amber",
  images: "border-cyan/25 bg-cyan/10 text-cyan",
  approved: "border-lime/25 bg-lime/10 text-lime",
  "cms-draft": "border-lime/25 bg-lime/10 text-lime",
  scheduled: "border-lime/25 bg-lime/10 text-lime",
  published: "border-lime/30 bg-lime/15 text-lime",
  "needs-update": "border-rose/25 bg-rose/10 text-rose",
  archived: "border-line bg-white/5 text-fog",
};

const GENERIC_TONES: Record<string, string> = {
  draft: "border-line bg-white/5 text-fog-2",
  pending_confirmation: "border-amber/25 bg-amber/10 text-amber",
  ready_to_publish: "border-lime/25 bg-lime/10 text-lime",
  scheduled: "border-cyan/25 bg-cyan/10 text-cyan",
  published: "border-lime/30 bg-lime/15 text-lime",
  failed: "border-rose/25 bg-rose/10 text-rose",
  cancelled: "border-line bg-white/5 text-fog",
  queued: "border-line bg-white/5 text-fog-2",
  running: "border-cyan/25 bg-cyan/10 text-cyan",
  "waiting-user": "border-amber/25 bg-amber/10 text-amber",
  paused: "border-violet/25 bg-violet/10 text-violet",
  succeeded: "border-lime/25 bg-lime/10 text-lime",
  blocked: "border-amber/25 bg-amber/10 text-amber",
  completed: "border-lime/25 bg-lime/10 text-lime",
  archived: "border-line bg-white/5 text-fog",
  planned: "border-line bg-white/5 text-fog-2",
  prompt_ready: "border-violet/25 bg-violet/10 text-violet",
  ready: "border-lime/25 bg-lime/10 text-lime",
  rejected: "border-rose/25 bg-rose/10 text-rose",
  approved: "border-lime/25 bg-lime/10 text-lime",
  briefed: "border-cyan/25 bg-cyan/10 text-cyan",
  in_progress: "border-cyan/25 bg-cyan/10 text-cyan",
  idea: "border-violet/25 bg-violet/10 text-violet",
};

function labelFor(status: string, kind: string): string {
  switch (kind) {
    case "article":
      return ARTICLE_STATUS_META[status as keyof typeof ARTICLE_STATUS_META]?.label ?? status;
    case "topic":
      return TOPIC_STATUS_META[status as keyof typeof TOPIC_STATUS_META]?.label ?? status;
    case "research":
      return RESEARCH_STATUS_META[status as keyof typeof RESEARCH_STATUS_META]?.label ?? status;
    case "publication":
      return PUBLICATION_STATUS_META[status as keyof typeof PUBLICATION_STATUS_META]?.label ?? status;
    case "job":
      return JOB_STATUS_META[status as keyof typeof JOB_STATUS_META]?.label ?? status;
    case "image":
      return IMAGE_STATUS_META[status as keyof typeof IMAGE_STATUS_META]?.label ?? status;
    default:
      return status;
  }
}

export function StatusBadge({
  status,
  kind = "article",
}: {
  status: string;
  kind?: "article" | "topic" | "research" | "publication" | "job" | "image";
}) {
  const tone =
    kind === "article"
      ? ARTICLE_TONES[status] ?? GENERIC_TONES[status]
      : GENERIC_TONES[status] ?? "border-line bg-white/5 text-fog-2";
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-medium ${tone}`}
    >
      <span className="h-1 w-1 rounded-full bg-current opacity-80" />
      {labelFor(status, kind)}
    </span>
  );
}

export function Priority({ value }: { value: number }) {
  const labels = ["", "P1", "P2", "P3", "P4", "P5"];
  const tone =
    value >= 5
      ? "text-rose border-rose/25 bg-rose/10"
      : value >= 4
        ? "text-amber border-amber/25 bg-amber/10"
        : "text-fog border-line bg-white/5";
  return (
    <span className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${tone}`}>
      {labels[value] ?? `P${value}`}
    </span>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="grid place-items-center rounded-xl border border-dashed border-line px-6 py-10 text-center">
      <div>
        <div className="text-sm font-medium text-fog-2">{title}</div>
        {description && <p className="mt-1 max-w-md text-xs text-fog">{description}</p>}
        {action && <div className="mt-3">{action}</div>}
      </div>
    </div>
  );
}

export function LinkButton({
  href,
  children,
  variant = "default",
}: {
  href: string;
  children: ReactNode;
  variant?: "default" | "primary" | "ghost";
}) {
  const cls =
    variant === "primary" ? "btn btn-primary" : variant === "ghost" ? "btn btn-ghost" : "btn";
  return (
    <Link href={href} className={cls}>
      {children}
    </Link>
  );
}

export function KeyValue({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-line-soft py-2 last:border-0">
      <span className="text-[11px] uppercase tracking-wide text-fog/70">{label}</span>
      <span className="text-right text-xs text-fog-2">{children}</span>
    </div>
  );
}

export function Progress({ value, max = 100 }: { value: number; max?: number }) {
  const percent = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return (
    <div className="h-1.5 overflow-hidden rounded-full bg-white/5">
      <div
        className="h-full rounded-full bg-gradient-to-r from-lime/60 to-lime"
        style={{ width: `${percent}%` }}
      />
    </div>
  );
}
