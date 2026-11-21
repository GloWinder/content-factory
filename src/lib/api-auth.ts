import { timingSafeEqual } from "node:crypto";

export type AuthResult =
  | { ok: true }
  | { ok: false; status: number; message: string };

export function authorizeApiRequest(request: Request): AuthResult {
  const token = process.env.CONTENT_FACTORY_API_TOKEN?.trim();
  if (!token) {
    return {
      ok: false,
      status: 503,
      message:
        "API отключён: задайте CONTENT_FACTORY_API_TOKEN в .env и перезапустите приложение.",
    };
  }

  const header = request.headers.get("authorization") ?? "";
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    return { ok: false, status: 401, message: "Требуется заголовок Authorization: Bearer <token>." };
  }

  const provided = Buffer.from(match[1]);
  const expected = Buffer.from(token);
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
    return { ok: false, status: 401, message: "Неверный токен." };
  }
  return { ok: true };
}
