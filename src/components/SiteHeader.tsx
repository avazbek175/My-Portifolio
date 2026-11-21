import { useEffect, useState } from 'react';
import { Menu, Moon, Sun } from 'lucide-react';

import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import { useSiteContent } from '@/context/ContentContext.hooks';
import { useTheme } from '@/context/ThemeContext';
import { cn } from '@/lib/utils';
import type { LinksType } from '@/types';

const isHashLink = (link: LinksType) => link.link.startsWith('#');

const linkProps = (link: LinksType) =>
  link.external || /^https?:\/\//i.test(link.link)
    ? { target: '_blank', rel: 'noreferrer noopener' }
    : {};

export const SiteHeader = () => {
  const { navLinks, socialLinks, settings } = useSiteContent();
  const { theme, toggleTheme } = useTheme();
  const [active, setActive] = useState('#hero');

  useEffect(() => {
    const targets = navLinks
      .filter(isHashLink)
      .map((link) => document.getElementById(link.link.slice(1)))
      .filter((element): element is HTMLElement => Boolean(element));

    if (targets.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
        if (visible?.target.id) setActive(`#${visible.target.id}`);
      },
      { rootMargin: '-45% 0px -45% 0px', threshold: [0, 0.25, 0.5, 1] },
    );

    targets.forEach((target) => observer.observe(target));
    return () => observer.disconnect();
  }, [navLinks]);

  const renderLink = (link: LinksType, mobile = false) => {
    const content = (
      <>
        <span>{link.label}</span>
        {mobile && <span aria-hidden className='text-brand-text'>/</span>}
      </>
    );

    return (
      <a
        key={`${link.label}-${mobile ? 'mobile' : 'desktop'}`}
        href={link.link}
        {...linkProps(link)}
        aria-current={isHashLink(link) && active === link.link ? 'true' : undefined}
        onClick={() => {
          if (isHashLink(link)) setActive(link.link);
        }}
        className={cn(
          'public-link text-sm font-medium',
          mobile && 'flex items-center justify-between py-2 text-base',
        )}
      >
        {content}
      </a>
    );
  };

  return (
    <header className='sticky top-0 z-40 border-b border-line bg-background/85 backdrop-blur-xl'>
      <div className='public-container flex h-16 items-center justify-between gap-6 sm:h-20'>
        <a
          href='#hero'
          className='group flex items-center gap-3'
          aria-label={`${settings.name} — home`}
        >
          <span className='flex size-9 items-center justify-center border border-brand-text font-display text-sm font-bold text-brand-text'>
            {settings.name.charAt(0).toUpperCase()}
          </span>
          <span className='hidden font-display text-sm font-bold uppercase tracking-[0.18em] sm:block'>
            {settings.name}
          </span>
        </a>

        <nav aria-label='Primary' className='hidden items-center gap-8 lg:flex'>
          {navLinks.filter(isHashLink).map((link) => renderLink(link))}
        </nav>

        <div className='flex items-center gap-2'>
          <button
            type='button'
            onClick={toggleTheme}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            className='public-focus flex size-10 items-center justify-center border border-line text-ink-muted transition-colors hover:border-brand-text hover:text-brand-text'
          >
            {theme === 'dark' ? <Sun className='size-4' /> : <Moon className='size-4' />}
          </button>

          <Sheet>
            <SheetTrigger asChild>
              <button
                type='button'
                aria-label='Open navigation menu'
                className='public-focus flex size-10 items-center justify-center border border-line lg:hidden'
              >
                <Menu className='size-5' />
              </button>
            </SheetTrigger>
            <SheetContent side='right' className='w-[min(22rem,88vw)] border-line p-0'>
              <div className='flex h-full flex-col p-6'>
                <SheetHeader className='p-0'>
                  <SheetTitle className='font-display text-xl uppercase tracking-[0.16em]'>
                    Menu
                  </SheetTitle>
                  <SheetDescription className='sr-only'>Navigate the portfolio</SheetDescription>
                </SheetHeader>

                <nav aria-label='Mobile' className='mt-10 flex flex-col'>
                  {navLinks.map((link) => (
                    <SheetClose asChild key={link.label}>
                      {renderLink(link, true)}
                    </SheetClose>
                  ))}
                </nav>

                <div className='mt-auto border-t border-line pt-6'>
                  <p className='public-eyebrow'>Elsewhere</p>
                  <div className='mt-4 flex flex-wrap gap-2'>
                    {socialLinks.map((social) => {
                      const Icon = social.icon;
                      return (
                        <SheetClose asChild key={social.label}>
                          <a
                            href={social.link}
                            aria-label={social.label}
                            {...linkProps(social)}
                            className='public-focus flex size-10 items-center justify-center border border-line text-ink-muted transition-colors hover:border-brand-text hover:text-brand-text'
                          >
                            <Icon className='size-4' />
                          </a>
                        </SheetClose>
                      );
                    })}
                  </div>
                </div>
              </div>
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
  );
};
