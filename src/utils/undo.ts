import type { Expense } from '../db/expenses';

let lastDeletedExpense: Expense | null = null;

export function setLastDeletedExpense(expense: Expense): void {
  lastDeletedExpense = expense;
}

export function consumeLastDeletedExpense(): Expense | null {
  const item = lastDeletedExpense;
  lastDeletedExpense = null;
  return item;
}

export function clearLastDeletedExpense(): void {
  lastDeletedExpense = null;
}
