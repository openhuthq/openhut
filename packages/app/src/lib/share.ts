let quietUntil = 0

export async function share(data: ShareData): Promise<void> {
  quietUntil = Infinity
  try {
    if (typeof navigator !== 'undefined' && navigator.share) await navigator.share(data)
  } catch {
    return
  } finally {
    quietUntil = Date.now() + 400
  }
}

export function sharing(): boolean {
  return Date.now() < quietUntil
}
