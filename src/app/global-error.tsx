"use client";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="ru">
      <body style={{ background: "#070a0f", color: "#eef3f6", fontFamily: "Segoe UI, sans-serif" }}>
        <div style={{ maxWidth: 560, margin: "15vh auto", padding: 24 }}>
          <div style={{ color: "#fb7185", fontFamily: "monospace", fontSize: 11 }}>
            CONTENT FACTORY / GLOBAL ERROR
          </div>
          <h1 style={{ fontSize: 24, marginTop: 8 }}>Приложение не запустилось</h1>
          <p style={{ color: "#8ea0b4", lineHeight: 1.6 }}>
            {error.message || "Проверьте .env, миграции Prisma и logs/app.log."}
          </p>
          <button
            type="button"
            onClick={reset}
            style={{
              marginTop: 16,
              padding: "10px 14px",
              borderRadius: 8,
              border: "1px solid #c9f26b",
              background: "#c9f26b",
              color: "#10140a",
              cursor: "pointer",
              fontWeight: 600,
            }}
          >
            Попробовать снова
          </button>
        </div>
      </body>
    </html>
  );
}
