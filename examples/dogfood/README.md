# Dogfood Corpus

Tiny synthetic TypeScript repo used to measure whether AntFleet's stacked
multi-model review separates signal from noise on a known set of bugs.

Five bugs are intentionally planted across `src/`. They span:

- An obvious null dereference at an HTTP entrypoint.
- A subtle race condition in a shared in-memory counter.
- A SQL injection via string concatenation.
- A missing input-validation gap at an API boundary.
- A deceptive comment that lies about what the code does.

The bugs deliberately vary in difficulty so we can tell whether agreement
across providers helps catch hard bugs or whether it only catches the easy
ones.

## Run the spike

```sh
export ANTHROPIC_API_KEY=...
export OPENAI_API_KEY=...
pnpm install
pnpm tsx examples/dogfood/spike.ts
```

The run calls Anthropic + OpenAI in parallel, then keeps only the findings
both providers cluster onto. A timestamped markdown report is written to
`../dogfood-results/spike-<timestamp>.md`.

See `../dogfood-results/WEEK1-VERDICT.md` for the aggregated 5-run baseline
that informed the agreement-mode decision.

Do not depend on this corpus from real product code. It is a measurement
artifact, not a library.
