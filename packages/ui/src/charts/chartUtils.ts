import { useCallback, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';

export type ChartMetric = 'tokens' | 'cost' | 'sessions' | 'turns';
export type TokenSeriesKey = 'cacheRead' | 'input' | 'output';
export type TokenSeriesState = Record<TokenSeriesKey, boolean>;
export type ModelBarMetric = 'tokens' | 'cost' | 'cacheRate';

export const DEFAULT_TOKEN_SERIES: TokenSeriesState = {
  cacheRead: true,
  input: true,
  output: true,
};

export function useContainerWidth(defaultWidth = 640): [RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(defaultWidth);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const next = Math.floor(el.getBoundingClientRect().width);
      if (next > 0) setWidth(next);
    };
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const obs = new ResizeObserver(update);
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  return [ref, width];
}

export function niceMax(value: number): number {
  if (value <= 0) return 1;
  const exp = Math.floor(Math.log10(value));
  const frac = value / 10 ** exp;
  let nice = 10;
  if (frac <= 1) nice = 1;
  else if (frac <= 2) nice = 2;
  else if (frac <= 5) nice = 5;
  return nice * 10 ** exp;
}

export function visibleTokenTotal(
  tokens: { input: number; cacheRead: number; output: number },
  visible: TokenSeriesState,
): number {
  let sum = 0;
  if (visible.cacheRead) sum += tokens.cacheRead;
  if (visible.input) sum += tokens.input;
  if (visible.output) sum += tokens.output;
  return sum;
}

export function movingAverage(values: number[], window: number): number[] {
  const size = Math.max(1, Math.floor(window));
  return values.map((_, i) => {
    const start = Math.max(0, i - size + 1);
    let sum = 0;
    for (let j = start; j <= i; j += 1) {
      sum += values[j] ?? 0;
    }
    return sum / (i - start + 1);
  });
}

export function cumulativeSum(values: number[]): number[] {
  let total = 0;
  return values.map((v) => {
    total += v;
    return total;
  });
}

export function svgLinePath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return '';
  return points
    .map((pt, i) => `${i === 0 ? 'M' : 'L'}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`)
    .join(' ');
}

export function monotoneSplinePath(points: Array<{ x: number; y: number }>): string {
  const n = points.length;
  if (n === 0) return '';
  if (n === 1) return `M${points[0]!.x.toFixed(1)},${points[0]!.y.toFixed(1)}`;
  if (n === 2) return svgLinePath(points);

  const dx: number[] = [];
  const dy: number[] = [];
  const m: number[] = [];
  for (let i = 0; i < n - 1; i += 1) {
    const p0 = points[i]!;
    const p1 = points[i + 1]!;
    const dxi = p1.x - p0.x || 1;
    const dyi = p1.y - p0.y;
    dx.push(dxi);
    dy.push(dyi);
    m.push(dyi / dxi);
  }

  const t: number[] = new Array(n).fill(0);
  t[0] = m[0]!;
  t[n - 1] = m[n - 2]!;
  for (let i = 1; i < n - 1; i += 1) {
    if (m[i - 1]! * m[i]! <= 0) {
      t[i] = 0;
    } else {
      t[i] = (m[i - 1]! + m[i]!) / 2;
    }
  }

  for (let i = 0; i < n - 1; i += 1) {
    if (m[i] === 0) {
      t[i] = 0;
      t[i + 1] = 0;
    } else {
      const a = t[i]! / m[i]!;
      const b = t[i + 1]! / m[i]!;
      const h = Math.hypot(a, b);
      if (h > 3) {
        const s = 3 / h;
        t[i] = s * a * m[i]!;
        t[i + 1] = s * b * m[i]!;
      }
    }
  }

  let d = `M${points[0]!.x.toFixed(1)},${points[0]!.y.toFixed(1)}`;
  for (let i = 0; i < n - 1; i += 1) {
    const p0 = points[i]!;
    const p1 = points[i + 1]!;
    const h = dx[i]!;
    const c1x = p0.x + h / 3;
    const c1y = p0.y + (t[i]! * h) / 3;
    const c2x = p1.x - h / 3;
    const c2y = p1.y - (t[i + 1]! * h) / 3;
    d += ` C${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${p1.x.toFixed(1)},${p1.y.toFixed(1)}`;
  }
  return d;
}

export function useTokenSeriesToggle(): [TokenSeriesState, (key: TokenSeriesKey) => void] {
  const [visible, setVisible] = useState<TokenSeriesState>(DEFAULT_TOKEN_SERIES);

  const toggle = useCallback((key: TokenSeriesKey) => {
    setVisible((prev) => {
      const nextValue = !prev[key];
      if (!nextValue) {
        const activeCount =
          Number(prev.cacheRead) + Number(prev.input) + Number(prev.output);
        if (activeCount <= 1) return prev;
      }
      return { ...prev, [key]: nextValue };
    });
  }, []);

  return [visible, toggle];
}
