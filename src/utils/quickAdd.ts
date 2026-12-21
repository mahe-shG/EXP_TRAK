import {
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
} from '../constants/categories';
import type {
  ParsedQuickEntry,
  QuickEntryPaymentMode,
  QuickEntryType,
} from '../services/ai';
import { isValidISODate } from './dates';
import { toPaise } from './money';

export interface QuickAddEditableItem {
  key: string;
  position: number;
  selected: boolean;
  type: QuickEntryType;
  amountText: string;
  category: string;
  paymentMode: QuickEntryPaymentMode | null;
  personName: string;
  date: string;
  note: string;
  original: ParsedQuickEntry;
}

export interface PreparedQuickAddItem {
  item: QuickAddEditableItem;
  amountPaise: number;
  date: string;
  note: string | null;
  personName: string | null;
  category: string;
  isLoan: boolean;
}

export function isLoanType(type: QuickEntryType): type is 'lent' | 'borrowed' {
  return type === 'lent' || type === 'borrowed';
}

export function categoriesForQuickAddType(
  type: QuickEntryType
): readonly string[] {
  if (type === 'income') {
    return INCOME_CATEGORIES;
  }
  if (type === 'expense') {
    return EXPENSE_CATEGORIES;
  }
  return ['Other'];
}

export function paiseToAmountText(paise: number): string {
  if (paise % 100 === 0) {
    return String(paise / 100);
  }
  return (paise / 100).toFixed(2);
}

export function toEditableItem(
  parsed: ParsedQuickEntry,
  index: number
): QuickAddEditableItem {
  return {
    key: `item-${index}`,
    position: index + 1,
    selected: true,
    type: parsed.type,
    amountText: paiseToAmountText(parsed.amountPaise),
    category: parsed.category,
    paymentMode: isLoanType(parsed.type) ? null : (parsed.paymentMode ?? 'upi'),
    personName: parsed.personName ?? '',
    date: parsed.date,
    note: parsed.note ?? '',
    original: parsed,
  };
}

export function normalizeOptionalText(value: string): string | null {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function formatQuickAddError(message: string): string {
  if (message === 'No API key saved. Add one in Settings.') {
    return 'No API key configured. Add your key in Settings → AI Assistant.';
  }
  return message;
}

export function computeEditedFields(
  item: QuickAddEditableItem,
  prepared: PreparedQuickAddItem
): string[] {
  const edited: string[] = [];

  if (prepared.amountPaise !== item.original.amountPaise) {
    edited.push('amount');
  }

  if (prepared.isLoan) {
    if (prepared.personName !== item.original.personName) {
      edited.push('personName');
    }
  } else {
    if (prepared.category !== item.original.category) {
      edited.push('category');
    }
    if (item.paymentMode !== item.original.paymentMode) {
      edited.push('paymentMode');
    }
  }

  if (prepared.date !== item.original.date) {
    edited.push('date');
  }
  if (prepared.note !== item.original.note) {
    edited.push('note');
  }

  return edited;
}

export function prepareSelectedItems(
  items: QuickAddEditableItem[]
): { prepared: PreparedQuickAddItem[]; error: string | null } {
  const selected = items.filter((item) => item.selected);
  if (selected.length === 0) {
    return { prepared: [], error: 'Select at least one entry to save.' };
  }

  const prepared: PreparedQuickAddItem[] = [];

  for (const item of selected) {
    const cleanedAmount = item.amountText.replace(/,/g, '').trim();
    if (!cleanedAmount) {
      return {
        prepared: [],
        error: `Entry ${item.position}: enter an amount.`,
      };
    }
    if (!/^\d+(\.\d{1,2})?$/.test(cleanedAmount)) {
      return {
        prepared: [],
        error: `Entry ${item.position}: enter a valid amount in rupees (up to 2 decimal places).`,
      };
    }

    const amountPaise = toPaise(Number(cleanedAmount));
    if (amountPaise <= 0) {
      return {
        prepared: [],
        error: `Entry ${item.position}: amount must be greater than zero.`,
      };
    }

    const date = item.date.trim();
    if (!isValidISODate(date)) {
      return {
        prepared: [],
        error: `Entry ${item.position}: enter a valid date in YYYY-MM-DD format.`,
      };
    }

    const isLoan = isLoanType(item.type);
    const personName = normalizeOptionalText(item.personName);
    if (isLoan && !personName) {
      return {
        prepared: [],
        error: `Entry ${item.position}: enter the person name for this lend/borrow.`,
      };
    }

    const categoryOptions = categoriesForQuickAddType(item.type);
    const category = isLoan
      ? 'Other'
      : categoryOptions.includes(item.category)
        ? item.category
        : 'Other';

    prepared.push({
      item,
      amountPaise,
      date,
      note: normalizeOptionalText(item.note),
      personName: isLoan ? personName : null,
      category,
      isLoan,
    });
  }

  return { prepared, error: null };
}
