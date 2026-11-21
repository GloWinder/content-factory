import { describe, expect, it } from "vitest";
import { auditArticleDraft, buildArticleDraft } from "@/lib/article-draft";
import { diffLines, diffSummary } from "@/lib/diff";

const brief = {
  title: "ТЗ: Как видеть отклонения раньше",
  segment: "Операционные директора",
  readerSituation: "Закрытие периода",
  pain: "Отклонения видны поздно",
  need: "Видеть отклонения раньше",
  searchIntent: "informational",
  expectedResult: "Закрыть потребность: видеть отклонения раньше",
  mainQuery: "отклонения производства",
  additionalQueries: "ранние сигналы",
  competitorSolutions: "Конкурент: дашборд",
  competitorWeaknesses: "Нет порога сигнала",
  informationGap: "Не описан горизонт прогноза",
  uniqueAngle: "Путь от сигнала к решению",
  metaTitle: "Как видеть отклонения раньше: практический разбор",
  metaDescription:
    "Разбираем, как настроить ранние сигналы по отклонениям производства и не принимать решения постфактум.",
  h1: "Как видеть отклонения раньше",
  outline: "1. Ситуация читателя\n2. Почему проблема возникает\n3. Практика",
  faq: "1. Какой горизонт прогноза нужен?\n   TODO: ответить",
  requiredSources: "Wordstat: отклонения производства",
  practicalMaterials: "Чек-лист сигналов",
  internalLinks: "«Дашборд» — /topics/topic_dashboard",
  cta: "Попробовать Пульс.Мониторинг",
  imagePlan: "Схема сигналов",
  readinessCriteria: "Все разделы заполнены",
  forbiddenClaims: "Не обещать топ",
  expertQuestions: "Какой горизонт нужен?",
};

const knowledgeBase = {
  directory: "brand/pulse",
  files: ["00-index.md", "10-expertise.md"],
  text: "Экспертиза компании",
};

describe("черновик статьи", () => {
  it("строит структуру, прямой ответ и цитату эксперта", () => {
    const draft = buildArticleDraft({
      brief,
      expertAnswers: [
        {
          question: "Какой горизонт нужен?",
          answer: "Нужен горизонт в одну смену.",
          expertName: "Эксперт",
        },
      ],
      knowledgeBase,
    });
    expect(draft.markdown).toContain("# Как видеть отклонения раньше");
    expect(draft.markdown).toContain("**Короткий ответ.**");
    expect(draft.markdown).toContain("> Нужен горизонт в одну смену.");
    expect(draft.markdown).toContain("## FAQ");
    expect(draft.workflow.find((step) => step.key === "knowledge-base")?.ok).toBe(true);
  });

  it("находит запрещённые утверждения и абстрактное вступление", () => {
    const audit = auditArticleDraft({
      markdown: "# Заголовок\n\nВ современном мире это лучший способ №1 получить топ-1 и 100% результат.",
      title: "Заголовок",
      seoTitle: "Короткий",
      seoDescription: null,
      mainQuery: "запрос",
    });
    expect(audit.warnings.join(" ")).toContain("Абстрактное вступление");
    expect(audit.warnings.join(" ")).toContain("№1");
    expect(audit.warnings.join(" ")).toContain("100%");
    expect(audit.seoWarnings.length).toBeGreaterThan(0);
  });
});

describe("сравнение версий", () => {
  it("показывает добавленные и удалённые строки", () => {
    const diff = diffLines("# Старое\nОбщий текст", "# Новое\nОбщий текст");
    expect(diffSummary(diff)).toEqual({ added: 1, removed: 1 });
    expect(diff.find((line) => line.type === "add")?.text).toBe("# Новое");
    expect(diff.find((line) => line.type === "remove")?.text).toBe("# Старое");
  });

  it("не считает изменения при одинаковом тексте", () => {
    expect(diffSummary(diffLines("# Текст", "# Текст"))).toEqual({ added: 0, removed: 0 });
  });
});
