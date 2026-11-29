# Skill import examples

Skills you can bring in through **Skills → Add skill → Import** to exercise the
full import path (upload → preview → confirm → saved disabled → vet → enable).

| Folder | Link it to | Why it is here |
|---|---|---|
| [`flaky-test-patterns/`](./flaky-test-patterns/SKILL.md) | Test Quality Reviewer | Not seeded on purpose — import it as `SKILL.md` or zip the folder. |

To build the archive: `cd docs/skills-examples && zip -r flaky-test-patterns.zip flaky-test-patterns`.
The preview lists `scripts/detect-flaky.sh` as skipped — executable parts of an
archive are never read, stored or run. An imported skill is someone else's
instructions in your agent's prompt: read the body before you enable it.
