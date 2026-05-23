// AntFleet — dogfood spike runner.
//
// Runs one stacked review against the planted-bug corpus under
// ./src/ and writes a markdown report to ./../dogfood-results/.
//
// Usage:
//   ANTHROPIC_API_KEY=... OPENAI_API_KEY=... pnpm tsx examples/dogfood/spike.ts
//
// The "stack" is anthropic + openai with unanimous agreement. The point of
// the run is to demonstrate the two-model agreement primitive end-to-end:
// each provider reviews the corpus independently, then the agreement gate
// keeps only findings both providers cluster onto.

import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { anthropicProvider } from "../../src/providers/anthropic.js";
import { openaiProvider } from "../../src/providers/openai.js";
import { stackedProvider } from "../../src/providers/stacked.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const CORPUS = resolve(HERE, "src");
const OUT_DIR = resolve(HERE, "..", "dogfood-results");

async function main(): Promise<void> {
  requireEnv("ANTHROPIC_API_KEY");
  requireEnv("OPENAI_API_KEY");

  const sources = await readCorpus(CORPUS);
  const prompt = buildPrompt(sources);

  const provider = stackedProvider({
    providers: [anthropicProvider, openaiProvider],
    agreement: "unanimous",
  });

  console.log(`AntFleet spike — ${provider.name}`);
  console.log(`corpus: ${relative(process.cwd(), CORPUS)} (${sources.length} files)`);
  console.log("review starting (this calls two providers in parallel)...");

  const started = Date.now();
  const review = await provider.review(CORPUS, prompt, null);
  const elapsedSec = ((Date.now() - started) / 1000).toFixed(1);

  console.log(`review finished in ${elapsedSec}s; ${review.findings.length} agreed finding(s)`);

  const reportPath = await writeReport({ review, elapsedSec, sources });
  console.log(`report: ${relative(process.cwd(), reportPath)}`);
}

async function readCorpus(dir: string): Promise<{ path: string; body: string }[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const files: { path: string; body: string }[] = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith(".ts")) {
      continue;
    }
    const full = join(dir, entry.name);
    const body = await readFile(full, "utf8");
    files.push({ path: `src/${entry.name}`, body });
  }
  return files.sort((a, b) => a.path.localeCompare(b.path));
}

function buildPrompt(files: readonly { path: string; body: string }[]): string {
  const blocks = files.map((f) => ["```ts", `// ${f.path}`, f.body.trimEnd(), "```"].join("\n"));
  return [
    "You are a senior code reviewer. Review the TypeScript source files below",
    "for bugs, security issues, race conditions, missing validation, deceptive",
    "comments, and other defects you would flag in a PR. Cite evidence with",
    "file paths and line ranges. Prefer specific, reproducible findings over",
    "stylistic notes; do not pad. Return your output using the structured tool.",
    "",
    `Files (${files.length}):`,
    "",
    ...blocks,
  ].join("\n");
}

async function writeReport(args: {
  review: import("../../src/schema.js").ReviewOutput;
  elapsedSec: string;
  sources: readonly { path: string; body: string }[];
}): Promise<string> {
  await mkdir(OUT_DIR, { recursive: true });
  const timestamp = new Date().toISOString().replace(/[:.]/gu, "-");
  const out = resolve(OUT_DIR, `spike-${timestamp}.md`);
  const lines: string[] = [
    `# AntFleet dogfood spike — ${timestamp}`,
    "",
    `- Stack: anthropic + openai (unanimous agreement)`,
    `- Corpus: examples/dogfood/src (${args.sources.length} files)`,
    `- Wall time: ${args.elapsedSec}s`,
    `- Agreed findings: ${args.review.findings.length}`,
    "",
    "## Agreed findings",
    "",
  ];
  if (args.review.findings.length === 0) {
    lines.push("_No findings cleared the unanimous bar this run._");
  } else {
    for (const [i, f] of args.review.findings.entries()) {
      lines.push(`### ${i + 1}. ${f.title}`);
      lines.push("");
      lines.push(`- category: \`${f.category}\``);
      lines.push(`- severity: \`${f.severity}\``);
      lines.push(`- confidence: \`${f.confidence}\``);
      lines.push("");
      lines.push("**Evidence:**");
      for (const e of f.evidence) {
        const range =
          e.startLine !== null && e.endLine !== null ? `:${e.startLine}-${e.endLine}` : "";
        lines.push(`- \`${e.path}${range}\`${e.symbol === null ? "" : ` — ${e.symbol}`}`);
      }
      lines.push("");
      lines.push(`**Reasoning:** ${f.reasoning}`);
      lines.push("");
      lines.push(`**Recommendation:** ${f.recommendation}`);
      lines.push("");
    }
  }
  lines.push("## Inspection notes");
  lines.push("");
  for (const note of args.review.inspected.notes) {
    lines.push(`- ${note}`);
  }
  await writeFile(out, lines.join("\n"), "utf8");
  return out;
}

function requireEnv(name: string): void {
  const value = process.env[name];
  if (value === undefined || value.length === 0) {
    console.error(`error: ${name} is required. Export it and retry.`);
    process.exit(2);
  }
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`spike failed: ${message}`);
  process.exit(1);
});
