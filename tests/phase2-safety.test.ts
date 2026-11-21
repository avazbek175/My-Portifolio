import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const readSource = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

describe('phase 2 source safety', () => {
  it('removes testimonials from the public site', () => {
    expect(existsSync(resolve(process.cwd(), 'src/components/sections/Testimonials.tsx'))).toBe(false);
    expect(readSource('src/pages/PublicSite.tsx')).not.toContain('Testimonials');
    expect(readSource('src/constants/index.tsx')).not.toMatch(/testimonial/i);
  });

  it('does not hardcode the dark theme on the document body', () => {
    expect(readSource('index.html')).not.toContain('<body class=');
  });

  it('registers Vercel rewrites for project pages', () => {
    const vercel = JSON.parse(readSource('vercel.json')) as { rewrites: Array<{ source: string }> };
    expect(vercel.rewrites.some((rewrite) => rewrite.source === '/projects/:slug')).toBe(true);
  });

  it('ships robots and sitemap generation', () => {
    expect(readSource('public/robots.txt')).toContain('/sitemap.xml');
    expect(readSource('scripts/prerender.ts')).toContain('sitemap.xml');
  });
});
