import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

type RevealProps = {
  children: ReactNode;
  className?: string;
  delay?: number;
};

const pending = new Map<Element, () => void>();
let sharedObserver: IntersectionObserver | null = null;

const getObserver = (): IntersectionObserver | null => {
  if (sharedObserver) return sharedObserver;
  if (typeof window === 'undefined' || !('IntersectionObserver' in window)) return null;

  sharedObserver = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        pending.get(entry.target)?.();
        pending.delete(entry.target);
        sharedObserver?.unobserve(entry.target);
      });
      if (pending.size === 0) {
        sharedObserver?.disconnect();
        sharedObserver = null;
      }
    },
    { threshold: 0.12, rootMargin: '0px 0px -48px 0px' },
  );
  return sharedObserver;
};

const shouldStartVisible = (): boolean => {
  if (typeof window === 'undefined') return false;
  if ('IntersectionObserver' in window === false) return true;
  return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
};

export const Reveal = ({ children, className, delay = 0 }: RevealProps) => {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(shouldStartVisible);

  useEffect(() => {
    const element = ref.current;
    if (!element || visible) return;

    const observer = getObserver();
    if (!observer) return;

    const reveal = () => setVisible(true);
    pending.set(element, reveal);
    observer.observe(element);

    return () => {
      pending.delete(element);
      observer.unobserve(element);
    };
  }, [visible]);

  return (
    <div
      ref={ref}
      data-reveal={visible ? undefined : 'pending'}
      style={{ transitionDelay: `${delay}ms` }}
      className={cn(
        'transition-[opacity,transform] duration-700 ease-out motion-reduce:transition-none',
        visible ? 'translate-y-0 opacity-100' : 'translate-y-6 opacity-0',
        className,
      )}
    >
      {children}
    </div>
  );
};
