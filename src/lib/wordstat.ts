export function wordstatUrl(query: string, region: string): string {
  // Wordstat принимает region=all для всей России. Для конкретного региона
  // идентификатор выбирается в интерфейсе; ссылка открывает нужный запрос.
  const params = new URLSearchParams({
    region: region.toLowerCase().includes("россия") ? "all" : "all",
    view: "table",
    words: query,
  });
  return `https://wordstat.yandex.ru/?${params.toString()}`;
}

export function wordstatBaseUrl(): string {
  return "https://wordstat.yandex.ru/";
}
