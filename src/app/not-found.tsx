import Link from "next/link";

export default function NotFound() {
  return (
    <div className="grid min-h-[60vh] place-items-center">
      <div className="panel max-w-lg p-6 text-center">
        <div className="font-mono text-[10px] uppercase tracking-[0.22em] text-amber">404</div>
        <h1 className="mt-2 text-xl font-semibold text-paper">Страница не найдена</h1>
        <p className="mt-2 text-sm leading-relaxed text-fog">
          Возможно, сущность удалена или ссылка устарела.
        </p>
        <Link href="/" className="btn btn-primary mt-4">
          На главную
        </Link>
      </div>
    </div>
  );
}
