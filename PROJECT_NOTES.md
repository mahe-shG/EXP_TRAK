# Project Notes

- **Repository:** `mahe-shG/EXP_TRAK`
- **Master Spec:** [exp_trak_master_plan_mobile_first_ai_spec.md](./exp_trak_master_plan_mobile_first_ai_spec.md)
- **Expo SDK Version:** `~58.1.4` (from `package.json`)
- **Completed:** Phases 0–3.5
- **Current phase:** Phase 10 (Lend Nudge: AI/offline reminder drafts with tone switching, editable preview, and native Share)
- **Locked Android Package:** `com.mahesh.expensetracker` (NEVER change this after Phase 3.5 — identifies the app for updates and EAS keystore)

## App & Stack
Personal expense tracker (`EXP_TRAK`), native Android APK (portrait phone, one-handed daily driver), offline-first, single user. No backend.

Expo (`~58.1.4`) + TypeScript, `expo-router`, `expo-sqlite` (`WAL`, `foreign_keys = ON`, `PRAGMA user_version = 2`), `expo-notifications`, `react-native-gifted-charts`, `react-native-svg`, `zod`, `date-fns`, `expo-file-system`, `expo-sharing`, `expo-document-picker`, `expo-local-authentication`.

## Locked Rules
1. Money = INTEGER PAISE everywhere (`toPaise` / `formatINR` / `formatCompactINR`).
2. Calendar dates = local `YYYY-MM-DD` via `src/utils/dates.ts` `todayISO()`. Never `toISOString().slice(0, 10)`.
3. Strict ledger separation: lends/repayments NEVER affect Home Spent/Income/Balance, Summary charts, or budgets.
4. SQLite uses `PRAGMA journal_mode = WAL` and `PRAGMA foreign_keys = ON` (run outside transactions; prefer `withTransactionAsync()` over `withExclusiveTransactionAsync()` when FKs matter).
5. Notifications use deterministic IDs (`'daily-reminder'`, `'lend-due-<id>'`); never `cancelAllScheduledNotificationsAsync()`.
6. Use modern `expo-file-system` API (`File`, `Directory`, `Paths`), never `expo-file-system/legacy`.
7. Never use `EXPO_PUBLIC_` secrets; store LLM API keys in `expo-secure-store` via Settings.
8. AI never saves directly — validate JSON with `zod`, show editable confirm card, log to `ai_log`.
9. Follow mobile-first rules: portrait thumb zones, min `48×48dp` touch targets, `decimal-pad` inputs, `KeyboardAvoidingView`, bottom-sheet modals, `tabular-nums`, light/dark tokens from `src/constants/theme.ts`.
10. Schema version: `PRAGMA user_version = 2` (`expenses`, `people`, `lends`, `repayments`, `settings`, `category_corrections`, `budgets`, `recurring_rules`, `ai_log`).
