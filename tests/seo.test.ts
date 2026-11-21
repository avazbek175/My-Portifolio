import { describe, expect, it } from 'vitest';

import type { LinksType, ProjectType } from '@/types';
import type { SiteSettings } from '@/lib/site-content';
import type { PublicPageMeta } from '@/lib/cms-types';
import {
  buildHomeSeo,
  buildProjectSeo,
  normalizeSiteOrigin,
  seoHeadMarkup,
} from '@/lib/seo';

const settings: SiteSettings = {
  name: 'Avazbek',
  title: 'Portfolio title',
  description: 'Portfolio description',
  accentColor: '#4ade80',
  fontFamily: "'Syne', sans-serif",
  defaultTheme: 'dark',
  footerNote: '',
  ogImage: '/avatar.jpg',
};

const socialLinks: LinksType[] = [
  {
    label: 'GitHub',
    link: 'https://github.com/avazbek175',
    icon: () => null,
    external: true,
  },
  {
    label: 'Unsafe',
    link: 'javascript:alert(1)',
    icon: () => null,
    external: true,
  },
];

const pageMeta: PublicPageMeta = {
  title: 'Home',
  seoTitle: 'Home SEO title',
  seoDescription: 'Home SEO description',
};

const project: ProjectType = {
  id: '1',
  slug: 'demo-project',
  title: 'Demo Project',
  summary: 'Summary',
  description: 'Description',
  category: 'Web',
  tags: ['React', 'TypeScript'],
  coverUrl: 'https://example.com/cover.jpg',
  gallery: [],
  repoUrl: null,
  liveUrl: null,
  featured: true,
  startDate: '2026-01-01T00:00:00.000Z',
  endDate: null,
  publishedAt: '2026-01-02T00:00:00.000Z',
  seoTitle: 'Project SEO title',
  seoDescription: 'Project SEO description',
  imgSrc: 'https://example.com/cover.jpg',
  projectLink: '',
};

describe('seo helpers', () => {
  it('canonicalizes the production origin', () => {
    expect(normalizeSiteOrigin('https://avazbeksobirov.uz')).toBe('https://www.avazbeksobirov.uz');
    expect(normalizeSiteOrigin('http://localhost:5173')).toBe('http://localhost:5173');
    expect(normalizeSiteOrigin('not a url')).toBe('https://www.avazbeksobirov.uz');
  });

  it('builds home metadata with safe social links and structured data', () => {
    const metadata = buildHomeSeo({
      settings,
      pageMeta,
      socialLinks,
      origin: 'https://www.avazbeksobirov.uz',
    });

    expect(metadata.title).toBe('Home SEO title');
    expect(metadata.canonical).toBe('https://www.avazbeksobirov.uz/');
    expect(metadata.ogImage).toBe('https://www.avazbeksobirov.uz/avatar.jpg');
    expect(metadata.jsonLd[0]).toMatchObject({
      '@type': 'Person',
      sameAs: ['https://github.com/avazbek175'],
    });
    expect(metadata.jsonLd[1]).toMatchObject({ '@type': 'WebSite' });
  });

  it('builds project metadata from published project fields', () => {
    const metadata = buildProjectSeo({
      project,
      settings,
      origin: 'https://www.avazbeksobirov.uz',
    });

    expect(metadata.title).toBe('Project SEO title');
    expect(metadata.canonical).toBe('https://www.avazbeksobirov.uz/projects/demo-project');
    expect(metadata.ogType).toBe('article');
    expect(metadata.jsonLd[0]).toMatchObject({
      '@type': 'CreativeWork',
      image: 'https://example.com/cover.jpg',
      datePublished: '2026-01-02T00:00:00.000Z',
    });
  });

  it('escapes markup in prerendered head tags', () => {
    const markup = seoHeadMarkup(buildHomeSeo({
      settings: { ...settings, title: 'A & B' },
      pageMeta: { ...pageMeta, seoTitle: 'A & B <title>' },
      socialLinks,
      origin: 'https://www.avazbeksobirov.uz',
    }));

    expect(markup).toContain('A &amp; B &lt;title&gt;');
    expect(markup).toContain('rel="canonical"');
    expect(markup).toContain('application/ld+json');
  });
});
