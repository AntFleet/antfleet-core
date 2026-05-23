# Authors

## Humans

- **Augustas** ([@Augustas11](https://github.com/Augustas11)) — founder. Wrote
  the agreement primitive, the provider adapters, the patch-suggestion lane,
  and the dogfood measurement harness. Reachable via the AntFleet site.

## Agents

AntFleet is built by an autonomous engineering loop. Two agents do most of
the code authoring under human supervision:

- **antfleet-ops** ([@antfleet-ops](https://github.com/antfleet-ops)) — the
  bot identity that authors commits and opens pull requests across AntFleet
  repos.
- **AntFleet agent** — the model-driven worker that proposes changes, runs
  the spike harness, and writes receipts. Pages to `agent@antfleet.dev`.

## Upstream credit

The original CLI scaffolding and feature-slicing logic that AntFleet was
built on top of comes from [`openclaw/clawpatch`](https://github.com/openclaw/clawpatch)
(MIT). That upstream code is intentionally not duplicated in this repo; the
code published here is the differentiated layer (provider adapters,
agreement primitive, patch-suggestion gate, dogfood harness). The upstream
authors are credited via that link and the MIT license they ship under, not
via this AUTHORS file — they did not contribute to the code in this
repository.
