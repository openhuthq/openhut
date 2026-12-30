// JSON.parse rounds a number longer than 15 digits, so text that holds one stays as it is.
const LONG_NUMBER = /[:[,]\s*-?\d{16,}/

export function pretty(text: string): string {
  if (LONG_NUMBER.test(text)) return text
  try {
    return JSON.stringify(JSON.parse(text), null, 2)
  } catch {
    return text
  }
}
