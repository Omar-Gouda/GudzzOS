import { validCardNumber } from './cardVault.js'

const BANK_WORDS = /^(VISA|MASTERCARD|DEBIT|CREDIT|CARD|BANK|VALID|THRU|EXPIRES|EXPIRY|MEMBER|SINCE|PLATINUM|GOLD|CLASSIC|WORLD|ELITE|PREMIUM)$/

function digitCandidates(text) {
  const cleaned = String(text || '')
    .replace(/[OoQ]/g, '0')
    .replace(/[Il|]/g, '1')
    .replace(/S/g, '5')
  const candidates = []
  for (const match of cleaned.matchAll(/(?:\d[ -]?){12,18}\d/g)) {
    const digits = match[0].replace(/\D/g, '')
    if (digits.length >= 13 && digits.length <= 19) candidates.push(digits)
  }
  return [...new Set(candidates)]
}

export function parseScannedCard(text, now = new Date()) {
  const number = digitCandidates(text).find(candidate => validCardNumber(candidate)) || ''
  let expiryMonth = ''
  let expiryYear = ''
  const expiryMatches = String(text || '').matchAll(/\b(0[1-9]|1[0-2])\s*[/-]\s*(\d{2}|\d{4})\b/g)
  for (const match of expiryMatches) {
    const month = match[1]
    const year = match[2].length === 2 ? `20${match[2]}` : match[2]
    const expiry = new Date(Number(year), Number(month), 0, 23, 59, 59)
    if (expiry >= now) { expiryMonth = month; expiryYear = year; break }
  }
  const holderName = String(text || '')
    .split(/\r?\n/)
    .map(line => line.replace(/[^A-Za-z' -]/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase())
    .find(line => {
      const words = line.split(' ').filter(Boolean)
      return words.length >= 2 && words.length <= 4 && words.every(word => word.length >= 2 && !BANK_WORDS.test(word))
    }) || ''
  return { number, expiryMonth, expiryYear, holderName }
}
