#!/usr/bin/env node
/**
 * Local-only CORE CONTENT UX smoke test. Does not submit forms or create/update
 * entities; fixture state is tested separately by core-content-ux.test.ts.
 */
import {
  deriveEvidenceConfidence,
  mapNicheProvenance,
  resolveWorkspaceNextStep,
  type WorkspaceUxSnapshot,
} from "../src/lib/core-content-ux";

function check(name: string, condition: boolean, detail: string) {
  console.log(`${condition ? "✓" : "✗"} ${name}: ${detail}`);
  if (!condition) throw new Error(`${name}: ${detail}`);
}

async function main() {
  const fixture: WorkspaceUxSnapshot = {
    demo: true,
    niches: [{ id: "fixture-niche", name: "Тестовая идея", source: "MODEL_HYPOTHESIS", hasEvidence: false }],
    topics: [],
    research: [],
    titleVariants: [],
    briefs: [],
    articles: [],
  };
  const entry = resolveWorkspaceNextStep({ ...fixture, niches: [] });
  check("entry", entry.primaryActionLabel === "Создать статью", entry.primaryActionLabel);
  check("five stages", entry.stages.length === 5, String(entry.stages.length));
  check("hypothesis provenance", mapNicheProvenance("MODEL_HYPOTHESIS").label === "Гипотеза системы", mapNicheProvenance("MODEL_HYPOTHESIS").label);
  check("unknown demand", deriveEvidenceConfidence({ source: "WORDSTAT" }) === "INSUFFICIENT_DATA", deriveEvidenceConfidence({ source: "WORDSTAT" }));
  check("final approval is manual", entry.automationPresentationState === "MANUAL_CONTROL", entry.automationPresentationState);

  const baseUrl = process.env.CONTENT_FACTORY_BASE_URL ?? "http://localhost:3000";
  const url = new URL(baseUrl);
  check("local-only target", ["localhost", "127.0.0.1", "::1"].includes(url.hostname), url.hostname);
  const [healthResponse, workspaceResponse] = await Promise.all([
    fetch(new URL("/api/health", url)),
    fetch(new URL("/content/workspace", url)),
  ]);
  check("health endpoint", healthResponse.ok, `HTTP ${healthResponse.status}`);
  check("workspace route", workspaceResponse.ok, `HTTP ${workspaceResponse.status}`);
  const health = await healthResponse.json() as { ok?: boolean };
  check("database health", health.ok === true, JSON.stringify(health));
  const html = await workspaceResponse.text();
  const hasUxShell = html.includes("aria-label=\"Режим интерфейса\"") && html.includes("Этапы создания статьи");
  check("simple workspace shell", hasUxShell, `UX shell markers found: ${hasUxShell}`);
  check("simple workspace entry", html.includes("Создать статью"), "entry CTA is rendered");
  check("mode is presentation-only", html.includes("Режим интерфейса"), "UI mode control is rendered");
  check("publication is not offered", !/Опубликовать(?![а-я])/i.test(html), "no publication CTA");
  console.log("CORE CONTENT UX E2E OK (local read-only smoke; no forms submitted).");
}

main().catch((error) => {
  console.error(`CORE CONTENT UX E2E FAILED: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
