# Hubertech ItemVault

An offline-first Android and iOS app for cataloging a household's items, heirlooms and collectibles: photograph an item, let Claude suggest what it is and a conservative value range, verify, and keep a searchable inventory with family history and who each piece goes to.

- **Brand:** Hubertech
- **Package / Bundle ID:** `com.hubertech.itemvault`

## Features (planned by phase)

1. **Data layer (done):** SQLite with FTS5 search, migrations, label codes (`P-001`, `P-002`, ...) that are never reused, strict Zod schemas, sticky last-used location.
2. **Capture:** multi-photo slots per item (overall, mark/serial, receipt/detail) with crop and 90° rotation; one Claude vision request per item; side-by-side verification.
3. **Catalog:** list, full-text search, room/category/disposition filters, item detail, settings (API key).
4. **Export:** CSV, PDF (room by room, with thumbnails and totals) and JSON backup via the share sheet.

## Tech stack

- Expo SDK 58 (React Native 0.88, React 19.3, TypeScript strict), Expo Router
- `expo-sqlite` (one queued connection, FTS5) + `better-sqlite3` for Node/Jest DB tests
- Zod 4, `expo-secure-store`, `expo-camera`, `expo-image-picker`, `expo-image-manipulator`, `expo-print`, `expo-sharing`
- EAS Build (`development`, `preview`, `production`)

## Setup

```powershell
npm install
npm test
npx tsc --noEmit
npm run lint
```

Before the first EAS build, link the project once: `npx eas-cli@latest init`.
