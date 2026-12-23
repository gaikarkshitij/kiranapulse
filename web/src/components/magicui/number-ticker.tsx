'use client';

import { useEffect, useRef, type ComponentPropsWithoutRef } from 'react';
import { useInView, useMotionValue, useReducedMotion, useSpring } from 'motion/react';
import { cn } from '@/lib/utils';

export interface NumberTickerProps extends ComponentPropsWithoutRef<'span'> {
  value: number;
  startValue?: number;
  direction?: 'up' | 'down';
  delay?: number;
  decimalPlaces?: number;
  locale?: string;
  prefix?: string;
  suffix?: string;
}

/**
 * Adapted from Magic UI's NumberTicker (github.com/magicuidesign/magicui)
 * tuned for Operate-mode POS/ledger velocity with Indian en-IN formatting
 * and full prefers-reduced-motion compliance.
 */
export function NumberTicker({
  value,
  startValue,
  direction = 'up',
  delay = 0,
  className,
  decimalPlaces = 0,
  locale = 'en-IN',
  prefix = '',
  suffix = '',
  ...props
}: NumberTickerProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const prefersReduced = useReducedMotion();
  const safeVal = Number.isFinite(value) ? value : 0;
  const initial = startValue ?? (prefersReduced ? safeVal : 0);

  const motionValue = useMotionValue(direction === 'down' ? safeVal : initial);
  const springValue = useSpring(motionValue, {
    stiffness: 260,
    damping: 32,
    mass: 0.6,
  });
  const isInView = useInView(ref, { once: true, margin: '0px' });

  const formatNum = (n: number) => {
    const fixed = Number(n.toFixed(decimalPlaces));
    const formatted = Intl.NumberFormat(locale, {
      minimumFractionDigits: decimalPlaces,
      maximumFractionDigits: decimalPlaces,
    }).format(Object.is(fixed, -0) ? 0 : fixed);
    return `${prefix}${formatted}${suffix}`;
  };

  useEffect(() => {
    if (prefersReduced) {
      motionValue.jump(safeVal);
      if (ref.current) {
        ref.current.textContent = formatNum(safeVal);
      }
      return;
    }
    if (!isInView) return;
    const target = direction === 'down' ? initial : safeVal;
    if (delay <= 0) {
      motionValue.set(target);
      return;
    }
    const timer = setTimeout(() => {
      motionValue.set(target);
    }, delay * 1000);
    return () => clearTimeout(timer);
  }, [motionValue, isInView, delay, safeVal, direction, initial, prefersReduced]);

  useEffect(() => {
    if (prefersReduced) return;
    return springValue.on('change', (latest) => {
      if (ref.current) {
        ref.current.textContent = formatNum(latest);
      }
    });
  }, [springValue, decimalPlaces, locale, prefix, suffix, prefersReduced]);

  return (
    <span
      ref={ref}
      className={cn('inline-block tabular-nums', className)}
      {...props}
    >
      {formatNum(prefersReduced ? safeVal : initial)}
    </span>
  );
}
