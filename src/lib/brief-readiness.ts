import type { BriefStatus } from "@/lib/statuses";

export type BriefReadinessCheck = {
  key: string;
  label: string;
  ok: boolean;
  detail: string;
};

export type BriefReadiness = {
  ok: boolean;
  status: BriefStatus;
  checks: BriefReadinessCheck[];
  missing: string[];
};

type ReadinessInput = {
  allowMissingDirection?: boolean;
  direction?: { name: string; status: string } | null;
  topic: { status: string; angle: string | null; competitorSolutions: string | null };
  pain?: {
    title: string;
    status: string;
    evidenceLevel: string;
    excluded: boolean;
    mergedIntoId: string | null;
    solutions?: Array<{ id: string }>;
  } | null;
  need?: { title: string; status: string } | null;
  brief?: {
    expertQuestions: string | null;
    expertAnswers?: Array<{
      question: string;
      answer: string | null;
      status: string;
      required: boolean;
    }>;
  } | null;
};

export function evaluateBriefReadiness(input: ReadinessInput): BriefReadiness {
  const checks: BriefReadinessCheck[] = [];

  const directionApproved = input.direction?.status === "approved"
    || (input.allowMissingDirection === true && !input.direction);
  checks.push({
    key: "direction",
    label: "Направление утверждено",
    ok: directionApproved,
    detail: input.direction
      ? input.direction.status === "approved"
        ? `Направление «${input.direction.name}» утверждено.`
        : `Направление «${input.direction.name}» в статусе ${input.direction.status}.`
      : directionApproved
        ? "Factory-тема выбрана пользователем без направления — допустимо, зафиксировано в аудите."
        : "Тема не привязана к направлению.",
  });

  const topicApproved = ["approved", "briefed", "in_progress", "published"].includes(
    input.topic.status,
  );
  checks.push({
    key: "topic",
    label: "Тема утверждена",
    ok: topicApproved,
    detail: topicApproved
      ? "Тема прошла утверждение."
      : `Тема в статусе ${input.topic.status}; нужно утвердить тему.`,
  });

  const pain = input.pain;
  const painConfirmed = Boolean(
    pain &&
      !pain.excluded &&
      !pain.mergedIntoId &&
      pain.status === "confirmed" &&
      ["FOUND", "EXPERT"].includes(pain.evidenceLevel),
  );
  checks.push({
    key: "pain",
    label: "Боль подтверждена",
    ok: painConfirmed,
    detail: pain
      ? painConfirmed
        ? `Боль «${pain.title}» подтверждена (${pain.evidenceLevel}).`
        : `Боль «${pain.title}»: статус ${pain.status}, доказательность ${pain.evidenceLevel}. Нужно подтверждение FOUND или EXPERT.`
      : "У темы не указана боль.",
  });

  const needConfirmed = input.need?.status === "confirmed";
  checks.push({
    key: "need",
    label: "Потребность подтверждена",
    ok: needConfirmed,
    detail: input.need
      ? needConfirmed
        ? `Потребность «${input.need.title}» подтверждена.`
        : `Потребность «${input.need.title}» в статусе ${input.need.status}; нужно перевести в confirmed.`
      : "У темы не указана потребность.",
  });

  const solutionsKnown =
    Boolean(input.topic.competitorSolutions?.trim()) || (pain?.solutions?.length ?? 0) > 0;
  checks.push({
    key: "competitors",
    label: "Решения конкурентов изучены",
    ok: solutionsKnown,
    detail: solutionsKnown
      ? "Есть описание конкурентных решений."
      : "Не заполнены конкурентные решения и нет связанных решений боли.",
  });

  const angleDefined = Boolean(input.topic.angle?.trim());
  checks.push({
    key: "angle",
    label: "Уникальный угол определён",
    ok: angleDefined,
    detail: angleDefined ? "Уникальный угол заполнен." : "Уникальный угол не заполнен.",
  });

  const questions = (input.brief?.expertQuestions ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const answers = input.brief?.expertAnswers ?? [];
  const answeredQuestions = new Set(
    answers
      .filter(
        (answer) =>
          answer.required && answer.status === "answered" && Boolean(answer.answer?.trim()),
      )
      .map((answer) => answer.question.trim()),
  );
  const pendingQuestions = questions.filter((question) => !answeredQuestions.has(question));
  const answersReady = questions.length === 0 || pendingQuestions.length === 0;
  checks.push({
    key: "expert",
    label: "Обязательные ответы эксперта получены",
    ok: answersReady,
    detail:
      questions.length === 0
        ? "Обязательных вопросов эксперту нет."
        : answersReady
          ? `Получены ответы на все вопросы: ${questions.length}.`
          : `Ожидается ответов: ${pendingQuestions.length} из ${questions.length}.`,
  });

  const missing = checks.filter((check) => !check.ok).map((check) => check.label);
  return {
    ok: missing.length === 0,
    status: missing.length === 0 ? "ready" : "waiting-expert",
    checks,
    missing,
  };
}
