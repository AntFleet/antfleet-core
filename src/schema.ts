// AntFleet schema kernel.
//
// Minimal Zod + JSON-Schema surface the providers and agreement primitive
// need. Two parallel representations live here because the providers need
// both: Anthropic's tool_use and OpenAI's structured-output `json_schema`
// take raw JSON Schema, while the Zod schemas validate (and refine) the
// runtime payload after the model returns it.

import { z } from "zod";

// ── Finding shape ───────────────────────────────────────────────────────────

export const findingCategories = [
  "bug",
  "security",
  "performance",
  "concurrency",
  "api-contract",
  "data-loss",
  "test-gap",
  "docs-gap",
  "build-release",
  "maintainability",
] as const;

export const evidenceRefSchema = z.object({
  path: z.string(),
  startLine: z.number().int().positive().nullable(),
  endLine: z.number().int().positive().nullable(),
  symbol: z.string().nullable(),
  quote: z.string().nullable(),
});

export type EvidenceRef = z.infer<typeof evidenceRefSchema>;

export const reviewOutputSchema = z.object({
  findings: z.array(
    z
      .object({
        title: z.string(),
        category: z.enum(findingCategories),
        severity: z.enum(["critical", "high", "medium", "low"]),
        confidence: z.enum(["high", "medium", "low"]),
        evidence: z.array(evidenceRefSchema),
        reasoning: z.string(),
        reproduction: z.string().nullable(),
        recommendation: z.string(),
        whyTestsDoNotAlreadyCoverThis: z.string(),
        suggestedRegressionTest: z.string().nullable(),
        minimumFixScope: z.string(),
        // Set when severity hinges on whether the flagged behavior is
        // intentional design rather than a bug. The transform below caps
        // such findings at "medium" so a policy-review false-positive
        // cannot enter the gate as a blocking critical/high.
        requiresPolicyReview: z.boolean().optional().default(false),
        // Set when a finding's root cause lives in an external dependency
        // (npm package, imported contract, upstream SDK) rather than the
        // reviewed files. Null when the bug is in the reviewed code.
        upstreamOrigin: z
          .object({ package: z.string(), reason: z.string() })
          .nullable()
          .optional()
          .default(null),
      })
      .transform((finding) => ({
        ...finding,
        severity:
          finding.requiresPolicyReview &&
          (finding.severity === "critical" || finding.severity === "high")
            ? ("medium" as const)
            : finding.severity,
      })),
  ),
  inspected: z.object({
    files: z.array(z.string()),
    symbols: z.array(z.string()),
    notes: z.array(z.string()),
  }),
});

export type ReviewOutput = z.infer<typeof reviewOutputSchema>;
export type Finding = ReviewOutput["findings"][number];

export const fixPlanOutputSchema = z.object({
  summary: z.string(),
  findingIds: z.array(z.string()),
  plannedFiles: z.array(z.string()),
  risk: z.enum(["low", "medium", "high"]),
  steps: z.array(z.string()),
  validationCommands: z.array(z.string()),
});

export type FixPlanOutput = z.infer<typeof fixPlanOutputSchema>;

export const revalidateOutputSchema = z.object({
  outcome: z.enum(["fixed", "open", "false-positive", "uncertain"]),
  reasoning: z.string(),
  commands: z.array(z.string()),
});

export type RevalidateOutput = z.infer<typeof revalidateOutputSchema>;

// Patch Agent v1.5 — per-finding suggestion payload returned by each
// provider's `proposePatch`. `patch` is a single-file unified diff or null
// when the model declines (size cap, design issue, etc.). `rationale` is
// debug-only and never user-visible in the suggestion block.
export const patchSuggestionOutputSchema = z.object({
  patch: z.string().nullable(),
  rationale: z.string().nullable(),
});

export type PatchSuggestionOutput = z.infer<typeof patchSuggestionOutputSchema>;

// Provider-returned per-call payload that carries the resolved model id
// alongside the schema-validated content. Used by the agreement gate to
// record the truthful model id rather than re-deriving it.
export type PatchSuggestionResult = PatchSuggestionOutput & {
  modelId: string;
};

// ── Provider interface ──────────────────────────────────────────────────────

export type Provider = {
  name: string;
  check(root: string): Promise<string>;
  review(root: string, prompt: string, model: string | null): Promise<ReviewOutput>;
  fix(root: string, prompt: string, model: string | null): Promise<FixPlanOutput>;
  revalidate(root: string, prompt: string, model: string | null): Promise<RevalidateOutput>;
  // Patch Agent v1.5 — optional per-finding patch call. Providers that
  // implement this can participate in the suggested-patch lane.
  proposePatch?: (
    root: string,
    prompt: string,
    model: string | null,
  ) => Promise<PatchSuggestionResult>;
};

// ── JSON Schemas (for provider strict-output APIs) ──────────────────────────

export const reviewJsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["findings", "inspected"],
  properties: {
    findings: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: [
          "title",
          "category",
          "severity",
          "confidence",
          "evidence",
          "reasoning",
          "reproduction",
          "recommendation",
          "whyTestsDoNotAlreadyCoverThis",
          "suggestedRegressionTest",
          "minimumFixScope",
          "requiresPolicyReview",
          "upstreamOrigin",
        ],
        properties: {
          title: { type: "string" },
          category: {
            enum: [
              "bug",
              "security",
              "performance",
              "concurrency",
              "api-contract",
              "data-loss",
              "test-gap",
              "docs-gap",
              "build-release",
              "maintainability",
            ],
          },
          severity: { enum: ["critical", "high", "medium", "low"] },
          confidence: { enum: ["high", "medium", "low"] },
          evidence: { type: "array", items: { $ref: "#/$defs/evidence" } },
          reasoning: { type: "string" },
          reproduction: { anyOf: [{ type: "string" }, { type: "null" }] },
          recommendation: { type: "string" },
          whyTestsDoNotAlreadyCoverThis: { type: "string" },
          suggestedRegressionTest: { anyOf: [{ type: "string" }, { type: "null" }] },
          minimumFixScope: { type: "string" },
          requiresPolicyReview: { type: "boolean" },
          upstreamOrigin: {
            anyOf: [
              {
                type: "object",
                additionalProperties: false,
                required: ["package", "reason"],
                properties: {
                  package: { type: "string" },
                  reason: { type: "string" },
                },
              },
              { type: "null" },
            ],
          },
        },
      },
    },
    inspected: {
      type: "object",
      additionalProperties: false,
      required: ["files", "symbols", "notes"],
      properties: {
        files: { type: "array", items: { type: "string" } },
        symbols: { type: "array", items: { type: "string" } },
        notes: { type: "array", items: { type: "string" } },
      },
    },
  },
  $defs: {
    evidence: {
      type: "object",
      additionalProperties: false,
      required: ["path", "startLine", "endLine", "symbol", "quote"],
      properties: {
        path: { type: "string" },
        startLine: { anyOf: [{ type: "integer" }, { type: "null" }] },
        endLine: { anyOf: [{ type: "integer" }, { type: "null" }] },
        symbol: { anyOf: [{ type: "string" }, { type: "null" }] },
        quote: { anyOf: [{ type: "string" }, { type: "null" }] },
      },
    },
  },
};

export const revalidateJsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["outcome", "reasoning", "commands"],
  properties: {
    outcome: { enum: ["fixed", "open", "false-positive", "uncertain"] },
    reasoning: { type: "string" },
    commands: { type: "array", items: { type: "string" } },
  },
};

export const fixPlanJsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["summary", "findingIds", "plannedFiles", "risk", "steps", "validationCommands"],
  properties: {
    summary: { type: "string" },
    findingIds: { type: "array", items: { type: "string" } },
    plannedFiles: { type: "array", items: { type: "string" } },
    risk: { enum: ["low", "medium", "high"] },
    steps: { type: "array", items: { type: "string" } },
    validationCommands: { type: "array", items: { type: "string" } },
  },
};

// Patch Agent v1.5 — strict structured-output schema for per-finding patch
// suggestions. `patch` is a unified-diff string targeting a single file;
// callers enforce the diff-hunk filter and a size cap before persisting.
// `patch` is nullable so a model can decline cleanly when no clean fix
// fits the budget.
export const patchSuggestionJsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["patch", "rationale"],
  properties: {
    patch: { anyOf: [{ type: "string" }, { type: "null" }] },
    rationale: { anyOf: [{ type: "string" }, { type: "null" }] },
  },
};
