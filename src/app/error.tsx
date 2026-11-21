"use client";

import { useEffect } from "react";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("UI error boundary:", error);
  }, [error]);

  return (
    <div className="grid min-h-[60vh] place-items-center">
      <div className="panel max-w-lg p-6 text-center">
        <div className="font-mono text-[10px] uppercase tracking-[0.22em] text-rose">error</div>
        <h1 className="mt-2 text-xl font-semibold text-paper">Что-то сломалось на заводе</h1>
        <p className="mt-2 text-sm leading-relaxed text-fog">
          {error.message || "Неизвестная ошибка. Подробности записаны в logs/app.log."}
        </p>
        {error.digest && (
          <p className="mt-2 font-mono text-[10px] text-fog/50">digest: {error.digest}</p>
        )}
        <button type="button" onClick={reset} className="btn btn-primary mt-4">
          Попробовать снова
        </button>
      </div>
    </div>
  );
}
