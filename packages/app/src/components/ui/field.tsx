import { useId, type ComponentProps, type ReactNode } from 'react'
import { CancelCircleIcon } from '@hugeicons/core-free-icons'
import { I } from '@/components/ui/icon'
import { cn } from '@/lib/utils'

function FieldSet({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="field" className={cn('flex flex-col gap-1.5', className)} {...props} />
}

function FieldLabel({ className, strong = false, ...props }: ComponentProps<'label'> & { strong?: boolean }) {
  return <label className={cn(strong && 'text-sm font-medium', 'phone:text-caption phone:font-normal phone:text-mute', className)} {...props} />
}

function FieldDescription({ className, ...props }: ComponentProps<'span'>) {
  return <span className={cn('text-xs text-mute', className)} {...props} />
}

export function FieldError({ id, children }: { id?: string; children: ReactNode }) {
  return <span id={id} role="alert" className="flex items-start gap-1.5 text-xs text-ink"><span className="grid h-lh shrink-0 place-items-center text-fail"><I icon={CancelCircleIcon} size={12} /></span><span className="min-w-0 wrap-anywhere">{children}</span></span>
}

export function Field({ label, hint, error, strong, className, children }: {
  label: ReactNode
  hint?: ReactNode
  error?: string
  strong?: boolean
  className?: string
  children: (control: { id: string; 'aria-describedby'?: string; 'aria-invalid'?: true }) => ReactNode
}) {
  const id = useId()
  const noteId = `${id}-note`
  const described = error || hint ? noteId : undefined
  return <FieldSet className={className}>
    <FieldLabel htmlFor={id} strong={strong}>{label}</FieldLabel>
    {children({ id, 'aria-describedby': described, 'aria-invalid': error ? true : undefined })}
    {error && <FieldError id={noteId}>{error}</FieldError>}
    {!error && hint && <FieldDescription id={noteId}>{hint}</FieldDescription>}
  </FieldSet>
}
