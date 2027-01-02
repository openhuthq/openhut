import type { ComponentProps } from 'react'
import { Button as ButtonPrimitive } from '@base-ui/react/button'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const button = cva("relative inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-transparent bg-transparent bg-clip-padding font-medium whitespace-nowrap no-underline transition-[color,background-color,border-color,translate] outline-none select-none active:not-aria-[haspopup]:translate-y-px focus-visible:underline focus-visible:underline-offset-4 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'],[width])]:size-4", {
  variants: {
    variant: {
      default: 'bg-primary text-primary-foreground hover:bg-primary-hover focus-visible:bg-primary-hover',
      secondary: 'bg-soft text-ink hover:bg-mid focus-visible:bg-mid',
      ghost: 'text-ink hover:bg-soft focus-visible:bg-picked aria-expanded:bg-soft data-popup-open:bg-soft',
      destructive: 'bg-destructive/10 text-destructive hover:bg-destructive/20 focus-visible:bg-destructive/20',
      'destructive-ghost': 'text-destructive hover:bg-destructive/10 focus-visible:bg-destructive/10',
      float: 'border-[0.5px] border-hair bg-card text-ink shadow-lift hover:bg-[color-mix(in_oklch,var(--card),var(--ink)_4%)] focus-visible:bg-[color-mix(in_oklch,var(--card),var(--ink)_8%)] phone:border-transparent phone:shadow-float dark:phone:bg-white/9 dark:phone:inset-ring-[0.5px] dark:phone:inset-ring-white/12',
      field: 'justify-between border-input bg-card text-left font-normal text-ink hover:bg-hover focus-visible:border-mute-2 aria-expanded:border-mute-2 aria-expanded:bg-hover',
      outline: 'border-input bg-card text-ink hover:bg-hover focus-visible:border-mute-2',
      link: 'border-0 text-ink underline-offset-4 hover:underline',
      action: 'text-action hover:bg-soft focus-visible:bg-picked',
      quiet: 'border-0 text-mute hover:text-ink focus-visible:text-ink',
    },
    size: {
      xs: 'h-7 px-2.5 text-caption phone:h-8 phone:px-3',
      sm: 'h-7 px-2.5 text-caption phone:h-11 phone:min-w-11 phone:px-3',
      default: 'h-8 px-2.5 text-sm phone:h-11 phone:px-4',
      block: 'h-10 w-full px-4 text-sm phone:h-11 phone:text-base',
      entry: 'h-10 w-full gap-2.5 px-5 text-base phone:h-12',
      text: 'px-0 text-caption',
      'icon-xs': 'size-5 rounded-[5px]',
      'icon-tight': 'size-7 rounded-md',
      'icon-sm': 'size-7 rounded-md phone:size-11',
      icon: 'size-8 phone:size-11',
    },
    round: { true: 'rounded-full' },
  },
  compoundVariants: [
    { variant: 'ghost', size: ['icon', 'icon-sm', 'icon-tight', 'icon-xs'], class: 'text-mute hover:text-ink aria-pressed:bg-picked aria-pressed:text-ink' },
    { variant: 'float', round: true, class: 'shadow-pop' },
    { variant: 'quiet', size: 'xs', class: 'px-1.5 phone:px-1.5' },
  ],
})

export type ButtonVariants = VariantProps<typeof button>
type Pressed = Omit<ButtonPrimitive.Props, 'className'> & { href?: undefined }
type Linked = ComponentProps<'a'> & { href: string }

export function Button({ className, variant = 'default', size, round, ...props }: ButtonVariants & { className?: string } & (Pressed | Linked)) {
  const look = cn(button({ variant, size: size ?? (variant === 'link' || variant === 'quiet' ? 'text' : 'default'), round }), className)
  if (props.href !== undefined) return <a data-slot="button" data-variant={variant} data-size={size} {...props} className={look} />
  return <ButtonPrimitive type="button" data-slot="button" data-variant={variant} data-size={size} {...props} className={look} />
}

export function ButtonRow({ className, ...props }: ComponentProps<'div'>) {
  return <div {...props} className={cn('-ml-2.5 flex min-w-0 flex-wrap items-center gap-y-1.5 phone:-ml-3 [&>:not([data-variant=quiet])]:ml-2.5 phone:[&>:not([data-variant=quiet])]:ml-3', className)} />
}

export function Press({ className, ...props }: Omit<ButtonPrimitive.Props, 'className'> & { className?: string }) {
  return <ButtonPrimitive type="button" data-slot="button" {...props} className={cn('m-0 border-0 bg-transparent p-0 text-left text-inherit outline-none focus-visible:[&:not(:has(svg))]:underline focus-visible:underline-offset-4 focus-visible:[&:has(svg)]:bg-ink/15', className)} />
}
