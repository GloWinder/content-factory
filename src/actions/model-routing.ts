"use server";

import { revalidatePath } from "next/cache";
import { actionOk, formToObject, parseWith, runAction, type ActionState } from "@/lib/action-result";
import { getDefaultProject } from "@/lib/project";
import {
  cloneModelConfiguration,
  createModelConfiguration,
  deleteAgentOverride,
  deleteModelConfiguration,
  rollbackHistoryVersion,
  saveAgentOverride,
  saveRoleConfiguration,
  updateModelConfiguration,
} from "@/lib/model-routing-admin";
import {
  historyRollbackSchema,
  modelAgentDeleteSchema,
  modelAgentUpdateSchema,
  modelConfigurationSchema,
  modelConfigurationUpdateSchema,
  modelRoleUpdateSchema,
} from "@/lib/model-routing-schemas";
import { isModelRole } from "@/lib/model-routing-service";
import {
  executePreviewCall,
  runAssignedModelDiagnostics,
} from "@/lib/model-routing-diagnostics-service";

function revalidateModelRouting() {
  revalidatePath("/settings/models");
  revalidatePath("/settings");
  revalidatePath("/models/arena");
  revalidatePath("/inbox");
}

export async function updateModelRoleAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("model_routing.role.update", async () => {
    const project = await getDefaultProject();
    const raw = formToObject(formData);
    const role = raw.role;
    if (!role || !isModelRole(role)) return { ok: false, message: "Неизвестная роль." };
    const parsed = parseWith(modelRoleUpdateSchema, raw);
    if (!parsed.success) return parsed.state;
    const result = await saveRoleConfiguration({
      projectId: project.id,
      role,
      actor: "local-user",
      data: parsed.data,
    });
    revalidateModelRouting();
    return actionOk(
      `Роль ${role} сохранена: ${result.status}, версия ${result.config.version}. Активные Job не изменены.`,
    );
  });
}

export async function updateModelAgentAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("model_routing.agent.update", async () => {
    const project = await getDefaultProject();
    const raw = formToObject(formData);
    const agentId = raw.agentId;
    if (!agentId) return { ok: false, message: "Не указан agentId." };
    const parsed = parseWith(modelAgentUpdateSchema, raw);
    if (!parsed.success) return parsed.state;
    const saved = await saveAgentOverride({
      projectId: project.id,
      agentId,
      actor: "local-user",
      data: parsed.data,
    });
    revalidateModelRouting();
    return actionOk(`Agent override ${agentId} сохранён: версия ${saved.version}.`);
  });
}

export async function deleteModelAgentOverrideAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("model_routing.agent.delete", async () => {
    const project = await getDefaultProject();
    const raw = formToObject(formData);
    const agentId = raw.agentId;
    if (!agentId) return { ok: false, message: "Не указан agentId." };
    const parsed = parseWith(modelAgentDeleteSchema, raw);
    if (!parsed.success) return parsed.state;
    await deleteAgentOverride({
      projectId: project.id,
      agentId,
      actor: "local-user",
      data: parsed.data,
    });
    revalidateModelRouting();
    return actionOk(`Override ${agentId} удалён; агент снова наследует модель роли.`);
  });
}

export async function createModelConfigurationAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("model_configuration.create", async () => {
    const project = await getDefaultProject();
    const parsed = parseWith(modelConfigurationSchema, formToObject(formData));
    if (!parsed.success) return parsed.state;
    const created = await createModelConfiguration({
      projectId: project.id,
      actor: "local-user",
      data: parsed.data,
    });
    revalidateModelRouting();
    return actionOk(`ModelConfiguration <${created.name}> создана.`);
  });
}

export async function updateModelConfigurationAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("model_configuration.update", async () => {
    const project = await getDefaultProject();
    const raw = formToObject(formData);
    const modelConfigurationId = raw.modelConfigurationId;
    if (!modelConfigurationId) return { ok: false, message: "Не указана ModelConfiguration." };
    const parsed = parseWith(modelConfigurationUpdateSchema, raw);
    if (!parsed.success) return parsed.state;
    const updated = await updateModelConfiguration({
      projectId: project.id,
      modelConfigurationId,
      actor: "local-user",
      data: parsed.data,
    });
    revalidateModelRouting();
    return actionOk(`ModelConfiguration <${updated.name}> обновлена.`);
  });
}

export async function deleteModelConfigurationAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("model_configuration.delete", async () => {
    const project = await getDefaultProject();
    const modelConfigurationId = formToObject(formData).modelConfigurationId;
    if (!modelConfigurationId) return { ok: false, message: "Не указана ModelConfiguration." };
    await deleteModelConfiguration({
      projectId: project.id,
      modelConfigurationId,
      actor: "local-user",
    });
    revalidateModelRouting();
    return actionOk("ModelConfiguration удалена. История сохранена.");
  });
}

export async function cloneModelConfigurationAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("model_configuration.clone", async () => {
    const project = await getDefaultProject();
    const raw = formToObject(formData);
    if (!raw.modelConfigurationId || !raw.name?.trim() || !raw.slot?.trim()) {
      return { ok: false, message: "Нужны modelConfigurationId, name и slot." };
    }
    const created = await cloneModelConfiguration({
      projectId: project.id,
      modelConfigurationId: raw.modelConfigurationId,
      name: raw.name.trim(),
      slot: raw.slot.trim(),
      actor: "local-user",
    });
    revalidateModelRouting();
    return actionOk(`Клон создан: <${created.name}>. Включите его вручную.`);
  });
}

export async function runModelDiagnosticsAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("model_diagnostic.run_all", async () => {
    const project = await getDefaultProject();
    const raw = formToObject(formData);
    const environment = (raw.environment || project.environment) as "TEST" | "STAGING" | "PRODUCTION";
    const role = raw.role && isModelRole(raw.role) ? raw.role : undefined;
    const modelConfigurationIds = raw.modelConfigurationId ? [raw.modelConfigurationId] : undefined;
    const result = await runAssignedModelDiagnostics({
      projectId: project.id,
      environment,
      role,
      modelConfigurationIds,
      actor: "local-user",
    });
    revalidateModelRouting();
    return actionOk(
      `Диагностика: PASS ${result.summary.pass}, WARN ${result.summary.warn}, FAIL ${result.summary.fail}, UNKNOWN ${result.summary.unknown}. Routing не изменён.`,
    );
  });
}

export async function executeRoutingPreviewAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("model_routing.preview.execute", async () => {
    const project = await getDefaultProject();
    const raw = formToObject(formData);
    const result = await executePreviewCall({
      projectId: project.id,
      environment: (raw.environment || project.environment) as "TEST" | "STAGING" | "PRODUCTION",
      agentId: raw.agentId || null,
      taskType: raw.taskType || null,
      mode: (raw.mode || "BALANCED") as "FAST" | "BALANCED" | "QUALITY",
      markPrimaryUnavailable: raw.markPrimaryUnavailable === "true",
      actor: "local-user",
    });
    revalidateModelRouting();
    return actionOk(
      `Тестовый вызов: ${result.routing.effectiveModelName ?? "—"} → ${result.diagnostic.status}. Model: ${result.diagnostic.actualResponseModel ?? "—"}.`,
    );
  });
}

export async function rollbackModelRoutingAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return runAction("model_routing.rollback", async () => {
    const project = await getDefaultProject();
    const raw = formToObject(formData);
    const historyId = raw.historyId;
    if (!historyId) return { ok: false, message: "Не указана версия истории." };
    const parsed = parseWith(historyRollbackSchema, raw);
    if (!parsed.success) return parsed.state;
    const result = await rollbackHistoryVersion({
      projectId: project.id,
      historyId,
      environment: parsed.data.environment,
      confirmation: parsed.data.confirmation,
      reason: parsed.data.reason,
      actor: "local-user",
    });
    revalidateModelRouting();
    return actionOk(`Rollback выполнен: ${result.entityType} → версия ${result.version}.`);
  });
}
