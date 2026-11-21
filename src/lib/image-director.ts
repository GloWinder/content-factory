import type { ImageAspectRatio, ImagePurpose } from "@/lib/image-types";

export type ImagePlanItem = {
  title: string;
  purpose: ImagePurpose;
  format: "webp";
  placement: string;
  aspectRatio: ImageAspectRatio;
  generationAllowed: boolean;
  useRealScreenshot: boolean;
  screenshotReason: string | null;
  prompt: string;
  negativePrompt: string;
  alt: string;
  caption: string;
};

const NEGATIVE_PROMPT =
  "текст внутри изображения, логотипы компаний, поддельные скриншоты, несуществующие интерфейсы, вымышленные графики и цифры";

function cleanHeading(value: string): string {
  return value
    .replace(/^#+\s*/, "")
    .replace(/^\d+(\.\d+)*\.\s*/, "")
    .trim();
}

export function planArticleImages(article: {
  title: string;
  markdown: string;
  excerpt: string | null;
}): ImagePlanItem[] {
  const markdown = article.markdown.replace(/\r\n/g, "\n");
  if (!markdown.trim()) return [];

  const headings = [...markdown.matchAll(/^##\s+(.+)$/gm)].map((match) =>
    cleanHeading(match[1]),
  );
  const fullText = `${article.title}\n${article.excerpt ?? ""}\n${markdown}`.toLowerCase();
  const interfaceContext =
    /(дашборд|интерфейс|скриншот|экран|личный кабинет|панель управления)/i.test(fullText);

  const items: ImagePlanItem[] = [
    {
      title: `Обложка: ${article.title}`,
      purpose: "cover",
      format: "webp",
      placement: "Обложка статьи",
      aspectRatio: "16:9",
      generationAllowed: !interfaceContext,
      useRealScreenshot: interfaceContext,
      screenshotReason: interfaceContext
        ? "В статье упоминается интерфейс или дашборд: нужен реальный скриншот, а не генерация."
        : null,
      prompt: `Сдержанная обложка для статьи «${article.title}»: абстрактная композиция, без текста, без логотипов, без вымышленных графиков.`,
      negativePrompt: NEGATIVE_PROMPT,
      alt: `Обложка статьи «${article.title}»`,
      caption: "",
    },
  ];

  const candidates = headings
    .map((heading): { heading: string; purpose: ImagePurpose } | null => {
      if (/(сравн|vs|альтернатив|что лучше)/i.test(heading)) {
        return { heading, purpose: "comparison" };
      }
      if (/(этап|шаг|процесс|инструкц|порядок)/i.test(heading)) {
        return { heading, purpose: "sequence" };
      }
      if (/(схем|архитектур|контур|поток|структур)/i.test(heading)) {
        return { heading, purpose: "scheme" };
      }
      return null;
    })
    .filter((item): item is { heading: string; purpose: ImagePurpose } => Boolean(item))
    .slice(0, 2);

  for (const candidate of candidates) {
    const aspect: ImageAspectRatio = candidate.purpose === "scheme" ? "4:3" : "16:9";
    items.push({
      title: `${candidate.heading}: визуал`,
      purpose: candidate.purpose,
      format: "webp",
      placement: `После раздела «${candidate.heading}»`,
      aspectRatio: aspect,
      generationAllowed: true,
      useRealScreenshot: false,
      screenshotReason: null,
      prompt: `Поясняющий визуал к разделу «${candidate.heading}» статьи «${article.title}»: ${
        candidate.purpose === "comparison"
          ? "нейтральное сравнение двух вариантов"
          : candidate.purpose === "sequence"
            ? "последовательность этапов без текста"
            : "структурная схема без текста"
      }, без логотипов и вымышленных цифр.`,
      negativePrompt: NEGATIVE_PROMPT,
      alt: `Визуал к разделу «${candidate.heading}»`,
      caption: candidate.heading,
    });
  }

  if (items.length === 1) {
    items.push({
      title: `Поясняющая иллюстрация: ${article.title}`,
      purpose: "explanation",
      format: "webp",
      placement: "После первого смыслового блока",
      aspectRatio: "3:2",
      generationAllowed: !interfaceContext,
      useRealScreenshot: interfaceContext,
      screenshotReason: interfaceContext
        ? "Нужен реальный скриншот продукта вместо генерации интерфейса."
        : null,
      prompt: `Поясняющая иллюстрация к статье «${article.title}»: ${
        article.excerpt ?? "абстрактная метафора темы"
      }. Без текста, логотипов и вымышленных данных.`,
      negativePrompt: NEGATIVE_PROMPT,
      alt: `Иллюстрация к статье «${article.title}»`,
      caption: "",
    });
  }

  return items;
}
