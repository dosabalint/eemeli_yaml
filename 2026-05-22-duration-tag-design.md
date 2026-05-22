# `!duration` scalar tag — design spec

- **Date:** 2026-05-22
- **Issue:** https://github.com/vbandi/eemeli_yaml/issues/2
- **Branch:** feature-b

## 1. Cél

Opt-in custom YAML scalar tag (`!duration`) bevezetése, amely tömör, ember-olvasható időtartam-stringeket parse-ol millisecond `number` értékűre. A service-config fájlokban (timeout, retry, TTL) az olvashatatlan nyers számokat váltja ki.

## 2. Hatókör (acceptance, az issue alapján)

- Parse: `!duration <expr>` → `number` (ms).
- Format: `[-]<value><unit>[<value><unit>...]`, unit-ok: `w`, `d`, `h`, `m`, `s`, `ms`.
- Szabályok: minden unit max egyszer; szigorúan descending order (`w` > `d` > `h` > `m` > `s` > `ms`); érték integer vagy decimal.
- Invalid input: `onError` callback hívás, érték `NaN`. Hibák `parseDocument(...).errors`-on elérhetők.
- Untagged scalar érintetlen (default: false) — `timeout: 1h30m` stringként marad.
- TypeScript types valid (`npm run test:types`).
- Round-trip stringify: kanonikus dekompozíció (`1h30m`, `500ms`, `-30m`, `0`).

## 3. Architektúra

**Új modul**
- `src/schema/yaml-1.1/duration.ts` — exports `duration: ScalarTag`.

**Módosítások**
- `src/schema/tags.ts` — `duration` import + hozzáadás a `tagsByName` map-hez. **Nem** kerül a `coreKnownTags`-be (URI-tag-ek helye, és az opt-in szemantikát védjük).

**Publikus felület**
- `src/index.ts` és `src/util.ts` változatlanok.
- Aktiválás:
  ```js
  parseDocument(src, { customTags: ['duration'] })
  ```

**Indoklás a helyezésre.** A `yaml-1.1/` mappa az opt-in, nem-default tag-ek otthona (binary, omap, set, timestamp). A `!duration` nem YAML 1.1 spec, de a használati minta megegyezik. A `src/parse/`, `src/compose/`, `src/nodes/`, `src/doc/` modulok érintetlenek.

## 4. Parse algoritmus

### 4.1 `ScalarTag` váz

```ts
export const duration: ScalarTag = {
  identify: value => typeof value === 'number',
  default: false,
  tag: '!duration',
  resolve(str, onError) { /* 4.2 */ },
  stringify(item) { /* 5.2 */ }
}
```

### 4.2 `resolve(str, onError) => number`

Lépések:

1. **Trivial case:** `str === '0'` → return `0`.
2. **Sign extraction:** ha `str[0] === '-'`, sign flag, `body = str.slice(1)`. Egyébként `body = str`.
3. **Pre-check:** ha `body` üres vagy nem digit-tel kezdődik (pl. még egy `-` vagy `+`) → `onError`, return `NaN`.
4. **Tokenizálás** globális regexszel:
   ```ts
   const TOKEN = /(\d+(?:\.\d+)?)(ms|[wdhms])/g
   ```
   `ms` előbbre kerül az alternációban, hogy `m`-et ne nyelje el. Eredmény: `[value, unit]` párok listája.
5. **Teljes lefedettség:** az összes match `index + length` összesítve === `body.length`. Ha kevesebb, az inputban nem-token karakter maradt → `onError` (trailing text vagy ismeretlen karakter).
6. **Egyediség:** `Set` követi a látott unitokat; ismétlés → `onError`.
7. **Sorrend:** unit-ok index sorrendje az `['w','d','h','m','s','ms']` array-en mindig szigorúan növekvő → különben `onError`.
8. **Összegzés:**
   ```ts
   const UNIT_MS = { w: 604_800_000, d: 86_400_000, h: 3_600_000, m: 60_000, s: 1_000, ms: 1 }
   let total = 0
   for (const [val, unit] of tokens) total += parseFloat(val) * UNIT_MS[unit]
   return sign === '-' ? -total : total
   ```

Bármely hibaúton: hívd az `onError`-t egy specifikus üzenettel, return `NaN`.

### 4.3 Edge cases (lefedett a tesztek által)

| Input | Outcome |
|---|---|
| `"0"` | `0` |
| `"1w"` | `604800000` |
| `"1h30m"` | `5400000` |
| `"1.5h"` | `5400000` |
| `"-30m"` | `-1800000` |
| `"500ms"` | `500` |
| `"1w2d3h4m5s6ms"` | `788645006` |
| `""` | hiba: empty |
| `"1m1d"` | hiba: out of order |
| `"1d1d"` | hiba: repeated |
| `"1y"` / `"1mo"` / `"5x"` | hiba: unknown unit / trailing text |
| `"--30m"` / `"-+30m"` / `"+30m"` | hiba: invalid sign |
| `"1d 30m"` | hiba: whitespace |
| `"1d30m extra"` | hiba: trailing text |

## 5. JS reprezentáció & stringify

### 5.1 JS típus

JavaScript `number` (milliseconds). Nincs BigInt mód, nincs wrapper class — 1 hét = 6.048e8 ms, jól belefér `Number.MAX_SAFE_INTEGER`-be.

### 5.2 Stringify — kanonikus dekompozíció

```ts
function stringifyDuration(item: Scalar): string {
  const value = item.value as number
  if (!Number.isFinite(value)) return stringifyNumber(item)
  const ms = Math.round(value)
  if (ms === 0) return '0'
  const sign = ms < 0 ? '-' : ''
  let rem = Math.abs(ms)
  const order = [
    ['w', 604_800_000], ['d', 86_400_000], ['h', 3_600_000],
    ['m', 60_000], ['s', 1_000], ['ms', 1]
  ] as const
  let out = ''
  for (const [unit, mult] of order) {
    const n = Math.floor(rem / mult)
    if (n > 0) { out += `${n}${unit}`; rem -= n * mult }
  }
  return sign + out
}
```

Tulajdonságok:
- Csak nem-nulla unit-ok kerülnek ki.
- Integer szorzók — decimal input (`1.5h`) nem reverzálódik 1:1, hanem `1h30m`-má dekomponálódik (lossy a leírt formára, lossless a numerikus értékre).
- `NaN` / `Infinity` esetén `stringifyNumber`-re esik vissza (`!duration .nan` stb. — de ez a default schema-tól függ).

### 5.3 `identify`

`value => typeof value === 'number'`. Csak akkor releváns, ha a felhasználó explicit `doc.createNode(5400000, { tag: '!duration' })`-szal hozza létre a node-ot. `default: false` miatt nyers `number` sosem stringify-olódik automatikusan `!duration`-ként.

## 6. Hibakezelés

A `resolve` mindig `NaN`-t ad vissza invalid input-ra, és hívja az `onError`-t az alábbi specifikus üzenetekkel:

- `!duration: empty value`
- `!duration: invalid sign in "<input>"`
- `!duration: unexpected character(s) at "<remainder>" in "<input>"`
- `!duration: unknown or duplicate unit "<unit>" in "<input>"`
- `!duration: units out of order in "<input>"`

A composer ezeket `parseDocument(...).errors`-on át adja a hívónak — a meglévő `binary`/`timestamp` tag precedensét követjük.

## 7. Tesztelési stratégia

### 7.1 Új tesztfájl

`tests/duration.ts` — független fájl. Indok: (a) az issue minden táblázat-sorra elvárja a coverage-et, (b) a `tests/doc/types.ts` már nagy, (c) így a feature-fókuszú diff tisztább.

### 7.2 Tesztcsoportok

- **Valid parse cases** — table-driven, az issue valid táblázat + kombinált (`1w2d3h4m5s6ms`).
- **Invalid parse cases** — table-driven, az issue invalid táblázat. Assertek: `doc.errors.length > 0`, érték `NaN`.
- **Untagged passthrough** — `timeout: 1h30m` `customTags: ['duration']`-vel is string marad.
- **Round-trip stringify** — `parseDocument('!duration 1h30m', { customTags: ['duration'] }).toString()` → `!duration 1h30m\n`. `5400000` value-ból kreált node → `!duration 1h30m`.
- **JS → YAML node** — `doc.createNode(500, { tag: '!duration' })` helyes tag-elt scalar-t hoz létre.
- **Schema integration** — `customTags: ['duration']` string-azonosító működik; function-szintaxis (`customTags: tags => [...tags, duration]`) is.

### 7.3 Típusellenőrzés

A `tests/duration.ts` TypeScript, így `npm run test:types` validálja. `duration.ts` `ScalarTag`-konformitása fordítási időben ellenőrzött.

### 7.4 `test:dist`

`npm run test:dist` futtatása build után megerősíti, hogy a tag elérhető a bundle-n keresztül is.

## 8. Dokumentáció

`docs/06_custom_tags.md` — a "YAML 1.1" táblázat alá új sor: `'duration'` identifier, `!duration` tag, `Number` JS típus, rövid leírás + link az issue-ra. Egyetlen kis blokk, nem új fő szekció.

## 9. Nem-célok (YAGNI)

- Nincs BigInt mód.
- Nincs explicit `+` sign támogatás.
- Nincs underscore digit separator (`1_500ms`).
- Nincs case-insensitive unit (`1H30M` invalid).
- Nincs `y`, `mo`, mikrosec, nanosec.
- `coreKnownTags` URI-map nem érintett — kizárólag `customTags: ['duration']`-ön át opt-inolható.

## 10. Kockázatok & megfontolások

- A `yaml-test-suite` és `json-test-suite` submodule-okat nem érinti, mert a tag `default: false` és nincs default-schema-ban.
- A `'duration'` string-azonosító ütközés-mentes: a `tagsByName` belső map a `customTags: ['...']` lookup-ban szerepel; felhasználói tag-ek objektum-formában jönnek.
- ESLint `no-restricted-imports`: új fájl `.ts` extension-nel importál — `src/schema/tags.ts` is `.ts`-szel hivatkozik a `duration.ts`-re.
