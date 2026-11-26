import { prisma } from "@/lib/db";

export type StyleReferencePolarity = "POSITIVE" | "NEGATIVE";
export type StyleReferenceType = "TEXT" | "ARTICLE_VERSION";
export type StyleObservationConfidence = "HIGH" | "MEDIUM" | "LOW";

export type StyleReference = {
  id: string;
  projectId: string;
  profileId: string;
  name: string;
  referenceType: StyleReferenceType;
  polarity: StyleReferencePolarity;
  sourceText: string;
  articleVersionId: string | null;
  ownershipStatus: string;
  allowedUse: string;
  notes: string | null;
  enabled: boolean;
  status: string;
  version: number;
  createdAt: Date;
  updatedAt: Date;
};

export type StyleObservation = {
  id: string;
  referenceId: string;
  featureKey: string;
  label: string;
  description: string | null;
  polarity: StyleReferencePolarity;
  valueJson: string;
  confidence: StyleObservationConfidence;
  extractionMethod: "DETERMINISTIC" | "MANUAL";
  selected: boolean;
  editedByUser: boolean;
  promptModifierId: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export type StyleFeature = {
  featureKey: string;
  label: string;
  description: string;
  value: number | string;
  confidence: StyleObservationConfidence;
};

export type OriginalityGuardResult = {
  ok: boolean;
  overlaps: Array<{ phrase: string; length: number }>;
};

export async function createStyleReference(input: {
  projectId: string;
  profileId: string;
  name: string;
  polarity: StyleReferencePolarity;
  sourceText: string;
  articleVersionId?: string | null;
  ownershipStatus?: string;
  allowedUse?: string;
  notes?: string | null;
}): Promise<StyleReference> {
  const reference = await prisma.styleReference.create({
    data: {
      projectId: input.projectId,
      profileId: input.profileId,
      name: input.name.trim(),
      referenceType: input.articleVersionId ? "ARTICLE_VERSION" : "TEXT",
      polarity: input.polarity,
      sourceText: input.sourceText.trim(),
      articleVersionId: input.articleVersionId ?? null,
      ownershipStatus: input.ownershipStatus ?? "USER_OWNED",
      allowedUse: input.allowedUse ?? "STYLE_ANALYSIS_ONLY",
      notes: input.notes ?? null,
      enabled: true,
      status: "DRAFT",
      version: 1,
    },
  });
  return reference as StyleReference;
}

export async function listStyleReferences(profileId: string): Promise<StyleReference[]> {
  return prisma.styleReference.findMany({ where: { profileId }, orderBy: { createdAt: "desc" } }) as Promise<StyleReference[]>;
}

export async function getStyleReference(id: string): Promise<StyleReference | null> {
  return prisma.styleReference.findUnique({ where: { id } }) as Promise<StyleReference | null>;
}

export async function listStyleObservations(referenceId: string): Promise<StyleObservation[]> {
  return prisma.styleObservation.findMany({ where: { referenceId }, orderBy: [{ confidence: "asc" }, { createdAt: "asc" }] }) as Promise<StyleObservation[]>;
}

export function analyzeStyleText(text: string): StyleFeature[] {
  const normalized = text.replace(/\r\n/g, "\n").trim();
  const sentences = normalized.split(/[.!?…]+/).map((item) => item.trim()).filter(Boolean);
  const paragraphs = normalized.split(/\n\s*\n/).map((item) => item.trim()).filter(Boolean);
  const lines = normalized.split(/\n/).map((item) => item.trim()).filter(Boolean);
  const words = normalized.split(/\s+/).filter(Boolean);
  const listLines = lines.filter((line) => /^([-*•]|\d+[.)])\s/.test(line));
  const questions = (normalized.match(/\?/g) ?? []).length;
  const exclamations = (normalized.match(/!/g) ?? []).length;
  const firstPerson = (normalized.match(/\b(я|мне|мой|моя|мои)\b/gi) ?? []).length;
  const secondPerson = (normalized.match(/\b(вы|вам|ваш|ваша|ваши)\b/gi) ?? []).length;
  const ctaMarkers = (normalized.match(/\b(попробуйте|сделайте|начните|скачайте|напишите|подпишитесь)\b/gi) ?? []).length;
  const templatePhrases = ["в современном мире", "ни для кого не секрет", "давайте разберёмся", "важно понимать"];
  const templateCount = templatePhrases.reduce((sum, phrase) => sum + (normalized.toLowerCase().includes(phrase) ? 1 : 0), 0);
  const sentenceLengths = sentences.map((sentence) => sentence.split(/\s+/).filter(Boolean).length);
  const avgSentence = sentenceLengths.length ? Math.round(sentenceLengths.reduce((a, b) => a + b, 0) / sentenceLengths.length) : 0;
  const medianSentence = sentenceLengths.length ? [...sentenceLengths].sort((a, b) => a - b)[Math.floor(sentenceLengths.length / 2)] : 0;
  const avgParagraph = paragraphs.length ? Math.round(paragraphs.reduce((sum, paragraph) => sum + paragraph.split(/\s+/).filter(Boolean).length, 0) / paragraphs.length) : 0;
  const introLength = paragraphs[0] ? paragraphs[0].split(/\s+/).filter(Boolean).length : 0;
  const listDensity = lines.length ? Math.round((listLines.length / lines.length) * 100) : 0;

  const confidenceFor = (sampleSize: number): StyleObservationConfidence => {
    if (sampleSize >= 12) return "HIGH";
    if (sampleSize >= 6) return "MEDIUM";
    return "LOW";
  };

  return [
    { featureKey: "avg_sentence_length", label: "Средняя длина предложения", description: "Среднее число слов в предложении.", value: avgSentence, confidence: confidenceFor(sentences.length) },
    { featureKey: "median_sentence_length", label: "Медианная длина предложения", description: "Медиана числа слов в предложении.", value: medianSentence, confidence: confidenceFor(sentences.length) },
    { featureKey: "paragraph_count", label: "Количество абзацев", description: "Число смысловых абзацев.", value: paragraphs.length, confidence: "HIGH" },
    { featureKey: "avg_paragraph_length", label: "Средняя длина абзаца", description: "Среднее число слов в абзаце.", value: avgParagraph, confidence: confidenceFor(paragraphs.length) },
    { featureKey: "list_density", label: "Доля списков", description: "Доля строк, которые являются списками.", value: listDensity, confidence: lines.length >= 8 ? "MEDIUM" : "LOW" },
    { featureKey: "question_count", label: "Количество вопросов", description: "Число вопросительных предложений.", value: questions, confidence: questions > 0 ? "MEDIUM" : "LOW" },
    { featureKey: "exclamation_count", label: "Количество восклицаний", description: "Число восклицательных предложений.", value: exclamations, confidence: exclamations > 0 ? "MEDIUM" : "LOW" },
    { featureKey: "intro_length", label: "Длина вступления", description: "Число слов в первом абзаце.", value: introLength, confidence: paragraphs.length ? "MEDIUM" : "LOW" },
    { featureKey: "heading_count", label: "Количество заголовков", description: "Число строк, похожих на заголовки.", value: lines.filter((line) => /^#{1,6}\s/.test(line) || (line.length < 80 && !/[.!?]$/.test(line))).length, confidence: "MEDIUM" },
    { featureKey: "first_person_markers", label: "Маркеры первого лица", description: "Число местоимений первого лица.", value: firstPerson, confidence: firstPerson > 0 ? "MEDIUM" : "LOW" },
    { featureKey: "second_person_markers", label: "Маркеры второго лица", description: "Число местоимений второго лица.", value: secondPerson, confidence: secondPerson > 0 ? "MEDIUM" : "LOW" },
    { featureKey: "cta_markers", label: "Маркеры призыва к действию", description: "Число явных призывов.", value: ctaMarkers, confidence: ctaMarkers > 0 ? "MEDIUM" : "LOW" },
    { featureKey: "template_phrase_count", label: "Шаблонные фразы", description: "Количество обнаруженных шаблонных фраз.", value: templateCount, confidence: templateCount > 0 ? "HIGH" : "MEDIUM" },
    { featureKey: "word_count", label: "Объём текста", description: "Число слов в примере.", value: words.length, confidence: "HIGH" },
  ];
}

export async function analyzeStyleReference(referenceId: string): Promise<StyleObservation[]> {
  const reference = await prisma.styleReference.findUnique({ where: { id: referenceId } });
  if (!reference) throw new Error("StyleReference not found.");
  await prisma.styleObservation.deleteMany({ where: { referenceId } });
  const features = analyzeStyleText(reference.sourceText);
  const created: StyleObservation[] = [];
  for (const feature of features) {
    const observation = await prisma.styleObservation.create({
      data: {
        referenceId,
        featureKey: feature.featureKey,
        label: feature.label,
        description: feature.description,
        polarity: reference.polarity,
        valueJson: JSON.stringify({ value: feature.value }),
        confidence: feature.confidence,
        extractionMethod: "DETERMINISTIC",
        selected: feature.confidence !== "LOW",
        editedByUser: false,
      },
    });
    created.push(observation as StyleObservation);
  }
  await prisma.styleReference.update({ where: { id: referenceId }, data: { status: "ANALYZED", version: { increment: 1 } } });
  return created;
}

export async function listStyleObservationsByReference(referenceId: string): Promise<StyleObservation[]> {
  return prisma.styleObservation.findMany({ where: { referenceId }, orderBy: [{ confidence: "asc" }, { createdAt: "asc" }] }) as Promise<StyleObservation[]>;
}

export async function updateStyleObservation(input: {
  id: string;
  label?: string;
  description?: string | null;
  selected?: boolean;
  valueJson?: string;
}): Promise<StyleObservation> {
  const row = await prisma.styleObservation.update({
    where: { id: input.id },
    data: {
      ...(input.label !== undefined ? { label: input.label.trim() } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.selected !== undefined ? { selected: input.selected } : {}),
      ...(input.valueJson !== undefined ? { valueJson: input.valueJson } : {}),
      editedByUser: true,
    },
  });
  return row as StyleObservation;
}

export async function deleteStyleReference(id: string): Promise<void> {
  await prisma.styleReference.delete({ where: { id } });
}

export async function confirmStyleReference(input: {
  referenceId: string;
  profileId: string;
  observationIds: string[];
  allowedUse: string;
}): Promise<number> {
  const reference = await prisma.styleReference.findUnique({ where: { id: input.referenceId } });
  if (!reference) throw new Error("StyleReference not found.");
  const observations = await prisma.styleObservation.findMany({ where: { id: { in: input.observationIds }, referenceId: input.referenceId, selected: true } });
  let created = 0;
  for (const observation of observations) {
    const instruction = observation.polarity === "NEGATIVE"
      ? `Избегать: ${observation.label}.`
      : `Использовать: ${observation.label}.`;
    const strength = observation.polarity === "NEGATIVE" ? "FORBIDDEN" : "PREFERRED";
    const modifier = await prisma.promptModifier.create({
      data: {
        profileId: input.profileId,
        category: "STYLE",
        instruction,
        strength,
        priority: 200,
        enabled: true,
        scope: "PROJECT",
        source: "REFERENCE_ANALYSIS",
        provenanceJson: JSON.stringify({
          referenceId: input.referenceId,
          observationId: observation.id,
          extractionMethod: observation.extractionMethod,
          confidence: observation.confidence,
          allowedUse: input.allowedUse,
          userConfirmedAt: new Date().toISOString(),
        }),
      },
    });
    await prisma.styleObservation.update({ where: { id: observation.id }, data: { promptModifierId: modifier.id, editedByUser: observation.editedByUser } });
    created += 1;
  }
  await prisma.styleReference.update({ where: { id: input.referenceId }, data: { status: "CONFIRMED", version: { increment: 1 } } });
  await prisma.writerProfile.update({ where: { id: input.profileId }, data: { version: { increment: 1 } } });
  return created;
}

export function originalityGuard(referenceText: string, candidateText: string): OriginalityGuardResult {
  const normalize = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
  const refWords = normalize(referenceText).split(" ").filter(Boolean);
  const candidateWords = normalize(candidateText).split(" ").filter(Boolean);
  const overlaps: Array<{ phrase: string; length: number }> = [];
  const seen = new Set<string>();
  for (let length = 12; length <= Math.min(24, refWords.length, candidateWords.length); length += 1) {
    for (let i = 0; i + length <= refWords.length; i += 1) {
      const phrase = refWords.slice(i, i + length).join(" ");
      if (phrase.split(" ").length < 12) continue;
      if (candidateWords.join(" ").includes(phrase) && !seen.has(phrase)) {
        seen.add(phrase);
        overlaps.push({ phrase, length });
      }
    }
  }
  return { ok: overlaps.length === 0, overlaps };
}

export function summarizeStyleReference(reference: StyleReference, observations: StyleObservation[]): string {
  const selected = observations.filter((item) => item.selected).length;
  return `${reference.name}: ${observations.length} наблюдений, ${selected} подтверждено, polarity ${reference.polarity}.`;
}
