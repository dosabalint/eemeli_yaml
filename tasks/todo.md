# Implementation plan: `!duration` scalar tag

## Context

A `vbandi/eemeli_yaml` repó [#2 issue](https://github.com/vbandi/eemeli_yaml/issues/2) szerint bevezetnénk egy
**opt-in** `!duration` skalár tag-et, amely tömör időtartam-stringeket (pl. `1h30m`, `1w2d4m2s`, `-30m`) **ezredmásodpercbe**
parszol. Motiváció: szolgáltatás-konfigokban a `5400000   # 1h30m` jellegű nyers ms-értékek olvashatatlanok és könnyű
elgépelni őket; az `!duration 1h30m` olvasható és gépileg ellenőrizhető marad.

A tag opt-in, mert nem szabad érintenie a tag nélküli skalárokat — `timeout: 1h30m` továbbra is `"1h30m"` string.
Hibás bemenet `onError`-on át kerül a `parseDocument(...).errors`-be, az értéke `NaN`.

A meglévő `binary` tag ugyanezt a mintát követi (`default: false`, opt-in `customTags: ['binary']`-en át), így
azt másoljuk le.

---

## Approach

1 új tag-fájl + 2 regiszter-bejegyzés (`tagsByName` és típusszignatúra) + 1 új teszt-fájl. Nincs változás a
compose/stringify pipeline-on, nincs új public API; a tag-objektum a meglévő `ScalarTag` szerződésbe illeszkedik.

### A `!duration` tag-objektum

Új fájl: **`src/schema/yaml-1.1/duration.ts`** — fizikailag ide kerül, mert a `binary` opt-in mintáját másolja
(ugyanaz a könyvtár, `default: false`). Szemantikailag JS-specifikus extension, de új könyvtár létrehozása egyetlen
fájlért overkill.

```ts
import type { Scalar } from '../../nodes/Scalar.ts'
import type { ScalarTag } from '../types.ts'

const WEEK   = 604_800_000
const DAY    = 86_400_000
const HOUR   = 3_600_000
const MINUTE = 60_000
const SECOND = 1_000

// Sorrend kötött: w → d → h → m → s → ms; mindegyik max egyszer; decimális megengedett.
// `m(?!s)` megakadályozza, hogy a `ms` egységet `m` percként egye meg.
const DURATION_RE =
  /^(-?)(?:(\d+(?:\.\d+)?)w)?(?:(\d+(?:\.\d+)?)d)?(?:(\d+(?:\.\d+)?)h)?(?:(\d+(?:\.\d+)?)m(?!s))?(?:(\d+(?:\.\d+)?)s)?(?:(\d+(?:\.\d+)?)ms)?$/

export const duration: ScalarTag = {
  identify: value => typeof value === 'number',
  default: false,
  tag: '!duration',

  resolve(str, onError) {
    if (str === '0' || str === '-0') return 0
    const m = DURATION_RE.exec(str)
    if (!m) {
      onError(`Invalid duration: ${JSON.stringify(str)}`)
      return NaN
    }
    const [, sign, w, d, h, mi, s, ms] = m
    if (!w && !d && !h && !mi && !s && !ms) {
      onError(`Invalid duration: ${JSON.stringify(str)}`)
      return NaN
    }
    const total =
      (w  ? parseFloat(w)  * WEEK   : 0) +
      (d  ? parseFloat(d)  * DAY    : 0) +
      (h  ? parseFloat(h)  * HOUR   : 0) +
      (mi ? parseFloat(mi) * MINUTE : 0) +
      (s  ? parseFloat(s)  * SECOND : 0) +
      (ms ? parseFloat(ms)          : 0)
    return sign === '-' ? -total : total
  },

  stringify(item: Scalar): string {
    const v = item.value
    if (typeof v !== 'number' || !Number.isFinite(v)) return String(v)
    if (v === 0) return '0'
    let ms = v < 0 ? -v : v
    const w  = Math.floor(ms / WEEK);   ms -= w  * WEEK
    const d  = Math.floor(ms / DAY);    ms -= d  * DAY
    const h  = Math.floor(ms / HOUR);   ms -= h  * HOUR
    const mi = Math.floor(ms / MINUTE); ms -= mi * MINUTE
    const s  = Math.floor(ms / SECOND); ms -= s  * SECOND
    let out = v < 0 ? '-' : ''
    if (w)  out += `${w}w`
    if (d)  out += `${d}d`
    if (h)  out += `${h}h`
    if (mi) out += `${mi}m`
    if (s)  out += `${s}s`
    if (ms) out += `${ms}ms`
    return out || '0'
  }
}
```

**Tervezési döntések indoklása:**

- `default: false` — soha nem matchel implicit; tag nélküli skalárok érintetlenek (`findScalarTagByTest` `default === true`-t
  vagy `'key'`-t keres a `src/compose/compose-scalar.ts:97-102`-ben).
- Nincs `test` regex — implicit matching nem cél; explicit `!duration` taggel hívódik a
  `findScalarTagByName` (`src/compose/compose-scalar.ts:59-89`), amely tag-név szerint találja meg.
- `identify: value => typeof value === 'number'` — csak akkor releváns, ha valaki
  `doc.createNode(5400000, { tag: '!duration' })`-t hív; egyébként a `default: false` miatt az
  `int`/`float` tag-ek viszik el az implicit szám-stringifikálást (`src/stringify/stringify.ts:95-124` getTagObject:
  `default: true` tagek prioritást élveznek).
- `tag: '!duration'` — local tag (egy `!`), nem `tag:yaml.org,2002:` URI-prefix. Ez az issue-ban szereplő szintaxissal
  illeszkedik (`!duration 1h30m`).
- Resolve a `onError`-on át jelzi a hibát — ezt a `composeScalar` (`src/compose/compose-scalar.ts:38-42`) becsomagolja
  `TAG_RESOLVE_FAILED`-be, és a `parseDocument(...).errors`-ba kerül; a Scalar értéke `NaN` lesz.
- Stringify `NaN`/`Infinity`-re `String(v)`-re esik vissza (`"NaN"`, `"Infinity"`) — round-trip nem teljes ezekben az
  esetekben, de a hibás állapot fennmarad a dokumentumban.

### Regiszter-frissítés a `tagsByName`-ben

**`src/schema/tags.ts`** módosítások:

1. **Import** (12-18. sorok blokkjába): `import { duration } from './yaml-1.1/duration.ts'`
2. **Típusszignatúra** (28-47. sorok): `duration: ScalarTag` hozzáadása a `tagsByName` objektum típusába (ABC sorrend
   szerint a `binary` után).
3. **Property** (48-66. sorok): `duration,` hozzáadása az értékek közé (szintén ABC sorrendben).

**Nem nyúlunk** sem a `schemas` Map-hoz (20-26. sor), sem a `coreKnownTags`-hez (72-91. sor) — ezzel garantáljuk,
hogy az alapértelmezett séma használatakor `customTags` nélkül a `!duration` továbbra is ismeretlen tag marad
(tehát opt-in).

### Tesztfájl

Új fájl: **`tests/doc/duration.ts`**. Dedikált fájl, mert az issue jelentős mennyiségű case-t igényel és a
`types.ts` már nagy (>1200 sor).

A `parseDocument`-et `customTags: ['duration']`-nel hívjuk (lásd minta: `tests/doc/types.ts:1010,1016,1021`).
Az `import { parse, parseDocument, stringify } from 'yaml'` használandó (a `vitest.config.js` alias-olja
`src/`-re vagy `dist/`-re).

**Tesztcsoportok:**

1. **`describe('valid inputs')`** — adatvezérelt teszt minden sorhoz az issue Inputs → outputs táblájából:
   `1w/1d/1h/1m/1s/1ms`, `1h30m`, `1.5h`, `1m500ms`, `1w2d4m2s`, `-30m`, `0`, `-0`. Mintázat:
   ```ts
   test.each([
     ['1w',         604_800_000],
     ['1d',          86_400_000],
     ['1h',           3_600_000],
     ['1m',              60_000],
     ['1s',               1_000],
     ['1ms',                  1],
     ['1h30m',        5_400_000],
     ['1.5h',         5_400_000],
     ['1m500ms',         60_500],
     ['1w2d4m2s',   777_842_000],
     ['-30m',        -1_800_000],
     ['0',                    0],
     ['-0',                   0]
   ])('!duration %s → %d ms', (input, expected) => {
     const doc = parseDocument(`!duration ${input}`, { customTags: ['duration'] })
     expect(doc.errors).toEqual([])
     expect(doc.toJS()).toBe(expected)
   })
   ```

2. **`describe('invalid inputs')`** — szintén `test.each`-csel: `1m1d`, `1s1m`, `1h1w`, `1y`, `1mo`, `5x`, `""`, `"   "`,
   `"1d 30m"`, `"1d30m extra"`, `--30m`, `-+30m`, `+30m`, `42`. Minden esetre:
   - `doc.errors` ne legyen üres, és tartalmazzon `TAG_RESOLVE_FAILED` kódú elemet
   - `doc.toJS()` legyen `NaN` (vagy `Number.isNaN(doc.toJS())` legyen igaz)

   Üres és csak-whitespace forrásra idézőjelben kell adni: `!duration ""`, `!duration "   "`.

3. **`describe('untagged scalars unaffected')`** — annak ellenőrzése, hogy `timeout: 1h30m` (tag nélkül) string marad
   még akkor is, ha a `!duration` regisztrálva van:
   ```ts
   const doc = parseDocument('timeout: 1h30m', { customTags: ['duration'] })
   expect(doc.errors).toEqual([])
   expect(doc.toJS()).toEqual({ timeout: '1h30m' })
   ```

4. **`describe('end-to-end smoke')`** — `parse` és `parseDocument` használatával egy mini dokumentum:
   ```ts
   const src = `timeout:  !duration 1h30m\nretry:    !duration 500ms\nbackoff:  !duration -30m\n`
   expect(parse(src, { customTags: ['duration'] })).toEqual({
     timeout: 5_400_000, retry: 500, backoff: -1_800_000
   })
   ```

5. **`describe('round-trip stringify')`** (smoke): `parseDocument(...).toString()` a kanonikus tömör formát adja.
   Pl. `!duration 5400000` → `5400000` érték → stringify → `1h30m`. Ezt csak egy-két reprezentatív értékkel
   ellenőrizzük (`5_400_000`, `0`, `-1_800_000`).

### Verifikáció

- `npm test` — minden teszt zöld, beleértve a meglévő yaml-test-suite és json-test-suite drivereket is
  (a `!duration` opt-in tag, ezért nem érinti őket).
- `npm run test:types` — TypeScript szigorú flagek (`isolatedDeclarations`, `erasableSyntaxOnly`,
  `rewriteRelativeImportExtensions`) elégedettek; az új `export const duration: ScalarTag` explicit típussal van
  annotálva, az importok `import type` / `.ts` extension-nel.
- `npm run lint` — eslint tiszta (a `no-restricted-imports` szabály miatt minden relatív import `.ts`-sel végződik).
- Smoke a CLI-n keresztül **nem** szükséges, mert a CLI a `dist/`-ből fut (`bin.js` shells to built `dist/cli.js`),
  és a `npm run test:dist` lefedi.

---

## Files to modify / create

| Fájl | Művelet | Cél |
|------|---------|-----|
| `src/schema/yaml-1.1/duration.ts` | **új** | A `duration` ScalarTag definíciója (resolve + stringify + regex + konstansok) |
| `src/schema/tags.ts` | módosít | `import`, `tagsByName` típus, `tagsByName` érték — egyenként egy sor |
| `tests/doc/duration.ts` | **új** | Az 5 `describe` blokk az issue acceptance criteria-i szerint |

---

## Out of scope (szándékosan)

- **Nem** kerül a `!duration` az `yaml-1.1` séma alapértelmezett tag-listájába (`src/schema/yaml-1.1/schema.ts`).
  Az issue "opt-in"-t mond; a `customTags: ['duration']` az aktiválás módja.
- **Nem** kerül a `coreKnownTags`-be (`tag:yaml.org,2002:` URI-prefix-nincs). A `!duration` local tag.
- **Nem** dokumentáció-frissítés a `docs/` alatt — nincs az acceptance criteria-ban; külön kérésre.
- **Nincs** `createNode` override — a default `Scalar`-wrapping elegendő.
- **Nincs** változás a CLI-n (`src/cli.ts`).
