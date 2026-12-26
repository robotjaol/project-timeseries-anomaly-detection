import React from 'react';
import { cn } from '../../lib/utils';

interface SegmentedTabsProps<T extends string> {
  value: T;
  onChange: (value: T) => void;
  items: Array<{ value: T; label: string }>;
  className?: string;
}

export function SegmentedTabs<T extends string>({
  value,
  onChange,
  items,
  className,
}: SegmentedTabsProps<T>) {
  return (
    <div
      role="tablist"
      className={cn(
        'inline-flex items-center gap-0.5 rounded-lg bg-surface p-0.5 border border-line/60',
        className
      )}
    >
      {items.map((item) => {
        const active = item.value === value;
        return (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.value)}
            className={cn(
              'whitespace-nowrap shrink-0 rounded-[6px] px-2.5 py-1 text-[11px] font-medium transition-all duration-150 cursor-pointer',
              active
                ? 'bg-panel text-ink shadow-[0_1px_2px_rgba(0,0,0,0.07)] dark:shadow-[0_1px_2px_rgba(0,0,0,0.35)]'
                : 'text-ink-muted hover:text-ink'
            )}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}

export function SectionHeader({
  title,
  description,
  actions,
  className,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('relative z-20 flex flex-wrap items-center justify-between gap-3 pb-0.5', className)}>
      <div className="min-w-0">
        <h2 className="font-display text-[17px] font-semibold tracking-[-0.015em] text-ink leading-snug">
          {title}
        </h2>
        {description && (
          <p className="mt-0.5 text-xs text-ink-muted max-w-3xl leading-relaxed">{description}</p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-1.5 shrink-0">{actions}</div>}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-line-strong bg-panel px-6 py-10 text-center">
      <p className="text-sm font-medium text-ink">{title}</p>
      <p className="mt-1 max-w-md text-xs text-ink-muted">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
