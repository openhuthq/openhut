import type { ReactNode } from 'react'
import { CheckmarkCircle02Icon } from '@hugeicons/core-free-icons'
import { FieldError } from '@/components/ui/field'
import { I } from '@/components/ui/icon'

export function Field({ label, error, children }: { label: string; error?: string; children: ReactNode }) {
  return <label className="flex flex-col gap-1.5"><span className="text-xs font-medium text-mute">{label}</span>{children}{error && <FieldError>{error}</FieldError>}</label>
}

export function Success({ children }: { children: string }) {
  return <div className="flex animate-grow items-center gap-2 rounded-lg bg-success-subtle px-3 py-2.5 text-caption font-medium text-success-foreground"><I icon={CheckmarkCircle02Icon} size={15} />{children}</div>
}
