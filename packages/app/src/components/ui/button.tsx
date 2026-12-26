import type { ComponentProps } from 'react'
import { Button as ButtonPrimitive } from '@base-ui/react/button'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const button = cva("relative inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-transparent bg-transparent bg-clip-padding font-medium whitespace-nowrap no-underline transition-[color,background-color,border-color,translate] outline-none select-none active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4", {
  variants: {
    variant: {
      default: 'bg-primary text-primary-foreground hover:bg-primary-hover focus-visible:bg-primary-hover',
      ink: 'bg-ink text-canvas hover:bg-ink/85 focus-visible:bg-ink/85',
      secondary: 'bg-soft text-ink hover:bg-mid focus-visible:bg-mid',
      ghost: 'text-ink hover:bg-soft focus-visible:bg-picked aria-expanded:bg-soft data-popup-open:bg-soft',
      destructive: 'bg-destructive/10 text-destructive hover:bg-destructive/20 focus-visible:bg-destructive/20 dark:bg-destructive/20 dark:hover:bg-destructive/30',
      'destructive-ghost': 'text-destructive hover:bg-destructive/10 focus-visible:bg-destructive/10',
      success: 'bg-tone-green text-white disabled:opacity-100',
      float: 'border-[0.5px] border-hair bg-card text-ink shadow-lift hover:bg-[color-mix(in_oklch,var(--card),var(--ink)_4%)] focus-visible:bg-[color-mix(in_oklch,var(--card),var(--ink)_8%)] phone:border-transparent phone:shadow-float dark:phone:bg-white/9 dark:phone:inset-ring-[0.5px] dark:phone:inset-ring-white/12',
      field: 'justify-between border-input bg-card text-left font-normal text-ink hover:bg-hover focus-visible:border-mute-2 aria-expanded:border-mute-2 aria-expanded:bg-hover',
      outline: 'border-input bg-card text-ink hover:bg-hover focus-visible:border-mute-2',
      link: 'border-0 text-ink underline-offset-4 hover:underline focus-visible:underline',
      action: 'text-action hover:bg-soft focus-visible:bg-picked',
      quiet: 'border-0 text-mute hover:text-ink focus-visible:text-ink focus-visible:underline',
    },
    size: {
      xs: 'h-7 px-2.5 text-caption phone:h-8 phone:px-3',
      sm: 'h-7 px-2.5 text-caption phone:h-11 phone:min-w-11 phone:px-3',
      default: 'h-8 px-2.5 text-sm phone:h-11 phone:px-4',
      block: 'h-10 w-full px-4 text-sm phone:h-11 phone:text-base',
      entry: 'h-12 w-full gap-2.5 rounded-[10px] px-5 text-base',
      text: 'px-0 text-caption',
      'icon-xs': 'size-5 rounded-[5px]',
      'icon-tight': 'size-7 rounded-md',
      'icon-sm': 'size-7 rounded-md phone:size-11',
      icon: 'size-8 phone:size-11',
    },
    round: { true: 'rounded-full' },
    tint: { true: 'phone:-mr-1 phone:bg-transparent phone:px-1 phone:text-[16px] phone:font-normal phone:text-action phone:hover:bg-transparent' },
  },
  compoundVariants: [
    { variant: 'ghost', size: ['icon', 'icon-sm', 'icon-tight', 'icon-xs'], class: 'text-mute hover:text-ink aria-pressed:bg-picked aria-pressed:text-ink' },
    { variant: 'quiet', size: 'xs', class: 'px-1.5 phone:px-1.5' },
  ],
})

export type ButtonVariants = VariantProps<typeof button>
type Pressed = Omit<ButtonPrimitive.Props, 'className'> & { href?: undefined }
type Linked = ComponentProps<'a'> & { href: string }

export function Button({ className, variant = 'default', size, round, tint, ...props }: ButtonVariants & { className?: string } & (Pressed | Linked)) {
  const look = cn(button({ variant, size: size ?? (variant === 'link' || variant === 'quiet' ? 'text' : 'default'), round, tint }), className)
  if (props.href !== undefined) return <a data-slot="button" {...props} className={look} />
  return <ButtonPrimitive type="button" data-slot="button" {...props} className={look} />
}

export function Press({ className, ...props }: Omit<ButtonPrimitive.Props, 'className'> & { className?: string }) {
  return <ButtonPrimitive type="button" data-slot="button" {...props} className={cn('m-0 border-0 bg-transparent p-0 text-left text-inherit outline-none focus-visible:underline focus-visible:underline-offset-4 focus-visible:[&:has(svg)]:bg-ink/15', className)} />
}
