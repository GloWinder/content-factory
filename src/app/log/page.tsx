import Link from "next/link";
import { prisma } from "@/lib/db";
import { getDefaultProject } from "@/lib/project";
import { formatDateTime, formatRelative, truncate } from "@/lib/format";
import { PageHeader, Section, EmptyState } from "@/components/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Журнал" };

export default async function LogPage({
  searchParams,
}: {
  searchParams: Promise<{ entity?: string }>;
}) {
  const { entity } = await searchParams;
  const project = await getDefaultProject();
  const [logs, transitions, entityTypes] = await Promise.all([
    prisma.auditLog.findMany({
      where: { projectId: project.id, ...(entity ? { entityType: entity } : {}) },
      orderBy: { createdAt: "desc" },
      take: 150,
    }),
    prisma.statusHistory.findMany({
      where: { projectId: project.id },
      orderBy: { createdAt: "desc" },
      take: 60,
    }),
    prisma.auditLog.groupBy({
      by: ["entityType"],
      where: { projectId: project.id },
      _count: { _all: true },
    }),
  ]);

  return (
    <div className="animate-fade-up">
      <PageHeader
        eyebrow="Журнал"
        title="Аудит и история статусов"
        description="Каждое действие интерфейса и API пишется в AuditLog. Переходы статусов дополнительно фиксируются в StatusHistory. Секреты и токены в журнал не попадают."
      />

      <div className="mb-4 flex flex-wrap items-center gap-1.5">
        <Link
          href="/log"
          className={`chip !text-[10px] ${!entity ? "!border-lime/30 !bg-lime/10 !text-lime" : ""}`}
        >
          Все действия
        </Link>
        {entityTypes.map((row) => (
          <Link
            key={row.entityType}
            href={`/log?entity=${row.entityType}`}
            className={`chip !text-[10px] ${entity === row.entityType ? "!border-lime/30 !bg-lime/10 !text-lime" : ""}`}
          >
            {row.entityType}
            <span className="font-mono text-fog/60">{row._count._all}</span>
          </Link>
        ))}
      </div>

      <div className="grid gap-5 xl:grid-cols-3">
        <Section title="Действия" description={`${logs.length} последних записей`} className="xl:col-span-2">
          {logs.length === 0 ? (
            <EmptyState title="Записей нет" description="Журнал заполнится после действий." />
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Время</th>
                    <th>Действие</th>
                    <th>Объект</th>
                    <th>Событие</th>
                  </tr>
                </thead>
                <tbody>
                  {logs.map((log) => (
                    <tr key={log.id}>
                      <td className="whitespace-nowrap font-mono text-[10px] text-fog/70">
                        {formatDateTime(log.createdAt)}
                      </td>
                      <td>
                        <span className="chip !text-[9px] !font-mono">{log.action}</span>
                      </td>
                      <td className="whitespace-nowrap text-[10px] text-fog">
                        {log.entityType}
                        {log.entityId && (
                          <div className="font-mono text-[9px] text-fog/40">
                            {truncate(log.entityId, 18)}
                          </div>
                        )}
                      </td>
                      <td className="min-w-[260px]">
                        <div className="text-[11px] leading-relaxed text-fog-2">{log.summary}</div>
                        {log.details && (
                          <details className="mt-1">
                            <summary className="cursor-pointer text-[9px] text-fog/50">details</summary>
                            <pre className="mt-1 max-h-28 overflow-auto rounded border border-line-soft bg-ink/40 p-1.5 text-[9px] text-fog/70">
                              {log.details}
                            </pre>
                          </details>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Section>

        <Section title="История статусов" description="Последние переходы">
          <div className="space-y-2">
            {transitions.map((entry) => (
              <div key={entry.id} className="rounded-lg border border-line-soft bg-ink/30 p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] text-fog-2">
                    {entry.entityType} · {truncate(entry.entityId, 16)}
                  </span>
                  <span className="font-mono text-[9px] text-fog/50">
                    {formatRelative(entry.createdAt)}
                  </span>
                </div>
                <div className="mt-1 font-mono text-[10px] text-fog">
                  {entry.fromStatus ? `${entry.fromStatus} → ` : ""}
                  <span className="text-lime">{entry.toStatus}</span>
                </div>
                {entry.note && <div className="mt-1 text-[9px] text-fog/60">{entry.note}</div>}
              </div>
            ))}
            {transitions.length === 0 && <p className="text-[11px] text-fog">Переходов пока нет.</p>}
          </div>
        </Section>
      </div>

      <div className="mt-5 rounded-xl border border-line bg-panel/50 p-4 text-[10px] leading-relaxed text-fog">
        Файловый лог приложения: <span className="font-mono text-fog-2">logs/app.log</span> (JSON Lines).
        Он игнорируется git. Записи AuditLog хранятся в SQLite и доступны в этом разделе. Значения
        ключей, похожих на токены и пароли, редактируются в файловом логе.
      </div>
    </div>
  );
}
