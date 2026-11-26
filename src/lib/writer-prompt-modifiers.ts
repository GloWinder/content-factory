import { prisma } from "@/lib/db";

export const MODIFIER_CATEGORIES = [
  "TONE", "AUDIENCE", "STYLE", "STRUCTURE", "OPENING", "RETENTION",
  "CTA", "LENGTH", "FACTUALITY", "VOCABULARY", "FORBIDDEN_PATTERN", "CUSTOM",
] as const;

export const MODIFIER_STRENGTHS = ["REQUIRED", "PREFERRED", "OPTIONAL", "FORBIDDEN"] as const;
export const MODIFIER_SCOPES = ["PROJECT", "ARTICLE"] as const;
export const MODIFIER_SOURCES = ["USER_CREATED", "PROJECT_DEFAULT", "CHANNEL_PROFILE", "PRESET", "ARTICLE_OVERRIDE"] as const;

export type ModifierCategory = (typeof MODIFIER_CATEGORIES)[number];
export type ModifierStrength = (typeof MODIFIER_STRENGTHS)[number];
export type ModifierScope = (typeof MODIFIER_SCOPES)[number];
export type ModifierSource = (typeof MODIFIER_SOURCES)[number];

export type WriterProfile = {
  id: string;
  projectId: string;
  name: string;
  description: string | null;
  language: string;
  active: boolean;
  isDefault: boolean;
  version: number;
  createdAt: Date;
  updatedAt: Date;
};

export type PromptModifier = {
  id: string;
  profileId: string;
  category: ModifierCategory;
  instruction: string;
  strength: ModifierStrength;
  priority: number;
  enabled: boolean;
  scope: ModifierScope;
  source: ModifierSource;
  provenanceJson: string;
  createdAt: Date;
  updatedAt: Date;
};

export type ConceptBriefPreservationResult = {
  ok: boolean;
  warnings: string[];
};

export type CompiledWriterPrompt = {
  promptKey: string;
  promptVersion: string;
  writerProfileId: string;
  writerProfileVersion: number;
  modifierIds: string[];
  sections: Array<{ title: string; items: string[] }>;
  resolvedInstructions: string[];
  rejectedConflicts: Array<{ left: string; right: string; reason: string }>;
  userOverrides: string[];
  preservationWarnings: string[];
  compiledHash: string;
  createdAt: string;
};

export type WriterPreset = {
  key: string;
  name: string;
  description: string;
  modifiers: Array<{
    category: ModifierCategory;
    instruction: string;
    strength: ModifierStrength;
    priority: number;
  }>;
};

export const WRITER_PRESETS: WriterPreset[] = [
  {
    key: "conversational",
    name: "Разговорный",
    description: "Естественные фразы, простые слова, меньше канцелярита.",
    modifiers: [
      { category: "STYLE", instruction: "Пиши естественным разговорным русским языком без канцелярита.", strength: "PREFERRED", priority: 10 },
      { category: "VOCABULARY", instruction: "Используй обычные слова и объясняй термины при первом употреблении.", strength: "PREFERRED", priority: 20 },
      { category: "FORBIDDEN_PATTERN", instruction: "Не использовать фразы «в современном мире», «ни для кого не секрет», «давайте разберёмся».", strength: "FORBIDDEN", priority: 1 },
    ],
  },
  {
    key: "calm_expert",
    name: "Спокойный эксперт",
    description: "Уверенный тон, объяснение причин, аккуратные ограничения.",
    modifiers: [
      { category: "TONE", instruction: "Используй спокойный уверенный тон без категоричности.", strength: "REQUIRED", priority: 10 },
      { category: "FACTUALITY", instruction: "Объясняй причины и ограничения, не выдавай гипотезы за факты.", strength: "REQUIRED", priority: 20 },
      { category: "FORBIDDEN_PATTERN", instruction: "Не использовать искусственную срочность и гарантии результата.", strength: "FORBIDDEN", priority: 1 },
    ],
  },
  {
    key: "practical_helper",
    name: "Практический помощник",
    description: "Короткое вступление, конкретные шаги, примеры, мини-действия.",
    modifiers: [
      { category: "STRUCTURE", instruction: "Начинай с короткого конкретного вступления и быстро переходи к пользе.", strength: "REQUIRED", priority: 10 },
      { category: "STYLE", instruction: "Добавляй конкретный бытовой пример там, где он помогает понять рекомендацию.", strength: "PREFERRED", priority: 20 },
      { category: "RETENTION", instruction: "После каждого смыслового блока предлагай одно маленькое действие.", strength: "PREFERRED", priority: 30 },
      { category: "LENGTH", instruction: "Для DZEN ориентируйся примерно на 3700 символов, не растягивай текст искусственно.", strength: "PREFERRED", priority: 40 },
    ],
  },
  {
    key: "soft",
    name: "Мягкий",
    description: "Без давления, без назидательности, с уважением к ситуации читателя.",
    modifiers: [
      { category: "TONE", instruction: "Используй мягкие формулировки, не обвиняй читателя и не давай категоричных указаний.", strength: "REQUIRED", priority: 10 },
      { category: "FORBIDDEN_PATTERN", instruction: "Не использовать назидательный тон, давление и обвинения.", strength: "FORBIDDEN", priority: 1 },
    ],
  },
  {
    key: "not_too_strict",
    name: "Не слишком строго",
    description: "Меньше формальных конструкций, больше естественных переходов.",
    modifiers: [
      { category: "STYLE", instruction: "Используй меньше формальных конструкций и больше естественных переходов.", strength: "PREFERRED", priority: 10 },
      { category: "TONE", instruction: "Допускаются короткие разговорные пояснения, если они сохраняют фактическую точность.", strength: "PREFERRED", priority: 20 },
      { category: "FORBIDDEN_PATTERN", instruction: "Не использовать канцелярит и искусственную строгость.", strength: "FORBIDDEN", priority: 1 },
    ],
  },
  {
    key: "dzen",
    name: "Дзен",
    description: "Сильный первый экран, быстрая польза, удерживающие блоки, естественный CTA.",
    modifiers: [
      { category: "OPENING", instruction: "Начинай с конкретной ситуации и быстро показывай пользу.", strength: "REQUIRED", priority: 10 },
      { category: "STRUCTURE", instruction: "Используй удерживающие смысловые блоки и яркий честный заголовок.", strength: "PREFERRED", priority: 20 },
      { category: "CTA", instruction: "Завершай естественным CTA без давления.", strength: "PREFERRED", priority: 30 },
      { category: "LENGTH", instruction: "Ориентируйся примерно на 3700 символов для DZEN.", strength: "PREFERRED", priority: 40 },
    ],
  },
];

export const STARTER_MODIFIER_PRESET_KEY = "practical_helper";

export function normalizeCategory(value: string): ModifierCategory {
  return MODIFIER_CATEGORIES.includes(value as ModifierCategory) ? (value as ModifierCategory) : "CUSTOM";
}

export function normalizeStrength(value: string): ModifierStrength {
  return MODIFIER_STRENGTHS.includes(value as ModifierStrength) ? (value as ModifierStrength) : "PREFERRED";
}

export function normalizeScope(value: string): ModifierScope {
  return MODIFIER_SCOPES.includes(value as ModifierScope) ? (value as ModifierScope) : "PROJECT";
}

export function normalizeSource(value: string): ModifierSource {
  return MODIFIER_SOURCES.includes(value as ModifierSource) ? (value as ModifierSource) : "USER_CREATED";
}

export function sortModifiers<T extends { strength: string; priority: number; category: string; id: string }>(modifiers: T[]): T[] {
  const strengthRank: Record<string, number> = { REQUIRED: 0, PREFERRED: 1, OPTIONAL: 2, FORBIDDEN: 3 };
  return [...modifiers].sort((a, b) => {
    const strengthDiff = (strengthRank[a.strength] ?? 9) - (strengthRank[b.strength] ?? 9);
    if (strengthDiff !== 0) return strengthDiff;
    if (a.priority !== b.priority) return a.priority - b.priority;
    if (a.category !== b.category) return a.category.localeCompare(b.category);
    return a.id.localeCompare(b.id);
  });
}

export function assessConceptBriefPreservation(concept: { title?: string; angle?: string; format?: string; cta?: string; structure?: string[] } | null, brief: { title?: string; outline?: string; expectedResult?: string; uniqueAngle?: string; cta?: string } | null): ConceptBriefPreservationResult {
  const warnings: string[] = [];
  if (!concept || !brief) return { ok: true, warnings };
  const conceptText = `${concept.title ?? ""} ${concept.angle ?? ""} ${concept.format ?? ""} ${(concept.structure ?? []).join(" ")} ${concept.cta ?? ""}`.toLowerCase();
  const briefText = `${brief.title ?? ""} ${brief.outline ?? ""} ${brief.expectedResult ?? ""} ${brief.uniqueAngle ?? ""} ${brief.cta ?? ""}`.toLowerCase();
  if (/7\s*(дн|дней|дня)/.test(conceptText) && /месяц/.test(briefText)) {
    warnings.push("Brief изменил период: Concept использует 7 дней, Brief использует месяц.");
  }
  if (/4\s*групп/.test(conceptText) && /4.?5\s*групп|5\s*групп/.test(briefText)) {
    warnings.push("Brief изменил количество категорий: Concept использует 4 группы, Brief использует 4–5 групп.");
  }
  if (concept.cta && brief.cta && concept.cta.trim() !== brief.cta.trim()) {
    warnings.push("Brief изменил CTA выбранной концепции.");
  }
  return { ok: warnings.length === 0, warnings };
}

function normalizeChannelName(value: string | null | undefined): string {
  const normalized = (value ?? "").trim().toLowerCase();
  if (normalized === "dzen" || normalized === "дзен") return "Дзен";
  if (normalized === "own_website" || normalized === "собственный сайт" || normalized === "блог на сайте") return "Блог на сайте";
  return (value ?? "").trim();
}

function isDzenLengthModifier(modifier: PromptModifier): boolean {
  return modifier.category === "LENGTH" && /dzen|дзен|3700/i.test(modifier.instruction);
}

export function compileWriterPrompt(input: {
  profile: Pick<WriterProfile, "id" | "version" | "name" | "description" | "language">;
  modifiers: PromptModifier[];
  channel?: string | null;
  goal?: string | null;
  audience?: string | null;
  concept?: { title?: string; angle?: string; format?: string; cta?: string } | null;
  brief?: { title?: string; outline?: string; expectedResult?: string; uniqueAngle?: string; cta?: string } | null;
  sources?: Array<{ title?: string; url?: string }>;
  claims?: string[];
  forbiddenClaims?: string[];
  targetCharacters?: number | null;
}): CompiledWriterPrompt {
  const enabledAll = input.modifiers.filter((modifier) => modifier.enabled);
  const channelIsDzen = normalizeChannelName(input.channel) === "Дзен";
  const enabled = enabledAll.filter((modifier) => !(isDzenLengthModifier(modifier) && !channelIsDzen));
  const conflicts: Array<{ left: string; right: string; reason: string }> = [];
  const preservation = assessConceptBriefPreservation(input.concept ?? null, input.brief ?? null);
  const required = enabled.filter((m) => m.strength === "REQUIRED");
  for (let i = 0; i < required.length; i += 1) {
    for (let j = i + 1; j < required.length; j += 1) {
      const left = required[i];
      const right = required[j];
      if (left.instruction.trim().toLowerCase() === right.instruction.trim().toLowerCase()) continue;
      const contradictory = left.category === right.category && (
        (/коротк/i.test(left.instruction) && /длин/i.test(right.instruction)) ||
        (/длин/i.test(left.instruction) && /коротк/i.test(right.instruction)) ||
        (/списк/i.test(left.instruction) && /связн/i.test(right.instruction)) ||
        (/связн/i.test(left.instruction) && /списк/i.test(right.instruction)) ||
        (/мягк/i.test(left.instruction) && /строг/i.test(right.instruction)) ||
        (/строг/i.test(left.instruction) && /мягк/i.test(right.instruction))
      );
      if (contradictory) conflicts.push({ left: left.id, right: right.id, reason: "Два обязательных правила противоречат друг другу." });
    }
  }

  const sections: Array<{ title: string; items: string[] }> = [];
  const addSection = (title: string, items: string[]) => {
    if (items.length) sections.push({ title, items });
  };

  addSection("Safety", [
    "Не выдумывать факты, источники, статистику, цитаты и экспертов.",
    "Отделять гипотезы от подтверждённых фактов.",
    "Не раскрывать секреты и не выводить внутренние данные.",
  ]);
  addSection("Factuality", [
    "Соблюдать Required Claims и Forbidden Claims.",
    "Если Sources = 0, не выдавать обобщения как подтверждённые факты.",
  ]);
  if (input.channel) addSection("Channel", [`Площадка: ${input.channel}.`]);
  if (input.goal) addSection("Content Goal", [`Цель: ${input.goal}.`]);
  if (input.audience) addSection("Audience", [`Аудитория: ${input.audience}.`, "Адаптировать сложность, лексику и тон под аудиторию без снисходительности."]);
  if (input.profile.description) addSection("Project / Brand", [input.profile.description]);

  const byStrength = (strength: ModifierStrength) => sortModifiers(enabled.filter((m) => m.strength === strength));
  const requiredModifiers = byStrength("REQUIRED");
  const preferredModifiers = byStrength("PREFERRED");
  const optionalModifiers = byStrength("OPTIONAL");
  const forbiddenModifiers = byStrength("FORBIDDEN");

  addSection("Required Modifiers", requiredModifiers.map((m) => m.instruction));
  addSection("Article Modifiers", requiredModifiers.filter((m) => m.scope === "ARTICLE").map((m) => m.instruction));
  addSection("Preferred Modifiers", preferredModifiers.map((m) => m.instruction));
  addSection("Optional Modifiers", optionalModifiers.map((m) => m.instruction));
  addSection("Forbidden Patterns", forbiddenModifiers.map((m) => m.instruction));

  if (input.concept) {
    addSection("Selected Concept", [
      `Title: ${input.concept.title ?? "-"}`,
      `Angle: ${input.concept.angle ?? "-"}`,
      `Format: ${input.concept.format ?? "-"}`,
      `CTA: ${input.concept.cta ?? "-"}`,
    ]);
  }
  if (input.brief) {
    addSection("Brief", [
      `Title: ${input.brief.title ?? "-"}`,
      `Unique angle: ${input.brief.uniqueAngle ?? "-"}`,
      `Expected result: ${input.brief.expectedResult ?? "-"}`,
      `Outline: ${input.brief.outline ?? "-"}`,
      `CTA: ${input.brief.cta ?? "-"}`,
    ]);
  }
  if (input.targetCharacters) addSection("Length", [`Target characters: ${input.targetCharacters}.`]);
  if (input.sources?.length) addSection("Sources", input.sources.map((source) => `${source.title ?? "Source"}${source.url ? ` (${source.url})` : ""}`));
  if (input.claims?.length) addSection("Claims", input.claims);
  if (input.forbiddenClaims?.length) addSection("Forbidden Claims", input.forbiddenClaims);
  addSection("Preservation Warnings", preservation.warnings);
  addSection("Output Contract", [
    "Return only valid JSON according to the output schema.",
    "Do not include internal IDs, prompt text, trace metadata or secrets in the article.",
  ]);

  const resolvedInstructions = sections.flatMap((section) => section.items.map((item) => `${section.title}: ${item}`));
  const modifierIds = enabled.map((modifier) => modifier.id);
  const createdAt = new Date().toISOString();
  const checksumInput = JSON.stringify({
    promptKey: "writer.compiled",
    profileId: input.profile.id,
    profileVersion: input.profile.version,
    modifierIds,
    sections,
    conflicts,
  });
  const compiledHash = simpleHash(checksumInput);

  return {
    promptKey: "writer.compiled",
    promptVersion: "v1",
    writerProfileId: input.profile.id,
    writerProfileVersion: input.profile.version,
    modifierIds,
    sections,
    resolvedInstructions,
    rejectedConflicts: conflicts,
    userOverrides: [],
    preservationWarnings: preservation.warnings,
    compiledHash,
    createdAt,
  };
}

function simpleHash(value: string): string {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash * 31 + value.charCodeAt(i)) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

function defaultModifierDefinitions(profileId: string) {
  return [{ profileId: profileId, category: "FACTUALITY", instruction: "Писать для аудитории, указанной в Brief.", strength: "REQUIRED", priority: 10, enabled: true, scope: "PROJECT", source: "PROJECT_DEFAULT" },
      { profileId: profileId, category: "STRUCTURE", instruction: "Сохранять выбранную Concept, период, количество шагов и ключевую структуру Brief.", strength: "REQUIRED", priority: 20, enabled: true, scope: "PROJECT", source: "PROJECT_DEFAULT" },
      { profileId: profileId, category: "FACTUALITY", instruction: "Если требуется изменить ключевой параметр Brief, вернуть warning, а не менять молча.", strength: "REQUIRED", priority: 30, enabled: true, scope: "PROJECT", source: "PROJECT_DEFAULT" },
      { profileId: profileId, category: "CTA", instruction: "Выполнять CTA из Brief.", strength: "REQUIRED", priority: 40, enabled: true, scope: "PROJECT", source: "PROJECT_DEFAULT" },
      { category: "RETENTION", instruction: "Реализовывать указанную retention mechanics.", strength: "REQUIRED", priority: 50, enabled: true, scope: "PROJECT", source: "PROJECT_DEFAULT", profileId: profileId },
      { category: "LENGTH", instruction: "Для DZEN ориентироваться примерно на 3700 символов.", strength: "PREFERRED", priority: 60, enabled: true, scope: "PROJECT", source: "PROJECT_DEFAULT", profileId: profileId },
      { category: "FACTUALITY", instruction: "Не выдумывать Sources, статистику, исследования, экспертов и цитаты.", strength: "REQUIRED", priority: 70, enabled: true, scope: "PROJECT", source: "PROJECT_DEFAULT", profileId: profileId },
      { category: "FACTUALITY", instruction: "Отделять гипотезы от подтверждённых фактов.", strength: "REQUIRED", priority: 80, enabled: true, scope: "PROJECT", source: "PROJECT_DEFAULT", profileId: profileId },
      { category: "FACTUALITY", instruction: "Сохранять Required Claims и соблюдать Forbidden Claims.", strength: "REQUIRED", priority: 90, enabled: true, scope: "PROJECT", source: "PROJECT_DEFAULT", profileId: profileId },
      { category: "STYLE", instruction: "Писать естественным разговорным русским языком.", strength: "PREFERRED", priority: 100, enabled: true, scope: "PROJECT", source: "PROJECT_DEFAULT", profileId: profileId },
      { category: "STYLE", instruction: "Быстро переходить к пользе и использовать короткое конкретное вступление.", strength: "PREFERRED", priority: 110, enabled: true, scope: "PROJECT", source: "PROJECT_DEFAULT", profileId: profileId },
      { category: "VOCABULARY", instruction: "Использовать простые слова и бытовые примеры.", strength: "PREFERRED", priority: 120, enabled: true, scope: "PROJECT", source: "PROJECT_DEFAULT", profileId: profileId },
      { category: "TONE", instruction: "Использовать мягкий неназидательный тон.", strength: "PREFERRED", priority: 130, enabled: true, scope: "PROJECT", source: "PROJECT_DEFAULT", profileId: profileId },
      { category: "STYLE", instruction: "Чередовать короткие и средние предложения.", strength: "PREFERRED", priority: 140, enabled: true, scope: "PROJECT", source: "PROJECT_DEFAULT", profileId: profileId },
      { category: "STYLE", instruction: "Давать практический вывод в каждом смысловом блоке.", strength: "PREFERRED", priority: 150, enabled: true, scope: "PROJECT", source: "PROJECT_DEFAULT", profileId: profileId },
      { category: "STYLE", instruction: "Использовать естественные переходы и вывод без полного повторения статьи.", strength: "PREFERRED", priority: 160, enabled: true, scope: "PROJECT", source: "PROJECT_DEFAULT", profileId: profileId },
      { category: "FORBIDDEN_PATTERN", instruction: "Не использовать «в современном мире», «ни для кого не секрет», «давайте разберёмся», пустое «важно понимать», канцелярит, искусственную срочность, гарантии результата, неподтверждённые числа, выдуманные Sources, механическое растягивание до target length, повторение одного вывода разными словами.", strength: "FORBIDDEN", priority: 1, enabled: true, scope: "PROJECT", source: "PROJECT_DEFAULT", profileId: profileId },
      { category: "FORBIDDEN_PATTERN", instruction: "Не изменять аудиторию без явной инструкции и не изменять выбранную Concept без warning.", strength: "FORBIDDEN", priority: 2, enabled: true, scope: "PROJECT", source: "PROJECT_DEFAULT", profileId: profileId },];
}

export async function ensureDefaultWriterProfile(projectId: string): Promise<WriterProfile> {
  const existing = await prisma.writerProfile.findFirst({ where: { projectId, isDefault: true }, orderBy: { createdAt: "asc" } });
  if (existing) return existing as WriterProfile;
  const anyProfile = await prisma.writerProfile.findFirst({ where: { projectId }, orderBy: { createdAt: "asc" } });
  if (anyProfile) return anyProfile as WriterProfile;
  const profile = await prisma.writerProfile.create({
    data: {
      projectId,
      name: "Практичный разговорный автор",
      description: "Стартовый профиль: естественный русский, практичная структура, мягкий тон, без канцелярита.",
      language: "ru-RU",
      active: true,
      isDefault: true,
      version: 1,
    },
  });
  await prisma.promptModifier.createMany({
    data: defaultModifierDefinitions(profile.id),
  });
  return profile as WriterProfile;
}

export async function listWriterProfiles(projectId: string): Promise<WriterProfile[]> {
  return prisma.writerProfile.findMany({ where: { projectId }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }] }) as Promise<WriterProfile[]>;
}

export async function getWriterProfile(profileId: string): Promise<WriterProfile | null> {
  return prisma.writerProfile.findUnique({ where: { id: profileId } }) as Promise<WriterProfile | null>;
}

export async function createWriterProfile(input: { projectId: string; name: string; description?: string | null; language?: string; isDefault?: boolean }): Promise<WriterProfile> {
  return prisma.writerProfile.create({
    data: {
      projectId: input.projectId,
      name: input.name,
      description: input.description ?? null,
      language: input.language ?? "ru-RU",
      active: true,
      isDefault: input.isDefault ?? false,
      version: 1,
    },
  }) as Promise<WriterProfile>;
}

export async function getPromptModifier(id: string): Promise<PromptModifier | null> {
  const row = await prisma.promptModifier.findUnique({ where: { id } });
  return row ? normalizeModifierRow(row as Record<string, unknown>) : null;
}

export async function listPromptModifiers(profileId: string): Promise<PromptModifier[]> {
  const rows = await prisma.promptModifier.findMany({ where: { profileId }, orderBy: [{ strength: "asc" }, { priority: "asc" }, { createdAt: "asc" }] });
  return rows.map((row) => normalizeModifierRow(row as Record<string, unknown>));
}

export async function createPromptModifier(input: {
  profileId: string;
  category: string;
  instruction: string;
  strength?: string;
  priority?: number;
  enabled?: boolean;
  scope?: string;
  source?: string;
  provenanceJson?: string;
}): Promise<PromptModifier> {
  const row = await prisma.promptModifier.create({
    data: {
      profileId: input.profileId,
      category: normalizeCategory(input.category),
      instruction: input.instruction.trim(),
      strength: normalizeStrength(input.strength ?? "PREFERRED"),
      priority: input.priority ?? 100,
      enabled: input.enabled ?? true,
      scope: normalizeScope(input.scope ?? "PROJECT"),
      source: normalizeSource(input.source ?? "USER_CREATED"),
      provenanceJson: input.provenanceJson ?? "{}",
    },
  });
  return normalizeModifierRow(row);
}

export async function updatePromptModifier(input: {
  id: string;
  category?: string;
  instruction?: string;
  strength?: string;
  priority?: number;
  enabled?: boolean;
  scope?: string;
}): Promise<PromptModifier> {
  const row = await prisma.promptModifier.update({
    where: { id: input.id },
    data: {
      ...(input.category !== undefined ? { category: normalizeCategory(input.category) } : {}),
      ...(input.instruction !== undefined ? { instruction: input.instruction.trim() } : {}),
      ...(input.strength !== undefined ? { strength: normalizeStrength(input.strength) } : {}),
      ...(input.priority !== undefined ? { priority: input.priority } : {}),
      ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
      ...(input.scope !== undefined ? { scope: normalizeScope(input.scope) } : {}),
    },
  });
  return normalizeModifierRow(row);
}

export async function deletePromptModifier(id: string): Promise<void> {
  await prisma.promptModifier.delete({ where: { id } });
}

export async function applyPreset(profileId: string, presetKey: string): Promise<number> {
  const preset = WRITER_PRESETS.find((item) => item.key === presetKey);
  if (!preset) throw new Error("Preset not found.");
  const existing = await prisma.promptModifier.findMany({ where: { profileId }, select: { instruction: true } });
  const existingInstructions = new Set(existing.map((item) => item.instruction.trim().toLowerCase()));
  let created = 0;
  for (const modifier of preset.modifiers) {
    if (existingInstructions.has(modifier.instruction.trim().toLowerCase())) continue;
    await prisma.promptModifier.create({
      data: {
        profileId,
        category: modifier.category,
        instruction: modifier.instruction,
        strength: modifier.strength,
        priority: modifier.priority,
        enabled: true,
        scope: "PROJECT",
        source: "PRESET",
        provenanceJson: JSON.stringify({ presetKey: preset.key, presetVersion: "v1" }),
      },
    });
    created += 1;
  }
  await prisma.writerProfile.update({ where: { id: profileId }, data: { version: { increment: 1 } } });
  return created;
}

export async function compileProfile(profileId: string, context: {
  channel?: string | null;
  goal?: string | null;
  audience?: string | null;
  concept?: { title?: string; angle?: string; format?: string; cta?: string } | null;
  brief?: { title?: string; outline?: string; expectedResult?: string; uniqueAngle?: string; cta?: string } | null;
  sources?: Array<{ title?: string; url?: string }>;
  claims?: string[];
  forbiddenClaims?: string[];
  targetCharacters?: number | null;
}): Promise<CompiledWriterPrompt> {
  const profile = await prisma.writerProfile.findUnique({ where: { id: profileId } });
  if (!profile) throw new Error("WriterProfile not found.");
  const modifiers = await listPromptModifiers(profileId);
  return compileWriterPrompt({
    profile: {
      id: profile.id,
      version: profile.version,
      name: profile.name,
      description: profile.description,
      language: profile.language,
    },
    modifiers,
    channel: context.channel,
    goal: context.goal,
    audience: context.audience,
    concept: context.concept,
    brief: context.brief,
    sources: context.sources,
    claims: context.claims,
    forbiddenClaims: context.forbiddenClaims,
    targetCharacters: context.targetCharacters,
  });
}

export type WriterContextResolution = {
  audience: string;
  audienceSource: string;
  channel: string;
  channelSource: string;
  isUnknownAudience: boolean;
  isUnknownChannel: boolean;
};

export function resolveWriterContextData(input: {
  articleAudience?: string | null;
  factoryRunAudience?: string | null;
  projectAudience?: string | null;
  articleChannel?: string | null;
  factoryRunChannel?: string | null;
  projectChannel?: string | null;
}): WriterContextResolution {
  let audience = "Аудитория не указана";
  let audienceSource = "UNKNOWN";
  if (input.articleAudience?.trim()) {
    audience = input.articleAudience.trim();
    audienceSource = "Brief / Article";
  } else if (input.factoryRunAudience?.trim()) {
    audience = input.factoryRunAudience.trim();
    audienceSource = "FactoryRun";
  } else if (input.projectAudience?.trim()) {
    audience = input.projectAudience.trim();
    audienceSource = "Project";
  }

  let channel = "Канал не указан";
  let channelSource = "UNKNOWN";
  if (input.articleChannel?.trim()) {
    channel = input.articleChannel.trim();
    channelSource = "Article";
  } else if (input.factoryRunChannel?.trim()) {
    channel = mapFactoryChannel(input.factoryRunChannel.trim());
    channelSource = "FactoryRun";
  } else if (input.projectChannel?.trim()) {
    channel = input.projectChannel.trim();
    channelSource = "Project";
  }

  return {
    audience,
    audienceSource,
    channel,
    channelSource,
    isUnknownAudience: audience === "Аудитория не указана",
    isUnknownChannel: channel === "Канал не указан",
  };
}

function mapFactoryChannel(value: string): string {
  if (value === "DZEN") return "Дзен";
  if (value === "OWN_WEBSITE") return "Собственный сайт";
  return value;
}

export async function resolveWriterContext(input: {
  projectId: string;
  articleId?: string | null;
}): Promise<WriterContextResolution> {
  const brand = await prisma.brandProfile.findUnique({ where: { projectId: input.projectId } });
  const audiences = await prisma.audience.findMany({ where: { projectId: input.projectId }, orderBy: { createdAt: "asc" } });
  const channels = await prisma.channel.findMany({ where: { projectId: input.projectId }, orderBy: [{ priority: "desc" }, { createdAt: "asc" }] });
  const projectAudience = brand?.targetAudience?.trim() || audiences[0]?.name || null;
  const projectChannel = channels.find((channel) => channel.status === "active")?.name || channels[0]?.name || null;

  let articleAudience: string | null = null;
  let articleChannel: string | null = null;
  if (input.articleId) {
    const article = await prisma.article.findUnique({ where: { id: input.articleId }, include: { channel: true, brief: true } });
    articleAudience = article?.brief?.targetAudience?.trim() || article?.brief?.segment?.trim() || null;
    articleChannel = article?.channel?.name?.trim() || null;
  }

  return resolveWriterContextData({
    articleAudience,
    projectAudience,
    articleChannel,
    projectChannel,
  });
}

export function summarizeProfile(profile: WriterProfile, modifiers: PromptModifier[]): string {
  const enabled = modifiers.filter((modifier) => modifier.enabled);
  const required = enabled.filter((modifier) => modifier.strength === "REQUIRED").length;
  const preferred = enabled.filter((modifier) => modifier.strength === "PREFERRED").length;
  const forbidden = enabled.filter((modifier) => modifier.strength === "FORBIDDEN").length;
  return `${profile.name}: ${enabled.length} активных правил (${required} обязательных, ${preferred} желательных, ${forbidden} запретов).`;
}

type PromptModifierRow = {
  id: string;
  profileId: string;
  category: string;
  instruction: string;
  strength: string;
  priority: number;
  enabled: boolean;
  scope: string;
  source: string;
  provenanceJson: string | null;
  createdAt: Date;
  updatedAt: Date;
};

function normalizeModifierRow(row: Record<string, unknown>): PromptModifier {
  const r = row as PromptModifierRow;
  return {
    id: r.id,
    profileId: r.profileId,
    category: normalizeCategory(r.category),
    instruction: r.instruction,
    strength: normalizeStrength(r.strength),
    priority: r.priority,
    enabled: r.enabled,
    scope: normalizeScope(r.scope),
    source: normalizeSource(r.source),
    provenanceJson: r.provenanceJson ?? "{}",
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}
export async function updateWriterProfile(id: string, input: {
  name?: string;
  description?: string | null;
  language?: string;
  active?: boolean;
}): Promise<WriterProfile> {
  return prisma.writerProfile.update({
    where: { id },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.language !== undefined ? { language: input.language } : {}),
      ...(input.active !== undefined ? { active: input.active } : {}),
      version: { increment: 1 },
    },
  }) as Promise<WriterProfile>;
}
export function cleanInstruction(value: string): string {
  let text = value.trim().replace(/\s+/g, " ");
  text = text.replace(/\.+/g, ".");
  text = text.replace(/;\./g, ";");
  text = text.replace(/\.\;/g, ".");
  text = text.replace(/[;,.]+$/, "");
  if (!/[.!?…]$/.test(text)) text += ".";
  return text;
}

export function pluralizeInstructions(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return `${count} инструкция`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${count} инструкции`;
  return `${count} инструкций`;
}

export function isProtectedModifier(modifier: PromptModifier): boolean {
  return modifier.source === "PROJECT_DEFAULT" && modifier.strength === "REQUIRED";
}

export async function restoreDefaultModifiers(profileId: string): Promise<number> {
  const existing = await prisma.promptModifier.findMany({ where: { profileId }, select: { instruction: true } });
  const existingInstructions = new Set(existing.map((item) => item.instruction.trim().toLowerCase()));
  let created = 0;
  for (const definition of defaultModifierDefinitions(profileId)) {
    if (existingInstructions.has(definition.instruction.trim().toLowerCase())) continue;
    await prisma.promptModifier.create({ data: definition });
    created += 1;
  }
  if (created > 0) {
    await prisma.writerProfile.update({ where: { id: profileId }, data: { version: { increment: 1 } } });
  }
  return created;
}
