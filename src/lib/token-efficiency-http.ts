import { NextResponse } from "next/server";
import { TokenEfficiencyError } from "@/lib/token-efficiency-service";

export function tokenErrorResponse(error: unknown) {
  if (error instanceof TokenEfficiencyError) {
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

export function tokenValidationError(error: { issues: unknown }) {
  return NextResponse.json(
    { ok: false, message: "Неверное тело запроса.", issues: error.issues },
    { status: 422 },
  );
}
