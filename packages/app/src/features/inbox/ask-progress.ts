export function remainingText(rows: { status: string }[]): string {
  const remaining = rows.filter((row) => row.status === 'open').length
  return rows.length > 1 && remaining ? `${remaining} remaining` : ''
}
