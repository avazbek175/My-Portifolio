import { ArrowUp } from 'lucide-react';

import { useSiteContent } from '@/context/ContentContext.hooks';

export const Footer = () => {
  const { footerLinks, socialLinks, settings } = useSiteContent();
  const year = new Date().getFullYear();

  return (
    <footer className='border-t border-line'>
      <div className='public-container py-14 sm:py-16'>
        <div className='grid gap-10 lg:grid-cols-[1.2fr_1fr_1fr]'>
          <div>
            <a href='#hero' className='group inline-flex items-center gap-3'>
              <span className='flex size-10 items-center justify-center border border-brand-text font-display text-sm font-bold text-brand-text'>
                {settings.name.charAt(0).toUpperCase()}
              </span>
              <span className='font-display text-lg font-bold uppercase tracking-[0.16em] text-ink transition-colors group-hover:text-brand-text'>
                {settings.name}
              </span>
            </a>
            {settings.footerNote && (
              <p className='mt-5 max-w-sm text-sm leading-relaxed text-ink-muted'>
                {settings.footerNote}
              </p>
            )}
          </div>

          <nav aria-label='Footer' className='flex flex-col gap-2'>
            <p className='text-[0.65rem] font-bold uppercase tracking-[0.2em] text-ink-muted'>
              Navigate
            </p>
            {footerLinks.map((link) => (
              <a
                key={link.label}
                href={link.link}
                target={link.external ? '_blank' : undefined}
                rel={link.external ? 'noreferrer noopener' : undefined}
                className='public-link w-fit text-sm text-ink-muted'
              >
                {link.label}
              </a>
            ))}
          </nav>

          <div>
            <p className='text-[0.65rem] font-bold uppercase tracking-[0.2em] text-ink-muted'>
              Connect
            </p>
            <div className='mt-3 flex flex-wrap gap-2'>
              {socialLinks.map((social) => {
                const Icon = social.icon;
                return (
                  <a
                    key={social.label}
                    href={social.link}
                    aria-label={social.label}
                    target='_blank'
                    rel='noreferrer noopener'
                    className='flex size-10 items-center justify-center border border-line text-ink-muted transition-colors hover:border-brand-text hover:text-brand-text'
                  >
                    <Icon className='size-4' />
                  </a>
                );
              })}
            </div>
          </div>
        </div>

        <div className='mt-12 flex flex-col gap-4 border-t border-line pt-6 text-xs text-ink-muted sm:flex-row sm:items-center sm:justify-between'>
          <p>
            © {year} {settings.name}. All rights reserved.
          </p>
          <a href='#hero' className='public-link inline-flex items-center gap-2'>
            Back to top
            <ArrowUp className='size-3.5' />
          </a>
        </div>
      </div>
    </footer>
  );
};
