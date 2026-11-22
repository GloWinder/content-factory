import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { formatDateTime } from "@/lib/format";
import { evaluateBriefReadiness } from "@/lib/brief-readiness";
import { EXPERT_DATA_KINDS, EXPERT_DATA_KIND_META } from "@/lib/environments";
import { BRIEF_STATUS_META, type BriefStatus } from "@/lib/statuses";
import { answerExpertQuestionAction, approveBriefAction, refreshBriefReadinessAction, revokeBriefApprovalAction, updateBriefAction } from "@/actions/briefs";
import { createArticleFromTopicAction } from "@/actions/topics";
import { ActionButton, ActionForm } from "@/components/action-form";
import { PageHeader, Section, EmptyState } from "@/components/ui";

export const dynamic = "force-dynamic";

function statusTone(status: string): string {
  switch (status) {
    case "ready":
    case "approved":
      return "border-lime/25 bg-lime/10 text-lime";
    case "waiting-expert":
      return "border-amber/25 bg-amber/10 text-amber";
    case "archived":
      return "border-line bg-white/5 text-fog";
    default:
      return "border-cyan/25 bg-cyan/10 text-cyan";
  }
}

function Field({ label, value }: { label: string; value: string | null }) {
  return (
    <div>
      <div className="label">{label}</div>
      <p className="whitespace-pre-wrap text-[11px] leading-relaxed text-fog-2">
        {value?.trim() ? value : "—"}
      </p>
    </div>
  );
}

export default async function BriefPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const project = await getDefaultProject();
  const brief = await prisma.brief.findFirst({
    where: { id, projectId: project.id },
    include: {
      expertAnswers: { orderBy: { createdAt: "asc" } },
      topic: {
        include: {
          direction: true,
          pain: { include: { solutions: { include: { competitor: { select: { name: true } } } } } },
          need: true,
          product: { select: { id: true, name: true } },
          articles: { select: { id: true, title: true, status: true }, take: 1 },
        },
      },
    },
  });
  if (!brief) notFound();

  const topic = brief.topic;
  const readiness = evaluateBriefReadiness({
    direction: topic.direction,
    topic,
    pain: topic.pain,
    need: topic.need,
    brief,
  });
  const status = BRIEF_STATUS_META[readiness.status as BriefStatus]?.label ?? readiness.status;
  const answers = brief.expertAnswers;

  return (
    <div className="animate-fade-up">
      <div className="mb-4 flex flex-wrap gap-3 text-[11px]">
        <Link href={`/topics/${topic.id}`} className="text-fog hover:text-lime">
          ← Тема «{topic.title}»
        </Link>
        <Link href="/articles" className="text-fog hover:text-lime">
          Статьи
        </Link>
      </div>

      <PageHeader
        eyebrow="Техническое задание"
        title={brief.title ?? `ТЗ: ${topic.title}`}
        description={`Тема: ${topic.title}. Направление: ${topic.direction?.name ?? "не указано"}.`}
        actions={
          <>
            <span className={`rounded-full border px-2 py-0.5 text-[9px] ${statusTone(readiness.status)}`}>
              {status}
            </span>
            {topic.articles[0] && (
              <Link href={`/articles/${topic.articles[0].id}`} className="btn">
                Открыть статью
              </Link>
            )}
          </>
        }
      />

      <div className="grid gap-5 xl:grid-cols-3">
        <div className="space-y-5 xl:col-span-2">
          <Section title="Контекст" description="Сегмент, ситуация, боль и потребность">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Название ТЗ" value={brief.title} />
              <Field label="Сегмент аудитории" value={brief.segment} />
              <Field label="Ситуация читателя" value={brief.readerSituation} />
              <Field label="Поисковый интент" value={brief.searchIntent} />
              <Field label="Боль" value={brief.pain} />
              <Field label="Потребность" value={brief.need} />
            </div>
          </Section>

          <Section title="Результат и SEO" description="Запросы, ожидаемый результат и метаданные">
            <div className="space-y-4">
              <Field label="Ожидаемый результат" value={brief.expectedResult} />
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Основной запрос" value={brief.mainQuery} />
                <Field label="Дополнительные запросы" value={brief.additionalQueries} />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Title" value={brief.metaTitle} />
                <Field label="Description" value={brief.metaDescription} />
              </div>
              <Field label="H1" value={brief.h1} />
            </div>
          </Section>

          <Section title="Структура" description="H2–H3 и FAQ">
            <div className="space-y-4">
              <div>
                <div className="label">H2–H3</div>
                <pre className="whitespace-pre-wrap rounded-lg border border-line bg-ink/40 p-3 text-[11px] leading-relaxed text-fog-2">
                  {brief.outline ?? "—"}
                </pre>
              </div>
              <Field label="FAQ" value={brief.faq} />
            </div>
          </Section>

          <Section title="Конкуренты и угол" description="Решения, недостатки, пробел и уникальность">
            <div className="space-y-4">
              <Field label="Решения конкурентов" value={brief.competitorSolutions} />
              <Field label="Недостатки решений конкурентов" value={brief.competitorWeaknesses} />
              <Field label="Информационный пробел" value={brief.informationGap} />
              <Field label="Уникальный угол" value={brief.uniqueAngle} />
            </div>
          </Section>

          <Section title="Источники и практика" description="Что проверить и что приложить к статье">
            <div className="space-y-4">
              <Field label="Необходимые источники" value={brief.requiredSources} />
              <Field label="Практические материалы" value={brief.practicalMaterials} />
              <Field label="Внутренние ссылки" value={brief.internalLinks} />
            </div>
          </Section>

          <Section title="Вопросы эксперту" description="Обязательные ответы для готовности ТЗ">
            {answers.length === 0 ? (
              <EmptyState
                title="Вопросов нет"
                description="Добавьте вопросы эксперту в редактировании ТЗ и перепроверьте готовность."
              />
            ) : (
              <div className="space-y-3">
                {answers.map((answer) => (
                  <div key={answer.id} className="rounded-lg border border-line-soft bg-ink/30 p-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="text-[11px] font-medium text-paper">{answer.question}</div>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[9px] ${
                          answer.status === "answered"
                            ? "border-lime/25 bg-lime/10 text-lime"
                            : "border-amber/25 bg-amber/10 text-amber"
                        }`}
                      >
                        {answer.status === "answered" ? "получен" : "ожидается"}
                      </span>
                    </div>
                    {answer.answer && (
                      <p className="mt-1 whitespace-pre-wrap text-[11px] leading-relaxed text-fog-2">
                        {answer.answer}
                      </p>
                    )}
                    <div className="mt-1 font-mono text-[9px] text-fog/50">
                      {answer.expertName ?? "эксперт не указан"}
                      {answer.answeredAt ? ` · ${formatDateTime(answer.answeredAt)}` : ""}
                      {answer.required ? " · обязательный" : ""}
                    </div>
                    <details className="mt-2">
                      <summary className="cursor-pointer text-[10px] text-cyan hover:underline">
                        {answer.answer ? "Изменить ответ" : "Ответить"}
                      </summary>
                      <ActionForm
                        action={answerExpertQuestionAction}
                        submitLabel="Сохранить ответ"
                        className="mt-2"
                      >
                        <input type="hidden" name="answerId" value={answer.id} />
                        <textarea
                          name="answer"
                          className="field min-h-20"
                          placeholder="Ответ эксперта"
                          aria-label="Ответ эксперта"
                          defaultValue={answer.answer ?? ""}
                          required
                        />
                        <input
                          name="expertName"
                          className="field"
                          placeholder="Имя и роль эксперта"
                          aria-label="Имя и роль эксперта"
                          defaultValue={answer.expertName ?? ""}
                        />
                      </ActionForm>
                    </details>
                  </div>
                ))}
              </div>
            )}
          </Section>

          <Section title="Продвижение и контроль" description="CTA, иллюстрации, критерии и запреты">
            <div className="space-y-4">
              <Field label="CTA" value={brief.cta} />
              <Field label="План иллюстраций" value={brief.imagePlan} />
              <Field label="Критерии готовности" value={brief.readinessCriteria} />
              <Field label="Запрещённые утверждения" value={brief.forbiddenClaims} />
            </div>
          </Section>

          <Section title="Редактировать ТЗ" description="Все поля технического задания">
            <details>
              <summary className="cursor-pointer text-[11px] text-cyan hover:underline">
                Открыть форму редактирования
              </summary>
              <ActionForm action={updateBriefAction} submitLabel="Сохранить ТЗ" className="mt-3">
                <input type="hidden" name="briefId" value={brief.id} />
                <div className="grid gap-2 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <label className="label" htmlFor="brief-title">
                      Название
                    </label>
                    <input id="brief-title" name="title" className="field" defaultValue={brief.title ?? ""} />
                  </div>
                  <div>
                    <label className="label" htmlFor="brief-segment">
                      Сегмент
                    </label>
                    <input id="brief-segment" name="segment" className="field" defaultValue={brief.segment ?? ""} />
                  </div>
                  <div>
                    <label className="label" htmlFor="brief-intent">
                      Поисковый интент
                    </label>
                    <input
                      id="brief-intent"
                      name="searchIntent"
                      className="field"
                      defaultValue={brief.searchIntent ?? ""}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="label" htmlFor="brief-situation">
                      Ситуация читателя
                    </label>
                    <textarea
                      id="brief-situation"
                      name="readerSituation"
                      className="field min-h-14"
                      defaultValue={brief.readerSituation ?? ""}
                    />
                  </div>
                  <div>
                    <label className="label" htmlFor="brief-pain">
                      Боль
                    </label>
                    <textarea id="brief-pain" name="pain" className="field min-h-14" defaultValue={brief.pain ?? ""} />
                  </div>
                  <div>
                    <label className="label" htmlFor="brief-need">
                      Потребность
                    </label>
                    <textarea id="brief-need" name="need" className="field min-h-14" defaultValue={brief.need ?? ""} />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="label" htmlFor="brief-result">
                      Ожидаемый результат
                    </label>
                    <textarea
                      id="brief-result"
                      name="expectedResult"
                      className="field min-h-14"
                      defaultValue={brief.expectedResult ?? ""}
                    />
                  </div>
                  <div>
                    <label className="label" htmlFor="brief-query">
                      Основной запрос
                    </label>
                    <input id="brief-query" name="mainQuery" className="field" defaultValue={brief.mainQuery ?? ""} />
                  </div>
                  <div>
                    <label className="label" htmlFor="brief-additional">
                      Дополнительные запросы
                    </label>
                    <textarea
                      id="brief-additional"
                      name="additionalQueries"
                      className="field min-h-14"
                      defaultValue={brief.additionalQueries ?? ""}
                    />
                  </div>
                  <div>
                    <label className="label" htmlFor="brief-meta-title">
                      Title
                    </label>
                    <input
                      id="brief-meta-title"
                      name="metaTitle"
                      className="field"
                      defaultValue={brief.metaTitle ?? ""}
                    />
                  </div>
                  <div>
                    <label className="label" htmlFor="brief-meta-description">
                      Description
                    </label>
                    <textarea
                      id="brief-meta-description"
                      name="metaDescription"
                      className="field min-h-14"
                      defaultValue={brief.metaDescription ?? ""}
                    />
                  </div>
                  <div>
                    <label className="label" htmlFor="brief-h1">
                      H1
                    </label>
                    <input id="brief-h1" name="h1" className="field" defaultValue={brief.h1 ?? ""} />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="label" htmlFor="brief-outline">
                      H2–H3
                    </label>
                    <textarea
                      id="brief-outline"
                      name="outline"
                      className="field min-h-32"
                      defaultValue={brief.outline ?? ""}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="label" htmlFor="brief-faq">
                      FAQ
                    </label>
                    <textarea id="brief-faq" name="faq" className="field min-h-24" defaultValue={brief.faq ?? ""} />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="label" htmlFor="brief-competitors">
                      Решения конкурентов
                    </label>
                    <textarea
                      id="brief-competitors"
                      name="competitorSolutions"
                      className="field min-h-16"
                      defaultValue={brief.competitorSolutions ?? ""}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="label" htmlFor="brief-weaknesses">
                      Недостатки решений конкурентов
                    </label>
                    <textarea
                      id="brief-weaknesses"
                      name="competitorWeaknesses"
                      className="field min-h-16"
                      defaultValue={brief.competitorWeaknesses ?? ""}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="label" htmlFor="brief-gap">
                      Информационный пробел
                    </label>
                    <textarea
                      id="brief-gap"
                      name="informationGap"
                      className="field min-h-14"
                      defaultValue={brief.informationGap ?? ""}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="label" htmlFor="brief-angle">
                      Уникальный угол
                    </label>
                    <textarea
                      id="brief-angle"
                      name="uniqueAngle"
                      className="field min-h-14"
                      defaultValue={brief.uniqueAngle ?? ""}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="label" htmlFor="brief-sources">
                      Необходимые источники
                    </label>
                    <textarea
                      id="brief-sources"
                      name="requiredSources"
                      className="field min-h-20"
                      defaultValue={brief.requiredSources ?? ""}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="label" htmlFor="brief-expert-kind">
                      Тип экспертных данных
                    </label>
                    <select
                      id="brief-expert-kind"
                      name="expertDataKind"
                      className="field"
                      defaultValue={brief.expertDataKind ?? "NONE"}
                    >
                      {EXPERT_DATA_KINDS.map((kind) => (
                        <option key={kind} value={kind}>
                          {kind} — {EXPERT_DATA_KIND_META[kind].description}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="label" htmlFor="brief-expert-questions">
                      Вопросы эксперту
                    </label>
                    <textarea
                      id="brief-expert-questions"
                      name="expertQuestions"
                      className="field min-h-20"
                      defaultValue={brief.expertQuestions ?? ""}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="label" htmlFor="brief-materials">
                      Практические материалы
                    </label>
                    <textarea
                      id="brief-materials"
                      name="practicalMaterials"
                      className="field min-h-16"
                      defaultValue={brief.practicalMaterials ?? ""}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="label" htmlFor="brief-links">
                      Внутренние ссылки
                    </label>
                    <textarea
                      id="brief-links"
                      name="internalLinks"
                      className="field min-h-16"
                      defaultValue={brief.internalLinks ?? ""}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="label" htmlFor="brief-cta">
                      CTA
                    </label>
                    <textarea id="brief-cta" name="cta" className="field min-h-14" defaultValue={brief.cta ?? ""} />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="label" htmlFor="brief-images">
                      План иллюстраций
                    </label>
                    <textarea
                      id="brief-images"
                      name="imagePlan"
                      className="field min-h-20"
                      defaultValue={brief.imagePlan ?? ""}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="label" htmlFor="brief-criteria">
                      Критерии готовности
                    </label>
                    <textarea
                      id="brief-criteria"
                      name="readinessCriteria"
                      className="field min-h-20"
                      defaultValue={brief.readinessCriteria ?? ""}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="label" htmlFor="brief-forbidden">
                      Запрещённые утверждения
                    </label>
                    <textarea
                      id="brief-forbidden"
                      name="forbiddenClaims"
                      className="field min-h-20"
                      defaultValue={brief.forbiddenClaims ?? ""}
                    />
                  </div>
                </div>
                <p className="text-[9px] leading-relaxed text-fog/60">
                  При сохранении статус пересчитывается. Если обязательных данных нет, ТЗ получит
                  статус «Ждёт эксперта».
                </p>
              </ActionForm>
            </details>
          </Section>
        </div>

        <div className="space-y-5">
          <Section title="Готовность" description="Проверка перед написанием статьи">
            <div className="mb-3 flex items-center gap-2">
              <span className={`rounded-full border px-2 py-0.5 text-[9px] ${statusTone(readiness.status)}`}>
                {status}
              </span>
              {readiness.ok ? (
                <span className="text-[10px] text-lime">ТЗ готово</span>
              ) : (
                <span className="text-[10px] text-amber">есть критические пробелы</span>
              )}
            </div>
            <div className="space-y-2">
              {readiness.checks.map((check) => (
                <div key={check.key} className="rounded-lg border border-line-soft bg-ink/30 p-2.5">
                  <div className="flex items-start gap-2">
                    <span className={check.ok ? "text-lime" : "text-rose"}>
                      {check.ok ? "✓" : "✗"}
                    </span>
                    <div>
                      <div className="text-[10px] font-medium text-fog-2">{check.label}</div>
                      <p className="mt-0.5 text-[9px] leading-relaxed text-fog/60">{check.detail}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <ActionButton
                action={refreshBriefReadinessAction}
                fields={{ briefId: brief.id }}
                label="Перепроверить"
              />
              {readiness.ok && !topic.articles[0] && (
                <ActionButton
                  action={createArticleFromTopicAction}
                  fields={{ topicId: topic.id }}
                  label="Создать статью"
                  variant="primary"
                />
              )}
            </div>
            {!readiness.ok && (
              <p className="mt-2 text-[10px] leading-relaxed text-amber">
                Статья не создаётся, пока ТЗ не готово. Не хватает: {readiness.missing.join("; ")}.
              </p>
            )}
          </Section>

          <Section title="Утверждение ТЗ" description="Только человек утверждает ТЗ перед статьёй">
            {brief.approvedAt ? (
              <div className="space-y-2">
                <div className="rounded-lg border border-lime/25 bg-lime/[0.06] p-3">
                  <div className="text-[10px] text-lime">
                    Утверждено {formatDateTime(brief.approvedAt)} · {brief.approvedBy ?? "local-user"}
                  </div>
                  {brief.approvalFingerprint && (
                    <div className="mt-1 font-mono text-[9px] text-fog/50">
                      fingerprint: {brief.approvalFingerprint}
                    </div>
                  )}
                </div>
                {!readiness.ok && (
                  <div className="rounded-lg border border-amber/25 bg-amber/[0.06] p-2.5 text-[10px] leading-relaxed text-amber">
                    Данные изменились после утверждения — снимите утверждение, исправьте и утвердите повторно.
                  </div>
                )}
                <ActionForm
                  action={revokeBriefApprovalAction}
                  submitLabel="Снять утверждение"
                  variant="default"
                >
                  <input type="hidden" name="briefId" value={brief.id} />
                  <input name="reason" className="field" placeholder="Причина снятия (необязательно)" />
                </ActionForm>
              </div>
            ) : readiness.ok ? (
              <ActionForm
                action={approveBriefAction}
                submitLabel="Утвердить ТЗ"
                variant="primary"
              >
                <input type="hidden" name="briefId" value={brief.id} />
                <input name="note" className="field" placeholder="Комментарий (необязательно)" />
                <p className="text-[9px] leading-relaxed text-fog/60">
                  Проверяются: направление, тема, заголовок, исследование, аудитория, готовность ТЗ.
                  Утверждение фиксируется в журнале аудита.
                </p>
              </ActionForm>
            ) : (
              <div className="rounded-lg border border-amber/25 bg-amber/[0.06] p-3 text-[10px] leading-relaxed text-amber">
                Утверждение заблокировано, пока ТЗ не готово: {readiness.missing.join("; ")}.
              </div>
            )}
          </Section>

          <Section title="Связи" description="Тема, направление и продукт">
            <div className="space-y-2 text-[11px]">
              <div>
                <span className="text-fog">Тема: </span>
                <Link href={`/topics/${topic.id}`} className="text-cyan hover:underline">
                  {topic.title}
                </Link>
              </div>
              <div>
                <span className="text-fog">Направление: </span>
                <span className="text-fog-2">{topic.direction?.name ?? "—"}</span>
              </div>
              <div>
                <span className="text-fog">Продукт: </span>
                <span className="text-fog-2">{topic.product?.name ?? "—"}</span>
              </div>
              <div>
                <span className="text-fog">Основной запрос: </span>
                <span className="text-fog-2">{topic.targetQuery ?? "—"}</span>
              </div>
            </div>
          </Section>

          <Section title="История готовности" description="Последняя проверка">
            <div className="space-y-1 text-[10px] text-fog">
              <p>Создано: {formatDateTime(brief.createdAt)}</p>
              <p>Обновлено: {formatDateTime(brief.updatedAt)}</p>
              {brief.readyAt && <p className="text-lime">Готово: {formatDateTime(brief.readyAt)}</p>}
            </div>
          </Section>
        </div>
      </div>
    </div>
  );
}
