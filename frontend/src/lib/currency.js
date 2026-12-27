/**
 * Display currency preference. Stored per device in localStorage; amounts
 * themselves are plain numbers, so switching currency only changes labels.
 */
const STORAGE_KEY = 'gudzzos-currency'
export const CURRENCIES = ['USD', 'EGP', 'EUR', 'GBP', 'SAR', 'AED']

export function getCurrency() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    return CURRENCIES.includes(saved) ? saved : 'USD'
  } catch {
    return 'USD'
  }
}

export function setCurrency(code) {
  try {
    if (CURRENCIES.includes(code)) localStorage.setItem(STORAGE_KEY, code)
  } catch { /* private mode: preference just won't persist */ }
}

export const formatCurrency = value =>
  new Intl.NumberFormat(undefined, {
    style: 'currency', currency: getCurrency(), maximumFractionDigits: 0,
  }).format(Number(value) || 0)
