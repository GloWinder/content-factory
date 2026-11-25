export type GenerationMode = "FIXTURE" | "MODEL_BACKED";

export function normalizeGenerationMode(value: string | null | undefined): GenerationMode {
  return value === "MODEL_BACKED" ? "MODEL_BACKED" : "FIXTURE";
}

export function isModelBackedOptInEnabled(env: NodeJS.ProcessEnv = process.env) {
  return env.CONTENT_FACTORY_MODEL_BACKED_ENABLED === "true";
}
