import Link from "next/link";
import { saveBrandStepFormAction, saveProjectTypeFormAction } from "@/actions/brand";
import {
  PROJECT_TYPES,
  PROJECT_TYPE_DESCRIPTIONS,
  PROJECT_TYPE_LABELS,
  resolveBlocks,
  normalizeProjectType,
} from "@/lib/project-types";
import { BRAND_STEPS } from "@/lib/brand-profile";

const ERRORS: Record<string, string> = {
  name: "Название проекта обязательно. Заполните его, чтобы продолжить.",
  long: "Ответ слишком длинный. Сократите текст до 20 000 символов.",
  save: "Не удалось сохранить шаг. Подробности записаны в logs/app.log.",
  step: "Неизвестный шаг мастера. Вернитесь к первому шагу.",
};

export function SetupWizard({
  initialValues,
  initialStep,
  projectName,
  projectType,
  enabledBlocksJson,
  done = false,
  error,
}: {
  initialValues: Record<string, string>;
  initialStep: number;
  projectName: string;
  projectType: string | null;
  enabledBlocksJson: string | null;
  done?: boolean;
  error?: string;
}) {
  const type = normalizeProjectType(projectType);
  const blocks = resolveBlocks(type, enabledBlocksJson);
  const commercialCollapsed = !blocks.includes("commercial");
  const isB2B = type === "BUSINESS_CONTENT" || type === "CLIENT_MULTICHANNEL";

  // Видимые шаги: основной путь мастера для типа проекта.
  // Свёрнутые коммерческие шаги и B2B-only вопросы не показываются,
  // но остаются доступными по прямой ссылке и в базе знаний.
  const visibleSteps = BRAND_STEPS.filter((step) => {
    if (step.block && !blocks.includes(step.block)) return false;
    if (step.b2bOnly && !isB2B) return false;
    return true;
  });
  const commercialSteps = BRAND_STEPS.filter((step) => step.block === "commercial");

  const safeIndex = Math.min(Math.max(initialStep, 0), visibleSteps.length - 1);
  const step = visibleSteps[safeIndex];
  const value = initialValues[step.id] ?? "";

  const filled = BRAND_STEPS.filter(
    (item) => (initialValues[item.id] ?? "").trim().length > 0,
  ).length;
  const percent = Math.round((filled / BRAND_STEPS.length) * 100);

  if (done) {
    const missing = BRAND_STEPS.filter(
      (item) => (initialValues[item.id] ?? "").trim().length === 0,
    );
    return (
      <div className="space-y-4">
        <div className="panel p-6">
          <div className="font-mono text-[10px] uppercase tracking-[0.22em] text-lime">
            Мастер завершён
          </div>
          <h2 className="mt-2 text-xl font-semibold text-paper">
            База знаний «{projectName}» сохранена
          </h2>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-fog">
            Заполнено {filled} из {BRAND_STEPS.length} полей ({percent}%). Ответы записаны в SQLite и
            в Markdown-файлы каталога <span className="font-mono text-fog-2">brand/</span>.
            Незаполненные поля помечены как TODO.
          </p>
          {missing.length > 0 && (
            <div className="mt-4 rounded-xl border border-amber/25 bg-amber/[0.06] p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-amber">
                Осталось TODO: {missing.length}
              </div>
              <ul className="mt-2 space-y-1 text-[11px] leading-relaxed text-fog-2">
                {missing.map((item) => (
                  <li key={item.id}>
                    <Link
                      href={`/setup?step=${item.id}`}
                      className="hover:text-lime"
                    >
                      {item.number}. {item.title}
                    </Link>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-[10px] text-fog">
                Content Factory не придумывает недостающие данные: пустые поля остаются TODO.
              </p>
            </div>
          )}
          <div className="mt-5 flex flex-wrap gap-2">
            <Link href="/brand" className="btn btn-primary">
              Открыть базу знаний
            </Link>
            <Link href="/research" className="btn">
              Исследование аудитории и темы
            </Link>
            <Link href="/projects" className="btn">
              Все проекты
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const previous = safeIndex > 0 ? visibleSteps[safeIndex - 1] : null;
  const next = safeIndex < visibleSteps.length - 1 ? visibleSteps[safeIndex + 1] : null;

  return (
    <div className="grid gap-5 lg:grid-cols-[260px_1fr]">
      <aside className="panel h-fit p-3">
        <div className="mb-3 px-1">
          <div className="flex items-center justify-between font-mono text-[9px] uppercase tracking-wider text-fog/60">
            <span>Прогресс</span>
            <span className="text-lime">{percent}%</span>
          </div>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/5">
            <div
              className="h-full rounded-full bg-gradient-to-r from-lime/60 to-lime"
              style={{ width: `${percent}%` }}
            />
          </div>
          <div className="mt-1 text-[10px] text-fog">
            {filled} из {BRAND_STEPS.length} полей
          </div>
          <div className="mt-2 rounded-lg border border-line-soft bg-ink/30 px-2 py-1.5">
            <div className="font-mono text-[9px] uppercase tracking-wider text-fog/60">
              Тип проекта
            </div>
            <div className="text-[11px] text-paper">{PROJECT_TYPE_LABELS[type]}</div>
          </div>
        </div>
        <div className="max-h-[420px] space-y-0.5 overflow-y-auto pr-1">
          {visibleSteps.map((item, itemIndex) => {
            const itemFilled = (initialValues[item.id] ?? "").trim().length > 0;
            const active = itemIndex === safeIndex;
            return (
              <Link
                key={item.id}
                href={`/setup?step=${item.id}`}
                className={`flex items-center gap-2 rounded-lg px-2 py-1.5 text-[11px] transition ${
                  active
                    ? "bg-lime/10 text-lime"
                    : "text-fog hover:bg-white/[0.04] hover:text-paper"
                }`}
              >
                <span
                  className={`grid h-5 w-5 shrink-0 place-items-center rounded font-mono text-[9px] ${
                    itemFilled
                      ? "bg-lime/15 text-lime"
                      : active
                        ? "bg-white/10 text-paper"
                        : "bg-white/5 text-fog/60"
                  }`}
                >
                  {itemFilled ? "✓" : item.number}
                </span>
                <span className="truncate">{item.title}</span>
              </Link>
            );
          })}
          {commercialCollapsed && commercialSteps.length > 0 && (
            <details className="mt-2">
              <summary className="cursor-pointer rounded-lg px-2 py-1.5 text-[11px] text-fog/70 hover:text-paper">
                + Добавить услуги или коммерческие цели
              </summary>
              <p className="px-2 pb-1 text-[9px] leading-relaxed text-fog/60">
                Появятся шаги о продуктах, преимуществах, кейсах и целевом действии.
                Необязательно и не блокирует готовность.
              </p>
              <div className="space-y-0.5">
                {commercialSteps.map((item) => (
                  <Link
                    key={item.id}
                    href={`/setup?step=${item.id}`}
                    className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-[11px] text-fog/70 hover:bg-white/[0.04] hover:text-paper"
                  >
                    <span className="grid h-5 w-5 shrink-0 place-items-center rounded font-mono text-[9px] bg-white/5 text-fog/60">
                      {item.number}
                    </span>
                    <span className="truncate">{item.title}</span>
                  </Link>
                ))}
              </div>
            </details>
          )}
        </div>
      </aside>

      <div className="panel p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-line-soft pb-3">
          <div className="font-mono text-[10px] uppercase tracking-[0.2em] text-lime">
            Шаг {step.number} из {BRAND_STEPS.length} · {step.group}
          </div>
          <span className="chip !text-[9px]">{step.title}</span>
        </div>

        {error && ERRORS[error] && (
          <div className="mb-4 rounded-lg border border-rose/25 bg-rose/10 px-3 py-2 text-[11px] text-rose">
            {ERRORS[error]}
          </div>
        )}

        <h2 className="text-lg font-semibold tracking-tight text-paper">{step.question}</h2>
        <p className="mt-1.5 max-w-2xl text-[12px] leading-relaxed text-fog">{step.hint}</p>

        <form action={saveBrandStepFormAction} className="mt-5 space-y-3">
          <input type="hidden" name="stepId" value={step.id} />
          {step.multiline ? (
            <textarea
              key={step.id}
              name="value"
              defaultValue={value}
              placeholder={step.placeholder}
              className="field min-h-[180px]"
            />
          ) : (
            <input
              key={step.id}
              name="value"
              defaultValue={value}
              placeholder={step.placeholder}
              className="field"
            />
          )}

          <p className="text-[10px] leading-relaxed text-fog/70">
            Если данных нет — оставьте поле пустым. Оно сохранится как{" "}
            <span className="font-mono text-amber">TODO</span>. Content Factory не придумывает
            кейсы, цифры, клиентов и преимущества.
          </p>

          <div className="flex flex-wrap items-center gap-2 border-t border-line-soft pt-3">
            {previous ? (
              <Link href={`/setup?step=${previous.id}`} className="btn">
                ← Назад
              </Link>
            ) : (
              <span className="btn pointer-events-none opacity-40">← Назад</span>
            )}
            <Link href={next ? `/setup?step=${next.id}` : "/setup?done=1"} className="btn btn-ghost">
              Пропустить
            </Link>
            <button type="submit" className="btn btn-primary">
              {next ? "Сохранить и далее →" : "Сохранить и завершить"}
            </button>
            <Link href="/brand" className="ml-auto text-[11px] text-fog hover:text-lime">
              Выйти в базу знаний
            </Link>
          </div>
        </form>
      </div>
    </div>
  );
}

/**
 * Экран первого вопроса мастера: «Что вы хотите вести?».
 * Выбор типа проекта не запрещает ничего: он задаёт рекомендуемый
 * основной путь и набор шагов по умолчанию.
 */
export function ProjectTypeQuestion({
  projectType,
}: {
  projectType: string | null;
}) {
  const current = normalizeProjectType(projectType);
  return (
    <div className="panel p-5 sm:p-6">
      <div className="mb-4 border-b border-line-soft pb-3">
        <div className="font-mono text-[10px] uppercase tracking-[0.2em] text-lime">
          Первый вопрос
        </div>
      </div>
      <h2 className="text-lg font-semibold tracking-tight text-paper">Что вы хотите вести?</h2>
      <p className="mt-1.5 max-w-2xl text-[12px] leading-relaxed text-fog">
        Тип задаёт рекомендуемый набор вопросов мастера. Он ничего не запрещает: коммерческие
        блоки для блога можно включить позже, и они не заблокируют готовность.
      </p>
      <form action={saveProjectTypeFormAction} className="mt-5 space-y-2">
        {PROJECT_TYPES.map((type) => (
          <label
            key={type}
            className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition ${
              current === type
                ? "border-lime/40 bg-lime/[0.06]"
                : "border-line-soft bg-ink/30 hover:border-line"
            }`}
          >
            <input
              type="radio"
              name="projectType"
              value={type}
              defaultChecked={current === type}
              className="mt-0.5"
            />
            <span>
              <span className="block text-[12px] font-medium text-paper">
                {PROJECT_TYPE_LABELS[type]}
              </span>
              <span className="block text-[10px] leading-relaxed text-fog/70">
                {PROJECT_TYPE_DESCRIPTIONS[type]}
              </span>
            </span>
          </label>
        ))}
        <div className="flex flex-wrap items-center gap-2 border-t border-line-soft pt-3">
          <button type="submit" className="btn btn-primary">
            Сохранить и перейти к вопросам →
          </button>
          <Link href="/setup?step=project-name" className="btn btn-ghost">
            Пропустить
          </Link>
        </div>
      </form>
    </div>
  );
}
