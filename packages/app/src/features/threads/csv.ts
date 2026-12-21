export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  for (let at = 0; at < text.length; at++) {
    const char = text[at]
    if (quoted && char === '"' && text[at + 1] === '"') { field += '"'; at++ }
    else if (char === '"' && (quoted || !field)) quoted = !quoted
    else if (quoted || (char !== ',' && char !== '\n' && char !== '\r')) field += char
    else if (char === ',') { row.push(field); field = '' }
    else {
      if (char === '\r' && text[at + 1] === '\n') at++
      rows.push([...row, field])
      row = []
      field = ''
    }
  }
  if (field || row.length) rows.push([...row, field])
  return rows.filter((each) => each.length > 1 || each[0])
}
