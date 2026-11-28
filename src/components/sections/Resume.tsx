import type { ReactNode } from 'react';
import { Briefcase, GraduationCap, ArrowUpRight } from 'lucide-react';

import { Reveal } from '@/components/Reveal';
import { SectionHeading } from '@/components/SectionHeading';
import { useSiteContent } from '@/context/ContentContext.hooks';
import type { ExperienceType } from '@/types';

type TimelineProps = {
  title: string;
  icon: ReactNode;
  items: ExperienceType[];
  emptyLabel: string;
};

const Timeline = ({ title, icon, items, emptyLabel }: TimelineProps) => (
  <div className='public-surface h-full p-6 sm:p-8'>
    <div className='flex items-center gap-3'>
      <span className='flex size-10 items-center justify-center border border-line text-brand-text'>
        {icon}
      </span>
      <h3 className='font-display text-lg font-bold uppercase tracking-[0.12em] text-ink'>
        {title}
      </h3>
    </div>

    {items.length === 0 ? (
      <p className='mt-8 text-sm text-ink-muted'>{emptyLabel}</p>
    ) : (
      <ol className='mt-10 space-y-9'>
        {items.map((item, index) => (
          <li key={`${item.id}-${index}`} className='relative border-l border-line pl-7'>
            <span
              aria-hidden
              className='absolute -left-[5px] top-1.5 size-2.5 border border-brand-text bg-background'
            />
            {item.year && (
              <p className='text-[0.65rem] font-bold uppercase tracking-[0.18em] text-brand-text'>
                {item.year}
              </p>
            )}
            <h4 className='mt-2 font-display text-lg font-bold text-ink'>{item.title}</h4>
            <p className='mt-1 text-sm text-ink-muted'>{item.institute}</p>
            {item.desc && <p className='mt-3 text-sm leading-relaxed text-ink-muted'>{item.desc}</p>}
            {item.link && /^https:\/\//i.test(item.link) && (
              <a
                href={item.link}
                target='_blank'
                rel='noreferrer noopener'
                className='public-link mt-3 inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.14em] text-ink-muted'
              >
                Visit
                <ArrowUpRight className='size-3.5' />
              </a>
            )}
          </li>
        ))}
      </ol>
    )}
  </div>
);

export const Resume = () => {
  const { education, experience } = useSiteContent();

  return (
    <section id='resume' className='public-section scroll-mt-20'>
      <div className='public-container'>
        <SectionHeading
          eyebrow='Journey'
          title='Background.'
          description='Education and experience that inform how I approach each project.'
        />

        <div className='mt-14 grid gap-5 lg:grid-cols-2'>
          <Reveal>
            <Timeline
              title='Education'
              icon={<GraduationCap className='size-5' />}
              items={education}
              emptyLabel='Education details are not available right now.'
            />
          </Reveal>
          <Reveal delay={120}>
            <Timeline
              title='Experience'
              icon={<Briefcase className='size-5' />}
              items={experience}
              emptyLabel='Experience details are not available right now.'
            />
          </Reveal>
        </div>
      </div>
    </section>
  );
};
