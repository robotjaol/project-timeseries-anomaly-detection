import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { cn } from '../../lib/utils';
import { BrandMark } from './BrandMark';

interface BootSplashProps {
  onDone: () => void;
  durationMs?: number;
}

export const BootSplash: React.FC<BootSplashProps> = ({ onDone, durationMs = 460 }) => {
  const [phase, setPhase] = useState<'loading' | 'leaving'>('loading');

  useEffect(() => {
    const leaveTimer = window.setTimeout(() => setPhase('leaving'), durationMs);
    const doneTimer = window.setTimeout(() => onDone(), durationMs + 220);
    return () => {
      window.clearTimeout(leaveTimer);
      window.clearTimeout(doneTimer);
    };
  }, [durationMs, onDone]);

  return (
    <div
      role="status"
      aria-label="Loading SigLab Workbench"
      className={cn(
        'fixed inset-0 z-50 flex flex-col items-center justify-center bg-canvas transition-opacity duration-200 ease-out',
        phase === 'leaving' ? 'opacity-0 pointer-events-none' : 'opacity-100'
      )}
    >
      <div className="flex flex-col items-center gap-4 anim-pop">
        <div className="flex items-center gap-2.5">
          <BrandMark className="h-7 w-7 shadow-sm rounded-[8px]" />
          <span className="font-display text-xl font-semibold tracking-tight text-ink">
            SigLab
          </span>
        </div>
        <div className="h-[2px] w-40 overflow-hidden rounded-full bg-line">
          <div
            className="h-full origin-left rounded-full bg-accent transition-transform ease-out"
            style={{
              transitionDuration: `${durationMs}ms`,
              transform: phase === 'loading' ? 'scaleX(0.92)' : 'scaleX(1)',
            }}
          />
        </div>
      </div>
    </div>
  );
};

interface ViewSkeletonProps {
  className?: string;
}

export const ViewSkeleton: React.FC<ViewSkeletonProps> = ({ className }) => (
  <div className={cn('flex flex-col gap-3 p-4 lg:p-5 anim-fade', className)} aria-hidden="true">
    <div className="flex items-center justify-between gap-4">
      <div className="space-y-2">
        <div className="h-5 w-44 rounded bg-surface animate-pulse" />
        <div className="h-3 w-72 max-w-[60vw] rounded bg-surface animate-pulse" />
      </div>
      <div className="flex items-center gap-2">
        <div className="h-8 w-24 rounded-md bg-surface animate-pulse" />
        <div className="h-8 w-8 rounded-md bg-surface animate-pulse" />
      </div>
    </div>
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
      <div className="h-16 rounded-lg border border-line/70 bg-panel animate-pulse" />
      <div className="h-16 rounded-lg border border-line/70 bg-panel animate-pulse" />
      <div className="h-16 rounded-lg border border-line/70 bg-panel animate-pulse" />
      <div className="h-16 rounded-lg border border-line/70 bg-panel animate-pulse" />
    </div>
    <div className="h-[340px] rounded-xl border border-line/70 bg-panel p-4 flex flex-col justify-between animate-pulse">
      <div className="flex items-center gap-3">
        <div className="h-3 w-20 rounded bg-surface" />
        <div className="h-3 w-16 rounded bg-surface" />
        <div className="h-3 w-16 rounded bg-surface" />
      </div>
      <div className="h-56 w-full rounded bg-surface/60" />
    </div>
  </div>
);

interface ChartFocusModalProps {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
}

export const ChartFocusModal: React.FC<ChartFocusModalProps> = ({
  open,
  title,
  subtitle,
  onClose,
  children,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    const resizeTimer = window.setTimeout(() => {
      window.dispatchEvent(new Event('resize'));
    }, 240);
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(resizeTimer);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-3 sm:p-6 anim-fade"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className="flex h-[82vh] w-full max-w-[1400px] flex-col rounded-xl border border-line bg-panel shadow-2xl overflow-hidden anim-focus-zoom"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3 shrink-0">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-ink truncate">{title}</h2>
            {subtitle && (
              <p className="text-[11px] text-ink-muted truncate">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Exit focus mode"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-ink-muted hover:bg-surface hover:text-ink cursor-pointer tap-press shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 min-h-0 p-4">{children}</div>
      </div>
    </div>
  );
};
