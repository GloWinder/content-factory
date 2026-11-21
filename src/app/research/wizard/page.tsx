import Link from "next/link";
import { PageHeader, Section } from "@/components/ui";
import { ResearchWizard } from "@/components/research-wizard";

export const dynamic = "force-dynamic";
export const metadata = { title: "Мастер комплексного исследования" };

export default function ComprehensiveResearchWizardPage() {
  return (
    <div className="animate-fade-up">
      <PageHeader
        eyebrow="Комплексное исследование"
        title="Мастер исследования рынка"
        description="Семь обязательных блоков: Wordstat, поисковая выдача, конкуренты, боли, потребности, решения конкурентов и информационные пробелы. Выводы разделяются на FOUND, INFERRED, EXPERT и UNKNOWN."
        actions={
          <Link href="/research" className="btn">
            Все исследования
          </Link>
        }
      />

      <ResearchWizard />

      <div className="mt-5">
        <Section title="Как это работает" description="Прозрачный контракт">
          <div className="grid gap-3 text-[11px] leading-relaxed text-fog-2 sm:grid-cols-3">
            <div className="rounded-lg border border-line-soft bg-ink/30 p-3">
              <div className="mb-1 text-[10px] uppercase tracking-wider text-lime">1. Запуск</div>
              Мастер создаёт исследование и очередь из семи блоков. Блоки нельзя пропустить.
            </div>
            <div className="rounded-lg border border-line-soft bg-ink/30 p-3">
              <div className="mb-1 text-[10px] uppercase tracking-wider text-lime">2. Сбор</div>
              Агент берёт блок через API, использует Browser и сохраняет находки с источниками.
            </div>
            <div className="rounded-lg border border-line-soft bg-ink/30 p-3">
              <div className="mb-1 text-[10px] uppercase tracking-wider text-lime">3. Проверка</div>
              Каждый вывод помечен FOUND, INFERRED, EXPERT или UNKNOWN. INFERRED не выдаётся за
              факт.
            </div>
          </div>
        </Section>
      </div>
    </div>
  );
}
