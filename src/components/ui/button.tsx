import React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg text-xs font-medium tap-press disabled:pointer-events-none disabled:opacity-45 cursor-pointer',
  {
    variants: {
      variant: {
        default: 'bg-accent text-white shadow-[0_1px_1px_rgba(0,0,0,0.08)] hover:bg-accent-hover',
        secondary: 'bg-surface text-ink hover:bg-surface-hover',
        outline: 'border border-line-strong/75 bg-panel text-ink hover:bg-surface',
        ghost: 'text-ink-muted hover:bg-surface hover:text-ink',
        destructive: 'bg-crit text-white shadow-[0_1px_1px_rgba(0,0,0,0.08)] hover:opacity-90',
      },
      size: {
        sm: 'h-7 px-2.5 text-[11px]',
        default: 'h-8 px-3 text-xs',
        lg: 'h-9 px-4 text-xs',
        icon: 'h-8 w-8',
        'icon-sm': 'h-7 w-7',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, type = 'button', ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
);
Button.displayName = 'Button';
