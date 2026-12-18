# Project Notes

> **Master Spec:** See [exp_trak_master_plan_mobile_first_ai_spec.md](./exp_trak_master_plan_mobile_first_ai_spec.md) for the complete mobile-first engineering & design spec.

App: Personal expense tracker (EXP_TRAK), native Android APK (portrait phone, one-handed daily driver), offline-first, single user. No backend.

Stack: Expo (pinned SDK 58 in `package.json`) + TypeScript, `expo-router`, `expo-sqlite` (`WAL`, `foreign_keys = ON`, `PRAGMA user_version`), `expo-notifications`, `react-native-gifted-charts` + `react-native-svg`, `zod`, `date-fns`, `expo-file-system` (modern `File`/`Directory`/`Paths` API), `expo-sharing`, `expo-document-picker`, `expo-local-authentication`, `expo-secure-store` (Phase 8), cloud EAS Build (`preview` APK).

## Non-Negotiable Engineering Rules
1. **Integer Paise Only:** Store ALL money values as `INTEGER` paise. Never store floats. Convert only in the UI using `toPaise`, `formatINR`, and `formatCompactINR`.
2. **Local ISO Dates Only:** Store calendar dates as `YYYY-MM-DD` using `src/utils/dates.ts` (`todayISO()` via `date-fns` local time). NEVER use `new Date().toISOString().slice(0, 10)`. Store timestamps as full ISO strings.
3. **Strict Ledger Separation:** `expenses` drives Home Spent/Income/Balance, Summary charts, Budgets, and Forecasts. `lends` and `repayments` are assets/liabilities and never count as expense/income.
4. **Partial & Early Settlements:** `pending = MAX(0, lend.amount - SUM(repayments.amount))`. Marking settled while `pending > 0` records `status = 'settled'`, `settled_at`, and `waived_amount = pending`.
5. **Offline-First:** Every feature except LLM calls must work in Airplane Mode.
6. **Human-in-the-Loop AI:** AI never writes directly to SQLite. Validate with `zod`, show editable bottom-sheet confirmation card, write only on Confirm.
7. **Deterministic Notifications:** Never call `cancelAllScheduledNotificationsAsync()`. Manage explicit IDs (`'daily-reminder'`, `` `lend-due-${id}` ``).
8. **No Bundled Secrets:** Never use `EXPO_PUBLIC_LLM_API_KEY`. Store API keys on-device via `expo-secure-store` (Phase 8). Keep `.env` in `.gitignore`.
9. **Locked Android Package Name:** Never change `android.package` after Phase 3.5. Let EAS manage the signing keystore.
10. **Strict File Scope:** Only modify files requested in the current task. Always finish with `npx tsc --noEmit`.
11. **SQLite Transaction Safety:** `withExclusiveTransactionAsync()` uses a separate connection; re-run `PRAGMA foreign_keys = ON` inside it and delete child rows (`repayments`) before parents (`lends`, `people`) during restore.

## Mobile-First UX Rules
- Portrait phone (`360dp–430dp`), thumb-zone layout (Read top / Scroll middle / Action bottom).
- Minimum `48×48dp` touch targets (use `hitSlop` for smaller visual pills/icons).
- `KeyboardAvoidingView` + `ScrollView` with `keyboardShouldPersistTaps="handled"` and `keyboardType="decimal-pad"` for amounts.
- Bottom-anchored modals/sheets for quick actions; `Alert.alert` for destructive confirmations.
- `SafeAreaView` / `useSafeAreaInsets()`, `paddingBottom: 96` on scrolling lists above FAB/tabs.
- `FlatList` / `SectionList` for dynamic lists; `fontVariant: ['tabular-nums']` on every money/percentage value.
- Never convey meaning with color alone; always pair with `+`/`-` signs or text badges.

## Target Folder Structure
```text
EXP_TRAK/
├── assets/
│   ├── images/
│   └── notification-icon.png         # Phase 3.5
├── app/
│   ├── _layout.tsx                   # SQLiteProvider (future: ThemeProvider, AppLockGate)
│   ├── (tabs)/
│   │   ├── _layout.tsx
│   │   ├── index.tsx                 # Home
│   │   ├── lent.tsx                  # Lent / Borrowed
│   │   ├── summary.tsx               # Charts, Budgets, Forecast, AI Insights
│   │   └── settings.tsx              # Theme, Reminders, Backup, Lock, AI Key
│   ├── add-expense.tsx               # Create / Edit (future: Repeat)
│   ├── add-lend.tsx                  # Phase 3
│   ├── recurring.tsx                 # Phase 5.5
│   └── person/[id].tsx               # Phase 3
├── src/
│   ├── components/
│   │   ├── ScreenContainer.tsx
│   │   ├── Card.tsx
│   │   ├── AmountText.tsx
│   │   ├── AppButton.tsx
│   │   ├── Chip.tsx
│   │   ├── ProgressBar.tsx
│   │   ├── EmptyState.tsx
│   │   └── Snackbar.tsx
│   ├── constants/
│   │   ├── categories.ts
│   │   └── theme.ts
│   ├── db/
│   │   ├── client.ts                 # open DB, WAL, foreign_keys, migrations v1 & v2
│   │   ├── expenses.ts
│   │   ├── lends.ts
│   │   ├── budgets.ts
│   │   ├── recurring.ts
│   │   ├── settings.ts
│   │   └── aiLog.ts
│   ├── services/
│   │   ├── notifications.ts
│   │   ├── backup.ts
│   │   ├── security.ts
│   │   ├── ai.ts
│   │   └── analytics.ts
│   └── utils/
│       ├── money.ts                  # toPaise, formatINR, formatCompactINR
│       ├── dates.ts                  # todayISO, currentMonthISO, yesterdayISO, isOverdue, formatDisplayDate
│       └── undo.ts                   # existing undo bridge (to be kept or renamed if requested)
├── exp_trak_master_plan_mobile_first_ai_spec.md
├── PROJECT_NOTES.md
├── app.json
├── metro.config.js
└── .gitignore
```

## Database Schema (`PRAGMA user_version = 2`)
### v1 Tables
- `expenses(id, amount, type, category, note, payment_mode, date, created_at)`
- `people(id, name UNIQUE)`
- `lends(id, person_id, direction, amount, note, date, due_date, status, waived_amount, settled_at)`
- `repayments(id, lend_id, amount, date)`
- `settings(key PRIMARY KEY, value)`
- `category_corrections(id, note, category)`

### v2 Additions
- `budgets(category PRIMARY KEY, monthly_limit > 0, updated_at)`
- `recurring_rules(id, amount > 0, type, category, note, payment_mode, day_of_month 1..28, last_generated_month, active, created_at)`
- `ai_log(id, feature, input_text, raw_output, parsed_json, status, edited_fields, latency_ms, created_at)`
- `lends.waived_amount INTEGER NOT NULL DEFAULT 0`, `lends.settled_at TEXT`
- Indexes: `idx_expenses_date`, `idx_lends_person`, `idx_repayments_lend`, `idx_expenses_cat_date`, `idx_lends_status_due`, `idx_ai_log_feature_date`

Current phase: Phase 2.5
