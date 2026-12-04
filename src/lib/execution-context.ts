/**
 * ExecutionContext — контекст выполнения доменной операции.
 *
 * Граница для перехода local-first → SaaS: доменные сервисы НЕ читают
 * process.env и НЕ знают про HTTP/cookies — весь контекст приходит
 * извне (Server Action, worker, E2E) единым объектом.
 *
 * - actorId:      кто выполняет операцию (local-user или будущий user id);
 * - actorType:    "user" (интерактивно) | "worker" (фоновая операция);
 * - projectId:    изоляция данных на уровне каждой операции;
 * - environment:  TEST | PRODUCTION (локальная копия или SaaS-инстанс);
 * - requestId:    корреляция действий и записей аудита одной операции;
 * - timezone:     явная таймзона проекта для расчёта настенного времени.
 *
 * Доменные сервисы не создают контекст сами: они получают его параметром.
 */

export type ExecutionActorType = "user" | "worker";

export type ExecutionContext = {
  actorId: string;
  actorType: ExecutionActorType;
  projectId: string;
  environment: string;
  requestId: string;
  timezone: string;
};

/**
 * Контекст локального пользователя (local-first сейчас).
 * environment — окружение операции (Project.environment или LOCAL для воркера).
 */
export function localExecutionContext(
  projectId: string,
  timezone: string,
  environment = "LOCAL",
): ExecutionContext {
  return {
    actorId: "local-user",
    actorType: "user",
    projectId,
    environment,
    requestId: `req-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`,
    timezone,
  };
}

/** Контекст фоновой операции (worker): тот же интерфейс, другой actorType. */
export function workerExecutionContext(projectId: string, timezone: string, operationId: string): ExecutionContext {
  return {
    actorId: "worker",
    actorType: "worker",
    projectId,
    environment: "LOCAL",
    requestId: operationId,
    timezone,
  };
}

/**
 * Аудит-срез контекста: то, что попадает в details аудита и provenance.
 * requestId позволяет связать все записи одной пользовательской операции.
 */
export function executionContextForAudit(ctx: ExecutionContext) {
  return {
    actorId: ctx.actorId,
    actorType: ctx.actorType,
    environment: ctx.environment,
    requestId: ctx.requestId,
  };
}

/** Дедупликационный ключ фоновой операции: env:project:operation. */
export function dedupeKeyFor(ctx: Pick<ExecutionContext, "environment" | "projectId">, operation: string): string {
  return `${ctx.environment}:${ctx.projectId}:${operation}`;
}
