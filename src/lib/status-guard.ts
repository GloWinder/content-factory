export class StaleStatusError extends Error {
  constructor(
    public readonly entityLabel: string,
    public readonly expectedStatus: string,
    public readonly currentStatus?: string,
  ) {
    super(
      currentStatus
        ? `Статус ${entityLabel} изменился: ожидался «${expectedStatus}», сейчас «${currentStatus}». Обновите страницу и повторите действие.`
        : `Статус ${entityLabel} уже изменился: ожидался «${expectedStatus}». Обновите страницу и повторите действие.`,
    );
    this.name = "StaleStatusError";
  }
}

export function staleStatusMessage(
  entityLabel: string,
  expectedStatus: string,
  currentStatus: string,
): string {
  return `Статус ${entityLabel} изменился: ожидался «${expectedStatus}», сейчас «${currentStatus}». Обновите страницу и повторите действие.`;
}
