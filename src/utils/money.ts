/**
 * Convert a rupee amount (e.g. 12.50) to integer paise (1250).
 */
export function toPaise(rupees: number): number {
  if (!Number.isFinite(rupees)) {
    return 0;
  }
  return Math.round(rupees * 100);
}

/**
 * Format integer paise as Indian Rupees with Indian digit grouping (e.g. ₹1,23,456.00).
 * Implemented manually so formatting is consistent regardless of Android Intl support.
 */
export function formatINR(paise: number): string {
  const sign = paise < 0 ? '−' : '';
  const absPaise = Math.round(Math.abs(paise));
  const rupees = Math.floor(absPaise / 100);
  const remPaise = absPaise % 100;

  const rupeesStr = String(rupees);
  let formattedRupees = rupeesStr;

  if (rupeesStr.length > 3) {
    const lastThree = rupeesStr.slice(-3);
    const rest = rupeesStr.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
    formattedRupees = `${rest},${lastThree}`;
  }

  const formattedPaise = String(remPaise).padStart(2, '0');
  return `${sign}₹${formattedRupees}.${formattedPaise}`;
}

function formatScaled(value: number, suffix: string): string {
  const rounded = value.toFixed(1).replace(/\.0$/, '');
  return `${rounded}${suffix}`;
}

/**
 * Format integer paise into compact Indian Rupees (e.g. ₹1.2K, ₹1.5L, ₹2.3Cr).
 * Useful for chart axes and tight mobile summary badges.
 */
export function formatCompactINR(paise: number): string {
  if (!Number.isFinite(paise)) {
    return '₹0';
  }
  const sign = paise < 0 ? '−' : '';
  const absRupees = Math.round(Math.abs(paise)) / 100;

  if (absRupees >= 1_00_00_000) {
    return `${sign}₹${formatScaled(absRupees / 1_00_00_000, 'Cr')}`;
  }
  if (absRupees >= 1_00_000) {
    return `${sign}₹${formatScaled(absRupees / 1_00_000, 'L')}`;
  }
  if (absRupees >= 1_000) {
    return `${sign}₹${formatScaled(absRupees / 1_000, 'K')}`;
  }
  return `${sign}₹${Math.round(absRupees)}`;
}
