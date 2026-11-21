import { ZodError, type ZodType } from "zod";
import { logger } from "@/lib/logger";
import { StaleStatusError } from "@/lib/status-guard";

export type ActionState = {
  ok: boolean;
  message: string;
  fieldErrors?: Record<string, string[]>;
} | null;

export function actionOk(message: string): ActionState {
  return { ok: true, message };
}

export function actionFail(
  message: string,
  fieldErrors?: Record<string, string[]>,
): ActionState {
  return { ok: false, message, fieldErrors };
}

export function zodFieldErrors(error: ZodError): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "_form";
    result[key] = [...(result[key] ?? []), issue.message];
  }
  return result;
}

export function parseWith<T>(schema: ZodType<T>, data: unknown):
  | { success: true; data: T }
  | { success: false; state: ActionState } {
  const parsed = schema.safeParse(data);
  if (parsed.success) return { success: true, data: parsed.data };
  return {
    success: false,
    state: actionFail("Проверьте заполнение формы.", zodFieldErrors(parsed.error)),
  };
}

export async function runAction(
  name: string,
  fn: () => Promise<ActionState>,
): Promise<ActionState> {
  const started = Date.now();
  try {
    const result = await fn();
    await logger.info("action.completed", {
      action: name,
      ok: result?.ok ?? true,
      durationMs: Date.now() - started,
    });
    return result;
  } catch (error) {
    if (error instanceof StaleStatusError) {
      await logger.warn("action.stale", {
        action: name,
        durationMs: Date.now() - started,
        entity: error.entityLabel,
        expectedStatus: error.expectedStatus,
        currentStatus: error.currentStatus,
      });
      return actionFail(error.message);
    }
    await logger.error("action.failed", {
      action: name,
      durationMs: Date.now() - started,
      error: error instanceof Error ? error.message : String(error),
      stack: error instanceof Error ? error.stack : undefined,
    });
    if (error instanceof ZodError) {
      return actionFail("Проверьте заполнение формы.", zodFieldErrors(error));
    }
    return actionFail(
      error instanceof Error
        ? error.message
        : "Не удалось выполнить действие. Подробности записаны в журнал.",
    );
  }
}

export function formToObject(formData: FormData): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === "string") result[key] = value;
  }
  return result;
}
