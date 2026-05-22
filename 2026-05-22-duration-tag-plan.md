# `!duration` scalar tag — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an opt-in `!duration` scalar tag that parses compact duration strings (`1h30m`, `1.5h`, `-30m`, `500ms`) into JavaScript `number` (milliseconds) and stringifies them back via canonical decomposition.

**Architecture:** New `ScalarTag` in `src/schema/yaml-1.1/duration.ts`, registered in `src/schema/tags.ts` under the string identifier `'duration'`. `default: false` keeps untagged scalars untouched. Resolve uses a sign-strip + global-regex tokenize + post-validation (coverage, uniqueness, descending order, sum). Stringify uses greedy integer decomposition over the unit order.

**Tech Stack:** TypeScript (strict, isolatedDeclarations, erasableSyntaxOnly), vitest, ESM, no runtime deps. Spec reference: `./2026-05-22-duration-tag-design.md`.

**Important — commit policy:** This repository's owner requires explicit per-commit approval. Each task's commit step is shown for completeness, but ask the user before running `git commit`.

---

## File Structure

- **Create:** `src/schema/yaml-1.1/duration.ts` — the `duration: ScalarTag` export. Two functions internal to the module: `resolveDuration(str, onError) => number` and `stringifyDuration(item) => string`.
- **Create:** `tests/duration.ts` — vitest suite covering all valid/invalid rows from the issue + round-trip + integration.
- **Modify:** `src/schema/tags.ts` — add `duration` to imports, to the `tagsByName` type, and to its value.
- **Modify:** `docs/06_custom_tags.md` — one new row under the "YAML 1.1" tag table.

No other files touched. The composer, lexer, parser, document, and node modules are untouched.

---

## Task 1: Scaffold the tag module and register it

**Files:**
- Create: `src/schema/yaml-1.1/duration.ts`
- Modify: `src/schema/tags.ts` (imports, `tagsByName` type, `tagsByName` value)
- Create: `tests/duration.ts`

- [ ] **Step 1: Write a failing registration test**

Create `tests/duration.ts` with:

```ts
import {
  Document,
  type DocumentOptions,
  type DocValue,
  parseDocument as origParseDocument,
  type ParseOptions,
  type SchemaOptions
} from 'yaml'

// Typed wrapper, matching the precedent in tests/doc/types.ts
const parseDocument = <T extends DocValue = DocValue>(
  source: string,
  options?: ParseOptions & DocumentOptions & SchemaOptions
) => origParseDocument<T, false>(source, options)

describe('!duration tag', () => {
  test("is registered under 'duration' identifier and does not affect untagged scalars", () => {
    const doc = parseDocument<{ timeout: string }>('timeout: 1h30m', {
      customTags: ['duration']
    })
    expect(doc.errors).toHaveLength(0)
    expect(doc.toJS()).toEqual({ timeout: '1h30m' })
  })
})
```

(The `Document` import is unused in this task but will be needed in Task 7 — including it here keeps the import block stable across edits.)

- [ ] **Step 2: Run the test, expect it to fail with an "unknown custom tag" error**

Run: `npx vitest run tests/duration.ts`
Expected: FAIL with `Unknown custom tag "duration"` thrown from `getTags` in `src/schema/tags.ts`.

- [ ] **Step 3: Create the tag module stub**

Create `src/schema/yaml-1.1/duration.ts`:

```ts
import type { ScalarTag } from '../types.ts'

export const duration: ScalarTag = {
  identify: value => typeof value === 'number',
  default: false,
  tag: '!duration',
  resolve(_str, _onError) {
    return NaN
  }
}
```

- [ ] **Step 4: Register the tag in `tags.ts`**

Modify `src/schema/tags.ts`:

1. After line 12 (`import { binary } from './yaml-1.1/binary.ts'`), add:
   ```ts
   import { duration } from './yaml-1.1/duration.ts'
   ```
2. In the `tagsByName` type literal (around line 28), add a line:
   ```ts
   duration: ScalarTag
   ```
   in alphabetical order between `binary` and `float`.
3. In the `tagsByName` value object (around line 47), add `duration,` in alphabetical order between `binary` and `float`.

- [ ] **Step 5: Re-run the test, expect it to pass**

Run: `npx vitest run tests/duration.ts`
Expected: PASS (1 test).

- [ ] **Step 6: Stage and prepare commit (ask user before running `git commit`)**

```bash
git add src/schema/yaml-1.1/duration.ts src/schema/tags.ts tests/duration.ts
git commit -m "feat(schema): scaffold !duration tag (registration only)"
```

---

## Task 2: Resolve trivial `"0"` and single-unit values

**Files:**
- Modify: `src/schema/yaml-1.1/duration.ts`
- Modify: `tests/duration.ts`

- [ ] **Step 1: Add failing tests for single units**

In `tests/duration.ts`, inside the `describe('!duration tag')` block, add:

```ts
describe('resolve — single units', () => {
  test.for([
    ['0', 0],
    ['1w', 604_800_000],
    ['1d', 86_400_000],
    ['1h', 3_600_000],
    ['1m', 60_000],
    ['1s', 1_000],
    ['1ms', 1],
    ['500ms', 500],
  ] as const)('"%s" → %i', ([src, expected]) => {
    const doc = parseDocument<{ d: number }>(
      `d: !duration ${src}`,
      { customTags: ['duration'] }
    )
    expect(doc.errors).toHaveLength(0)
    expect(doc.toJS().d).toBe(expected)
  })
})
```

The `parseDocument` typed wrapper added in Task 1 covers the generics — no new imports needed.

- [ ] **Step 2: Run the tests, expect them to fail**

Run: `npx vitest run tests/duration.ts -t "single units"`
Expected: FAIL — every row resolves to `NaN`.

- [ ] **Step 3: Implement resolve for trivial + single units**

Replace the body of `src/schema/yaml-1.1/duration.ts` with:

```ts
import type { ScalarTag } from '../types.ts'

const UNIT_ORDER = ['w', 'd', 'h', 'm', 's', 'ms'] as const
type Unit = (typeof UNIT_ORDER)[number]

const UNIT_MS: Record<Unit, number> = {
  w: 604_800_000,
  d: 86_400_000,
  h: 3_600_000,
  m: 60_000,
  s: 1_000,
  ms: 1
}

const TOKEN_RE = /(\d+(?:\.\d+)?)(ms|[wdhms])/g

function resolveDuration(
  str: string,
  onError: (message: string) => void
): number {
  if (str === '0') return 0

  TOKEN_RE.lastIndex = 0
  let covered = 0
  let total = 0
  let match: RegExpExecArray | null
  while ((match = TOKEN_RE.exec(str)) !== null) {
    if (match.index !== covered) break
    total += parseFloat(match[1]) * UNIT_MS[match[2] as Unit]
    covered = match.index + match[0].length
  }
  if (covered !== str.length) {
    onError(`!duration: invalid format "${str}"`)
    return NaN
  }
  return total
}

export const duration: ScalarTag = {
  identify: value => typeof value === 'number',
  default: false,
  tag: '!duration',
  resolve: resolveDuration
}
```

- [ ] **Step 4: Re-run the tests, expect them to pass**

Run: `npx vitest run tests/duration.ts -t "single units"`
Expected: PASS (8 rows).

- [ ] **Step 5: Stage and prepare commit (ask user)**

```bash
git add src/schema/yaml-1.1/duration.ts tests/duration.ts
git commit -m "feat(duration): resolve trivial 0 and single-unit values"
```

---

## Task 3: Resolve multi-unit composition and decimals

**Files:**
- Modify: `tests/duration.ts` (no impl change needed — current regex already handles both)

- [ ] **Step 1: Add failing/passing tests for multi-unit and decimals**

In `tests/duration.ts`, add a new describe:

```ts
describe('resolve — multi-unit and decimals', () => {
  test.for([
    ['1h30m', 5_400_000],
    ['1.5h', 5_400_000],
    ['1w2d3h4m5s6ms', 788_645_006],
    ['2h45m30s', 9_930_000],
    ['1m500ms', 60_500],
  ] as const)('"%s" → %i', ([src, expected]) => {
    const doc = parseDocument<{ d: number }>(
      `d: !duration ${src}`,
      { customTags: ['duration'] }
    )
    expect(doc.errors).toHaveLength(0)
    expect(doc.toJS().d).toBe(expected)
  })
})
```

- [ ] **Step 2: Run the tests, expect them to pass**

Run: `npx vitest run tests/duration.ts -t "multi-unit"`
Expected: PASS (5 rows).

(The current resolver already accepts decimals via `\d+(?:\.\d+)?` and sums multiple tokens.)

- [ ] **Step 3: Stage and prepare commit (ask user)**

```bash
git add tests/duration.ts
git commit -m "test(duration): cover multi-unit and decimal values"
```

---

## Task 4: Resolve negative sign

**Files:**
- Modify: `src/schema/yaml-1.1/duration.ts`
- Modify: `tests/duration.ts`

- [ ] **Step 1: Add failing tests for negative values**

In `tests/duration.ts`:

```ts
describe('resolve — negative sign', () => {
  test.for([
    ['-30m', -1_800_000],
    ['-1h30m', -5_400_000],
    ['-500ms', -500],
  ] as const)('"%s" → %i', ([src, expected]) => {
    const doc = parseDocument<{ d: number }>(
      `d: !duration ${src}`,
      { customTags: ['duration'] }
    )
    expect(doc.errors).toHaveLength(0)
    expect(doc.toJS().d).toBe(expected)
  })
})
```

- [ ] **Step 2: Run, expect FAIL**

Run: `npx vitest run tests/duration.ts -t "negative sign"`
Expected: FAIL — leading `-` makes the regex match nothing, coverage check rejects.

- [ ] **Step 3: Add sign extraction to resolver**

In `src/schema/yaml-1.1/duration.ts`, replace `resolveDuration` with:

```ts
function resolveDuration(
  str: string,
  onError: (message: string) => void
): number {
  if (str === '0') return 0

  let sign = 1
  let body = str
  if (body.startsWith('-')) {
    sign = -1
    body = body.slice(1)
  }

  if (body.length === 0 || !/^\d/.test(body)) {
    onError(`!duration: invalid format "${str}"`)
    return NaN
  }

  TOKEN_RE.lastIndex = 0
  let covered = 0
  let total = 0
  let match: RegExpExecArray | null
  while ((match = TOKEN_RE.exec(body)) !== null) {
    if (match.index !== covered) break
    total += parseFloat(match[1]) * UNIT_MS[match[2] as Unit]
    covered = match.index + match[0].length
  }
  if (covered !== body.length) {
    onError(`!duration: invalid format "${str}"`)
    return NaN
  }
  return sign * total
}
```

- [ ] **Step 4: Re-run, expect PASS**

Run: `npx vitest run tests/duration.ts -t "negative sign"`
Expected: PASS (3 rows). Also re-run the whole file (`npx vitest run tests/duration.ts`) to confirm no regression in earlier tests.

- [ ] **Step 5: Stage and prepare commit (ask user)**

```bash
git add src/schema/yaml-1.1/duration.ts tests/duration.ts
git commit -m "feat(duration): accept leading minus sign"
```

---

## Task 5: Reject repeated units and out-of-order units

**Files:**
- Modify: `src/schema/yaml-1.1/duration.ts`
- Modify: `tests/duration.ts`

- [ ] **Step 1: Add failing tests for invalid ordering/uniqueness**

In `tests/duration.ts`:

```ts
describe('resolve — invalid ordering and uniqueness', () => {
  test.for([
    '1m1d',     // out of order
    '1d1d',     // repeated
    '1ms1s',    // out of order (ms before s)
    '1h1h',     // repeated
  ] as const)('"%s" is rejected', src => {
    const doc = parseDocument<{ d: number }>(
      `d: !duration ${src}`,
      { customTags: ['duration'] }
    )
    expect(doc.errors.length).toBeGreaterThan(0)
    expect(doc.toJS().d).toBeNaN()
  })
})
```

- [ ] **Step 2: Run, expect FAIL**

Run: `npx vitest run tests/duration.ts -t "invalid ordering"`
Expected: FAIL — current resolver accepts any order and double-counts repeated units.

- [ ] **Step 3: Add uniqueness + ordering validation**

In `src/schema/yaml-1.1/duration.ts`, replace `resolveDuration` with:

```ts
function resolveDuration(
  str: string,
  onError: (message: string) => void
): number {
  if (str === '0') return 0

  let sign = 1
  let body = str
  if (body.startsWith('-')) {
    sign = -1
    body = body.slice(1)
  }

  if (body.length === 0 || !/^\d/.test(body)) {
    onError(`!duration: invalid format "${str}"`)
    return NaN
  }

  TOKEN_RE.lastIndex = 0
  let covered = 0
  const tokens: Array<{ value: number; unit: Unit; idx: number }> = []
  let match: RegExpExecArray | null
  while ((match = TOKEN_RE.exec(body)) !== null) {
    if (match.index !== covered) break
    const unit = match[2] as Unit
    tokens.push({
      value: parseFloat(match[1]),
      unit,
      idx: UNIT_ORDER.indexOf(unit)
    })
    covered = match.index + match[0].length
  }
  if (covered !== body.length) {
    onError(`!duration: invalid format "${str}"`)
    return NaN
  }

  let lastIdx = -1
  const seen = new Set<Unit>()
  for (const t of tokens) {
    if (seen.has(t.unit)) {
      onError(`!duration: repeated unit "${t.unit}" in "${str}"`)
      return NaN
    }
    seen.add(t.unit)
    if (t.idx <= lastIdx) {
      onError(`!duration: units out of order in "${str}"`)
      return NaN
    }
    lastIdx = t.idx
  }

  let total = 0
  for (const t of tokens) total += t.value * UNIT_MS[t.unit]
  return sign * total
}
```

- [ ] **Step 4: Re-run, expect PASS for invalid-ordering AND all earlier tests**

Run: `npx vitest run tests/duration.ts`
Expected: ALL PASS.

- [ ] **Step 5: Stage and prepare commit (ask user)**

```bash
git add src/schema/yaml-1.1/duration.ts tests/duration.ts
git commit -m "feat(duration): reject repeated and out-of-order units"
```

---

## Task 6: Reject unknown units, trailing text, whitespace, and bad signs

**Files:**
- Modify: `tests/duration.ts` (no impl change should be needed — current rules cover these)

- [ ] **Step 1: Add tests for remaining invalid inputs from the issue**

In `tests/duration.ts`:

```ts
describe('resolve — invalid characters and signs', () => {
  test.for([
    '',          // empty
    '5x',        // unknown unit
    '1y',        // unknown unit
    '1mo',       // 'mo' is not a unit; 'm' then trailing 'o'
    '--30m',     // double sign
    '-+30m',     // mixed sign
    '+30m',      // explicit plus not allowed
    '1d 30m',    // whitespace
    '1d30m extra', // trailing text
  ] as const)('"%s" is rejected', src => {
    const doc = parseDocument<{ d: number }>(
      `d: !duration ${JSON.stringify(src)}`,
      { customTags: ['duration'] }
    )
    expect(doc.errors.length).toBeGreaterThan(0)
    expect(doc.toJS().d).toBeNaN()
  })
})
```

Note: we wrap the input in `JSON.stringify` so whitespace and empty-string values reach the resolver intact (otherwise YAML would consume them at compose time).

- [ ] **Step 2: Run, expect PASS (current rules should reject all of these)**

Run: `npx vitest run tests/duration.ts -t "invalid characters"`
Expected: PASS (9 rows).

If any case unexpectedly passes through with a non-NaN value, that means the validator has a gap — fix the resolver to catch it. Likely candidates:
- `+30m`: pre-check `!/^\d/.test(body)` rejects this. ✓
- `--30m`: after stripping one `-`, body is `-30m`, fails pre-check. ✓
- empty: pre-check rejects. ✓

- [ ] **Step 3: Stage and prepare commit (ask user)**

```bash
git add tests/duration.ts
git commit -m "test(duration): cover remaining invalid inputs"
```

---

## Task 7: Stringify via canonical decomposition

**Files:**
- Modify: `src/schema/yaml-1.1/duration.ts`
- Modify: `tests/duration.ts`

- [ ] **Step 1: Add failing stringify tests**

In `tests/duration.ts`, add (the `Document` import is already at the top from Task 1):

```ts
describe('stringify — canonical decomposition', () => {
  test.for([
    [0, '0'],
    [500, '500ms'],
    [1_000, '1s'],
    [60_000, '1m'],
    [5_400_000, '1h30m'],
    [604_800_000, '1w'],
    [788_645_006, '1w2d3h4m5s6ms'],
    [-1_800_000, '-30m'],
    [-5_400_000, '-1h30m'],
  ] as const)('%i → "!duration %s"', ([value, expected]) => {
    const doc = new Document(undefined, { customTags: ['duration'] })
    doc.contents = doc.createNode(value, { tag: '!duration' })
    expect(String(doc).trim()).toBe(`!duration ${expected}`)
  })

  test('round-trip preserves canonical form', () => {
    const src = 'd: !duration 1h30m\n'
    const doc = parseDocument(src, { customTags: ['duration'] })
    expect(doc.errors).toHaveLength(0)
    expect(String(doc)).toBe(src)
  })

  test('decimal input is decomposed (lossy form, lossless value)', () => {
    const doc = parseDocument<{ d: number }>(
      'd: !duration 1.5h',
      { customTags: ['duration'] }
    )
    expect(doc.toJS().d).toBe(5_400_000)
    expect(String(doc).trim()).toBe('d: !duration 1h30m')
  })
})
```

- [ ] **Step 2: Run, expect FAIL**

Run: `npx vitest run tests/duration.ts -t "canonical decomposition"`
Expected: FAIL — no `stringify` defined on the tag yet, so default scalar stringification kicks in and emits e.g. `5400000` instead of `1h30m`.

- [ ] **Step 3: Add `stringifyDuration` and wire it into the tag**

In `src/schema/yaml-1.1/duration.ts`:

1. At the top, add:
   ```ts
   import type { Scalar } from '../../nodes/Scalar.ts'
   import { stringifyNumber } from '../../stringify/stringifyNumber.ts'
   ```

2. Below `resolveDuration`, add:
   ```ts
   function stringifyDuration(item: Scalar): string {
     const value = item.value
     if (typeof value !== 'number' || !Number.isFinite(value)) {
       return stringifyNumber(item)
     }
     const ms = Math.round(value)
     if (ms === 0) return '0'
     const sign = ms < 0 ? '-' : ''
     let rem = Math.abs(ms)
     let out = ''
     for (const unit of UNIT_ORDER) {
       const mult = UNIT_MS[unit]
       const n = Math.floor(rem / mult)
       if (n > 0) {
         out += `${n}${unit}`
         rem -= n * mult
       }
     }
     return sign + out
   }
   ```

3. Add `stringify: stringifyDuration` to the `duration` export:
   ```ts
   export const duration: ScalarTag = {
     identify: value => typeof value === 'number',
     default: false,
     tag: '!duration',
     resolve: resolveDuration,
     stringify: stringifyDuration
   }
   ```

- [ ] **Step 4: Re-run, expect PASS**

Run: `npx vitest run tests/duration.ts -t "canonical decomposition"`
Expected: PASS (all rows + round-trip + decimal test).

- [ ] **Step 5: Stage and prepare commit (ask user)**

```bash
git add src/schema/yaml-1.1/duration.ts tests/duration.ts
git commit -m "feat(duration): stringify via canonical unit decomposition"
```

---

## Task 8: Cover stringify edge cases — NaN, Infinity, decimal ms

**Files:**
- Modify: `tests/duration.ts` (no impl change — fallback path is already wired)

- [ ] **Step 1: Add edge-case stringify tests**

In `tests/duration.ts`:

```ts
describe('stringify — edge cases', () => {
  test('NaN falls back to default number stringify', () => {
    const doc = new Document(undefined, {
      customTags: ['duration', 'floatNaN']
    })
    doc.contents = doc.createNode(NaN, { tag: '!duration' })
    // floatNaN renders NaN as ".nan"; without it the default renderer
    // would emit "NaN", which we still accept as a valid fallback.
    expect(String(doc).trim()).toMatch(/^!duration (\.nan|NaN)$/)
  })

  test('non-integer ms is rounded to nearest integer', () => {
    const doc = new Document(undefined, { customTags: ['duration'] })
    doc.contents = doc.createNode(1500.7, { tag: '!duration' })
    expect(String(doc).trim()).toBe('!duration 1s501ms')
  })
})
```

- [ ] **Step 2: Run, expect PASS**

Run: `npx vitest run tests/duration.ts -t "edge cases"`
Expected: PASS (2 tests).

If the NaN test fails because `stringifyNumber` produces an unexpected token (e.g., bare `NaN` without dot), revise the assertion to match what `src/stringify/stringifyNumber.ts:11` produces — the source returns `.nan` for `isNaN(num)` unconditionally, so `.nan` is the expected output.

- [ ] **Step 3: Stage and prepare commit (ask user)**

```bash
git add tests/duration.ts
git commit -m "test(duration): cover NaN and non-integer ms stringify"
```

---

## Task 9: customTags function-syntax + untagged passthrough sanity

**Files:**
- Modify: `tests/duration.ts`

- [ ] **Step 1: Add integration tests**

In `tests/duration.ts`:

```ts
describe('integration — schema wiring', () => {
  test('customTags as function adds the duration tag', () => {
    const doc = parseDocument<{ d: number }>('d: !duration 1h', {
      customTags: tags => tags.concat('duration')
    })
    expect(doc.errors).toHaveLength(0)
    expect(doc.toJS().d).toBe(3_600_000)
  })

  test('untagged scalars are not auto-resolved', () => {
    const doc = parseDocument<{ a: string; b: number }>(
      'a: 1h30m\nb: !duration 1h30m',
      { customTags: ['duration'] }
    )
    expect(doc.errors).toHaveLength(0)
    expect(doc.toJS()).toEqual({ a: '1h30m', b: 5_400_000 })
  })
})
```

This avoids importing from `src/` in the test file (CLAUDE.md convention). The function form uses the `'duration'` string identifier, which `getTags` resolves via `tagsByName` regardless of whether `customTags` is an array or a function.

- [ ] **Step 2: Run, expect PASS**

Run: `npx vitest run tests/duration.ts -t "integration"`
Expected: PASS (2 tests).

- [ ] **Step 3: Stage and prepare commit (ask user)**

```bash
git add tests/duration.ts
git commit -m "test(duration): cover customTags function form and passthrough"
```

---

## Task 10: Full verification — lint, types, full test, dist test

**Files:** none modified — verification only.

- [ ] **Step 1: Run prettier check**

Run: `npx prettier --check src/schema/yaml-1.1/duration.ts tests/duration.ts src/schema/tags.ts`
Expected: All files use Prettier's style. If any fail, run `npx prettier --write <file>` and re-stage.

- [ ] **Step 2: Run ESLint**

Run: `npm run lint`
Expected: No errors. The `no-restricted-imports` rule requires `.ts` extensions on relative imports — verify `src/schema/yaml-1.1/duration.ts` and `src/schema/tags.ts` use `.ts` suffixes.

- [ ] **Step 3: Run type check**

Run: `npm run test:types`
Expected: `tsc --noEmit` clean for both src and tests.

- [ ] **Step 4: Run the full vitest suite**

Run: `npm test`
Expected: All tests pass, including the new `tests/duration.ts`. No regression in existing tests under `tests/doc/`, `tests/yaml-test-suite.ts`, etc.

- [ ] **Step 5: Build and run dist test**

Run: `npm run test:dist`
Expected: Build succeeds, and the suite passes against `dist/`. This confirms that `duration.ts` survives the bundle.

- [ ] **Step 6: If anything fails, fix and re-run before continuing**

Common issues to check:
- Missing `.ts` extension in an import → ESLint error.
- Mismatched `tagsByName` type vs value → TypeScript error.
- Test imports from `../src/...` need `.ts` extension as well (see existing tests for precedent — most do not import from src).

---

## Task 11: Document the tag in `docs/06_custom_tags.md`

**Files:**
- Modify: `docs/06_custom_tags.md`

- [ ] **Step 1: Add a new row to the YAML 1.1 tag table**

Open `docs/06_custom_tags.md`. Find the "YAML 1.1" table (around line 58). Add this row in alphabetical order (between `'binary'` and `'floatTime'`):

```markdown
| `'duration'`  | `!duration`                                           | `Number`       | Compact duration string parsed to milliseconds (e.g. `1h30m`, `1.5h`, `-30m`, `500ms`). Opt-in; untagged scalars are unaffected. See [issue #2](https://github.com/vbandi/eemeli_yaml/issues/2).                                                                |
```

- [ ] **Step 2: Verify prettier still passes**

Run: `npx prettier --check docs/06_custom_tags.md`
Expected: PASS.

- [ ] **Step 3: Stage and prepare commit (ask user)**

```bash
git add docs/06_custom_tags.md
git commit -m "docs: document the !duration custom tag"
```

---

## Acceptance checklist (verify before declaring done)

- [ ] All issue acceptance criteria covered:
  - [ ] Valid inputs parse to specified ms values (Tasks 2, 3, 4).
  - [ ] Invalid inputs invoke `onError`, resolve to `NaN`, errors readable via `doc.errors` (Tasks 5, 6).
  - [ ] Untagged scalars unaffected (Tasks 1, 9).
  - [ ] Comprehensive test coverage for every valid/invalid row + integration (Tasks 2–9).
  - [ ] `npm run test:types` passes (Task 10).
- [ ] Round-trip stringify with canonical decomposition (Task 7).
- [ ] No new files in `src/` outside `src/schema/yaml-1.1/`.
- [ ] No changes to `src/index.ts`, `src/util.ts`, `src/parse/`, `src/compose/`, `src/nodes/`, `src/doc/`.
- [ ] `npm test`, `npm run test:types`, `npm run test:dist`, `npm run lint`, `npx prettier --check .` all green (Task 10).
- [ ] Docs updated (Task 11).
