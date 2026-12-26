import React, { useEffect, useRef } from 'react';
import * as echarts from 'echarts';
import type { ECharts, EChartsOption } from 'echarts';

export interface ChartThemeTokens {
  isDark: boolean;
  text: string;
  muted: string;
  grid: string;
  axis: string;
  panel: string;
  border: string;
  accent: string;
  good: string;
  warn: string;
  crit: string;
}

export function getChartTheme(theme: 'light' | 'dark'): ChartThemeTokens {
  const isDark = theme === 'dark';
  return {
    isDark,
    text: isDark ? '#e6edf3' : '#141923',
    muted: isDark ? '#8b949e' : '#556070',
    grid: isDark ? 'rgba(139, 148, 158, 0.14)' : 'rgba(20, 25, 35, 0.08)',
    axis: isDark ? '#303b4d' : '#cfd6e2',
    panel: isDark ? '#131922' : '#ffffff',
    border: isDark ? '#27303f' : '#e0e4ec',
    accent: isDark ? '#3b82f6' : '#1d4ed8',
    good: isDark ? '#34d399' : '#047857',
    warn: isDark ? '#fbbf24' : '#b45309',
    crit: isDark ? '#fb7185' : '#be123c',
  };
}

interface EChartWrapperProps {
  option: EChartsOption;
  className?: string;
  style?: React.CSSProperties;
  group?: string;
  onPointClick?: (params: unknown) => void;
  testId?: string;
  notMerge?: boolean;
}

export const EChartWrapper: React.FC<EChartWrapperProps> = ({
  option,
  className,
  style,
  group,
  onPointClick,
  testId,
  notMerge = true,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<ECharts | null>(null);
  const clickHandlerRef = useRef(onPointClick);
  clickHandlerRef.current = onPointClick;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const chart = echarts.init(el, undefined, { renderer: 'canvas' });
    chartRef.current = chart;
    if (group) {
      chart.group = group;
      echarts.connect(group);
    }

    const handleClick = (params: unknown) => {
      clickHandlerRef.current?.(params);
    };
    chart.on('click', handleClick);

    const observer = new ResizeObserver(() => {
      if (chartRef.current && !chartRef.current.isDisposed()) {
        chartRef.current.resize();
      }
    });
    observer.observe(el);

    return () => {
      observer.disconnect();
      chart.off('click', handleClick);
      chart.dispose();
      chartRef.current = null;
    };
  }, [group]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || chart.isDisposed()) return;
    chart.setOption(option, { notMerge, lazyUpdate: true });
  }, [option, notMerge]);

  return (
    <div
      ref={containerRef}
      data-testid={testId}
      className={className}
      style={{ minHeight: 160, width: '100%', ...style }}
    />
  );
};
