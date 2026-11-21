export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { logger } = await import("@/lib/logger");
    await logger.info("app.started", {
      node: process.version,
      env: process.env.NODE_ENV,
      database: process.env.DATABASE_URL ? "configured" : "missing",
    });
  }
}
