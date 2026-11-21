import { describe, expect, it } from 'vitest';

import { buildSiteContent } from '@/lib/site-content';
import { publicContentFixture } from './fixtures/public-content';

describe('public site content mapping', () => {
  it('filters placeholder and generic CMS content', () => {
    const site = buildSiteContent(publicContentFixture);

    expect(site.hero.badge).toBe('');
    expect(site.stats).toEqual([{ number: '12', label: 'Real projects' }]);
    expect(site.navLinks.map((link) => link.label)).not.toContain('Testimonials');
    expect(site.socialLinks.map((link) => link.label)).toEqual(['GitHub']);
    expect(site.contact.phone).toBe('');
  });

  it('maps full CMS records and settings into view models', () => {
    const site = buildSiteContent(publicContentFixture);

    expect(site.pageMeta.home.seoTitle).toBe('Home SEO');
    expect(site.settings.defaultTheme).toBe('light');
    expect(site.tools).toHaveLength(1);
    expect(site.experience[0]).toMatchObject({ title: 'Developer', institute: 'Studio' });
    expect(site.services[0]).toMatchObject({ title: 'Frontend', meta: 'Fixed price' });
    expect(site.projects[0]).toMatchObject({ slug: 'demo', publishedAt: '2026-01-02T00:00:00.000Z' });
  });

  it('uses honest fallback content when the CMS is unavailable', () => {
    const site = buildSiteContent(null);

    expect(site.projects).toEqual([]);
    expect(site.stats).toEqual([]);
    expect(site.socialLinks.every((link) => /^https:\/\//.test(link.link))).toBe(true);
    expect(JSON.stringify(site)).not.toMatch(/testimonial/i);
  });
});
