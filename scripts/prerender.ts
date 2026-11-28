import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

import { AppRoutes } from '../src/app';
import type { PublicContent as ClientPublicContent } from '../src/lib/cms-types';
import { buildSiteContent } from '../src/lib/site-content';
import {
  buildHomeSeo,
  buildProjectSeo,
  normalizeSiteOrigin,
  seoHeadMarkup,
  type SeoMetadata,
} from '../src/lib/seo';
import { getPublicContent } from '../server/services/public.service';

const root = resolve(process.cwd());
const dist = resolve(root, 'dist');
const origin = normalizeSiteOrigin(process.env.SITE_ORIGIN ?? 'https://www.avazbeksobirov.uz');

const escapeXml = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const renderRoute = (path: string, content?: ClientPublicContent | null): string =>
  renderToString(
    createElement(
      MemoryRouter,
      { initialEntries: [path] },
      createElement(AppRoutes, { initialContent: content }),
    ),
  );

const buildPage = (template: string, metadata: SeoMetadata, appHtml: string): string => {
  const head = seoHeadMarkup(metadata);
  return template
    .replace(/<title>[\s\S]*?<\/title>/i, head)
    .replace(/<meta\s+name="description"[\s\S]*?\/?>/i, '')
    .replace('<div id="root"></div>', `<div id="root">${appHtml}</div>`);
};

const writePage = (relativePath: string, contents: string): void => {
  const target = resolve(dist, relativePath);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, contents, 'utf8');
};

const run = async (): Promise<void> => {
  const template = readFileSync(resolve(dist, 'index.html'), 'utf8');
  const pgliteDir = process.env.PGLITE_DIR?.trim();
  const databaseConfigured = Boolean(
    process.env.DATABASE_URL?.trim() || (pgliteDir && pgliteDir !== ':memory:'),
  );
  let raw: ClientPublicContent | undefined;
  try {
    raw = (await getPublicContent()) as unknown as ClientPublicContent;
  } catch {
    if (databaseConfigured) {
      throw new Error(
        '[prerender] CMS unavailable while a database is configured; verify database access and migrations',
      );
    }
    console.warn('[prerender] CMS unavailable; using fallback content');
  }
  const site = buildSiteContent(raw ?? null);

  const homeMetadata = buildHomeSeo({
    settings: site.settings,
    pageMeta: site.pageMeta.home,
    socialLinks: site.socialLinks,
    origin,
  });
  writePage('index.html', buildPage(template, homeMetadata, renderRoute('/', raw)));

  for (const project of site.projects) {
    const metadata = buildProjectSeo({ project, settings: site.settings, origin });
    const path = `/projects/${project.slug}`;
    writePage(`projects/${project.slug}.html`, buildPage(template, metadata, renderRoute(path, raw)));
  }

  const urls = [`${origin}/`, ...site.projects.map((project) => `${origin}/projects/${project.slug}`)];
  const sitemap = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls.map((url) => `  <url><loc>${escapeXml(url)}</loc></url>`),
    '</urlset>',
    '',
  ].join('\n');
  writePage('sitemap.xml', sitemap);
  writePage('robots.txt', `User-agent: *\nAllow: /\nSitemap: ${origin}/sitemap.xml\n`);

  console.log(`[prerender] generated ${urls.length} pages and sitemap`);
};

await run();
