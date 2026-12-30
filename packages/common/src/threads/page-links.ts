// …/bots/<bot>/a/art_… or /threads/<thread>/a/art_…, and /agents/ before the rename.
const PAGE = String.raw`\/(?:bots|agents)\/[\w-]+(?:\/threads\/[\w-]+)?\/a\/(art_[a-z0-9]+)`
const ALONE = new RegExp(String.raw`^[ \t]*(?:\*\*)?(?:\[[^\]\n]*\]\([^)\s]*${PAGE}[^)\s]*\)|https?:\/\/[^\s)]*${PAGE}[^\s)]*)(?:\*\*)?[.:]?[ \t]*$`, 'gm')

export const linkedPage = (href: string): string | undefined => new RegExp(PAGE).exec(href)?.[1]

export const linkedPages = (text: string): string[] => [...new Set([...text.matchAll(new RegExp(PAGE, 'g'))].map((match) => match[1]!))]

// The linked pages a reply shows as cards. One the reply before already showed keeps only its link, unless the link is a line of its own.
export function pageCards({ text, made, before }: { text: string; made: string[]; before: string[] }): string[] {
  const alone = linkedPages(text.match(ALONE)?.join('\n') ?? '')
  return linkedPages(text).filter((id) => !made.includes(id) && (!before.includes(id) || alone.includes(id)))
}

// A linked page shows as its card, so a line that is only its link would say it twice.
export const withoutPageLines = (text: string): string => linkedPages(text).length ? text.replace(ALONE, '').replace(/\n{3,}/g, '\n\n').trim() : text
