export function accountNote({ title, note }: { title: string; note: string }): string {
  const [kind, ...details] = note.split(' · ')
  return kind === title ? details.join(' · ') : note
}
