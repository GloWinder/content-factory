#!/usr/bin/env node
// Builds the public read-only mirror for source analysis.
//
// Zero runtime dependencies (Node built-ins only). Runs in CI via
// .github/workflows/copilot-mirror.yml and can be run locally:
//   node .github/scripts/build-mirror.mjs
//
// Environment overrides (for local testing):
//   MIRROR_OUT      output directory (default: <repo>/public-repo)
//   MIRROR_SCAN_ONLY=1  scan only, do not write any files
//
// Exit code 0 = mirror written; exit code 1 = secret detected (nothing written).

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

// Extensions published to the mirror. The explicit list requested was:
//   .md .txt .json .yaml .yml .toml .js .ts .tsx .jsx .py .html .css .sql .sh .ps1
// Added below are unambiguous source/config variants present in this repo:
//   .mjs/.mts/.cjs/.cts (ESM/CommonJS JavaScript/TypeScript), .prisma (DB schema).
const INCLUDE_EXTENSIONS = new Set([
  ".md", ".txt", ".json", ".yaml", ".yml", ".toml",
  ".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx", ".mts", ".cts",
  ".py", ".html", ".css", ".sql", ".sh", ".ps1", ".prisma",
]);

// Directory names that must never be published, even if they contain an
// allowed extension. Also exclude the output dir defensively.
const EXCLUDED_SEGMENTS = new Set([
  "node_modules", ".git", "dist", "build", "out", ".next", "public-repo",
]);

// Binary/database/certificate extensions that must never be published. The
// whitelist above already excludes them, but keep this list as a hard second
// gate against future config mistakes.
const EXCLUDED_EXTENSIONS = new Set([
  ".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".ico", ".bmp", ".avif",
  ".pdf", ".zip", ".tar", ".gz", ".rar", ".7z", ".woff", ".woff2", ".ttf", ".eot",
  ".mp3", ".mp4", ".mov", ".wav", ".db", ".sqlite", ".sqlite3", ".duckdb",
  ".pem", ".key", ".p12", ".pfx", ".jks", ".keystore", ".crt", ".cer", ".der",
  ".exe", ".dll", ".so", ".dylib", ".bin", ".wasm",
]);

// Basenames that must never be published.
function isExcludedBasename(basename) {
  // .env, .env.local, .env.production, .env.example, ...
  return /^\.env(\..*)?$/.test(basename);
}

// ---------------------------------------------------------------------------
// Git helpers
// ---------------------------------------------------------------------------

const ROOT = execFileSync("git", ["rev-parse", "--show-toplevel"], {
  encoding: "utf8",
}).trim();

function git(args) {
  return execFileSync("git", args, { encoding: "utf8", cwd: ROOT, maxBuffer: 64 * 1024 * 1024 });
}

function listTrackedFiles() {
  return git(["ls-files", "-z"])
    .split("\0")
    .map((p) => p.replace(/\r?\n$/, ""))
    .filter(Boolean);
}

// ---------------------------------------------------------------------------
// File classification
// ---------------------------------------------------------------------------

function extensionOf(relPath) {
  const ext = path.posix.extname(relPath).toLowerCase();
  if (ext) return ext;
  // Files without a dot-based extension (e.g. ".gitignore") get a synthetic one.
  const base = path.posix.basename(relPath);
  const dot = base.lastIndexOf(".");
  return dot >= 0 ? base.slice(dot).toLowerCase() : "";
}

function shouldInclude(relPath) {
  const segments = relPath.split("/");
  const basename = segments[segments.length - 1];

  if (isExcludedBasename(basename)) return false;
  for (const seg of segments) {
    if (EXCLUDED_SEGMENTS.has(seg)) return false;
  }

  const ext = extensionOf(relPath);
  if (EXCLUDED_EXTENSIONS.has(ext)) return false;
  return INCLUDE_EXTENSIONS.has(ext);
}

function isTextContent(buf) {
  // Null byte in the first 8 KiB is a strong signal of a binary file.
  const probe = buf.subarray(0, 8192);
  return !probe.includes(0);
}

// ---------------------------------------------------------------------------
// Secret detection
// ---------------------------------------------------------------------------

const HIGH_SIGNAL_PATTERNS = [
  { name: "private-key-block", re: /-----BEGIN[ A-Z0-9]*PRIVATE KEY-----/ },
  { name: "aws-access-key-id", re: /\b(?:A3T[A-Z0-9]|AKIA|ASIA|AROA|AIPA|ANPA|ANVA|ASCA)[A-Z0-9]{16}\b/ },
  { name: "github-classic-token", re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,255}\b/ },
  { name: "github-fine-grained-pat", re: /\bgithub_pat_[A-Za-z0-9_]{22,255}\b/ },
  { name: "slack-token", re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/ },
  { name: "stripe-live-key", re: /\b(?:sk|rk|pk)_live_[A-Za-z0-9]{10,}\b/ },
  { name: "google-api-key", re: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { name: "sendgrid-api-key", re: /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}\b/ },
  { name: "twilio-account-sid-key", re: /\bSK[0-9a-fA-F]{32}\b/ },
  { name: "npm-access-token", re: /\bnpm_[A-Za-z0-9]{36}\b/ },
  { name: "jwt", re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/ },
  { name: "pypi-upload-token", re: /\bpypi-[A-Za-z0-9_-]{50,}\b/ },
  { name: "connection-string-with-credentials", re: /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|rediss|amqps?):\/\/[^\s/@:]+:[^@\s/]+@/i },
];

const GENERIC_SECRET_KEYWORDS =
  "password|passwd|pwd|secret|token|credential|credentials|" +
  "api[_-]?key|apikey|access[_-]?key|secret[_-]?key|private[_-]?key|" +
  "client[_-]?secret|api[_-]?secret|app[_-]?password|app[_-]?secret|" +
  "auth[_-]?token|refresh[_-]?token|access[_-]?token|bearer[_-]?token|" +
  "aws[_-]?secret|aws[_-]?token|connection[_-]?string";

// Case-insensitive generic detectors. Secret values are either quoted string
// literals (`token: "actual-secret"`) or bare high-entropy tokens
// (`token = A1b2C3d4...`). Variable/environment references such as
// `process.env.X`, `input.apiKey` or `settings.foo?.trim()` are NOT captured
// because they are references, not hardcoded secrets.
const GENERIC_QUOTED_RE = new RegExp(
  `(?:^|[^\\p{L}\\p{N}_-])(${GENERIC_SECRET_KEYWORDS})\\s*[:=]\\s*["']([^"'\\r\\n]{8,})["']`,
  "giu",
);
const GENERIC_BARE_RE = new RegExp(
  `(?:^|[^\\p{L}\\p{N}_-])(${GENERIC_SECRET_KEYWORDS})\\s*[:=]\\s*([A-Za-z0-9_+\\/-]{16,})`,
  "giu",
);

const PLACEHOLDER_RE = /^(example|changeme|change_me|your[-_ ]?.+|xxxx+|dummy|placeholder|none|n\/a|null|undefined|testing|test|todo|redacted|<[^>]*>|\?{2,}|\.{3,})$/i;

function looksLikeEnvVarName(v) {
  // IMAGE_PROVIDER_API_KEY, CONTENT_FACTORY_API_TOKEN, ...
  return /^[A-Z][A-Z0-9_]{2,}$/.test(v);
}

function looksLikeTemplate(v) {
  return /[\${}\\]|<\w+>|\{\{|\}\}|%\w/.test(v);
}

function isUrlOrPath(v) {
  return /:\/\//.test(v) || /^[./~\\]/.test(v) || /\.[a-z]{2,4}\//i.test(v);
}

function entropyClasses(v) {
  const classes = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^a-zA-Z0-9]/];
  return classes.reduce((n, re) => n + (re.test(v) ? 1 : 0), 0);
}

function looksLikeSecretValue(rawValue) {
  const v = rawValue.trim();
  if (!v) return false;
  if (v.length < 12) return false;
  if (PLACEHOLDER_RE.test(v)) return false;
  if (looksLikeEnvVarName(v)) return false;
  if (looksLikeTemplate(v)) return false;
  if (isUrlOrPath(v)) return false;

  // Tokens: long hex / base64 / base64url / high-entropy strings.
  if (/^[a-f0-9]{32,}$/i.test(v)) return true;
  if (/^[A-Za-z0-9+/]{40,}={0,2}$/.test(v)) return true;
  if (/^[A-Za-z0-9_-]{24,}$/.test(v) && entropyClasses(v) >= 2) return true;

  // Anything with 3+ character classes and not a URL/placeholder is suspicious
  // when found next to a secret keyword.
  return entropyClasses(v) >= 3;
}

function findSecretIssues(content, relPath) {
  const issues = [];
  const push = (name, line, evidence) =>
    issues.push({ path: relPath, rule: name, line, evidence });

  const scanRe = (re, name) => {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(content)) !== null) {
      const line = content.slice(0, m.index).split("\n").length;
      push(name, line, mask(m[0]));
      if (m.index === re.lastIndex) re.lastIndex++;
    }
  };

  for (const { name, re } of HIGH_SIGNAL_PATTERNS) scanRe(re, name);

  const runGeneric = (re) => {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(content)) !== null) {
      const value = m[2];
      if (looksLikeSecretValue(value)) {
        const line = content.slice(0, m.index).split("\n").length;
        push(`generic-assignment:${m[1].toLowerCase()}`, line, mask(value));
      }
      if (m.index === re.lastIndex) re.lastIndex++;
    }
  };
  runGeneric(GENERIC_QUOTED_RE);
  runGeneric(GENERIC_BARE_RE);

  return issues;
}

function mask(s) {
  if (s.length <= 8) return "***";
  return s.slice(0, 4) + "…" + s.slice(-4);
}

// ---------------------------------------------------------------------------
// Mirror building
// ---------------------------------------------------------------------------

function buildTree(files) {
  const root = { dirs: new Map(), files: [] };
  for (const rel of files) {
    const parts = rel.split("/");
    let node = root;
    for (let i = 0; i < parts.length - 1; i++) {
      if (!node.dirs.has(parts[i])) node.dirs.set(parts[i], { dirs: new Map(), files: [] });
      node = node.dirs.get(parts[i]);
    }
    node.files.push(parts[parts.length - 1]);
  }
  return root;
}

function renderTree(node, prefix = "") {
  const lines = [];
  const dirNames = [...node.dirs.keys()].sort();
  const fileNames = node.files.slice().sort();

  fileNames.forEach((name, i) => {
    const isLast = i === fileNames.length - 1 && dirNames.length === 0;
    lines.push(`${prefix}${isLast ? "└── " : "├── "}${name}`);
  });

  dirNames.forEach((name, i) => {
    const isLast = i === dirNames.length - 1;
    lines.push(`${prefix}${isLast ? "└── " : "├── "}${name}/`);
    lines.push(...renderTree(node.dirs.get(name), `${prefix}${isLast ? "    " : "│   "}`));
  });

  return lines;
}

function esc(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function main() {
  const scanOnly = process.env.MIRROR_SCAN_ONLY === "1";
  const outDir = process.env.MIRROR_OUT || path.join(ROOT, "public-repo");

  const allFiles = listTrackedFiles();
  const includedFiles = allFiles.filter(shouldInclude);

  const repoInfo = {
    remote: (() => {
      try { return git(["config", "--get", "remote.origin.url"]).trim(); } catch { return null; }
    })(),
    branch: (() => {
      try { return git(["rev-parse", "--abbrev-ref", "HEAD"]).trim(); } catch { return null; }
    })(),
    sha: (() => {
      try { return git(["rev-parse", "HEAD"]).trim(); } catch { return null; }
    })(),
    buildTime: new Date().toISOString(),
  };

  // -- Load content and run the secret scan over *all* tracked text files, so
  //    a committed secret fails the build even if its file would be excluded
  //    from the published mirror.
  console.log(`[mirror] scanning ${allFiles.length} tracked files for secrets…`);

  const contents = new Map(); // relPath -> text (included files only)
  let allIssues = [];

  for (const rel of allFiles) {
    let buf;
    try {
      buf = readFileSync(path.join(ROOT, ...rel.split("/")));
    } catch (err) {
      console.warn(`[mirror] skip unreadable: ${rel} (${err.message})`);
      continue;
    }
    if (!isTextContent(buf)) continue; // binary — never published, not scanned

    const text = buf.toString("utf8");
    const issues = findSecretIssues(text, rel);
    if (issues.length) {
      allIssues = allIssues.concat(issues);
      for (const iss of issues) {
        console.error(`[secret] ${iss.path}:${iss.line}  rule=${iss.rule}  match=${iss.evidence}`);
      }
    }

    if (shouldInclude(rel)) contents.set(rel, text);
  }

  if (allIssues.length) {
    console.error(`\n[mirror] BLOCKED: ${allIssues.length} potential secret(s) found. Nothing is published.`);
    console.error("[mirror] Review the listed files; remove or rotate the secrets, then re-run.");
    process.exit(1);
  }

  console.log(`[mirror] clean. ${contents.size} files will be published.`);

  if (scanOnly) {
    console.log("[mirror] MIRROR_SCAN_ONLY=1 — exiting without writing.");
    return;
  }

  // -- Generate mirror artifacts -------------------------------------------
  mkdirSync(outDir, { recursive: true });

  // metadata.json
  writeFileSync(
    path.join(outDir, "metadata.json"),
    JSON.stringify(
      {
        repo: "GloWinder/content-factory",
        commitSha: repoInfo.sha,
        branch: repoInfo.branch,
        buildTime: repoInfo.buildTime,
        generator: "copilot-mirror",
        fileCount: contents.size,
        includedExtensions: [...INCLUDE_EXTENSIONS].sort(),
      },
      null,
      2,
    ) + "\n",
  );

  // repository-tree.txt
  const tree = buildTree([...contents.keys()]);
  writeFileSync(
    path.join(outDir, "repository-tree.txt"),
    `Project tree (${contents.size} files)\n` +
      `${"=".repeat(60)}\n` +
      renderTree(tree).join("\n") +
      "\n",
  );

  // repository.txt — concatenated source/config text.
  const parts = [];
  const sortedFiles = [...contents.keys()].sort();
  for (const rel of sortedFiles) {
    const text = contents.get(rel);
    parts.push(`${"=".repeat(64)}\nFILE: ${rel}\n${"=".repeat(64)}\n${text}${/\n$/.test(text) ? "\n" : "\n\n"}`);
  }
  writeFileSync(path.join(outDir, "repository.txt"), parts.join(""));

  // commits.txt — last 100 commits (metadata only; no file blobs).
  let commits = "";
  try {
    commits = git([
      "log", "-100", "--date=iso-strict",
      "--pretty=format:%H%x09%ad%x09%an%x09%s%n%b%n-----",
    ]).trim();
  } catch (err) {
    commits = `(unable to read git log: ${err.message})`;
  }
  writeFileSync(path.join(outDir, "commits.txt"), commits + "\n");

  // branches.txt
  let branches = "";
  try {
    branches = git(["branch", "-a"]).trim();
  } catch (err) {
    branches = `(unable to read branches: ${err.message})`;
  }
  writeFileSync(path.join(outDir, "branches.txt"), branches + "\n");

  // index.html — simple file listing.
  const li = sortedFiles.map((f) => `      <li>${esc(f)}</li>`).join("\n");
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>content-factory — public mirror</title>
<style>
  body { font-family: -apple-system, Segoe UI, Roboto, sans-serif; margin: 2rem; color: #1f1f1f; }
  code { background: #f2f2f2; padding: 1px 5px; border-radius: 4px; }
  ul { columns: 2; -webkit-columns: 2; column-gap: 3rem; }
  li { padding: 2px 0; word-break: break-all; }
  .meta { color: #555; }
</style>
</head>
<body>
  <h1>content-factory — public mirror</h1>
  <p class="meta">Read-only source mirror for external analysis. Built <span id="ts"></span> from commit <code>${esc(repoInfo.sha || "")}</code>.</p>
  <p>
    <a href="repository.txt">repository.txt</a> (all source/config text) ·
    <a href="repository-tree.txt">repository-tree.txt</a> ·
    <a href="commits.txt">commits.txt</a> ·
    <a href="branches.txt">branches.txt</a> ·
    <a href="metadata.json">metadata.json</a>
  </p>
  <hr>
  <h2>Files (${contents.size})</h2>
  <ul>
${li}
  </ul>
  <script>document.getElementById('ts').textContent = new Date(${JSON.stringify(repoInfo.buildTime)}).toISOString();</script>
</body>
</html>
`;
  writeFileSync(path.join(outDir, "index.html"), html);

  console.log(`[mirror] wrote ${contents.size} files to ${outDir}`);
  console.log("[mirror] done.");
}

try {
  main();
} catch (err) {
  console.error(`[mirror] fatal: ${err && err.message ? err.message : err}`);
  process.exit(2);
}