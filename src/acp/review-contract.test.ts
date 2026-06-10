import { describe, expect, it } from "vitest";
import type { Finding } from "../schema.js";
import {
  ACP_REVIEW_DELIVERABLE_SCHEMA_VERSION,
  ACP_REVIEW_ERROR_SCHEMA_VERSION,
  ACP_TRADING_DISCLAIMER,
  acpRepoCooldownKey,
  acpReviewDeliverableSchema,
  acpReviewErrorSchema,
  acpReviewFindingSchema,
  acpWalletRateLimitKey,
  buildAcpReviewDeliverable,
  buildAcpReviewError,
  mapFindingToAcpFinding,
  parseAcpReviewRequest,
  validateTradingAcknowledgment,
} from "./review-contract.js";

describe("ACP review request contract", () => {
  it("accepts public PR requests and rejects repo scan or ambiguous PR/SHA targets", () => {
    expect(() =>
      parseAcpReviewRequest({
        mode: "pr",
        target: { repo: "demo-agent/acp-handler", pr: 42 },
        options: { public_receipt: true, max_findings: 10 },
      }),
    ).not.toThrow();

    expect(() =>
      parseAcpReviewRequest({ mode: "repo_scan", target: { repo: "demo-agent/acp-handler" } }),
    ).toThrow();
    expect(() =>
      parseAcpReviewRequest({
        mode: "pr",
        target: { repo: "demo-agent/acp-handler", pr: 42, sha: "4d967f2" },
      }),
    ).toThrow("Supply exactly one");
  });

  it("requires not-financial-advice acknowledgment for trading focus", () => {
    expect(() =>
      parseAcpReviewRequest({
        mode: "pr",
        target: { repo: "demo-agent/acp-handler", pr: 42 },
        options: { public_receipt: true, focus: ["trading-risk"] },
      }),
    ).toThrow("trading-risk focus");
  });
});

describe("ACP review deliverable contract", () => {
  it("maps internal findings and defaults ACP-only fields", () => {
    const mapped = mapFindingToAcpFinding({
      reviewId: "review-1",
      index: 0,
      finding: findingFixture(),
    });

    expect(mapped).toMatchObject({
      title: "ACP delivery accepts unsigned settlement callback",
      finding_id: "review-1-0",
      requiresPolicyReview: false,
      upstreamOrigin: null,
      status: "open",
      receipt_url: null,
    });
  });

  it("builds finding and no-finding deliverables with receipt semantics", () => {
    const finding = mapFindingToAcpFinding({
      reviewId: "review-1",
      index: 0,
      finding: findingFixture(),
    });
    const complete = buildAcpReviewDeliverable({
      acpJobId: "43868",
      antfleetJobId: "af_acp_01jz7ra9x0",
      clientAgentWallet: "0x1111111111111111111111111111111111111111",
      statusUrl: "https://www.antfleet.dev/api/v1/acp/review-jobs/af_acp_01jz7ra9x0",
      target: {
        repo: "demo-agent/acp-handler",
        pr: 42,
        headSha: "4d967f2a8f5a6f1d7a8235e8e6a9d2b7c8e9f001",
        filesReviewed: ["src/settlement.ts"],
      },
      review: { reviewId: "review-1", modelIds: { anthropic: "claude-opus-4-7", openai: "gpt-5" } },
      findings: [finding],
      reviewReceiptUrl: "https://www.antfleet.dev/receipts/review/review-1",
    });
    const clean = buildAcpReviewDeliverable({
      acpJobId: "43869",
      antfleetJobId: "af_acp_01jz7rb1x1",
      statusUrl: "https://www.antfleet.dev/api/v1/acp/review-jobs/af_acp_01jz7rb1x1",
      target: {
        repo: "demo-agent/acp-handler",
        pr: 43,
        headSha: "5d967f2a8f5a6f1d7a8235e8e6a9d2b7c8e9f002",
      },
      review: { reviewId: "review-2", modelIds: { anthropic: "claude-opus-4-7", openai: "gpt-5" } },
      findings: [],
      reviewReceiptUrl: "https://www.antfleet.dev/receipts/review/review-2",
    });

    expect(complete.schema_version).toBe(ACP_REVIEW_DELIVERABLE_SCHEMA_VERSION);
    expect(complete.status).toBe("complete");
    expect(complete.receipt.state).toBe("finding_receipts_pending");
    expect(complete.job).not.toHaveProperty("client_agent_wallet");
    expect(clean.status).toBe("complete_no_findings");
    expect(clean.receipt.receipt_note).toBe(
      "No two-model consensus findings were emitted for this scope.",
    );
  });

  it("requires explicit opt-in before echoing client wallet in a deliverable", () => {
    const deliverable = buildAcpReviewDeliverable({
      acpJobId: "43868",
      antfleetJobId: "af_acp_01jz7ra9x0",
      clientAgentWallet: "0x1111111111111111111111111111111111111111",
      includeClientAgentWallet: true,
      statusUrl: "https://www.antfleet.dev/api/v1/acp/review-jobs/af_acp_01jz7ra9x0",
      target: {
        repo: "demo-agent/acp-handler",
        pr: 42,
        headSha: "4d967f2a8f5a6f1d7a8235e8e6a9d2b7c8e9f001",
      },
      review: { reviewId: "review-1", modelIds: { anthropic: "claude-opus-4-7", openai: "gpt-5" } },
      findings: [],
      reviewReceiptUrl: "https://www.antfleet.dev/receipts/review/review-1",
    });

    expect(deliverable.job.client_agent_wallet).toBe(
      "0x1111111111111111111111111111111111111111",
    );
  });

  it("marks deliverables receipt_pending when review receipt publication is missing", () => {
    const deliverable = buildAcpReviewDeliverable({
      acpJobId: "43870",
      antfleetJobId: "af_acp_01jz7rc2x2",
      statusUrl: "https://www.antfleet.dev/api/v1/acp/review-jobs/af_acp_01jz7rc2x2",
      target: {
        repo: "demo-agent/acp-handler",
        pr: 44,
        headSha: "6d967f2a8f5a6f1d7a8235e8e6a9d2b7c8e9f003",
      },
      review: { reviewId: "review-3", modelIds: { anthropic: "claude-opus-4-7", openai: "gpt-5" } },
      findings: [],
      reviewReceiptUrl: null,
    });

    expect(deliverable.status).toBe("receipt_pending");
    expect(deliverable.receipt.state).toBe("unavailable");
  });

  it("rejects oversized finding evidence and non-scalar error details", () => {
    expect(() =>
      acpReviewFindingSchema.parse({
        ...mapFindingToAcpFinding({ reviewId: "review-1", index: 0, finding: findingFixture() }),
        evidence: [
          {
            path: "src/settlement.ts",
            startLine: 1,
            endLine: 2,
            symbol: "handleSettlement",
            quote: "x".repeat(601),
          },
        ],
      }),
    ).toThrow();
    expect(() =>
      buildAcpReviewError({
        code: "internal",
        message: "raw detail",
        retryable: false,
        settlement: "operator_review",
        details: { raw: { stack: "secret" } } as never,
      }),
    ).toThrow();
  });

  it("separates error payloads from success deliverables", () => {
    const error = buildAcpReviewError({
      code: "provider_degraded",
      message: "Fewer than two independent reviewer outputs were available.",
      retryable: true,
      settlement: "escrow_refundable",
    });

    expect(error.schema_version).toBe(ACP_REVIEW_ERROR_SCHEMA_VERSION);
    expect(() => acpReviewDeliverableSchema.parse(error)).toThrow();
    expect(() => acpReviewErrorSchema.parse(error)).not.toThrow();
  });
});

describe("ACP guard helpers", () => {
  it("detects trading-code heuristics and emits the disclaimer on request", () => {
    expect(
      validateTradingAcknowledgment({
        request: { options: { public_receipt: true, max_findings: 10 } },
        changedFilePaths: ["src/orders/submit.ts"],
      }),
    ).toBe(false);

    const deliverable = buildAcpReviewDeliverable({
      acpJobId: "43871",
      antfleetJobId: "af_acp_01jz7rd3x3",
      statusUrl: "https://www.antfleet.dev/api/v1/acp/review-jobs/af_acp_01jz7rd3x3",
      target: {
        repo: "demo-agent/trading-agent",
        pr: 45,
        headSha: "7d967f2a8f5a6f1d7a8235e8e6a9d2b7c8e9f004",
      },
      review: { reviewId: "review-4", modelIds: { anthropic: "claude-opus-4-7", openai: "gpt-5" } },
      findings: [],
      reviewReceiptUrl: "https://www.antfleet.dev/receipts/review/review-4",
      includeTradingDisclaimer: true,
    });

    expect(deliverable.disclaimer).toBe(ACP_TRADING_DISCLAIMER);
  });

  it("normalizes idempotency/rate-limit keys only for valid inputs", () => {
    expect(acpRepoCooldownKey("AntFleet/ACP-Handler")).toBe("acp:v0:repo:antfleet/acp-handler");
    expect(acpWalletRateLimitKey("0xABCDEFabcdefABCDEFabcdefABCDEFabcdefABCD")).toBe(
      "acp:v0:wallet:0xabcdefabcdefabcdefabcdefabcdefabcdefabcd",
    );
    expect(() => acpRepoCooldownKey("AntFleet/ACP-Handler/extra")).toThrow();
    expect(() => acpWalletRateLimitKey("not-a-wallet")).toThrow();
  });
});

function findingFixture(): Finding {
  return {
    title: "ACP delivery accepts unsigned settlement callback",
    severity: "high",
    category: "security",
    confidence: "high",
    evidence: [
      {
        path: "src/settlement.ts",
        startLine: 88,
        endLine: 103,
        symbol: "handleSettlement",
        quote: "callback payload is trusted before signature verification",
      },
    ],
    reasoning: "Both reviewers flagged the same unauthenticated settlement path.",
    reproduction: "Send a callback body with status=paid and no valid signature.",
    recommendation: "Verify callback signature before reading settlement status.",
    whyTestsDoNotAlreadyCoverThis: "Existing tests exercise successful settlement only.",
    suggestedRegressionTest: "Reject unsigned settlement callbacks.",
    minimumFixScope: "Verify the callback signature before parsing or trusting settlement status.",
  };
}
