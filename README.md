# EXP TRAK

An offline-first, single-user personal expense tracker for Android built with **Expo (SDK 58)**, **React Native**, **TypeScript**, and **SQLite** — no backend, no cloud account, and no external database.

Designed as a portrait, one-handed daily driver with a **black-and-white glassmorphism** interface (subtle muted accents strictly on income, expense, and lent signals), **strict ledger separation** between everyday spending and money lent/borrowed, and an **optional BYOK (bring-your-own-key) AI assistant** that never saves data without your confirmation.

---

## Screenshots

> No app screenshots are committed yet. Capture these screens on your phone (or installed preview APK) and save them under `docs/screenshots/` using the filenames below to populate this gallery.

| Home (Dark) | Home (Light) | Quick Add (AI + Voice) |
| :---: | :---: | :---: |
| ![Home Dark Mode](docs/screenshots/home-dark.png) | ![Home Light Mode](docs/screenshots/home-light.png) | ![AI Quick Add](docs/screenshots/quick-add.png) |
| `docs/screenshots/home-dark.png` | `docs/screenshots/home-light.png` | `docs/screenshots/quick-add.png` |

| Lent & Borrowed | Person Ledger | Summary & Budgets | Settings |
| :---: | :---: | :---: | :---: |
| ![Lent Tab](docs/screenshots/lent.png) | ![Person Ledger](docs/screenshots/person-ledger.png) | ![Summary Charts](docs/screenshots/summary.png) | ![Settings](docs/screenshots/settings.png) |
| `docs/screenshots/lent.png` | `docs/screenshots/person-ledger.png` | `docs/screenshots/summary.png` | `docs/screenshots/settings.png` |

<details>
<summary>Quick capture tips</summary>

1. Create the folder: `mkdir docs\screenshots` (PowerShell) or `mkdir -p docs/screenshots` (bash).
2. Enable **Privacy Mask** (eye toggle on Home) or use sample entries before taking screenshots if you prefer not to share personal amounts.
3. Capture portrait screenshots from the installed Android preview APK so glass blur, notifications, and voice mic UI match the real build.

</details>

---

## Features

### Expenses & Income (`Home`)
- **Hero balance card** with monthly **Net Balance**, **Income**, and **Spent** totals strictly from the `expenses` table.
- **Month switcher** (`< Month YYYY >`) to browse past months without opening date filters; tap a past month label to jump back to the current month.
- **Privacy mask** toggle (eye icon) persisted in SQLite to hide amounts across Home and Summary.
- **Grouped daily feed** (`Today`, `Yesterday`, formatted dates) with **right-aligned daily spent subtotals** on each section header.
- **Swipe-to-delete** (`ReanimatedSwipeable`) with a fading trash action that stays hidden at rest and triggers a **5-second Undo snackbar** restoring the exact original record.
- **Collapsible search & filters**: search notes (case-insensitive substring), toggle category chips behind a `Categories` dropdown pill, or filter by `YYYY-MM-DD` date range.
- **Pull-to-refresh** that also runs monthly recurring rule catch-up.
- **Compact lent status pill** on Home (read-only) linking to the Lent tab without mixing into Home totals.

### Add / Edit Expense & Income
- **Create & edit modes** (`/add-expense` and `/add-expense?id=<id>`) with confirmation `Alert` on delete.
- **Centered borderless hero amount input** (`decimal-pad`, rupee input converted to integer paise on save).
- **Default payment mode: `UPI`** (ordered `UPI`, `Cash`, `Card`).
- **Built-in categories**:
  - Expense: `Food`, `Transport`, `Groceries`, `Bills`, `Shopping`, `Health`, `Entertainment`, `Education`, `Other`
  - Income: `Salary`, `Allowance`, `Freelance`, `Gift`, `Other`
- **Live 1-line budget alert** when an expense pushes its category past **80%** (warning) or **100%** (over budget).
- **Quick date selectors** (`Today`, `Yesterday`, or manual strict `YYYY-MM-DD` input).

### Lent & Borrowed (`Lent` & `Person Ledger`)
- **Separate ledger** — lends, borrowings, repayments, and waivers **never** alter Home totals, Summary charts, or budgets.
- **Summary strip** showing **You are owed** vs **You owe** totals and people counts.
- **Quick search** and segmented filter pills (`Active`, `Overdue`, `All`).
- **Case-insensitive person deduplication** (e.g., `"rahul"` reuses `"Rahul"`).
- **Partial repayment progress bars** shown on active partially-repaid loans (hidden on settled rows).
- **Direct row actions**: **Nudge** opens the reminder draft sheet directly; **Settle** jumps into `/person/[id]?openSettle=1` and opens the repayment bottom sheet.
- **Overdue styling** using both a left accent border and an explicit `OVERDUE` text badge (never color alone).
- **Full per-person ledger** (`/person/[id]`):
  - Partial repayments (prevents overpayment with exact remaining balance errors; auto-settles at zero).
  - Early **Mark settled** recording any remaining balance as `waived_amount` with `settled_at`.
  - **Delete lend** safely deletes child `repayments` rows first inside a transaction.
  - **+ Add for {name}** shortcut prefilling the person name.

### Summary & Budgets (`Summary`)
- **Month switcher** and interactive **donut chart** (`react-native-gifted-charts`) — tap a slice to highlight its legend row and show that category's name and total in the center.
- **Bar chart & category breakdown** styled with theme tokens; privacy mode masks proportions/values behind a neutral hidden state.
- **Per-category monthly budgets** with animated progress bars (green `< 80%`, amber `80–99%`, coral `>= 100%`) and a `SummaryBudgetSheet` editor.
- **Ask Ledger** CTA to query your ledger in natural language using validated `LedgerQuerySpec` JSON.

### Recurring Rules (`/recurring`)
- Manage monthly auto-generated **expense** or **income** rules with `day_of_month` (`1–28`), category, note, payment mode (default `UPI`), and active toggle.
- Catch-up runs automatically to generate missing entries for the current month without duplicates (tracked via `last_generated_month`).

### AI Assistant & Voice Input (Optional BYOK)
- **Quick Add (`AiQuickAddModal`)**:
  - Top-anchored Spotlight-style floating card that opens the keyboard cleanly without fighting Android edge-to-edge layout.
  - Natural language parsing (e.g., expense, income, lent, or borrowed entries) with **strict Zod validation** and an **editable checklist review** — AI never writes straight to SQLite.
  - Unspecified expense/income payment modes default to `upi`; loan payment modes stay `null`.
  - Remembers manual category fixes in `category_corrections` to improve future suggestions locally.
  - Logs usage and edits in `ai_log` (collapsible **AI diagnostics** section in Settings).
- **Voice-to-Text (`useVoiceInput`)**:
  - Uses `expo-speech-recognition` (`en-IN` default, contextual strings like `chai`, `auto`, `UPI`, `GPay`, `PhonePe`, `cash`, `rupees`, `petrol`).
  - **Expo Go safe**: uses `import type` only, guards with `isRunningInExpoGo()` and `Platform.OS === 'web'`, and lazily calls `require('expo-speech-recognition')` so Expo Go never crashes on launch.
- **Ask Ledger (`AskLedgerModal`)**:
  - Sends your question + schema rules (not your raw database rows) to produce a validated `LedgerQuerySpec`, then runs the query **locally on SQLite**.
- **Lend Nudge (`LendNudgeModal`)**:
  - Top-anchored card for AI or offline reminder message drafts with tone switching, editable preview, copy-to-clipboard, and native Share.

### Notifications & Reminders
- Deterministic notification IDs (`daily-reminder`, `lend-due-<id>`) — never calls `cancelAllScheduledNotificationsAsync()`.
- Daily expense/lend summary reminder + 9:00 AM lend due-date reminders on an Android `reminders` notification channel.
- Permission is **never** requested on cold launch — only when you turn reminders ON or tap **Send test notification** in Settings.
- Re-syncs automatically after lend mutations and on app launch without blocking database writes.
- Time picker (preset chips + 1-minute fine-tune steppers) collapses smoothly when reminders are turned off.
- Safely skips Android native channel creation inside Expo Go (full notification verification runs on the APK).

### Backup, Export & Security
- **Full JSON backup & restore** validated by Zod (`backupSchemas.ts`), supporting v1→v2 defaults and atomic transactional restore via `expo-file-system` (`File`, `Paths`), `expo-document-picker`, and `expo-sharing`.
- **CSV export** for `expenses` (`exp-trak-expenses-YYYY-MM-DD.csv`) with rupee conversion and RFC-compliant escaping.
- **Last backup timestamp** (`last_backup_at`) displayed in Settings → Data & Backup with a warning when never backed up or ≥ 14 days old.
- **Biometric / device credential App Lock** via `expo-local-authentication` (fingerprint/face or PIN/pattern/passcode fallback).
- **API keys stored in `expo-secure-store`** — never hardcoded or stored in `EXPO_PUBLIC_` env vars.

### Design System & Polish
- **Theme switcher**: `Dark` (OLED `#000000`), `Light` (`#FAFAFA`), or `System`, persisted in SQLite (`theme_mode`) with a 1-tap toggle on Home and a 3-way selector in Settings.
- **Pure monochrome ambient backdrop** (`AmbientBackdrop.tsx`) built with `expo-linear-gradient` + `react-native-reanimated` (no Skia dependency), respecting `useReducedMotion()`.
- **Safe Android glassmorphism**: `BlurTargetView` wraps only the sibling `<AmbientBackdrop />` behind `<Tabs>` (no recursive blur crash), `clampBlurIntensity()` keeps `expo-blur` intensity within `1..100`, and zero `<BlurView>` instances are placed inside native `<Modal>` components.
- **Typography**: `Plus Jakarta Sans` (400/500/600/700) via `@expo-google-fonts/plus-jakarta-sans`, `tabular-nums` on every rupee amount, Unicode minus (`−`) across `AmountText`, `formatINR`, and `formatCompactINR`.
- **Minimum `48×48dp` touch targets**, haptic feedback (`expo-haptics`), `ErrorBoundary` at root, and top status-bar gradient fades on Home and Summary.

---

## Locked Design Rules

These invariants are enforced across the codebase and tests:

1. **Money is INTEGER PAISE everywhere** — never store floats. Convert only in UI using `toPaise`, `formatINR`, and `formatCompactINR` (`src/utils/money.ts`).
2. **Calendar dates are local `YYYY-MM-DD` strings** via `src/utils/dates.ts` (`todayISO`, `yesterdayISO`, `parseISOStrict`, `isValidISODate`, `isOverdue`) — never `toISOString().slice(0, 10)`. Timestamps (`created_at`, `settled_at`, `updated_at`) use full ISO strings.
3. **Strict ledger separation** — lends, borrowings, repayments, and waivers never affect Home Spent/Income/Balance, Summary charts, or budgets.
4. **SQLite WAL + foreign keys** — `PRAGMA journal_mode = WAL` and `PRAGMA foreign_keys = ON` run outside transactions on `onInit`; multi-step writes use `db.withTransactionAsync()`.
5. **Versioned migrations** — `PRAGMA user_version` upgrades schema safely (`0 → 1 → 2`) without wiping existing data.
6. **AI never saves directly** — outputs are Zod-validated, shown in an editable confirm screen, and logged to `ai_log`.
7. **No committed secrets** — LLM API keys live in `expo-secure-store` via Settings; `.env`, `*.apk`, `*.aab`, `*.jks`, and `credentials.json` stay in `.gitignore`.
8. **Deterministic notification IDs** — `daily-reminder` and `lend-due-<id>`; reminder failures never block DB saves.
9. **Modern `expo-file-system` API** (`File`, `Paths`), never `expo-file-system/legacy`.

---

## Tech Stack

| Layer | Package | Version |
| :--- | :--- | :--- |
| Framework | `expo` | `~58.1.4` |
| UI Runtime | `react` / `react-native` | `19.3.0` / `0.88.2` |
| Language | `typescript` | `~6.0.3` |
| Navigation | `expo-router` | `~58.1.1` |
| Local Database | `expo-sqlite` | `~58.0.19` |
| Validation | `zod` | `^4.6.7` |
| Dates | `date-fns` | `^4.4.0` |
| Charts | `react-native-gifted-charts` + `react-native-svg` | `^1.4.83` / `15.16.0` |
| Motion & Gestures | `react-native-reanimated` + `react-native-worklets` + `react-native-gesture-handler` | `4.7.1` / `0.13.3` / `~3.3.0` |
| Visuals & Icons | `expo-blur`, `expo-linear-gradient`, `expo-haptics`, `lucide-react-native`, `@expo-google-fonts/plus-jakarta-sans` | `~58.0.7`, `~58.0.4`, `~58.0.8`, `^1.94.0`, `^0.4.2` |
| Notifications | `expo-notifications` | `~58.1.12` |
| Voice Input | `expo-speech-recognition` | `^58.2.0` |
| Files & Backup | `expo-file-system`, `expo-document-picker`, `expo-sharing` | `~58.0.18`, `~58.0.5`, `~58.0.24` |
| Security | `expo-secure-store`, `expo-local-authentication` | `~58.0.4`, `~58.0.3` |

---

## Project Structure

```text
EXP_TRAK/
├── app/                              # Expo Router file-based routes
│   ├── _layout.tsx                   # Root providers, font loader, SQLiteProvider, Stack, ErrorBoundary
│   ├── add-expense.tsx               # Create / edit expense & income (+ live budget cue)
│   ├── add-lend.tsx                  # Create lent / borrowed entry
│   ├── recurring.tsx                 # Manage monthly recurring rules
│   ├── person/
│   │   └── [id].tsx                  # Per-person ledger, repayment bottom sheet, settle/delete
│   └── (tabs)/
│       ├── _layout.tsx               # Tabs + sibling BlurTargetView + FloatingTabBar + Quick Add overlay
│       ├── index.tsx                 # Home (month switcher, hero card, swipe-to-delete, filters)
│       ├── lent.tsx                  # Lent / Borrowed tab (search, filters, Nudge/Settle actions)
│       ├── summary.tsx               # Summary (interactive donut, bar chart, budgets, Ask Ledger)
│       └── settings.tsx              # Theme, reminders, app lock, backup/CSV, AI config & diagnostics
│
├── src/
│   ├── components/
│   │   ├── index.ts                  # Barrel exports
│   │   ├── AiQuickAddModal.tsx       # Top-anchored AI + voice Quick Add overlay & review checklist
│   │   ├── AmbientBackdrop.tsx       # Pure RN + LinearGradient + Reanimated monochrome backdrop
│   │   ├── AmountText.tsx            # Tabular-nums INR formatter with privacy mask & Unicode minus
│   │   ├── AnimatedPressable.tsx     # Spring press feedback + optional haptics
│   │   ├── AppButton.tsx             # Primary / secondary / destructive buttons
│   │   ├── AskLedgerModal.tsx        # Top-anchored natural-language ledger query sheet
│   │   ├── Card.tsx                  # Hairline-bordered surface card
│   │   ├── CategoryIconBadge.tsx     # Lucide icon badge mapped per category
│   │   ├── Chip.tsx                  # Selectable pill chip (>= 48dp hit target)
│   │   ├── EmptyState.tsx            # Context-icon empty state
│   │   ├── ErrorBoundary.tsx         # Root crash boundary with reset action
│   │   ├── FloatingTabBar.tsx        # Glass bottom tab bar (hides smoothly when keyboard opens)
│   │   ├── GlassCard.tsx             # Clamped expo-blur glass card with Android fallback
│   │   ├── GlassSegmentedControl.tsx # Animated segmented toggle
│   │   ├── HomeHeroCard.tsx          # Monthly Net Balance / Income / Spent hero card
│   │   ├── LendNudgeModal.tsx        # Top-anchored AI/offline nudge message composer & share sheet
│   │   ├── ProgressBar.tsx           # Animated progress bar (income / warning / expense tones)
│   │   ├── ScreenContainer.tsx       # Safe-area screen wrapper
│   │   ├── Snackbar.tsx              # Toast / 5s Undo snackbar
│   │   ├── SummaryBudgetSheet.tsx    # Bottom sheet for setting/removing category budgets
│   │   └── ThemeProvider.tsx         # Reactive Dark / Light / System + Privacy Mask context
│   ├── constants/
│   │   ├── categories.ts             # Expense & income category constants
│   │   └── theme.ts                  # Monochrome glass tokens, subtle accents, typography, spacing
│   ├── context/
│   │   ├── AiQuickAddContext.tsx     # Global Quick Add overlay trigger context
│   │   └── BlurTargetContext.tsx     # Safe sibling BlurTargetView ref + readiness flag
│   ├── db/
│   │   ├── client.ts                 # DB_NAME ('expenses.db') & versioned migrate() (v1 -> v2)
│   │   ├── expenses.ts               # Expense/income CRUD, filters, monthly totals
│   │   ├── lends.ts                  # People dedup, lends, repayments, waivers, summaries
│   │   ├── budgets.ts                # Monthly per-category budgets
│   │   ├── recurring.ts              # Recurring rules CRUD + monthly catch-up generator
│   │   ├── settings.ts               # Typed key-value settings helpers
│   │   ├── categoryCorrections.ts    # Local category override memory
│   │   ├── ledgerQuery.ts            # Zod LedgerQuerySpec validator & local SQL executor
│   │   └── aiLog.ts                  # AI request/edit/latency audit log
│   ├── hooks/
│   │   └── useVoiceInput.ts          # Expo Go-safe lazy wrapper for expo-speech-recognition
│   ├── services/
│   │   ├── ai.ts                     # OpenAI-compatible BYOK client (Quick Add, Ask Ledger, Nudge)
│   │   ├── backup.ts                 # JSON backup/restore & CSV export
│   │   ├── backupSchemas.ts          # Pure Zod backup schemas (no Expo native imports)
│   │   ├── notifications.ts          # Deterministic daily & due-date reminder scheduler
│   │   └── security.ts               # Biometric / device credential helpers
│   └── utils/
│       ├── clipboard.ts              # Isolated clipboard wrapper (web + native fallback)
│       ├── dates.ts                  # Local YYYY-MM-DD helpers & strict parsing
│       ├── money.ts                  # toPaise, formatINR, formatCompactINR (Unicode minus)
│       ├── quickAdd.ts               # Quick Add draft normalization & default UPI logic
│       └── undo.ts                   # Shared last-deleted expense handoff for 5s Undo
│
├── tests/                            # Node 24 native unit tests (zero native deps)
│   ├── backup.test.mjs
│   ├── dates.test.mjs
│   ├── ledgerQuery.test.mjs
│   ├── lends.test.mjs
│   ├── money.test.mjs
│   └── quickAdd.test.mjs
├── scripts/
│   ├── ts-test-loader.mjs            # TypeScript strip/resolve loader for Node test runner
│   └── reset-project.js              # Default Expo template utility
├── assets/                           # App icons, splash screen, notification icon
├── .github/workflows/typecheck.yml   # CI: tsc --noEmit + npm test on Node 24
├── app.json                          # Expo config (package: com.mahesh.expensetracker)
├── eas.json                          # EAS Build profiles (preview builds installable APK)
├── metro.config.js                   # WASM + COEP/COOP support for expo-sqlite on web
├── PROJECT_NOTES.md                  # Concise engineering notes & locked rules
├── exp_trak_master_plan_mobile_first_ai_spec.md
├── package.json
└── tsconfig.json
```

---

## SQLite Schema (`expenses.db` — `user_version = 2`)

Managed in [`src/db/client.ts`](src/db/client.ts) with `PRAGMA journal_mode = WAL;` and `PRAGMA foreign_keys = ON;`.

| Table | Purpose | Key Notes |
| :--- | :--- | :--- |
| `expenses` | Everyday expenses & income | `amount` in integer paise, `type`, `category`, `note`, `payment_mode`, `date` (`YYYY-MM-DD`), `created_at` |
| `people` | Contacts for lent/borrowed | `name` (`UNIQUE`), deduplicated case-insensitively |
| `lends` | Lent & borrowed principal rows | `person_id` FK, `direction`, `amount` (paise), `due_date`, `status`, v2 `waived_amount`, v2 `settled_at` |
| `repayments` | Partial/full repayments | `lend_id` FK, `amount` (paise), `date`; children deleted before parent lend inside a transaction |
| `budgets` | Monthly category limits (v2) | `category` PK, `monthly_limit` (`> 0` paise), `updated_at` |
| `recurring_rules` | Monthly auto-entries (v2) | `type` (`expense`/`income`), `payment_mode`, `day_of_month` (`1–28`), `last_generated_month`, `active` |
| `settings` | App preferences | `key` PK, `value` (`theme_mode`, `privacy_mask`, `reminder_enabled`, `reminder_time`, `app_lock_enabled`, `ai_endpoint`, `ai_model`, `last_backup_at`) |
| `category_corrections` | Local category overrides | Maps edited `note` → preferred `category` |
| `ai_log` | AI quality audit trail (v2) | `feature`, `status` (`confirmed_unedited` / `confirmed_edited` / `cancelled` / `error`), `edited_fields`, `latency_ms` |

**Indexes:** `idx_expenses_date`, `idx_expenses_cat_date`, `idx_lends_person`, `idx_lends_status_due`, `idx_repayments_lend`, `idx_ai_log_feature_date`.

---

## Getting Started

### Prerequisites
- **Node.js 24+** (matches CI in `.github/workflows/typecheck.yml` and runs `npm test` natively)
- **Expo Go** on Android (for fast UI/database development) or an **EAS preview APK / dev build** (for voice mic and full Android notification testing)

### Install & Run
```bash
npm install
npx expo start
```

Available npm scripts:
```bash
npm run start       # Start Expo dev server
npm run android     # Start and open on Android
npm run web         # Start web target (with sqlite WASM headers via metro.config.js)
npm run lint        # Run npx expo lint
npm test            # Run all 6 Node unit test suites
```

### Verification Commands
```bash
npx tsc --noEmit    # Strict TypeScript check
npm test            # Run domain & schema unit tests
npx expo lint       # ESLint check
npx expo-doctor     # Check Expo config & dependency alignment
```

---

## Testing & CI

Tests live in `tests/` and run with Node 24's built-in test runner plus `scripts/ts-test-loader.mjs` (zero extra test frameworks needed):

- `tests/money.test.mjs` — `toPaise` float-drift safety, Indian grouping in `formatINR`, `K`/`L`/`Cr` suffixes in `formatCompactINR`, Unicode minus (`−`).
- `tests/dates.test.mjs` — strict `YYYY-MM-DD` validation, local `isOverdue`, safe day/month shifts across year boundaries.
- `tests/lends.test.mjs` — partial repayments, overpayment rejection, auto-settle at zero, waived amount on early settle, idempotency, child repayment deletion order.
- `tests/ledgerQuery.test.mjs` — `LedgerQuerySpec` validation, category canonicalization, rejection of invalid dates/categories/targets.
- `tests/backup.test.mjs` — v2 payload round-trip, v1 defaults, rejecting float amounts and invalid app IDs (via Expo-free `src/services/backupSchemas.ts`).
- `tests/quickAdd.test.mjs` — editable item normalization, invalid date/person rejection, default `upi` payment mode on expense/income vs `null` on loans.

GitHub Actions (`.github/workflows/typecheck.yml`) runs `npx tsc --noEmit` and `npm test` on every push and pull request to `main`.

---

## AI & Voice Configuration

1. Open **Settings → AI Assistant** in the app.
2. Paste an API key for any OpenAI-compatible endpoint. Keys are saved on-device via **`expo-secure-store`** (`exp_trak_ai_api_key`) — never in `.env` or source code.
3. Expand **Advanced** if you want to override the default endpoint or model:
   - Default Base URL: `https://api.openai.com/v1`
   - Default Model: `gpt-4o-mini`
4. Request timeout is `25,000 ms`.
5. **Voice Input**: `useVoiceInput` activates automatically in an installed **APK / development build** using `expo-speech-recognition` (with microphone & speech permissions declared in `app.json`). In **Expo Go**, the mic button gracefully shows a message to use your keyboard mic instead.

---

## Building the Android APK (EAS Build)

`eas.json` is preconfigured so the `preview` profile builds a directly installable `.apk` (`"buildType": "apk"`, `"distribution": "internal"`).

- **App Name:** `EXP TRAK`
- **Locked Android Package:** `com.mahesh.expensetracker` *(never change after release — ties app updates and the EAS keystore together)*
- **Version:** `1.0.0` (`versionCode: 1`)
- **Splash & Adaptive Icon:** `#000000` (matches OLED dark mode on cold launch)
- **Notification Icon:** `./assets/notification-icon.png` (configured in `app.json`, color `#FFFFFF`)

Build command:
```bash
npx eas-cli@latest login
npx eas-cli@latest build --platform android --profile preview
```

After installing the APK on Android:
- Enable **Daily Reminders** in Settings and tap **Send test notification** to verify the `reminders` channel.
- Disable aggressive battery optimization for **EXP TRAK** if your OEM delays scheduled 9:00 AM / evening reminders.

---

## Notes & Known Limitations

- **Offline-first, no cloud sync:** All data lives in one local SQLite file (`expenses.db`). Use **Settings → Data & Backup** regularly to export JSON backups (or CSV for spreadsheets).
- **Expo Go vs APK differences:**
  - **Voice Mic** (`expo-speech-recognition`) requires an APK / dev build.
  - **Android Notifications** skip native channel registration inside Expo Go to avoid a known `NullPointerException`; verify reminders in the installed APK.
- **Clipboard helper:** `src/utils/clipboard.ts` isolates React Native's deprecated `Clipboard` fallback for native copy actions. Install `expo-clipboard` (`npx expo install expo-clipboard`) when you want to switch the native branch to `ExpoClipboard.setStringAsync`.
- **Web target:** SQLite runs on web via WASM headers in `metro.config.js`, though `Alert.alert` confirmations are native-oriented (primary target is Android).
- **Secrets & build artifacts:** `.env`, `.env*.local`, `*.apk`, `*.aab`, `*.jks`, and `credentials.json` are excluded via `.gitignore`.

---

## Additional Documentation

- [`PROJECT_NOTES.md`](PROJECT_NOTES.md) — Current phase status, locked rules, and package identity.
- [`exp_trak_master_plan_mobile_first_ai_spec.md`](exp_trak_master_plan_mobile_first_ai_spec.md) — Full product & AI specification.

---

## License

MIT — see [`LICENSE`](LICENSE).
