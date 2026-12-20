import type { SQLiteDatabase } from 'expo-sqlite';

export interface CategoryCorrection {
  keyword: string;
  category: string;
}

/**
 * Keywords are stored lowercase with trimmed, collapsed whitespace so local
 * lookups and few-shot prompt examples stay consistent.
 */
export function normalizeCorrectionKeyword(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

function containsKeyword(text: string, keyword: string): boolean {
  if (!keyword) {
    return false;
  }

  let searchFrom = 0;
  while (searchFrom <= text.length - keyword.length) {
    const index = text.indexOf(keyword, searchFrom);
    if (index === -1) {
      return false;
    }

    const before = index > 0 ? text[index - 1] : '';
    const afterIndex = index + keyword.length;
    const after = afterIndex < text.length ? text[afterIndex] : '';

    if (!/[a-z0-9]/.test(before) && !/[a-z0-9]/.test(after)) {
      return true;
    }

    searchFrom = index + 1;
  }

  return false;
}

/**
 * Inserts a new keyword -> category mapping, or updates the existing mapping.
 *
 * The `category_corrections` table only has `id`, `note`, and `category`
 * columns, so the normalized keyword is stored in `note`.
 */
export async function recordCategoryCorrection(
  db: SQLiteDatabase,
  keyword: string,
  category: string
): Promise<void> {
  const normalizedKeyword = normalizeCorrectionKeyword(keyword);
  const normalizedCategory = category.trim();
  if (!normalizedKeyword || !normalizedCategory) {
    return;
  }

  const existing = await db.getFirstAsync<{ id: number }>(
    'SELECT id FROM category_corrections WHERE note = ? ORDER BY id DESC LIMIT 1;',
    [normalizedKeyword]
  );

  if (existing) {
    await db.runAsync(
      'UPDATE category_corrections SET category = ? WHERE id = ?;',
      [normalizedCategory, existing.id]
    );
    return;
  }

  await db.runAsync(
    'INSERT INTO category_corrections (note, category) VALUES (?, ?);',
    [normalizedKeyword, normalizedCategory]
  );
}

/**
 * Finds a saved category by exact normalized keyword first, then by the most
 * specific keyword contained in the input text (e.g. "chai" in "chai 20 upi").
 */
export async function findLocalCategoryCorrection(
  db: SQLiteDatabase,
  text: string
): Promise<string | null> {
  const normalizedText = normalizeCorrectionKeyword(text);
  if (!normalizedText) {
    return null;
  }

  const rows = await db.getAllAsync<{ note: string; category: string }>(
    'SELECT note, category FROM category_corrections ORDER BY id DESC;'
  );

  let bestMatch: { keyword: string; category: string } | null = null;

  for (const row of rows) {
    const keyword = normalizeCorrectionKeyword(row.note);
    if (!keyword) {
      continue;
    }

    if (keyword === normalizedText) {
      return row.category;
    }

    if (
      containsKeyword(normalizedText, keyword) &&
      (!bestMatch || keyword.length > bestMatch.keyword.length)
    ) {
      bestMatch = { keyword, category: row.category };
    }
  }

  return bestMatch?.category ?? null;
}

/**
 * Returns the most recent saved corrections for few-shot prompt injection.
 */
export async function getRecentCorrections(
  db: SQLiteDatabase,
  limit = 12
): Promise<CategoryCorrection[]> {
  const safeLimit = Number.isFinite(limit)
    ? Math.max(1, Math.min(50, Math.floor(limit)))
    : 12;

  const rows = await db.getAllAsync<{ note: string; category: string }>(
    'SELECT note, category FROM category_corrections ORDER BY id DESC LIMIT ?;',
    [safeLimit]
  );

  return rows
    .map((row) => ({
      keyword: normalizeCorrectionKeyword(row.note),
      category: row.category.trim(),
    }))
    .filter((row) => row.keyword.length > 0 && row.category.length > 0);
}
