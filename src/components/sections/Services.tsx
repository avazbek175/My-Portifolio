import { ArrowUpRight } from 'lucide-react';

import { Reveal } from '@/components/Reveal';
import { SectionHeading } from '@/components/SectionHeading';
import { useSiteContent } from '@/context/ContentContext.hooks';

export const Services = () => {
  const { services } = useSiteContent();

  return (
    <section id='services' className='public-section scroll-mt-20'>
      <div className='public-container'>
        <SectionHeading
          eyebrow='Services'
          title='What I can do.'
          description='Design and development support, shaped around the needs of each project.'
        />

        {services.length === 0 ? (
          <p className='mt-12 max-w-xl text-ink-muted'>
            Services are not available right now.
          </p>
        ) : (
          <div className='mt-14 grid gap-px border border-line bg-line md:grid-cols-2 lg:grid-cols-3'>
            {services.map((service, index) => (
              <Reveal key={`${service.id}-${index}`} delay={index * 70}>
                <article className='group flex h-full flex-col bg-background p-7'>
                  <div className='flex items-center justify-between'>
                    <span className='text-brand-text [&_svg]:size-6'>{service.icon}</span>
                    <span className='font-display text-sm font-bold text-ink-muted'>
                      {String(index + 1).padStart(2, '0')}
                    </span>
                  </div>

                  <h3 className='public-heading mt-8 text-2xl text-ink transition-colors group-hover:text-brand-text'>
                    {service.title}
                  </h3>
                  <p className='mt-4 flex-1 text-sm leading-relaxed text-ink-muted'>
                    {service.desc}
                  </p>

                  {service.meta && (
                    <p className='mt-8 border-t border-line pt-4 text-xs font-bold uppercase tracking-[0.16em] text-brand-text'>
                      {service.meta}
                    </p>
                  )}
                </article>
              </Reveal>
            ))}

            <Reveal delay={services.length * 70}>
              <a
                href='#contact'
                className='group flex h-full flex-col justify-between bg-brand p-7 text-brand-ink'
              >
                <div>
                  <p className='text-[0.65rem] font-bold uppercase tracking-[0.2em]'>
                    Start a conversation
                  </p>
                  <p className='public-heading mt-8 text-2xl'>Have something in mind?</p>
                </div>
                <ArrowUpRight className='size-6 transition-transform group-hover:translate-x-1 group-hover:-translate-y-1' />
              </a>
            </Reveal>
          </div>
        )}
      </div>
    </section>
  );
};
