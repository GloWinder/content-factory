export function publicationPublishPhrase(slug: string): string {
  return `ПОДТВЕРЖДАЮ ПУБЛИКАЦИЮ: ${slug}`;
}

export function publicationUpdatePhrase(slug: string): string {
  return `ПОДТВЕРЖДАЮ ОБНОВЛЕНИЕ: ${slug}`;
}

export function isPublishConfirmed(slug: string, confirmation: string | null | undefined): boolean {
  return confirmation === publicationPublishPhrase(slug);
}

export function isPublishedUpdateConfirmed(
  slug: string,
  confirmation: string | null | undefined,
): boolean {
  return confirmation === publicationUpdatePhrase(slug);
}
