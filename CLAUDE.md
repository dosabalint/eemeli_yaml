# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

`yaml` — a zero-dependency JavaScript parser and stringifier for YAML 1.1 and 1.2. Targets Node.js (`^20.19 || ^22.12 || >=24`) and modern browsers, distributed as ESM. Published to npm and JSR.

## Commands

```sh
npm test                # vitest run against src/ (TypeScript directly)
npm run build           # rolldown -c → emits dist/ (ESM + .d.ts)
npm run lint            # eslint src/
npm run prettier        # prettier --write .

npm run test:types      # tsc --noEmit on src/ and tests/
npm run test:dist       # build, then run tests against dist/ output
npm run test:dist:types # tsc check that dist/ works at es5 target (browser compat)
npm run test:all        # all of the above

npx vitest tests/doc/parse.ts                  # run a single test file
npx vitest -t "name of test"                   # run tests matching a name
TEST_DIST=1 npx vitest tests/doc/parse.ts      # run a single test against dist/
```

After fresh clone, submodules are required for tests: `git submodule update --init` (pulls `yaml-test-suite`, `json-test-suite`, `docs-slate`).

## Architecture

The library exposes three API layers of increasing depth (see `src/index.ts` for the surface):

1. **Parse & Stringify** (`src/public-api.ts`) — `parse`, `parseDocument`, `parseAllDocuments`, `stringify`. JSON-like ergonomics.
2. **Documents** (`src/doc/Document.ts`) — `Document` plus content node classes (`Scalar`, `Pair`, `YAMLMap`, `YAMLSeq`, `YAMLSet`, `Alias`).
3. **Lexer / CST / Composer** — direct access to `Lexer`, `Parser` (CST), `Composer` (AST).

The processing pipeline flows source → tokens → CST → Document AST → JS values:

- **`src/parse/`** — `lexer.ts` tokenizes; `parser.ts` builds the Concrete Syntax Tree. **Has no dependencies on the rest of the library** — keep it that way.
- **`src/compose/`** — consumes CST tokens, produces `Document` instances while validating. `composer.ts` is the orchestrator; `compose-*.ts` and `resolve-*.ts` handle specific node kinds.
- **`src/doc/`** — `Document` (the central AST container), anchors, directives, reviver application.
- **`src/nodes/`** — content node classes plus `identity.ts` type guards and `toJS.ts` (AST → plain JS).
- **`src/schema/`** — schema definitions (`failsafe`, `json`, `core`, `yaml-1.1`) registering tag handlers. `Schema.ts` is the resolver.
- **`src/stringify/`** — Document AST → YAML text. Mirrors compose in reverse.
- **`src/cli.ts`** + **`bin.js`** — the `yaml` CLI. `bin.js` shells into the *built* `dist/cli.js`, so CLI changes need `npm run build` before exercising via `bin.js`.

`src/test-events.ts` exists solely to emit the event stream consumed by the upstream `yaml-test-suite`.

## TypeScript & ESLint constraints

The TS config is strict in unusual ways — code must comply or the build breaks:

- `isolatedDeclarations: true` — every exported symbol needs an explicit return/type annotation; inferred types from exports are rejected.
- `erasableSyntaxOnly: true` — no enums, no parameter properties, no namespaces with runtime emit. Type-only TS that erases cleanly.
- `rewriteRelativeImportExtensions: true` + ESLint `no-restricted-imports` — **relative imports must include the `.ts` extension** (e.g. `import { Foo } from './foo.ts'`). The rewriter converts `.ts` → `.js` at build time.
- `noUnusedLocals` / `noUnusedParameters` enforced; prefix unused parameters with `_`.
- `consistent-type-imports` with `fixStyle: 'separate-type-imports'` — types use `import type`, separated from value imports.

## Test layout

- `tests/doc/` — the AST-level test suite (parse, stringify, errors, types, anchors, comments, createNode, foldFlowLines, plus YAML 1.1 and 1.2 spec coverage).
- `tests/yaml-test-suite.ts` + `tests/json-test-suite.ts` — drivers that walk the submodule test fixtures.
- `tests/_setup.ts` / `tests/_utils.ts` — vitest setup, excluded from collection.
- `vitest.config.js` rewrites `yaml`, `yaml/cli`, `yaml/util` aliases to `src/*.ts` by default, or `dist/*.js` when `TEST_DIST=1` / `npm run test:dist`. Authoring tests, import from `'yaml'` not relative paths so both modes work.

## Contribution norms (from `docs/CONTRIBUTING.md`)

- Priorities in order: **safe → spec-compatible → feature-complete → simple**. Resource-exhaustion safety and graceful handling of bad input are non-negotiable; reading external files/URLs is intentionally out of scope.
- Maintain pass rate against the YAML Test Matrix; regressions here block changes.
- LLM assistance in PRs must be explicitly declared; undeclared LLM use causes the PR to be declined.

## Prettier

`package.json` defines project-wide formatting: no semicolons, single quotes, no trailing commas, `arrowParens: 'avoid'`. Run `npm run prettier` before committing non-trivial changes.
