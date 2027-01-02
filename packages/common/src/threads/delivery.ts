// The server stops the latest message it has accepted. Keep Stop between the sends
// on either side of it, even when the first POST hasn't reached the server yet.
export function deliveries() {
  const tails = new Map<string, Promise<void>>()
  return function enqueue<T>(thread: string, send: () => Promise<T>): Promise<T> {
    const result = (tails.get(thread) ?? Promise.resolve()).then(send)
    const release = () => { if (tails.get(thread) === tail) tails.delete(thread) }
    const tail = result.then(release, release)
    tails.set(thread, tail)
    return result
  }
}
