import { NextResponse } from "next/server";
import { PreferenceError } from "@/lib/preference-service";

export function preferenceErrorResponse(error: unknown) {
  if (error instanceof PreferenceError) {
    return NextResponse.json(
      { ok: false, code: error.code, message: error.message },
      { status: error.statusCode },
    );
  }
  return NextResponse.json(
    { ok: false, message: error instanceof Error ? error.message : "Ошибка." },
    { status: 500 },
  );
}

export function validationError(error: { issues: unknown }) {
  return NextResponse.json(
    { ok: false, message: "Неверное тело запроса.", issues: error.issues },
    { status: 422 },
  );
}
