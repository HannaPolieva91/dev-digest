# Blast Radius — що ще може зачепити цей diff (M4 / L04)

<!-- Сюди вставити демо-відео (1–3 хв): перетягнути .mp4 у поле опису PR на GitHub -->

## Що і навіщо
Рев'юер бачить diff, але не бачить, хто в репозиторії залежить від змінених символів. Тепер на вкладці **Overview** сторінки PR є блок **Blast radius**. Зверху — підсумок (скільки змінено символів, скільки в них викликачів, скільки зачеплено ендпоінтів і кронів). Нижче для кожного зміненого символа — викликачі у форматі `файл:рядок` з посиланням на рядок у GitHub, під ними — HTTP-ендпоінти й окремо крони. Ту саму карту Claude Code отримує через інструмент `get_blast_radius` у `devdigest-mcp`.

## Реалізація
**Сервер** — новий модуль `server/src/modules/blast/`
- `GET /pulls/:id/blast` — `BlastService` бере змінені файли PR із `pr_files` (якщо порожньо — список шляхів із `git diff base..head`), **один раз** викликає `repoIntel.getBlastRadius(repoId, changedFiles)` і раз `getIndexState` (для sha посилань і причини деградації).
- `helpers.ts` — чисті функції: `toBlastRadius` (плаский `callers` → згруповані `downstream` за `viaSymbol`; ендпоінти й крони групи — з `factsByFile` за файлами її викликачів; файл, де символ оголошений, відкидається; символи відсортовані за rank; ліміт 20 викликачів на символ з `constants.ts`), `buildBlastSummary` (рядок з чисел, без моделі), `resolveDegraded`.
- Відповідь — `BlastRadius.extend({ pr_id, repo_id, repo_full_name, sha, stats, degraded, reason })` у `blast/schemas.ts`. Спільний контракт `brief.ts` не змінювався, відповідь і далі проходить `BlastRadius.parse`. Роут має `response: { 200 }`, невідомий PR → 404 `not_found`, не-uuid → 422.
- Модуль не імпортує repo-intel напряму (структурні інтерфейси фасаду), `arch:check` — нових порушень немає.
- Один рядок логу на запит: `blast radius read` з `source: 'index' | 'fallback'`.

**Клієнт**
- Хук `usePrBlast` у `lib/hooks/blast.ts`; `useBlastResync` перевикористовує `useResyncRepoIntel` (POST `/repos/:id/resync`) і додатково оновлює карту.
- `BlastRadiusCard` на Overview після IntentCard: `BlastSummary` (4 лічильники) і `BlastSymbolGroup` (згортається через `<details>`; викликачі — посилання `githubBlobUrl(repo, sha, file, line)` на коміт, з якого збудовано індекс, щоб рядки не з'їжджали; ендпоінти й крони — окремими рядками бейджів).
- Стани: «немає викликачів» / «немає проіндексованих символів», позначка **Partial results** з причиною (`flag_off`, `index_partial`, `index_failed`, `repo_too_large`, `no_data`) і кнопкою Resync (прихована для `flag_off`), 404 → блок не показується, помилка → Retry.
- Усі підписи — з `messages/en/blast.json`.

**MCP** (`mcp-server/`)
- `get_blast_radius` більше не заглушка: `matchRepo → matchPull → GET /pulls/:id/blast → shapeBlast`. Повертає `status ok|degraded`, `reason`, той самий `summary` і `stats`, що й сторінка, символи з викликачами `path:line name` (до 20 на символ, як на сторінці), ендпоінти й крони.
- Невідомий PR → `isError` зі списком імпортованих PR. `readOnlyHint: true`, `idempotentHint: true`.

## Чому карта не викликає модель і не парсить репозиторій заново
Індекс (символи, імпортний граф, rank, факти про ендпоінти й крони) repo-intel будує один раз під час клонування. Blast Radius лише читає готові дані й перегруповує їх детермінованою функцією — тому відповідь миттєва, безкоштовна й однакова в UI і в MCP.

## Знахідки в repo-intel (не змінювала, записано як наступні кроки)
- Фасад обрізає викликачів до 20 **на всі символи разом**, а не на кожен; маппер додатково ріже по 20 на символ.
- Фасад сам повертає лише причину `no_data`; `index_partial` / `index_failed` / `flag_off` визначає `resolveDegraded` зі стану індексу.
- На повному індексі фасад не відфільтровує файл оголошення — це робить маппер.
- `BFS_DEPTH = 2` у blast radius не використовується: фасад повертає прямих викликачів.

## Як працювали субагенти (`.claude/agents/`)
| Етап | Агент | Що зробив |
|---|---|---|
| План | **planner** (opus) | `docs/plans/2026-12-05-blast-radius.md`: R1–R9, 6 задач у 3 хвилях. Перевірив фасад у коді й знайшов 7 ризиків (ліміт 20 на всіх, лише `no_data`, файл оголошення, звідки брати змінені файли тощо). План я затвердила. |
| Хвиля 0 → 1 | **implementer-backend** | T1 → T2: схема, реєстрація модуля, маппер, сервіс, роут, 15 юніт-тестів. |
| Хвиля 1 (паралельно) | **implementer-frontend** | T4: хук, картка, підписи, Overview. |
| | **implementer-backend** | T3: справжній `get_blast_radius` і його тести. |
| Хвиля 2 | **test-writer** | T5: `server/test/blast.it.test.ts` (200 / 404 / чужий workspace / degraded / flag_off / 422) і RTL-тест картки; 9 мутацій коду, кожну ловить хоча б один тест. |
| Перевірка (паралельно) | **architecture-reviewer** (opus) | **WARN**: 1 major — `useBlastResync` дублював `useResyncRepoIntel`; 3 minor (тип відповіді у 3 місцях, копія ліміту, немає тесту хелперів). |
| | **plan-verifier** (opus) | **INCOMPLETE**: невиконаних вимог немає; бракувало прогону `.it` з Docker, `pnpm build`, живої перевірки; MCP показував менше, ніж сторінка (10×5). |
| Виправлення | головна сесія | Resync тепер через `useResyncRepoIntel` з `alsoInvalidate`; додано `helpers.test.ts`; ліміти MCP підняті до 20 викликачів на символ — відповідь збігається з блоком; root README оновлено. |

Не використовувались: researcher (planner сам дослідив код), doc-writer (README оновлено в задачах).

## Перевірки
- server: `typecheck` ✅ · unit 365/365 ✅ · `blast-helpers` 15/15 ✅ · `arch:check` — нових порушень немає (3 базові були й раніше) · `blast.it` 6/6 ✅ (локально з Docker)
- client: `typecheck` ✅ · `test` 228/228 ✅ · `pnpm build` ✅
- mcp-server: `typecheck` ✅ · `arch:check` ✅ · `test` 117/117 ✅

## Критерії приймання
P1: блок на Overview ✅ · підсумок ✅ · викликачі `файл:рядок` + ендпоінти ✅ · ≥2 викликачі й ≥1 ендпоінт на тестовому PR — у відео · клік → рядок у GitHub ✅ · порожній стан і позначка з причиною ✅ · `get_blast_radius` ✅ · PR + відео ✅
P2: лог читання індексу ✅ · валідація контрактом ✅ · юніт-тест маппінгу ✅ · без LLM ✅ · файл оголошення не серед викликачів ✅ · ліміти з `constants.ts` ✅ · degraded/reason до UI ✅ · правила MCP-інструменту ✅ · субагенти в описі ✅
P3: згортання ✅ · Tree/Graph ❌ · Prior PRs ❌ · крони окремо ✅ · сортування за rank ✅ · Resync біля позначки ✅ (в рядку з причиною) · підписи з `blast.json` ✅

## Сценарій відео (1–3 хв)
1. Тестовий PR → Overview → Blast radius → підсумок: символи, викликачі, ендпоінти, крони.
2. Під зміненим символом — викликачі `файл:рядок` і ендпоінти під ними.
3. Відкрити 1–2 викликачі: вони використовують змінену функцію, а не її залежності.
4. Клік на `файл:рядок` → рядок у GitHub.
5. Стан без викликачів і стан з неповним індексом (позначка + причина + Resync).
6. Claude Code: «покажи карту впливу PR #N у <repo>» → `get_blast_radius` → те саме, що на сторінці.
7. Одне речення: карта читає готовий індекс repo-intel і групує його детерміновано, тому не викликає модель і не парсить репозиторій.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NbYGq5GtqE9PzeF9zeQh31
