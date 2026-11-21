import { Reveal } from '@/components/Reveal';
import { cn } from '@/lib/utils';

type SectionHeadingProps = {
  eyebrow: string;
  title: string;
  description?: string;
  align?: 'center' | 'start';
  className?: string;
};

export const SectionHeading = ({
  eyebrow,
  title,
  description,
  align = 'start',
  className,
}: SectionHeadingProps) => {
  return (
    <Reveal className={cn('max-w-3xl', align === 'center' && 'mx-auto text-center', className)}>
      <p className={cn('public-eyebrow', align === 'center' && 'justify-center')}>
        <span aria-hidden className='h-px w-8 bg-brand-text' />
        {eyebrow}
      </p>
      <h2 className='public-heading mt-5 text-3xl text-ink sm:text-5xl'>{title}</h2>
      {description && (
        <p
          className={cn(
            'mt-5 max-w-2xl text-sm leading-relaxed text-ink-muted sm:text-base',
            align === 'center' && 'mx-auto',
          )}
        >
          {description}
        </p>
      )}
    </Reveal>
  );
};
