export const SIDEBAR = {
  width: 'w-[256px]',
  header: 'h-11 pl-3 pr-2.5',
  nav: 'px-2',
  footer: 'p-2 phone:px-4',
  footerButton: 'size-9 phone:size-11',
  footerPill: 'h-9 phone:h-11',
  rows: 'flex flex-col gap-0.5',
  agentRow: 'gap-3 px-2.5 py-1',
  agentFace: 40,
  name: 'text-[14px]/[20px] font-book text-ink/75 phone:text-ink',
  nameActive: 'text-ink',
  meta: 'text-[12px] font-book text-[color-mix(in_oklch,var(--mute)_65%,var(--body))] tabular-nums',
  section: 'mb-2 flex h-7 shrink-0 items-center justify-between pr-1.5 pl-2.5 text-[12px]/[16px] font-medium text-[color-mix(in_oklch,var(--mute)_65%,var(--body))]',
  sectionBreak: 'mt-5',
  sectionButton: 'grid size-6 phone:-my-2.5 phone:size-11 place-items-center rounded-md text-[color-mix(in_oklch,var(--mute)_65%,var(--body))] hover:text-ink',
  threadRow: 'px-2.5 py-2',
  threadLine: 'flex h-5 min-w-0 items-center gap-1.5',
  threadMeta: 'mt-0.5 flex h-3.5 min-w-0 items-center gap-1.5 text-[12px] font-book text-[color-mix(in_oklch,var(--mute)_65%,var(--body))]',
  threadFace: 14,
  statusSlot: 'ml-auto flex h-5 min-w-8 shrink-0 items-center justify-end gap-1 text-[12px] font-book tabular-nums',
  title: 'text-[14px]/[20px] font-book',
  titleLoud: 'text-ink',
  titleQuiet: 'text-ink/80 group-hover/thread:text-ink',
  settled: 'h-8 phone:h-11 gap-1 px-2.5 text-[12px] font-book text-[color-mix(in_oklch,var(--mute)_65%,var(--body))]',
} as const

export const SIDEBAR_MUTE = 'text-[color-mix(in_oklch,var(--mute)_65%,var(--body))]'

export const SETTLE_AFTER_MS = 5 * 60_000
