export const FENCED = /(^```[^]*?(?:^```[ \t]*$|(?![^])))/m
const LISTED = /^(?:[-*+•]|\d+[.)])\s/m
const INDENTED = /\n(?: {2,}|\t)\S/.source
const NESTED = new RegExp([
  String.raw`[{([][ \t]*(?:(?:#|//).*)?${INDENTED}`,
  String.raw`^[ \t]*(?:async |def|class|if|elif|else|for \S+(?: \S+)? in|while|try|except|finally|with|match|case)\b.*:[ \t]*(?:#.*)?\n(?:  |\t)(?:[^\n]*[=()[\]]|[ \t]*(?:return|pass|raise|import|yield|break|continue)\b)`,
  String.raw`^[ \t]*<[a-z][^\n]*>\n(?: {2,}|\t)<`,
  String.raw`^[a-z][\w.-]*:[ \t]*\n(?: {2,}|\t)[a-z][\w.-]*:(?:\s|$)`,
].join('|'), 'm')

// Your own message is drawn as Markdown too. Code pasted without a fence gets one, or it would lose its indents, `#` and `__name__`.
export function withFences(text: string): string {
  if (/```|~~~/.test(text)) return text
  const chunks: { code: boolean; text: string; gap: string }[] = []
  let gap = ''
  for (const [at, chunk] of text.split(/(\n(?:[ \t]*\n)+)/).entries()) {
    const last = chunks.at(-1)
    const code = !LISTED.test(chunk) && (NESTED.test(chunk) || !!last?.code && /^(?:[ \t]+\S|[\w.]+\(.*\);?$)/.test(chunk))
    if (at % 2) gap = chunk
    else if (code && last?.code) last.text += gap + chunk
    else chunks.push({ code, text: chunk, gap })
  }
  return chunks.map(({ code, text: said, gap: before }) => before + (code ? `\`\`\`\n${said.replace(/^\n+|\s+$/g, '')}\n\`\`\`` : said)).join('')
}
