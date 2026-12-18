import type { ExpenseType } from '../db/expenses';

export const EXPENSE_CATEGORIES = [
  'Food',
  'Transport',
  'Groceries',
  'Bills',
  'Shopping',
  'Health',
  'Entertainment',
  'Education',
  'Other',
] as const;

export const INCOME_CATEGORIES = [
  'Salary',
  'Allowance',
  'Freelance',
  'Gift',
  'Other',
] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];
export type IncomeCategory = (typeof INCOME_CATEGORIES)[number];
export type Category = ExpenseCategory | IncomeCategory;

export const CATEGORIES_BY_TYPE: Record<ExpenseType, readonly Category[]> = {
  expense: EXPENSE_CATEGORIES,
  income: INCOME_CATEGORIES,
};
