# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

`yaml` is a JavaScript YAML 1.1/1.2 parser and stringifier (the npm `yaml` package). No runtime dependencies. Distributed as ESM, built for Node 20.19+ and modern browsers. TypeScript sources in `src/`, build output goes to `dist/`.

## Common Commands

```sh
git submodule update --init   # required once; tests depend on the yaml-test-suite + JSONTestSuite submodules
npm install                   # npm v7+

npm test                      # vitest run (uses src/ via aliases — no build needed)
npm run test:types            # tsc --noEmit for src/ and tests/
npm run test:dist             # build, then run vitest against dist/ output
npm run test:all              # test + test:types + test:dist + test:dist:types

npm run build                 # rolldown bundles src/{cli,index,test-events,util}.ts → dist/ (esm + .d.ts)
npm run lint                  # eslint src/
npm run prettier              # prettier --write .
npm start                     # node REPL with YAML, parse, parseDocument, parseAllDocuments, stringify preloaded
```

Run a single test file: `npx vitest run tests/<name>.ts`. Single test by name: `npx vitest run -t "<pattern>"`. Set `TEST_DIST=1` (or use `test:dist`) to swap the `yaml` import alias from `src/` to `dist/`.

CI also runs `npx prettier --check .` — formatting must pass.

## Architecture

The library is intentionally layered. Each layer is consumable on its own, and higher layers are built on lower ones — this matches the public API tiers documented in `README.md` (Parse & Stringify → Documents → Lexer/Parser/Composer).

```
source string
  → Lexer        (src/parse/lexer.ts)        emits token strings
  → Parser       (src/parse/parser.ts)       builds CST (Concrete Syntax Tree)
  → Composer     (src/compose/composer.ts)   CST → Document (AST) stream
  → Document     (src/doc/Document.ts)       AST root, holds Schema + directives
  → toJS / stringify                          AST ↔ plain JS values / YAML string
```

Key invariants when modifying code:

- **`src/parse/` has no dependencies on other parts of the library.** The CST is purely syntactic and round-trippable; preserve this — it's how comments and blank lines survive parse→stringify.
- **`src/compose/` consumes CST and produces AST, surfacing errors/warnings on the Document rather than throwing.** Resilience to bad input is a top project priority (see `docs/CONTRIBUTING.md`).
- **`src/nodes/`** defines the AST node classes (`Scalar`, `Pair`, `YAMLMap`, `YAMLSeq`, `YAMLSet`, `Alias`). Type guards like `isNode`, `isCollection` live in `nodes/identity.ts`.
- **`src/schema/`** holds tag implementations grouped by schema (`common/`, `core/`, `json/`, `yaml-1.1/`). Each tag implements `ScalarTag` or `CollectionTag` from `schema/types.ts`. `Schema.ts` selects which tags apply for a given options set.
- **`src/stringify/`** is the inverse of compose — walks the AST and emits YAML text. `foldFlowLines` handles line wrapping for both folded scalars and flow collections.
- **`src/index.ts`** is the public entry. **`src/util.ts`** is a separate entry point (`yaml/util`) exposing helpers for custom-tag authors; keep its surface small and stable.

Public API surface is the explicit `export`s in `src/index.ts` and `src/util.ts`. Anything not re-exported there is internal and may change between minor versions.

## Conventions

- **Relative imports must include the `.ts` extension** — enforced by ESLint (`no-restricted-imports`). The build (`rewriteRelativeImportExtensions` in `tsconfig.json`) rewrites these to `.js` for `dist/`.
- TypeScript is strict, with `isolatedDeclarations` and `erasableSyntaxOnly` — public exports need explicit return/property types, and no `enum`/namespace-value tricks.
- Prettier: no semicolons, single quotes, no trailing commas, `arrowParens: 'avoid'`.
- Tests live in `tests/**/*.{js,ts}` (vitest globals enabled). Tests import from `'yaml'` and `'yaml/util'` — these resolve via the vitest alias to either `src/` or `dist/`. Don't import directly from `src/...` in tests except for the documented internal modules (e.g. `test-events.ts`).
- The `yaml-test-suite` and `json-test-suite` are git submodules. Failing tests under those paths often mean the submodule isn't checked out.

## Spec Compatibility Goal

The library passes more of the YAML Test Matrix than any other implementation, and supports YAML 1.1 + 1.2 simultaneously. When changing parse/compose/stringify behavior, run `npm test` end-to-end — `tests/yaml-test-suite.ts` is the regression net. Known intentional deviations from the upstream test suite are listed in the `skip` map at the top of that file; add to it deliberately rather than disabling tests broadly.
