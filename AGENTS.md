This is an Expo/React Native mobile application. Prioritize mobile-first patterns, performance, and cross-platform compatibility.

## Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. APIs you remember are likely renamed, moved, or removed. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `package.json`.
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
3. For anything else, fetch https://docs.expo.dev/llms.txt — an index of all Expo docs with corrections to common LLM misconceptions. Follow its links to the specific page you need; never answer from memory.

## Commands

Use `bunx` instead of `npx` if the project uses bun (`bun.lock` present).

```bash
npx expo install <package>  # ALWAYS use instead of npm/yarn/pnpm/bun add — resolves SDK-compatible versions
npx expo start              # start the dev server
npx expo lint               # lint
npx tsc --noEmit            # typecheck
npx expo-doctor             # diagnose dependency and config issues
npx expo install --fix      # fix incompatible package versions
```

Run lint and typecheck before declaring any task done.

## Navigation & Routing

- Use **Expo Router** for all navigation. Routes live in the root `app/` folder — every file there is a screen, `_layout.tsx` files define navigators. Keep non-route code in `src/`.

## Project rules (Hubertech ItemVault)

- Catalog of household items, heirlooms and collectibles for one family. Offline-first: no backend, no accounts. KISS: add an abstraction only when a second caller needs it.
- Non-route code lives in `src/` (`src/db`, `src/schemas`, `src/lib`, `src/theme`, and later `src/vision`, `src/capture`, `src/export`), imported via the `@/` alias.
- All DB access goes through the `SqlDriver` in `src/db/driver.ts`. Never call expo-sqlite directly, and never use `withExclusiveTransactionAsync` (it runs on a second connection where foreign keys are off). Inside `db.transaction(fn)`, use only `tx`.
- Value lists (categories, dispositions, photo slots, confidences) are defined once in `src/schemas/common.ts` and feed both Zod and the SQL CHECK constraints.
- Entry codes (`P-001`, ...) are issued only by `createItem`, from `entry_counter`, inside the insert transaction. They never change and are never reused: they are printed on physical labels.
- Money is stored as integer US cents (`*_cents`). The AI value is always a range (low and high, or neither), never a single appraisal.
- `disposition = 'Assigned'` requires `assigned_to`; any other disposition requires it to be null (Zod and CHECK both enforce this).
- Photos are stored in slot order (`overall`, `mark_or_serial`, `receipt_or_detail`); a slot may hold several photos. The original capture is never modified: `processed = crop(rotate(original, rotation), crop)`, crop in fractions of the rotated image. Stored paths are relative to the document directory.
- Vision payloads must pass `ItemExtractionSchema` (Zod, strict). Never strip, coerce or default fields. Failures are typed errors, and the raw response is kept in `extraction_runs`.
- Vision: one Claude request per item with all its photos, each labelled with its slot (`src/vision/prompt.ts`). The adapter (`src/vision/providers/anthropic.ts`) is a pure request builder + response interpreter; I/O, timeouts and Zod validation live in `src/vision/httpProvider.ts`. Every attempt is recorded via `extractAndRecord` and linked to the item by `createItem`.
- Exports (CSV, PDF, JSON) must include `maker_marks` alongside the other item fields. Formatters in `src/export/formatters.ts` are pure and tested; I/O lives in `src/export/exportService.ts`. CSV: dollars not cents, RFC 4180 quoting, CRLF, UTF-8 BOM. PDF: images embedded as resized JPEG data: URIs, never `file://` paths (Android `expo-print` drops them). JSON: always the whole catalog, validated by `BackupSchema`.
- Tab screens pad left/right with the safe-area insets (landscape navigation bar); the tab bar handles the bottom.
- The Anthropic API key lives only in expo-secure-store, never in SQLite, backups, exports or logs.
- Stored data is read back through Zod (`src/db/rows.ts`); a mismatch raises `CorruptDataError` rather than being patched.
- Stack screens pad bottom actions with `useSafeAreaInsets().bottom + BOTTOM_CLEARANCE` (`src/theme/layout.ts`) so Android's edge-to-edge navigation bar never covers them.
- `better-sqlite3` is a devDependency for Node tests only. Never import it from `src/` or `app/`.
- Before declaring a task done: `npx tsc --noEmit`, `npx tsc --noEmit -p tsconfig.test.json`, `npm run lint`, `npm test`.
- Import `Link`, `router`, and `useLocalSearchParams` from `expo-router`.
- Docs: https://docs.expo.dev/router/introduction.md

## Building with EAS

Use EAS to build, sign, and submit the app in the cloud (`eas build`, `eas submit`) and to ship over-the-air updates (`eas update`) — no local Xcode or Android Studio required. Run EAS CLI as `npx eas-cli@latest <command>`. Before the first build, run `npx eas-cli@latest init` to link this app to an EAS project (it adds `extra.eas.projectId` and `owner` to `app.json`).
Docs: https://docs.expo.dev/eas/index.md

## Rules

- If `ios/` and `android/` directories do not exist, they are generated (Continuous Native Generation). Never create or edit them by hand — configure native behavior in `app.json` and config plugins.
- Expo Go only includes its bundled native modules. After adding a library with native code, the app needs a development build: `npx expo run:ios|android` locally, or `eas build --profile development`.
- Prefer recommended Expo modules over third-party libraries, and check your available skills before adding dependencies. Docs: https://docs.expo.dev/versions/latest/index.md
