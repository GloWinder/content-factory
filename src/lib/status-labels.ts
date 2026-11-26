export const STATUS_LABELS: Record<string, string> = {
  DRAFT: "Черновик",
  APPROVED: "Утверждено",
  BLOCKED_BY_BUDGET: "Заблокировано лимитом",
  AWAITING_MANUAL_REVIEW: "Ожидает ручной проверки",
  PARTIAL_REVIEW_REQUIRED: "Частичная проверка",
  MALFORMED_JSON: "Неправильный формат ответа",
  SCHEMA_MISMATCH: "Ответ не прошёл проверку",
  OK: "Готово",
  WARN: "Предупреждение",
  BLOCK: "Заблокировано",
};

export function statusLabel(value: string | null | undefined): string {
  if (!value) return "Неизвестно";
  return STATUS_LABELS[value] ?? value;
}