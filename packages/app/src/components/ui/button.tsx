import { Button as ButtonPrimitive } from '@base-ui/react/button'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const BUTTON = "group/button inline-flex shrink-0 items-center justify-center rounded-lg border border-transparent bg-transparent bg-clip-padding text-sm font-medium whitespace-nowrap no-underline transition-[color,background-color,border-color,translate] outline-none select-none active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive dark:aria-invalid:border-destructive/50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4"

const variants = cva('', {
  variants: {
    variant: {
      default: 'bg-primary text-primary-foreground hover:bg-primary-hover focus-visible:bg-primary-hover',
      outline: 'focus-visible:border-mute border-border bg-background hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:border-input dark:bg-input/30 dark:hover:bg-input/50',
      secondary: 'bg-secondary text-secondary-foreground hover:bg-mid focus-visible:bg-mid aria-expanded:bg-secondary aria-expanded:text-secondary-foreground',
      ghost: 'focus-visible:bg-picked hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:hover:bg-muted/50',
      'destructive-ghost': 'text-destructive hover:bg-destructive/10 focus-visible:bg-destructive/10',
      destructive: 'focus-visible:bg-destructive/20 bg-destructive/10 text-destructive hover:bg-destructive/20 dark:bg-destructive/20 dark:hover:bg-destructive/30',
      link: 'h-auto border-0 bg-transparent p-0 text-ink underline-offset-4 hover:underline focus-visible:underline',
      bare: 'focus-visible:underline focus-visible:[&:has(svg)]:bg-ink/15 focus-visible:underline-offset-4 m-0 border-0 bg-transparent p-0 text-left text-inherit',
    },
    size: {
      default: 'h-8 gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2 phone:h-11 phone:px-4',
      xs: "h-6 phone:h-11 phone:min-w-11 gap-1 rounded-md px-2 text-xs in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
      sm: "h-7 gap-1 rounded-md px-2.5 text-[13px] in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3.5 phone:h-11 phone:px-3.5",
      lg: 'h-9 gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2 phone:h-11',
      icon: 'size-8 phone:size-11',
      'icon-xs': "size-6 phone:size-11 rounded-md in-data-[slot=button-group]:rounded-lg [&_svg:not([class*='size-'])]:size-3",
      'icon-sm': 'size-7 rounded-md in-data-[slot=button-group]:rounded-lg phone:size-11',
      'icon-lg': 'size-9 phone:size-11',
    },
  },
  compoundVariants: [
    { variant: 'ghost', size: ['icon', 'icon-sm', 'icon-xs', 'icon-lg'], class: 'text-mute hover:text-ink' },
  ],
  defaultVariants: { variant: 'default', size: 'default' },
})

export type ButtonVariants = VariantProps<typeof variants>

export function buttonVariants({ variant = 'default', size, className }: ButtonVariants & { className?: string } = {}) {
  const plain = variant === 'link' || variant === 'bare'
  return cn(!plain && BUTTON, variants({ variant, size: plain ? null : size ?? 'default' }), className)
}

export function Button({ className, variant, size, ...props }: ButtonPrimitive.Props & ButtonVariants) {
  return <ButtonPrimitive data-slot="button" className={buttonVariants({ variant, size, className: typeof className === 'string' ? className : undefined })} {...props} />
}
