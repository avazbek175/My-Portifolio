import { Check } from 'lucide-react';

import { Reveal } from '@/components/Reveal';
import { SectionHeading } from '@/components/SectionHeading';
import { useSiteContent } from '@/context/ContentContext.hooks';

export const About = () => {
  const { about, tools } = useSiteContent();

  const grouped = tools.reduce<Record<string, typeof tools>>((groups, tool) => {
    const key = tool.category || 'Skills';
    groups[key] = [...(groups[key] ?? []), tool];
    return groups;
  }, {});

  return (
    <section id='about' className='public-section scroll-mt-20'>
      <div className='public-container'>
        <SectionHeading
          eyebrow='About'
          title={about.title}
          description={about.description}
        />

        <div className='mt-14 grid gap-12 lg:grid-cols-2 lg:gap-20'>
          <Reveal>
            <div className='public-prose'>
              {about.bio.map((paragraph, index) => (
                <p key={`bio-${index}`} className='text-base sm:text-lg'>
                  {paragraph}
                </p>
              ))}
            </div>

            {about.highlights.length > 0 && (
              <ul className='mt-10 grid gap-px border border-line bg-line sm:grid-cols-2'>
                {about.highlights.map((highlight, index) => (
                  <li key={`highlight-${index}`} className='flex items-start gap-3 bg-background p-4 text-sm'>
                    <Check className='mt-0.5 size-4 shrink-0 text-brand-text' />
                    <span>{highlight}</span>
                  </li>
                ))}
              </ul>
            )}
          </Reveal>

          <Reveal delay={120}>
            <div className='public-surface p-6 sm:p-8'>
              <p className='public-eyebrow'>
                <span aria-hidden className='h-px w-8 bg-brand-text' />
                Toolkit
              </p>
              <h3 className='public-heading mt-4 text-2xl text-ink'>What I work with</h3>

              {Object.keys(grouped).length === 0 ? (
                <p className='mt-6 text-sm text-ink-muted'>Skills are not available right now.</p>
              ) : (
                <div className='mt-8 space-y-8'>
                  {Object.entries(grouped).map(([category, items]) => (
                    <div key={category}>
                      <p className='text-[0.65rem] font-bold uppercase tracking-[0.2em] text-ink-muted'>
                        {category}
                      </p>
                      <ul className='mt-4 grid grid-cols-2 gap-px bg-line sm:grid-cols-3'>
                        {items.map((tool, toolIndex) => (
                          <li key={`${tool.id}-${toolIndex}`} className='bg-background p-4'>
                            <div className='flex h-9 items-center'>
                              {tool.imgSrc ? (
                                <img
                                  src={tool.imgSrc}
                                  alt=''
                                  loading='lazy'
                                  className='h-7 w-7 object-contain'
                                />
                              ) : (
                                <span className='flex size-7 items-center justify-center border border-line font-display text-xs font-bold text-brand-text'>
                                  {tool.label.charAt(0).toUpperCase()}
                                </span>
                              )}
                            </div>
                            <p className='mt-3 text-sm font-medium text-ink'>{tool.label}</p>
                            {tool.description && (
                              <p className='mt-1 text-xs leading-relaxed text-ink-muted'>
                                {tool.description}
                              </p>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  );
};
