export const DIRECTION_STATUSES = [
  "draft",
  "approved",
  "rejected",
  "merged",
  "archived",
] as const;

export const DIRECTION_STATUS_LABELS: Record<string, string> = {
  draft: "Кандидат",
  approved: "Утверждено",
  rejected: "Отклонено",
  merged: "Объединено",
  archived: "В архиве",
  active: "Активно",
};

export const DIRECTION_FUNNEL_STAGES = [
  "awareness",
  "consideration",
  "decision",
  "retention",
] as const;

export const DIRECTION_FUNNEL_LABELS: Record<string, string> = {
  awareness: "Осознание",
  consideration: "Рассмотрение",
  decision: "Решение",
  retention: "Удержание",
};

export const DIRECTION_STATUS_TONES: Record<string, string> = {
  draft: "border-amber/25 bg-amber/10 text-amber",
  approved: "border-lime/25 bg-lime/10 text-lime",
  rejected: "border-rose/25 bg-rose/10 text-rose",
  merged: "border-line bg-white/5 text-fog",
  archived: "border-line bg-white/5 text-fog",
  active: "border-lime/25 bg-lime/10 text-lime",
};
