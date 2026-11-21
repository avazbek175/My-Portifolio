import { ArrowDown, ArrowUpRight, Mail } from 'lucide-react';

import { Reveal } from '@/components/Reveal';
import { useSiteContent } from '@/context/ContentContext.hooks';
import type { LinksType } from '@/types';

const externalProps = (link: LinksType) =>
  link.external || /^https?:\/\//i.test(link.link)
    ? { target: '_blank', rel: 'noreferrer noopener' }
    : {};

const hrefProps = (href: string) =>
  /^https?:\/\//i.test(href) ? { target: '_blank', rel: 'noreferrer noopener' } : {};

export const Hero = () => {
  const { hero, contact, socialLinks, stats, settings } = useSiteContent();

  return (
    <section id='hero' className='public-container public-section scroll-mt-20 pt-14 sm:pt-20'>
      <div className='grid gap-14 lg:grid-cols-[1.35fr_1fr] lg:items-center lg:gap-20'>
        <div className='min-w-0'>
          <Reveal>
            {hero.badge ? (
              <p className='public-eyebrow'>
                <span aria-hidden className='relative flex size-2'>
                  <span className='absolute inline-flex size-full rounded-full bg-brand opacity-60' />
                  <span className='relative inline-flex size-2 rounded-full bg-brand' />
                </span>
                {hero.badge}
              </p>
            ) : (
              <p className='public-eyebrow'>
                <span aria-hidden className='h-px w-8 bg-brand-text' />
                Frontend Designer &amp; Developer
              </p>
            )}
          </Reveal>

          <Reveal delay={80}>
            <p className='mt-10 text-sm font-medium uppercase tracking-[0.22em] text-ink-muted'>
              {hero.greeting}
            </p>
          </Reveal>

          <Reveal delay={140}>
            <h1 className='public-display mt-4 text-[clamp(3.5rem,11vw,9rem)] text-ink'>
              {hero.name}
            </h1>
          </Reveal>

          <Reveal delay={200}>
            <p className='mt-6 max-w-2xl font-display text-2xl font-semibold leading-tight tracking-tight text-brand-text sm:text-3xl lg:text-4xl'>
              {hero.role}
            </p>
          </Reveal>

          <Reveal delay={260}>
            <p className='mt-6 max-w-xl text-base leading-relaxed text-ink-muted sm:text-lg'>
              {hero.description}
            </p>
          </Reveal>

          <Reveal delay={320}>
            <div className='mt-10 flex flex-wrap items-center gap-3'>
              {hero.primaryCta.href && (
                <a
                  href={hero.primaryCta.href}
                  {...hrefProps(hero.primaryCta.href)}
                  className='public-button public-button-primary'
                >
                  {hero.primaryCta.label}
                  <ArrowUpRight className='size-4' />
                </a>
              )}
              {hero.secondaryCta.href && (
                <a
                  href={hero.secondaryCta.href}
                  {...hrefProps(hero.secondaryCta.href)}
                  className='public-button public-button-outline'
                >
                  <Mail className='size-4' />
                  {hero.secondaryCta.label}
                </a>
              )}
            </div>
          </Reveal>

          <Reveal delay={380}>
            <div className='mt-10 flex flex-wrap items-center gap-x-6 gap-y-3'>
              {socialLinks.map((social) => {
                const Icon = social.icon;
                return (
                  <a
                    key={social.label}
                    href={social.link}
                    aria-label={social.label}
                    {...externalProps(social)}
                    className='public-link inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.18em] text-ink-muted'
                  >
                    <Icon className='size-4' />
                    {social.label}
                  </a>
                );
              })}
            </div>
          </Reveal>
        </div>

        <Reveal delay={220} className='relative mx-auto w-full max-w-md'>
          <div className='public-surface p-3'>
            <div className='relative overflow-hidden'>
              <img
                src='/avatar.jpg'
                alt={`${settings.name} portrait`}
                width={640}
                height={640}
                className='aspect-[4/5] w-full object-cover grayscale transition-all duration-700 hover:grayscale-0'
              />
              <div className='absolute inset-x-0 bottom-0 flex items-center justify-between gap-4 bg-gradient-to-t from-black/70 to-transparent p-5 text-white'>
                <span className='text-[0.65rem] font-bold uppercase tracking-[0.2em]'>
                  {settings.name}
                </span>
                {contact.location && (
                  <span className='text-[0.65rem] font-medium uppercase tracking-[0.16em]'>
                    {contact.location}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className='absolute -bottom-5 -left-5 hidden border border-line bg-background px-5 py-4 sm:block'>
            <span className='flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-ink-muted'>
              <ArrowDown className='size-4 text-brand-text' />
              Scroll
            </span>
          </div>
        </Reveal>
      </div>

      {stats.length > 0 && (
        <Reveal delay={420}>
          <dl className='mt-16 grid grid-cols-1 gap-px border border-line bg-line sm:grid-cols-3'>
            {stats.map((stat) => (
              <div key={stat.label} className='bg-background p-6'>
                <dt className='text-[0.65rem] font-bold uppercase tracking-[0.2em] text-ink-muted'>
                  {stat.label}
                </dt>
                <dd className='public-display mt-3 text-3xl text-brand-text sm:text-4xl'>
                  {stat.number}
                </dd>
              </div>
            ))}
          </dl>
        </Reveal>
      )}
    </section>
  );
};
