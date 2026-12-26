import React, { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { cn } from '../../lib/utils';

interface DisclosurePanelProps {
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  rightSlot?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
}

export const DisclosurePanel: React.FC<DisclosurePanelProps> = ({
  title,
  subtitle,
  icon,
  defaultOpen = false,
  open: controlledOpen,
  onOpenChange,
  rightSlot,
  children,
  className,
  bodyClassName,
}) => {
  const [internalOpen, setInternalOpen] = useState(defaultOpen);
  const isControlled = controlledOpen !== undefined;
  const isOpen = isControlled ? controlledOpen : internalOpen;

  const toggle = () => {
    const next = !isOpen;
    if (!isControlled) setInternalOpen(next);
    onOpenChange?.(next);
  };

  return (
    <div
      className={cn(
        'rounded-xl border border-line/75 bg-panel transition-colors overflow-hidden',
        className
      )}
    >
      <div className="flex items-center justify-between gap-2 px-4 py-2.5 min-h-[42px]">
        <button
          type="button"
          onClick={toggle}
          aria-expanded={isOpen}
          className="flex flex-1 items-center gap-2 text-left min-w-0 cursor-pointer group tap-press"
        >
          <span className="text-ink-subtle group-hover:text-ink transition-transform duration-150 shrink-0">
            {isOpen ? (
              <ChevronDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" />
            )}
          </span>
          {icon && (
            <span className="text-ink-muted group-hover:text-ink transition-colors shrink-0">
              {icon}
            </span>
          )}
          <span className="text-xs font-medium text-ink truncate">{title}</span>
          {subtitle && (
            <span className="hidden sm:inline text-[11px] text-ink-subtle truncate">
              · {subtitle}
            </span>
          )}
        </button>
        {rightSlot && <div className="flex items-center gap-1.5 shrink-0">{rightSlot}</div>}
      </div>

      {isOpen && (
        <div className={cn('border-t border-line/65 px-4 py-3.5 anim-panel-body', bodyClassName)}>
          {children}
        </div>
      )}
    </div>
  );
};

interface IconToggleButtonProps {
  active?: boolean;
  label: string;
  onClick: () => void;
  children: React.ReactNode;
  className?: string;
}

export const IconToggleButton: React.FC<IconToggleButtonProps> = ({
  active,
  label,
  onClick,
  children,
  className,
}) => (
  <button
    type="button"
    onClick={onClick}
    title={label}
    aria-label={label}
    aria-pressed={active}
    className={cn(
      'inline-flex h-8 w-8 items-center justify-center rounded-md cursor-pointer shrink-0 tap-press',
      active
        ? 'bg-accent-soft text-accent'
        : 'text-ink-muted hover:bg-surface hover:text-ink',
      className
    )}
  >
    {children}
  </button>
);
