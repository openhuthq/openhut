// Excel saves with a semicolon where the comma is the decimal mark.
export function parseCsv(text: string): string[][] {
  const [first = ''] = text.split('\n', 1)
  const count = (mark: string) => first.split(mark).length
  const comma = [',', ';', '\t'].reduce((most, mark) => count(mark) > count(most) ? mark : most)
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  for (let at = 0; at < text.length; at++) {
    const char = text[at]
    if (quoted && char === '"' && text[at + 1] === '"') { field += '"'; at++ }
    else if (char === '"' && (quoted || !field)) quoted = !quoted
    else if (quoted || (char !== comma && char !== '\n' && char !== '\r')) field += char
    else if (char === comma) { row.push(field); field = '' }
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
