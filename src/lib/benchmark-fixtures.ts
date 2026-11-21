import type { BenchmarkMutationType } from "@/lib/benchmark-types";

export type BenchmarkFixtureFinding = {
  category: string;
  severity: string;
  title: string;
  description: string;
  evidence: string;
  blockId?: string | null;
  startOffset?: number | null;
  endOffset?: number | null;
};

export function fixtureGoldMarkdown(input: {
  title: string;
  audience: string;
  pain: string;
  need: string;
  mainQuery: string;
}): string {
  return `# ${input.title}\n\n**Короткий ответ.** Начните с одного владельца метрики, одного проверяемого источника и одного действия на следующем цикле.\n\n## Контекст\n\nАудитория: ${input.audience}. Исходная проблема: ${input.pain}. Потребность: ${input.need}. В тестовом сценарии команда собирала отчёт вручную и теряла день.\n\n## Подготовка\n\n1. Назначьте владельца метрики.\n2. Зафиксируйте источник и период.\n3. Определите, какое отклонение считается значимым.\n\n## Шаги\n\n1. Выберите один показатель.\n2. Сверьте источник с периодом.\n3. Проверьте качество данных.\n4. Сравните отклонение с причиной.\n5. Зафиксируйте действие и ответственного.\n\n## Проверка\n\nРезультат проверяемый: у отклонения есть источник, период, владелец и действие. Если данных нет, решение переносится.\n\n## Ограничения\n\nПодход не работает без доступа к источнику и без ответственного. Для запроса «${input.mainQuery}» нужна отдельная проверка качества данных.\n\n## Следующий шаг\n\nПроверьте один показатель на следующей планёрке и запишите результат.\n`;
}

export function fixtureWriterMarkdown(input: {
  title: string;
  audience: string;
  pain: string;
  need: string;
  mainQuery: string;
  modelSlot: string;
  modelName: string;
}): string {
  const strong = /strong|expert|deepseek|kimi/i.test(
    `${input.modelSlot} ${input.modelName}`,
  );
  const weak = /weak|generic|qwen/i.test(`${input.modelSlot} ${input.modelName}`);
  if (weak) {
    return `# ${input.title}\n\nВ современном мире многие компании сталкиваются с вызовами. Важно отметить, что системный подход играет важную роль.\n\n## Почему это важно\n\nСтоит отметить, что данные помогают принимать решения. Исследования показывают, что внимание к данным улучшает результат.\n\n## Основные принципы\n\n- Важно планировать.\n- Стоит учитывать риски.\n- Нужно вовлекать команду.\n\n## Заключение\n\nТаким образом, системный подход и внимание к данным являются ключевыми аспектами успеха.\n`;
  }
  if (!strong) {
    return fixtureGoldMarkdown(input).replace(
      "## Следующий шаг",
      "## Дополнительно\n\nПроверьте коммуникацию команды и зафиксируйте договорённости.\n\n## Следующий шаг",
    );
  }
  return fixtureGoldMarkdown(input);
}

export function fixtureCompetitor(topicTitle: string): {
  fixtureId: string;
  title: string;
  headings: string[];
  text: string;
} {
  const fixtureId = `fixture://benchmark/synthetic/${encodeURIComponent(topicTitle).slice(0, 80)}`;
  return {
    fixtureId,
    title: `SYNTHETIC_FIXTURE: ${topicTitle}`,
    headings: ["Ситуация", "Что сделать", "Пример", "Риски"],
    text: `# ${topicTitle}\n\n## Ситуация\n\nКоманда собирает данные вручную и теряет время.\n\n## Что сделать\n\n1. Выберите показатель.\n2. Назначьте владельца.\n3. Проверьте источник.\n4. Зафиксируйте действие.\n\n## Пример\n\nВ синтетическом сценарии сборка сократилась с четырёх часов до пятнадцати минут.\n\n## Риски\n\nБез качества данных выводы могут быть неверными.`,
  };
}

export function mockCriticFindings(input: {
  criticName: string;
  criticSlot: string;
  mutationType: BenchmarkMutationType;
  defects: Array<{
    expectedCategory: string;
    expectedSeverityMin: string;
    expectedSeverityMax: string;
    injectedText: string | null;
    blockId: string | null;
    startOffset: number | null;
    endOffset: number | null;
  }>;
  negativeControlCategory?: string | null;
}): BenchmarkFixtureFinding[] {
  const strict = /strict/i.test(`${input.criticName} ${input.criticSlot}`);
  const lenient = /lenient|soft/i.test(`${input.criticName} ${input.criticSlot}`);
  if (lenient) {
    const matched: BenchmarkFixtureFinding[] = input.defects
      .filter(
        (defect) =>
          defect.expectedCategory !== "UNSUPPORTED_CLAIM" &&
          defect.expectedCategory !== "EXPERT_DATA_NOT_REAL",
      )
      .map((defect) => ({
        category: defect.expectedCategory,
        severity: defect.expectedSeverityMin,
        title: `Возможное замечание: ${defect.expectedCategory}`,
        description: "Синтетический mock finding для проверки matching.",
        evidence: defect.injectedText ?? "Фрагмент статьи",
        blockId: defect.blockId,
        startOffset: defect.startOffset,
        endOffset: defect.endOffset,
      }));
    return matched.concat(
      input.mutationType === "V2_FLUFF"
        ? [
            {
              category: "MISSING_EXAMPLE",
              severity: "LOW",
              title: "Mock false positive",
              description: "Синтетическое ложное срабатывание.",
              evidence: "В современном мире",
              blockId: null,
              startOffset: null,
              endOffset: null,
            },
          ]
        : [],
    );
  }
  const findings: BenchmarkFixtureFinding[] = input.defects.map((defect) => ({
    category: defect.expectedCategory,
    severity: defect.expectedSeverityMin,
    title: `Обнаружен известный дефект: ${defect.expectedCategory}`,
    description: "Синтетический mock finding, соответствующий Ground Truth.",
    evidence: defect.injectedText ?? "Фрагмент статьи",
    blockId: defect.blockId,
    startOffset: defect.startOffset,
    endOffset: defect.endOffset,
  }));
  if (strict && input.mutationType === "V0_GOLD_CONTROL") {
    findings.push({
      category: "TEMPLATE_TRANSITION",
      severity: "LOW",
      title: "Mock false positive на Gold Control",
      description: "Синтетическое ложное срабатывание на чистом контроле.",
      evidence: "Короткий ответ",
    });
  }
  if (strict && input.negativeControlCategory) {
    findings.push({
      category: "VAGUE_SOURCE",
      severity: "LOW",
      title: "Mock neutral finding",
      description: "Не относится к negative control category.",
      evidence: "Синтетический фрагмент",
    });
  }
  return findings;
}
