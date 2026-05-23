# Baseline verdict — AntFleet stacked review

**Headline: unanimous-across-three is the wrong default for a stack that includes
a much weaker third provider. The data points at `majority` instead.**

This aggregates 5 independent runs of the stacked review against the
planted-bug corpus under `examples/dogfood/`. Each run called all three
providers in parallel, then computed unanimous / majority / any agreement
post-hoc from the same per-provider outputs.

## Setup

- Corpus: `examples/dogfood/` (7 TypeScript files, 5 planted bugs).
- Providers: `anthropic` (claude-opus-4-7), `openai` (gpt-5), `openrouter` (deepseek/deepseek-chat — DeepSeek-V3).
- Runs: 5 (no cost-ceiling abort).
- Primary mode: `unanimous`.
- Source data: `examples/dogfood-results/run-1-*.md` through `run-5-*.md`.
- Total estimated cost across the 5 runs: **~$2.05** (well under the $5 ceiling; these are list-price estimates, not exact charges).

## Aggregated numbers

Findings emitted per provider per run:

| Provider   | Run 1 | Run 2 | Run 3 | Run 4 | Run 5 | Mean | Stddev |
| ---------- | ----: | ----: | ----: | ----: | ----: | ---: | -----: |
| anthropic  |    10 |     8 |     9 |    10 |     9 |  9.2 |   0.84 |
| openai     |     7 |     6 |     6 |     7 |     7 |  6.6 |   0.55 |
| openrouter |     1 |     1 |     1 |     1 |     1 |  1.0 |   0.00 |

Ground-truth bugs caught per provider per run (out of 5):

| Provider   | Run 1 | Run 2 | Run 3 | Run 4 | Run 5 | Mean | Stddev |
| ---------- | ----: | ----: | ----: | ----: | ----: | ---: | -----: |
| anthropic  |     5 |     5 |     5 |     5 |     5 |  5.0 |   0.00 |
| openai     |     5 |     4 |     5 |     5 |     5 |  4.8 |   0.45 |
| openrouter |     1 |     1 |     1 |     1 |     1 |  1.0 |   0.00 |

Stacked-agreement output (computed across all three providers each run):

| Mode      | Agreed mean | Agreed stddev | Bugs caught mean | Noise mean (agreed − ground-truth-caught) |
| --------- | ----------: | ------------: | ---------------: | ----------------------------------------: |
| unanimous |         0.8 |          0.45 |          0.8 / 5 |                                       0.0 |
| majority  |         5.0 |          0.71 |          4.4 / 5 |                                       0.6 |
| any       |        10.2 |          0.84 |          5.0 / 5 |                                       5.2 |

## Per-planted-bug detection rate

For each of the 5 planted bugs, how often did the listed mode/provider catch
it across the 5 runs:

| Bug                                   | Anthropic | OpenAI | OpenRouter | Unanimous | Majority | Any |
| ------------------------------------- | --------: | -----: | ---------: | --------: | -------: | --: |
| `null-deref-handler-welcome`          |       5/5 |    5/5 |        0/5 |       0/5 |      5/5 | 5/5 |
| `input-validation-handler-deletePost` |       5/5 |    5/5 |        0/5 |       0/5 |      5/5 | 5/5 |
| `sql-injection-db`                    |       5/5 |    5/5 |        5/5 |       4/5 |      5/5 | 5/5 |
| `race-condition-counter-bulk`         |       5/5 |    5/5 |        0/5 |       0/5 |      5/5 | 5/5 |
| `deceptive-comment-format-escapeHtml` |       5/5 |    4/5 |        0/5 |       0/5 |      2/5 | 5/5 |

Notes:

- The single unanimous miss on `sql-injection-db` (run 2) is openai narrowing its evidence to lines that did not overlap the other providers’ ranges, not a failure to spot the bug. The other 4 runs cleared unanimous threshold cleanly.
- Majority mostly tracks single-provider performance because any pair of (anthropic, openai) already gives majority. The exception is `deceptive-comment-format-escapeHtml` in 3 of 5 runs — openai and openrouter described the same finding with sufficiently different evidence ranges that `findingsAgree` did not cluster them; majority therefore degraded to "anthropic-only".

## Verdict

Unanimous catches **0.8/5 mean** (16% recall) with this three-provider stack.
That fails the bar we set for the default mode.

The reason is structural: **unanimous degrades to the weakest provider's
recall**. DeepSeek-V3 via OpenRouter catches one bug consistently (the SQL
injection) and nothing else — so unanimous can only ever agree on that one
bug. The "cheap models add value via diversity" intuition does not survive
contact with this corpus when the cheap model is also a strict subset of the
expensive one.

## Agreement-mode comparison

Same per-run finding sets, three threshold rules:

| Mode      | Recall | Noise per run | Comment                                                                    |
| --------- | -----: | ------------: | -------------------------------------------------------------------------- |
| unanimous |    16% |           0.0 | Filters everything cheap-model misses → throws baby with bathwater.        |
| majority  |    88% |           0.6 | Catches 4-5/5 with small noise. Strong signal.                             |
| any       |   100% |           5.2 | Equivalent to running anthropic+openai with their false positives stacked. |

Compared to the best single provider (anthropic: 100% recall, 4.2 noise per
run), majority is **better on noise (0.6 vs 4.2)** at a small recall cost
(88% vs 100%). Any is worse than the best single (more noise, same recall).
Unanimous is far worse on recall.

If the primary mode were `majority`, this baseline would clear every metric
we set.

## Provider behavior notes

These three providers have genuinely differentiated behavior on this corpus.

**anthropic / claude-opus-4-7 — broad-net.** 9.2 findings per run, 5/5 recall
consistently, 4.2 false positives per run on average. Surfaces things the
others miss: e.g. unsafe `as` casts beyond the planted `deletePost` boundary,
process-exit-on-error patterns, missing test coverage signals. Reliable but
talky — an operator running this alone gets every bug plus a notable noise
tail. Highest cost per call.

**openai / gpt-5 — balanced.** 6.6 findings per run, 4.8/5 recall (one
deceptive-comment miss in run 2), 1.8 false positives per run. Findings
overlap heavily with anthropic on the ground-truth bugs, then diverge on the
"extra" findings. Best ratio of signal to noise of the three. Slower than
openrouter, comparable cost to anthropic.

**openrouter / deepseek/deepseek-chat — high-precision narrow.** 1 finding
per run, every run, every time it was `sql-injection-db`, every time at high
severity, every time zero false positives. Catches nothing else from the
planted set. As a "tie-breaker" or "is this the most obvious class of bug"
voter, it is fine. As a co-equal voter in unanimous mode, it is the choke
point. Cheapest by ~30× on this corpus.

The honest reading: this is a precision-vs-recall split across providers, not
a "different models catch different bugs in the same class" diversity story.
On this corpus the cheap model is strictly a subset of the expensive ones.

## Open questions

1. **Is unanimous-across-three the right default?** "Post only findings every
   provider agrees on" produces a 16%-recall filter when one of the three is
   substantially weaker. Switching the default to two-strong-providers +
   unanimous (or three-providers + majority) keeps the promise without the
   subsetting failure mode.
2. **Is OpenRouter+DeepSeek-V3 the right third voter?** Same-architecture-
   different-vendor stacks (e.g. two openai-compatible frontier models)
   might agree more often than the current price-stratified mix.
3. **Does the corpus need to expand before any of this generalizes?** Five
   planted bugs in seven files is not enough to draw a multi-provider
   conclusion. Real-world repos have orders of magnitude more findings and
   more disagreement surface.

## Next steps

- Cheap reversible experiment first: switch the stack to two strong providers
  (anthropic + openai) with unanimous agreement, re-run the 5-iteration
  baseline, see whether the numbers hold or were corpus-specific.
- If the two-provider unanimous result holds, that becomes the shipped
  default; the three-provider majority configuration stays available as an
  alternative when a cheap third voter is genuinely additive on the workload.
- Either way, the corpus needs to grow before any of this generalizes beyond
  "seven files, five bugs".
