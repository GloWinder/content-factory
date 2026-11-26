import Link from "next/link";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { formatDateTime } from "@/lib/format";
import { updateSettingAction, updateTopicScoreWeightsAction, updateImageProviderSettingsAction, updateCmsSettingsAction } from "@/actions/settings";
import {
  cleanupTestRunAction,
  finishTestRunAction,
  startTestRunAction,
} from "@/actions/test-run";
import { ActionButton, ActionForm } from "@/components/action-form";
import { TopicScoreWeightsForm } from "@/components/topic-score-weights-form";
import { PageHeader, Section, EmptyState } from "@/components/ui";
import { SettingsSearch } from "@/components/settings-search";
import { getCmsSettings } from "@/lib/cms/settings";
import { TOPIC_SCORE_SETTING_KEY, parseTopicScoreWeights } from "@/lib/topic-score";
import { getCriticSettings } from "@/lib/critic-settings";
import { updateCriticSettingsAction } from "@/actions/critic";
import { ensureTopicDiscoveryRouting } from "@/lib/model-routing";

export const dynamic = "force-dynamic";
export const metadata = { title: "Настройки" };

function groupLabel(key: string) {
  const prefix = key.split(".")[0];
  const labels: Record<string, string> = {
    publish: "Публикация",
    images: "Изображения",
    research: "Исследования",
    wordstat: "Wordstat",
    app: "Приложение",
  };
  return labels[prefix] ?? "Прочее";
}

export default async function SettingsPage() {
  const project = await getDefaultProject();
  const settings = await prisma.setting.findMany({
    where: { projectId: project.id },
    orderBy: { key: "asc" },
  });

  const weightsSetting = settings.find((setting) => setting.key === TOPIC_SCORE_SETTING_KEY);
  const scoreWeights = parseTopicScoreWeights(weightsSetting?.value);
  const imageSettingKeys = [
    "images.provider",
    "images.model",
    "images.base_url",
    "images.api_key_env",
    "images.max_file_mb",
    "images.generation_enabled",
  ];
  const imageSettings = Object.fromEntries(
    settings
      .filter((setting) => imageSettingKeys.includes(setting.key))
      .map((setting) => [setting.key, setting.value]),
  );
  const imageApiKeyEnv = imageSettings["images.api_key_env"] || "IMAGE_PROVIDER_API_KEY";
  const imageApiKeyConfigured = Boolean(process.env[imageApiKeyEnv]?.trim());
  const cmsSettings = await getCmsSettings(project.id);
  const criticSettings = await getCriticSettings(project.id);
  const topicDiscoveryRule = await ensureTopicDiscoveryRouting(project.id).catch(() => null);
  const testRuns = await prisma.testRun.findMany({
    where: { projectId: project.id },
    orderBy: { startedAt: "desc" },
    take: 10,
  });
  const activeTestRun = testRuns.find((run) => run.id === project.activeTestRunId) ?? null;
  const cmsSettingKeys = [
    "cms.provider",
    "cms.wordpress.base_url",
    "cms.wordpress.username",
    "cms.wordpress.app_password_env",
    "cms.publish_confirmation_required",
    "cms.timeout_ms",
  ];
  const visibleSettings = settings.filter(
    (setting) =>
      setting.key !== TOPIC_SCORE_SETTING_KEY &&
      !imageSettingKeys.includes(setting.key) &&
      !cmsSettingKeys.includes(setting.key),
  );

  const groups = new Map<string, typeof settings>();
  for (const setting of visibleSettings) {
    const label = groupLabel(setting.key);
    groups.set(label, [...(groups.get(label) ?? []), setting]);
  }

  const apiTokenConfigured = Boolean(process.env.CONTENT_FACTORY_API_TOKEN?.trim());

  return (
    <div className="animate-fade-up">
      <PageHeader
        eyebrow="Настройки"
        title="Контур и безопасность"
        description="Настройки хранятся в SQLite. Секреты — только в переменных окружения: приложение отказывается сохранять секретные значения в базе."
        actions={<Link href="/docs" className="btn">Документация</Link>}
      />

      <SettingsSearch />

      <div className="mb-5 grid gap-2 sm:grid-cols-3">
        <div className="min-w-0 rounded-xl border border-line bg-panel/50 px-3 py-2.5">
          <div className="text-[10px] uppercase tracking-wider text-fog/60">DATABASE_URL</div>
          <div className="mt-0.5 break-all font-mono text-[11px] text-fog-2">
            {process.env.DATABASE_URL ?? "не задан"}
          </div>
        </div>
        <div className="min-w-0 rounded-xl border border-line bg-panel/50 px-3 py-2.5">
          <div className="text-[10px] uppercase tracking-wider text-fog/60">API import token</div>
          <div className="mt-0.5 font-mono text-[11px]">
            <span className={apiTokenConfigured ? "text-lime" : "text-amber"}>
              {apiTokenConfigured ? "настроен" : "не настроен"}
            </span>
          </div>
        </div>
        <div className="min-w-0 rounded-xl border border-line bg-panel/50 px-3 py-2.5">
          <div className="text-[10px] uppercase tracking-wider text-fog/60">Режим</div>
          <div className="mt-0.5 font-mono text-[11px] text-lime">local / MVP</div>
        </div>
      </div>

      <Section
        title="Модели и маршрутизация"
        description="Семь модельных ролей, агенты, override, fallback, reviewer separation, диагностика, preview и история"
        action={<Link href="/settings/models" className="btn !px-2.5 !py-1.5 !text-[11px]">Открыть</Link>}
        className="mb-5"
      >
        <div className="grid gap-2 text-[10px] text-fog-2 sm:grid-cols-3">
          <div className="rounded-lg border border-line bg-ink/30 p-2.5">
            <div className="font-mono text-[9px] uppercase tracking-wider text-fog/60">Roles</div>
            <div className="mt-1 text-paper">RESEARCH · STRATEGY · WRITER · CRITIC · EDITOR · VISUAL · CODING</div>
          </div>
          <div className="rounded-lg border border-line bg-ink/30 p-2.5">
            <div className="font-mono text-[9px] uppercase tracking-wider text-fog/60">Inheritance</div>
            <div className="mt-1 text-paper">agent override → role primary → project default → system default</div>
          </div>
          <div className="rounded-lg border border-line bg-ink/30 p-2.5">
            <div className="font-mono text-[9px] uppercase tracking-wider text-fog/60">Environments</div>
            <div className="mt-1 text-paper">TEST / STAGING / PRODUCTION раздельны; PRODUCTION требует confirmation phrase.</div>
          </div>
        </div>
      </Section>

      <div className="mb-5 rounded-xl border border-amber/20 bg-amber/[0.06] p-4">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-amber">
          Секреты не хранятся в приложении
        </div>
        <p className="mt-1 text-xs leading-relaxed text-fog-2">
          Токены, пароли и ключи API задаются только в <span className="font-mono">.env</span> на
          сервере. Поле «секрет» в настройках заблокировано. В файловом журнале значения с именами
          token/secret/password/apiKey редактируются.
        </p>
      </div>

      <Section
        title="Environment и тестовый прогон"
        description="TEST / STAGING / PRODUCTION, testRunId и очистка E2E-данных"
        className="mb-5"
      >
        <div className="mb-3 flex flex-wrap items-center gap-2 text-[11px]">
          <span className="chip !text-[9px]">Environment: {project.environment}</span>
          <span className="text-fog">
            Меняется в карточке проекта. В PRODUCTION публикация требует productionReady.
          </span>
        </div>

        {activeTestRun ? (
          <div className="space-y-3 rounded-lg border border-amber/25 bg-amber/[0.06] p-3">
            <div className="text-[11px] text-amber">
              Активный testRunId: <span className="font-mono">{activeTestRun.id}</span>
            </div>
            <p className="text-[10px] leading-relaxed text-fog-2">
              Новые направления, темы, ТЗ, статьи, изображения, публикации, задания и исследования
              помечаются этим ID. После проверки завершите прогон и очистите его.
            </p>
            <div className="flex flex-wrap gap-2">
              <ActionButton
                action={finishTestRunAction}
                fields={{}}
                label="Завершить тестовый прогон"
              />
            </div>
            <ActionForm
              action={cleanupTestRunAction}
              submitLabel="Очистить E2E-run"
              variant="danger"
              className="border-t border-amber/20 pt-3"
            >
              <input type="hidden" name="testRunId" value={activeTestRun.id} />
              <label className="label" htmlFor="cleanup-confirmation">
                Подтверждение очистки
              </label>
              <input
                id="cleanup-confirmation"
                name="confirmation"
                className="field font-mono"
                placeholder={`CLEANUP ${activeTestRun.id}`}
                required
              />
              <p className="text-[10px] leading-relaxed text-amber">
                Будут удалены все сущности с этим testRunId. Введите точную фразу.
              </p>
            </ActionForm>
          </div>
        ) : (
          <div className="rounded-lg border border-line bg-ink/30 p-3">
            <p className="mb-2 text-[10px] leading-relaxed text-fog">
              Активного тестового прогона нет. Начните его перед safe-E2E, чтобы затем удалить все
              созданные данные одной операцией.
            </p>
            <ActionForm action={startTestRunAction} submitLabel="Начать тестовый прогон" variant="primary">
              <label className="label" htmlFor="test-run-label">
                Метка прогона
              </label>
              <input
                id="test-run-label"
                name="label"
                className="field"
                placeholder="Например: safe-e2e-2026-11-20"
              />
            </ActionForm>
          </div>
        )}

        {testRuns.length > 0 && (
          <div className="mt-4 space-y-1.5 border-t border-line-soft pt-3">
            <div className="font-mono text-[9px] uppercase tracking-wider text-fog/50">
              Последние прогоны
            </div>
            {testRuns.map((run) => (
              <div key={run.id} className="flex flex-wrap items-center gap-2 text-[10px]">
                <span className="font-mono text-fog-2">{run.id}</span>
                <span
                  className={
                    run.status === "active"
                      ? "text-amber"
                      : run.status === "cleaned"
                        ? "text-lime"
                        : "text-fog"
                  }
                >
                  {run.status}
                </span>
                <span className="text-fog/60">{formatDateTime(run.startedAt)}</span>
                {run.cleanedAt && (
                  <span className="text-fog/60">cleaned: {formatDateTime(run.cleanedAt)}</span>
                )}
              </div>
            ))}
          </div>
        )}
      </Section>

      <Section
        title="Критик контента"
        description="Внутренние эвристики оригинальности, шаблонности, ценности и преимущества"
        className="mb-5"
      >
        <div className="mb-3 rounded-lg border border-amber/20 bg-amber/[0.05] p-3 text-[10px] leading-relaxed text-amber">
          Настройки — внутренние эвристики. Они не являются AI-detector, не доказывают авторство и не
          заменяют юридическую проверку плагиата. Пороговые значения влияют на уровни GREEN/YELLOW/RED.
        </div>
        <ActionForm action={updateCriticSettingsAction} submitLabel="Сохранить критик контента" variant="primary">
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <label className="flex items-center gap-2 text-[10px] text-fog-2">
              <input type="checkbox" name="enabled" defaultChecked={criticSettings.enabled} />
              Критик контента включён
            </label>
            <label className="flex items-center gap-2 text-[10px] text-fog-2">
              <input type="checkbox" name="requiredFullReview" defaultChecked={criticSettings.requiredFullReview} />
              full-review обязателен
            </label>
            <label className="flex items-center gap-2 text-[10px] text-fog-2">
              <input type="checkbox" name="autoFixEnabled" defaultChecked={criticSettings.autoFixEnabled} />
              автоисправление
            </label>
            <label className="flex items-center gap-2 text-[10px] text-fog-2">
              <input
                type="checkbox"
                name="riskAcceptanceEnabled"
                defaultChecked={criticSettings.riskAcceptanceEnabled}
              />
              принятие риска
            </label>
          </div>

          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block text-[10px] text-fog">
              GREEN: больше лучше
              <input
                name="higherBetterGreen"
                type="number"
                min={0}
                max={100}
                className="field mt-1"
                defaultValue={criticSettings.thresholds.higherBetter.green}
              />
            </label>
            <label className="block text-[10px] text-fog">
              YELLOW: больше лучше
              <input
                name="higherBetterYellow"
                type="number"
                min={0}
                max={100}
                className="field mt-1"
                defaultValue={criticSettings.thresholds.higherBetter.yellow}
              />
            </label>
            <label className="block text-[10px] text-fog">
              GREEN: больше хуже
              <input
                name="higherWorseGreen"
                type="number"
                min={0}
                max={100}
                className="field mt-1"
                defaultValue={criticSettings.thresholds.higherWorse.green}
              />
            </label>
            <label className="block text-[10px] text-fog">
              YELLOW: больше хуже
              <input
                name="higherWorseYellow"
                type="number"
                min={0}
                max={100}
                className="field mt-1"
                defaultValue={criticSettings.thresholds.higherWorse.yellow}
              />
            </label>
            <label className="block text-[10px] text-fog">
              Макс. конкурентов
              <input
                name="maxCompetitors"
                type="number"
                min={1}
                max={50}
                className="field mt-1"
                defaultValue={criticSettings.maxCompetitors}
              />
            </label>
            <label className="block text-[10px] text-fog">
              Макс. своих статей
              <input
                name="maxInternalArticles"
                type="number"
                min={1}
                max={50}
                className="field mt-1"
                defaultValue={criticSettings.maxInternalArticles}
              />
            </label>
            <label className="block text-[10px] text-fog">
              Мин. evidence
              <input
                name="minEvidence"
                type="number"
                min={1}
                max={10}
                className="field mt-1"
                defaultValue={criticSettings.minEvidence}
              />
            </label>
            <label className="block text-[10px] text-fog">
              Свежесть конкурентов, дней
              <input
                name="competitorFreshnessDays"
                type="number"
                min={1}
                max={3650}
                className="field mt-1"
                defaultValue={criticSettings.competitorFreshnessDays}
              />
            </label>
          </div>

          <div className="grid gap-2 sm:grid-cols-3">
            <label className="block text-[10px] text-fog">
              Блокирующие severity: TEST
              <input
                name="blockingSeverityTest"
                className="field mt-1 font-mono"
                defaultValue={(criticSettings.blockingSeverity.TEST ?? []).join(", ")}
                placeholder="пусто"
              />
            </label>
            <label className="block text-[10px] text-fog">
              Блокирующие severity: STAGING
              <input
                name="blockingSeverityStaging"
                className="field mt-1 font-mono"
                defaultValue={(criticSettings.blockingSeverity.STAGING ?? []).join(", ")}
              />
            </label>
            <label className="block text-[10px] text-fog">
              Блокирующие severity: PRODUCTION
              <input
                name="blockingSeverityProduction"
                className="field mt-1 font-mono"
                defaultValue={(criticSettings.blockingSeverity.PRODUCTION ?? []).join(", ")}
              />
            </label>
          </div>

          <div className="grid gap-2 sm:grid-cols-3">
            {(["TEST", "STAGING", "PRODUCTION"] as const).map((environment) => {
              const rules = criticSettings.completenessRules[environment] ?? {
                allowPartial: false,
                allowInsufficient: false,
              };
              const suffix =
                environment === "TEST"
                  ? "Test"
                  : environment === "STAGING"
                    ? "Staging"
                    : "Production";
              return (
                <div key={environment} className="rounded-lg border border-line-soft bg-ink/20 p-2">
                  <div className="font-mono text-[9px] text-fog/60">{environment}</div>
                  <label className="mt-1 flex items-center gap-2 text-[10px] text-fog-2">
                    <input
                      type="checkbox"
                      name={`allowPartial${suffix}`}
                      defaultChecked={rules.allowPartial}
                    />
                    разрешён PARTIAL
                  </label>
                  <label className="mt-1 flex items-center gap-2 text-[10px] text-fog-2">
                    <input
                      type="checkbox"
                      name={`allowInsufficient${suffix}`}
                      defaultChecked={rules.allowInsufficient}
                    />
                    разрешён INSUFFICIENT_DATA
                  </label>
                </div>
              );
            })}
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block text-[10px] text-fog">
              Кто принимает риск
              <input
                name="riskAcceptanceRole"
                className="field mt-1"
                defaultValue={criticSettings.riskAcceptanceRole}
              />
            </label>
            <label className="mt-5 flex items-center gap-2 text-[10px] text-fog-2">
              <input
                type="checkbox"
                name="riskAcceptanceNoteRequired"
                defaultChecked={criticSettings.riskAcceptanceNoteRequired}
              />
              причина принятия риска обязательна
            </label>
          </div>
        </ActionForm>
      </Section>

      <Section
        title="Автор и стиль"
        description="Настройте, как автор пишет статьи проекта, и добавьте хорошие или нежелательные примеры стиля"
        className="mb-5"
      >
        <div className="grid gap-3 md:grid-cols-2">
          <div className="rounded-lg border border-line bg-ink/30 p-4">
            <h3 className="text-sm font-medium text-paper">Профиль автора</h3>
            <p className="mt-1 text-xs text-fog-2">Тон, аудитория, структура, запреты и правила написания.</p>
            <Link href="/writer-profile" className="btn mt-3 !px-2.5 !py-1.5 !text-[11px]">Настроить автора</Link>
          </div>
          <div className="rounded-lg border border-line bg-ink/30 p-4">
            <h3 className="text-sm font-medium text-paper">Примеры стиля</h3>
            <p className="mt-1 text-xs text-fog-2">Добавьте хорошие и плохие примеры, проверьте найденные особенности и сохраните подтверждённые правила.</p>
            <Link href="/style-references" className="btn mt-3 !px-2.5 !py-1.5 !text-[11px]">Управлять примерами</Link>
          </div>
        </div>
      </Section>

      <Section
        title="Выбор модели"
        description="TOPIC_DISCOVERY · решение подтверждено человеком"
        className="mb-5"
      >
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <span className="chip !text-[8px] !text-lime">
            {topicDiscoveryRule?.status ?? "NO_RULE"}
          </span>
          <Link href="/models/arena" className="text-[10px] text-cyan hover:underline">
            Открыть сравнение моделей
          </Link>
        </div>
        {topicDiscoveryRule ? (
          <div className="grid gap-2 text-[10px] text-fog-2 sm:grid-cols-2 lg:grid-cols-4">
            <div>Primary: <span className="text-paper">{topicDiscoveryRule.primaryModelName}</span></div>
            <div>Fallback: <span className="text-paper">{topicDiscoveryRule.fallbackModelName}</span></div>
            <div>Budget fallback: <span className="text-paper">{topicDiscoveryRule.budgetFallbackModelName}</span></div>
            <div>Challenger: <span className="text-paper">{topicDiscoveryRule.challengerModelName}</span></div>
          </div>
        ) : (
          <p className="text-[10px] text-fog">Правило TOPIC_DISCOVERY не создано.</p>
        )}
        <p className="mt-2 text-[9px] leading-relaxed text-fog/60">
          Правило относится только к TOPIC_DISCOVERY. ARTICLE_WRITING, CONTENT_CRITIC, HUMAN_EDITING,
          FACT_CHECK, SEO_REVIEW, COMPETITOR_ANALYSIS и CONTENT_BRIEF не затронуты.
        </p>
      </Section>

      <Section
        title="Приоритизация тем"
        description="Веса внутренней оценки. Сумма должна быть 100%"
        className="mb-5"
      >
        <div className="mb-4 rounded-lg border border-amber/20 bg-amber/[0.05] p-3 text-[10px] leading-relaxed text-amber">
          Оценка используется только для внутренней приоритизации. Она не называется вероятностью
          выхода в топ и не прогнозирует позицию в поиске.
        </div>
        <TopicScoreWeightsForm action={updateTopicScoreWeightsAction} weights={scoreWeights} />
      </Section>

      <Section
        title="Провайдер изображений"
        description="Модель, API и переменная окружения с секретным ключом"
        className="mb-5"
      >
        <div className="mb-4 rounded-lg border border-amber/20 bg-amber/[0.05] p-3 text-[10px] leading-relaxed text-amber">
          Секретный ключ хранится только в <span className="font-mono">.env</span>. В базе
          хранится имя переменной, а не её значение. Статус ключа:{" "}
          <span className={imageApiKeyConfigured ? "text-lime" : "text-rose"}>
            {imageApiKeyConfigured ? "настроен" : "не настроен"}
          </span>
          .
        </div>
        <ActionForm action={updateImageProviderSettingsAction} submitLabel="Сохранить провайдера" variant="primary">
          <div className="grid gap-2 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="provider">
                Провайдер
              </label>
              <select
                id="provider"
                name="provider"
                className="field"
                defaultValue={imageSettings["images.provider"] ?? "openai-compatible"}
              >
                <option value="openai-compatible">OpenAI-compatible</option>
                <option value="none">Не использовать</option>
              </select>
            </div>
            <div>
              <label className="label" htmlFor="image-model">
                Модель
              </label>
              <input
                id="image-model"
                name="model"
                className="field"
                defaultValue={imageSettings["images.model"] ?? "gpt-image-1"}
                required
              />
            </div>
            <div>
              <label className="label" htmlFor="image-base-url">
                Base URL API
              </label>
              <input
                id="image-base-url"
                name="baseUrl"
                className="field"
                defaultValue={imageSettings["images.base_url"] ?? "https://api.openai.com/v1"}
                required
              />
            </div>
            <div>
              <label className="label" htmlFor="image-key-env">
                Переменная окружения с ключом
              </label>
              <input
                id="image-key-env"
                name="apiKeyEnv"
                className="field font-mono"
                defaultValue={imageApiKeyEnv}
                required
              />
            </div>
            <div>
              <label className="label" htmlFor="image-max-file">
                Максимальный размер файла, МБ
              </label>
              <input
                id="image-max-file"
                name="maxFileMb"
                type="number"
                min={1}
                max={100}
                className="field"
                defaultValue={imageSettings["images.max_file_mb"] ?? "10"}
              />
            </div>
            <label className="flex items-start gap-2 rounded-lg border border-line-soft bg-ink/30 p-3 text-[10px] text-fog-2">
              <input
                type="checkbox"
                name="generationEnabled"
                value="on"
                defaultChecked={imageSettings["images.generation_enabled"] === "true"}
                className="mt-0.5"
              />
              <span>
                Разрешить вызов провайдера. Без ключа в `.env` генерация вернёт ошибку и не будет
                имитировать результат.
              </span>
            </label>
          </div>
          <p className="text-[9px] leading-relaxed text-fog/60">
            Ключ не отображается и не сохраняется в SQLite. Для доступа к API задайте, например,
            <span className="font-mono"> IMAGE_PROVIDER_API_KEY</span> в `.env` и перезапустите
            приложение.
          </p>
        </ActionForm>
      </Section>

      <Section
        title="CMS"
        description="WordPress-адаптер и безопасная публикация"
        className="mb-5"
      >
        <div className="mb-4 rounded-lg border border-amber/20 bg-amber/[0.05] p-3 text-[10px] leading-relaxed text-amber">
          Пароль приложения WordPress хранится только в <span className="font-mono">.env</span>.
          В базе хранится имя переменной. Статус:{" "}
          <span className={cmsSettings.wordpress.appPasswordConfigured ? "text-lime" : "text-rose"}>
            {cmsSettings.wordpress.appPasswordConfigured ? "настроен" : "не настроен"}
          </span>
          . По умолчанию публикация требует диалог и фразу подтверждения.
        </div>
        <div className="mb-4 rounded-lg border border-line bg-ink/30 p-3 text-[10px] leading-relaxed text-fog-2">
          <div className="mb-1 font-mono text-[9px] uppercase tracking-wider text-lime">
            Штатный Mock CMS
          </div>
          Для безопасных тестов запустите <span className="font-mono">npm run cms:mock</span>. Mock
          слушает <span className="font-mono">http://localhost:3999</span>, принимает любой
          Basic-пароль и поддерживает draft, update, media и status. Публикация в нём не выходит за
          пределы локального процесса. Для E2E используйте{" "}
          <span className="font-mono">npm run test:e2e:safe</span>.
        </div>
        <ActionForm action={updateCmsSettingsAction} submitLabel="Сохранить настройки CMS" variant="primary">
          <div className="grid gap-2 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="cms-provider">
                Адаптер
              </label>
              <select
                id="cms-provider"
                name="provider"
                className="field"
                defaultValue={cmsSettings.provider}
              >
                <option value="wordpress">WordPress</option>
              </select>
            </div>
            <div>
              <label className="label" htmlFor="cms-base-url">
                Адрес WordPress
              </label>
              <input
                id="cms-base-url"
                name="baseUrl"
                className="field"
                defaultValue={cmsSettings.wordpress.baseUrl}
                required
              />
            </div>
            <div>
              <label className="label" htmlFor="cms-username">
                Пользователь WordPress
              </label>
              <input
                id="cms-username"
                name="username"
                className="field"
                defaultValue={cmsSettings.wordpress.username}
              />
            </div>
            <div>
              <label className="label" htmlFor="cms-password-env">
                Переменная окружения с Application Password
              </label>
              <input
                id="cms-password-env"
                name="appPasswordEnv"
                className="field font-mono"
                defaultValue={cmsSettings.wordpress.appPasswordEnv}
                required
              />
            </div>
            <div>
              <label className="label" htmlFor="cms-timeout">
                Таймаут, мс
              </label>
              <input
                id="cms-timeout"
                name="timeoutMs"
                type="number"
                min={1000}
                max={120000}
                className="field"
                defaultValue={cmsSettings.timeoutMs}
              />
            </div>
            <label className="flex items-start gap-2 rounded-lg border border-line-soft bg-ink/30 p-3 text-[10px] text-fog-2">
              <input
                type="checkbox"
                name="publishConfirmationRequired"
                value="on"
                defaultChecked={cmsSettings.publishConfirmationRequired}
                className="mt-0.5"
              />
              <span>
                Требовать диалог и фразу{" "}
                <span className="font-mono">ПОДТВЕРЖДАЮ ПУБЛИКАЦИЮ: &lt;slug&gt;</span>. Если
                выключить, публикация выполняется по кнопке без диалога.
              </span>
            </label>
          </div>
        </ActionForm>
      </Section>

      <div className="grid gap-5 lg:grid-cols-2">
        {[...groups.entries()].map(([group, items]) => (
          <Section key={group} title={group} description="Локальные настройки проекта">
            <div className="space-y-4">
              {items.map((setting) => (
                <div key={setting.id} className="rounded-lg border border-line-soft bg-ink/30 p-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="font-mono text-[10px] text-fog-2">{setting.key}</div>
                      <div className="mt-0.5 text-[10px] leading-relaxed text-fog">
                        {setting.key === "publish.default_mode" &&
                          "Публикация по умолчанию создаётся только как draft."}
                        {setting.key === "publish.real_enabled" &&
                          "Реальная публикация отключена до завершения локального MVP."}
                        {setting.key === "publish.confirmation_phrase" &&
                          "Фраза для отдельного подтверждения публикации."}
                        {setting.key === "images.generation_enabled" &&
                          "Генерация изображений отключена; доступны только ручные ассеты."}
                        {setting.key === "research.source" &&
                          "Источник исследований — Wordstat через браузерный skill."}
                        {setting.key === "research.region" && "Регион Wordstat по умолчанию."}
                        {setting.key === "research.api_import_enabled" &&
                          "Импорт через локальный API с Bearer-токеном."}
                        {setting.key === "wordstat.manual_login" &&
                          "Вход в Яндекс ID выполняет человек в браузере."}
                        {setting.key === "app.timezone" && "Часовой пояс отображения дат."}
                        {setting.key === "content.workflow_mode" &&
                          "Режим контура: SEMI_AUTOMATIC — одна кнопка «Проверить и улучшить статью» (факт-чек → редактура → Critic); MANUAL — каждое действие отдельно. Утверждения в обоих режимах только вручную."}
                      </div>
                    </div>
                    <span className="chip !text-[9px]">
                      {formatDateTime(setting.updatedAt)}
                    </span>
                  </div>
                  <ActionForm action={updateSettingAction} submitLabel="Сохранить" className="mt-2">
                    <input type="hidden" name="key" value={setting.key} />
                    <input
                      name="value"
                      defaultValue={setting.value}
                      aria-label={`Значение настройки ${setting.key}`}
                      className="field font-mono !text-[11px]"
                    />
                  </ActionForm>
                </div>
              ))}
              {items.length === 0 && <EmptyState title="Настроек нет" />}
            </div>
          </Section>
        ))}
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <Section title="Wordstat и браузерный skill" description="Ограничения и ручные шаги">
          <ul className="space-y-2 text-[11px] leading-relaxed text-fog-2">
            <li>• Скилл: <span className="font-mono text-lime">Browser</span> (in-app browser).</li>
            <li>• Открывает страницы, работает с авторизованной сессией, вводит запросы, переключает вкладки, читает таблицы, скачивает CSV, делает снимки.</li>
            <li>• Вход в Яндекс ID, 2FA и капчу выполняет человек. Агент не обходит защиту.</li>
            <li>• Wordstat API не используется.</li>
          </ul>
          <Link href="/docs" className="mt-3 inline-block text-[11px] text-lime hover:underline">
            Открыть отчёт аудита →
          </Link>
        </Section>

        <Section title="Границы MVP" description="Что намеренно не подключено">
          <div className="grid gap-2 sm:grid-cols-2">
            {[
              ["Реальный CMS", "отключён"],
              ["Генерация изображений", "отключена"],
              ["Wordstat API", "не используется"],
              ["Секреты в БД", "запрещены"],
              ["Публикация publish", "2 шага"],
              ["Файловый лог", "logs/app.log"],
            ].map(([title, value]) => (
              <div key={title} className="rounded-lg border border-line-soft bg-ink/30 p-2.5">
                <div className="text-[10px] text-fog">{title}</div>
                <div className="mt-0.5 font-mono text-[10px] text-lime">{value}</div>
              </div>
            ))}
          </div>
        </Section>
      </div>
    </div>
  );
}
