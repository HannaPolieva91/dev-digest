# specs — cross-module feature specs

Feature specs that change behaviour in **more than one module** (`server/`, `client/`,
`reviewer-core/`, `mcp-server/`). A spec says *what* to build and how to check it; it is
written before the code.

## What goes where

| The feature changes… | The spec lives in |
|---|---|
| two or more modules | `specs/<spec-id>.md` (this folder) |
| one module only | `<pkg>/specs/<spec-id>.md` |
| the product's architecture (module boundaries, contracts, data flow, stack, invariants) | `docs/` — an architecture doc, not a feature spec |
| implementation: files, tasks, order of work | `docs/plans/` — a plan, not a spec |

Each module whose behaviour the spec changes adds one line to its own `specs/README.md`
that links here. Never copy a spec's text into a module folder.

## Role in the chain

```mermaid
flowchart LR
  U[request + design sources] --> SC[spec-creator]
  SC --> S["spec<br/>draft"]
  S --> H{human approves}
  H --> P[implementation-planner]
  P --> PL["docs/plans/*.md"]
```

The `spec-creator` agent ([.claude/agents/spec-creator.md](../.claude/agents/spec-creator.md))
writes the spec; a human approves it; `implementation-planner` takes the approved spec as its
input and writes the plan. The format below applies to every feature spec, here and in
`<pkg>/specs/`.

## Format

Specs are written in **English**. A feature spec covers **one** change of behaviour and is as
short as the feature allows. If it keeps growing, it probably mixes several features, or
requirements with a technical plan.

**May contain:** diagrams (Mermaid), user workflows, communication between modules and services
(who calls whom, what crosses the boundary), and contracts at the module boundary (API routes,
MCP tools, shared schema fields, event payloads).
**Does not contain:** implementation details — which code to write, internal functions and
classes, file lists, tasks and their order. Those belong to the plan (`docs/plans/`).

```markdown
# Spec: <feature name>
Spec ID: <spec-id>
Status: draft | approved | implemented
Supersedes: <link, if this spec replaces an earlier decision>

## Problem and user
## Goals / Non-goals
## User stories
## Workflow            <!-- optional -->
## Contracts           <!-- optional -->
## Acceptance criteria (EARS)
## Edge cases
## Non-functional requirements
## Inputs and provenance
## Untrusted inputs
## Traceability
## Open questions
```

- **Spec ID** = the file name without `.md`:
  - with a ticket: `<TICKET-ID>-<feature-slug>` (e.g. `DD-123-cost-badge`);
  - without a ticket (the usual case for now): `<YYYY-MM-DD>-<feature-slug>`, the creation date
    in Europe/Madrid (e.g. `2026-12-12-cost-badge`).

  The slug is kebab-case and specific enough to tell features apart; an ID is never reused.
- **Status** changes to `approved` / `implemented` only by a human. An approved spec is not
  rewritten: a new spec replaces it with `Supersedes:`.
- **User stories** only when they clarify behaviour.
- **Workflow** (optional): a Mermaid diagram of the user flow or of how modules and services
  talk to each other, when the ACs alone do not make it obvious. Modules and messages, not code.
- **Contracts** (optional): what crosses a module boundary and changes with this feature — API
  route (method, path, request, response, errors), MCP tool, shared schema fields (required or
  optional, type, allowed values, limits), event payloads. Name a `@devdigest/shared` change and
  a DB migration explicitly: both need human approval. Not internal types or functions.
- **Traceability**: one row per requirement — where it comes from and how it can be observed.
  The plan adds the task and the test columns, the commit closes the row:

  | ID | Source | Verify by |
  |---|---|---|
  | AC-1 | request; design `pr-list.png` (empty state) | UI |
  | EC-1 | accepted proposal 3 | API |
  | NFR-1 | research R-2 (GitHub rate limits) | log |

  `Verify by` is the observable surface — `UI`, `API`, `MCP`, `log`, `DB` or `manual` — never a test name.
- **Open questions** list every `[NEEDS CLARIFICATION: …]` marker; a spec goes to planning only
  when none is left.

### Acceptance criteria — EARS

EARS (Easy Approach to Requirements Syntax; Mavin, Wilkinson, Harwood, Novak — IEEE RE'09)
separates the condition from the system's reaction. One testable thing per requirement.

Three kinds of requirement, each with its own IDs, all written in EARS so the plan and
`plan-verifier` can trace every one of them:

| Section | IDs | Usually |
|---|---|---|
| Acceptance criteria | `AC-1`, `AC-2`, … | the main behaviour |
| Edge cases | `EC-1`, `EC-2`, … | IF … THEN (unwanted behaviour) |
| Non-functional requirements | `NFR-1`, `NFR-2`, … | measurable: a number, a unit and a condition |

IDs are never renumbered or reused; a dropped requirement stays as `AC-3 — removed: <reason>`.

| Pattern | Form |
|---|---|
| Ubiquitous | The system shall … |
| Event-driven | WHEN <event>, the system shall … |
| State-driven | WHILE <state>, the system shall … |
| Unwanted behaviour | IF <unwanted condition>, THEN the system shall … |
| Optional feature | WHERE <option is enabled>, the system shall … |

| Vague | Testable |
|---|---|
| "Should work fine on large repos" | WHEN the repository exceeds the indexing threshold, the system shall build the overview from deterministic facts only, without reading every file in full. |
| "Should not crash if the model is down" | IF the structured model call fails, THEN the system shall show the deterministic overview with the reason for degradation. |
| "Should suggest where to start reading" | The system shall order the reading path by file rank in the import graph. |

Non-functional requirements are measurable — a number, a unit and the condition it holds under:
"Should be fast" → `NFR-1: WHEN the PR has at most 500 changed files, the system shall return the
overview within 10 s.` "Should be cheap" → `NFR-2: The system shall make at most 1 LLM call per
review run for this feature.` If the number is unknown, write `[NEEDS CLARIFICATION: target?]`
instead of an adjective.

Project rules in `CLAUDE.md` / `AGENTS.md` may look like ubiquitous requirements but are not
EARS requirements; do not mix them in.

### Inputs and provenance

One tag per input, naming the real source in the project (`file:line` or module path):

- `[reused: <existing result>]` — a result the system already generates and stores;
- `[deterministic: <module>]` — a fact computed by code without an LLM (e.g. `[deterministic: repo-intel]`);
- `[new: N LLM call(s)]` — a new model call.

### Before planning

Check that each AC, EC and NFR describes one testable thing with a clear condition and reaction, that
there are no contradictions, that behaviour is described rather than an incidental
implementation detail, that non-goals are explicit and that no `[NEEDS CLARIFICATION]` is left.
The plan keeps the spec's IDs (it never renumbers them into R1, R2…) and links every task to
them and to a test (`- [ ] T1 … → AC-1, EC-2 → test_…`); after implementation `plan-verifier`
checks the requirement → task → test → commit matrix.

## Index

- [Project Context — attach repo docs to agents and skills (N6)](2026-12-12-project-context.md) — server + client (+ reviewer-core, pending Q4) · draft
- [Multi-Agent Review](multi-agent-review.md) — server + client · draft
- [Export to CI](export-to-ci.md) — server + client + agent-runner · draft

Older cross-module specs still live in their main module:

- [Conventions Extractor](../server/specs/conventions-extractor.md) — server + client
- [PR Brief card (PR Why + Risk Brief)](../server/specs/pr-brief.md) — server + client · draft
