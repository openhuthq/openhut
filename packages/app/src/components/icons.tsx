import type { IconSvgElement } from '@hugeicons/react'
import { Icon } from '@/components/ui/icon'
import {
  AiBrain01Icon, ArrowDown01Icon, ArrowRight01Icon, BookOpen01Icon, Cancel01Icon, CheckListIcon, CodeIcon, CommandIcon, Copy01Icon, File01Icon, FlashIcon,
  GitBranchIcon, Globe02Icon, HashtagIcon, Link01Icon, Mail01Icon, Megaphone01Icon, Notebook01Icon, PaintBoardIcon, Search01Icon, SourceCodeIcon,
  SquareLock02Icon, Tick02Icon, UserMultipleIcon, Video01Icon, Wrench01Icon,
} from '@hugeicons/core-free-icons'

function icon(svg: IconSvgElement, size = 16, className?: string) {
  return <Icon icon={svg} size={size} className={className} />
}

export const ICONS = {
  copy: icon(Copy01Icon, 12),
  chev: icon(ArrowRight01Icon, 14),
  check: icon(Tick02Icon, 10),
  x: icon(Cancel01Icon, 16),
  chevd: icon(ArrowDown01Icon, 14),
  globe: icon(Globe02Icon, 14),
  lock: icon(SquareLock02Icon, 13),
}

export const SETUP_ICONS = {
  users: icon(UserMultipleIcon),
  lock: icon(SquareLock02Icon),
  hash: icon(HashtagIcon),
}

export const STEP_ICONS = {
  code: icon(SourceCodeIcon, 13),
  web: icon(Globe02Icon, 13),
  file: icon(File01Icon, 13),
  memory: icon(AiBrain01Icon, 13),
  connection: icon(Link01Icon, 13),
  find: icon(Search01Icon, 13),
  task: icon(CheckListIcon, 13),
  other: icon(Wrench01Icon, 13),
  blocked: icon(Cancel01Icon, 13),
}

const SKILL_ICONS = new Map(Object.entries({
  'software-development': CodeIcon,
  devops: GitBranchIcon,
  productivity: CheckListIcon,
  creative: PaintBoardIcon,
  'autonomous-ai-agents': AiBrain01Icon,
  apple: CommandIcon,
  research: BookOpen01Icon,
  email: Mail01Icon,
  web: Globe02Icon,
  'note-taking': Notebook01Icon,
  'social-media': Megaphone01Icon,
  media: Video01Icon,
}))

export function skillIcon(category: string) {
  return SKILL_ICONS.get(category) ?? FlashIcon
}
