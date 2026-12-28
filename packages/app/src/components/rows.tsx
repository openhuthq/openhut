import { useContext, type ComponentProps, type ReactNode } from 'react'
import { Checkbox as CheckboxPrimitive } from '@base-ui/react/checkbox'
import { Tick02Icon } from '@hugeicons/core-free-icons'
import { Face } from '@/components/bot-face'
import { Press } from '@/components/ui/button'
import { I } from '@/components/ui/icon'
import { InWindow } from '@/components/window'
import { cn } from '@/lib/utils'

export function Section({ title, action, flush, children }: { title: ReactNode; action?: ReactNode; flush?: boolean; children: ReactNode }) {
  const inWindow = useContext(InWindow) && !flush
  return <div className={cn('flex flex-col', inWindow ? 'gap-2' : 'gap-2.5')}><div className={cn('flex items-center text-base/[22px] font-medium text-ink', inWindow && 'mx-2.5 mb-1 border-b border-hair pb-2.5 phone:mx-4 phone:border-0 phone:pb-0')}>{title}<span className={cn('ml-auto text-caption font-normal', FLUSH)}>{action}</span></div>{children}</div>
}

const SETTINGS_ROW = 'flex min-h-12 w-full items-start gap-x-3 gap-y-2.5 rounded-lg! phone:rounded-none! border-0 bg-transparent px-2.5 phone:px-4 py-3 phone:py-3.5 text-left text-ink no-underline'

const TOP = 'flex shrink-0 items-center self-center'

const FLUSH = '[&>[data-variant$=ghost]:last-of-type:not([data-size^=icon])]:-mr-2.5 phone:[&>[data-variant$=ghost]:last-of-type:not([data-size^=icon])]:-mr-3'

const WIDE = 'max-[840px]:my-0 max-[840px]:basis-full max-[840px]:flex-wrap max-[840px]:pl-9 max-[840px]:[&>*]:flex-1 max-[840px]:[&>*]:min-w-0 phone:[&_:is([data-slot=input],[data-variant=field])]:border-0 phone:[&_:is([data-slot=input],[data-variant=field])]:bg-transparent phone:[&_:is([data-slot=input],[data-variant=field])]:px-0 phone:has-[>[data-variant=field]]:-my-1.5 phone:has-[>[data-variant=field]]:max-w-3/5 phone:has-[>[data-variant=field]]:shrink phone:has-[>[data-variant=field]]:basis-auto phone:has-[>[data-variant=field]]:pl-0 phone:has-[>[data-variant=field]]:[&>*]:w-auto! phone:has-[>[data-variant=field]]:[&>*]:flex-none'

export function Row({ icon, title, note, href, onClick, disabled, wide, children }: { icon: ReactNode; title: ReactNode; note?: ReactNode; href?: string; onClick?: () => void; disabled?: boolean; wide?: boolean; children?: ReactNode }) {
  const body = <>
    <span className={cn(TOP, 'w-6 justify-center phone:[&>svg]:size-5', note && 'phone:self-start phone:pt-0.5')}>{icon}</span>
    <span className="flex min-w-0 flex-1 flex-col gap-0.5 self-center"><span title={typeof title === 'string' ? title : undefined} className="truncate text-sm font-medium">{title}</span>{note && <span className="text-caption text-pretty wrap-anywhere text-mute phone:[text-wrap:wrap]">{note}</span>}</span>
    {children && <span className={cn(TOP, FLUSH, 'min-w-0 gap-2 text-sm phone:-my-1.5', wide && WIDE)}>{children}</span>}
  </>
  if (href) return <a href={href} {...href.startsWith('http') && { target: '_blank', rel: 'noreferrer' }} className={cn(SETTINGS_ROW, wide && 'max-[840px]:flex-wrap', 'cursor-pointer hover:bg-hover focus-visible:bg-hover')}>{body}</a>
  if (onClick) return <Press disabled={disabled} className={cn(SETTINGS_ROW, wide && 'max-[840px]:flex-wrap', 'not-disabled:hover:bg-hover')} onClick={onClick}>{body}</Press>
  return <div className={cn(SETTINGS_ROW, wide && 'max-[840px]:flex-wrap')}>{body}</div>
}

export function Rows({ children }: { children: ReactNode }) {
  return <div className="flex shrink-0 flex-col gap-0.5 empty:hidden phone:gap-0 phone:overflow-hidden phone:rounded-lg phone:border-[0.5px] phone:border-hair phone:bg-card phone:[&>*+*]:relative phone:[&>*+*]:before:absolute phone:[&>*+*]:before:top-0 phone:[&>*+*]:before:right-0 phone:[&>*+*]:before:left-[52px] phone:[&>*+*]:before:h-px phone:[&>*+*]:before:bg-hair phone:[&>*]:rounded-none!">{children}</div>
}

export function ListNote({ children }: { children: ReactNode }) {
  return <p className="m-0 -mt-1 px-2.5 text-caption text-mute phone:px-4">{children}</p>
}

export function Line({ children }: { children: ReactNode }) {
  return <span className="block truncate">{children}</span>
}

export function Bone({ children }: { children: string }) {
  return <span aria-hidden className="rounded bg-soft box-decoration-clone text-transparent select-none">{children}</span>
}

type BoneRow = { icon?: ReactNode; title: string; note?: ReactNode; action?: 'button' | 'field' }

const BONE_ACTIONS = { button: 'h-7 w-16', field: 'h-8 w-[260px] phone:h-11' }

export function SettingsSkeleton({ count = 1, plain, rows = Array<BoneRow>(count).fill({ title: 'Loading name', note: 'Loading this setting’s note', action: plain ? undefined : 'button' }) }: { count?: number; plain?: boolean; rows?: readonly BoneRow[] }) {
  return <div role="status" aria-label="Loading settings" className="flex shrink-0 flex-col"><Rows><BoneRows rows={rows} /></Rows></div>
}

export function BoneRows({ rows }: { rows: readonly BoneRow[] }) {
  return <>{rows.map(({ icon, title, note, action }, index) => <Row key={index} wide={action === 'field'} icon={icon ?? <span className="size-5 rounded-md bg-soft" />} title={icon ? title : <Bone>{title}</Bone>} note={typeof note === 'string' ? <Bone>{note}</Bone> : note}>
      {action && <span data-variant={action} className={cn('rounded-lg bg-soft', BONE_ACTIONS[action])} />}
    </Row>)}</>
}

export function Check({ checked, disabled, onChange, children }: { checked: boolean; disabled?: boolean; onChange: () => void; children: ReactNode }) {
  return <label className={cn('flex items-center gap-2.5 rounded-lg px-2 py-1.5 phone:min-h-14 phone:gap-3 phone:rounded-none phone:px-3.5', disabled ? 'opacity-50' : 'cursor-pointer hover:bg-tint phone:hover:bg-transparent phone:active:bg-tint')}>
    <CheckboxPrimitive.Root checked={checked} disabled={disabled} onCheckedChange={onChange} className="grid size-4 shrink-0 place-items-center rounded-[4px] border border-mid bg-card p-0 data-checked:border-ink data-checked:bg-ink phone:order-last phone:ml-auto phone:size-6 phone:border-0 phone:bg-transparent phone:data-checked:border-0 phone:data-checked:bg-transparent">
      <CheckboxPrimitive.Indicator className="flex text-card phone:text-action"><I icon={Tick02Icon} size={11} className="phone:size-5" /></CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
    {children}
  </label>
}

export function BotCheck({ bot, checked, disabled, onChange }: { bot: { id: string; name: string; instructions: string; about: string }; checked: boolean; disabled?: boolean; onChange: () => void }) {
  return <Check checked={checked} disabled={disabled} onChange={onChange}>
    <Face bot={bot} size={28} />
    <span className="grid min-w-0 leading-tight"><span className="text-sm font-medium">{bot.name}</span>{bot.about && <span className="truncate text-xs text-mute">{bot.about}</span>}</span>
  </Check>
}

const LIST_ROW = { sm: 'h-8 gap-2 phone:h-11', default: 'min-h-10 gap-3 phone:min-h-12', lg: 'min-h-14 gap-3 py-2' }

export function ListRow({ size = 'default', picked, className, ...props }: { size?: keyof typeof LIST_ROW; picked?: boolean } & ComponentProps<typeof Press>) {
  return <Press {...props} className={cn('flex w-full min-w-0 shrink-0 items-center rounded-lg px-2.5 text-sm text-ink hover:bg-hover focus-visible:bg-picked disabled:opacity-50', LIST_ROW[size], picked && 'bg-picked font-medium hover:bg-picked', className)} />
}

export function PickRow({ picked, className, ...props }: { picked: boolean } & ComponentProps<typeof Press>) {
  return <Press aria-pressed={picked} {...props} className={cn('flex min-h-12 w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2 inset-ring hover:bg-hover', picked ? 'bg-tint inset-ring-ink' : 'inset-ring-hair', className)} />
}

export function Hint({ className, ...props }: ComponentProps<'p'>) {
  return <p {...props} className={cn('m-0 text-caption text-mute [&_b]:font-medium [&_b]:text-body [&_code]:font-mono [&_code]:text-xs [&_code]:text-ink', className)} />
}

export function RowValue({ className, ...props }: ComponentProps<'span'>) {
  return <span {...props} className={cn('ml-auto inline-flex min-w-0 items-center gap-1.5 text-sm text-ink', className)} />
}
