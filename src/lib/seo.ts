/**
 * @copyright 2025 cyberavaz
 * @license Apache-2.0
 */

import type { LinksType, ProjectType } from '@/types';
import type { SiteSettings } from './site-content';
import type { PublicPageMeta } from './cms-types';

export type SeoMetadata = {
  title: string;
  description: string;
  canonical: string;
  ogImage: string;
  ogType: 'website' | 'article';
  jsonLd: Array<Record<string, unknown>>;
  robots: string;
};

export const DEFAULT_SITE_ORIGIN = 'https://www.avazbeksobirov.uz';

export const normalizeSiteOrigin = (value?: string | null): string => {
  if (!value) return DEFAULT_SITE_ORIGIN;
  try {
    const url = new URL(value);
    const hostname = url.hostname.toLowerCase();
    if (hostname === 'avazbeksobirov.uz') return 'https://www.avazbeksobirov.uz';
    if (hostname === 'localhost' || hostname === '127.0.0.1') {
      return `${url.protocol}//${hostname}${url.port ? `:${url.port}` : ''}`;
    }
    return `https://${hostname}${url.port && url.port !== '443' ? `:${url.port}` : ''}`;
  } catch {
    return DEFAULT_SITE_ORIGIN;
  }
};

export const getSeoOrigin = (): string => {
  if (typeof window === 'undefined') return DEFAULT_SITE_ORIGIN;
  return normalizeSiteOrigin(window.location.origin);
};

export const absoluteAssetUrl = (path: string, origin: string): string => {
  if (/^https?:\/\//i.test(path)) return path;
  if (!path.startsWith('/')) return `${origin}/${path}`;
  return `${origin}${path}`;
};

const validSocialLinks = (links: LinksType[]): string[] =>
  links
    .map((link) => link.link)
    .filter((href) => /^https:\/\//i.test(href));

export const buildHomeSeo = ({
  settings,
  pageMeta,
  socialLinks,
  origin,
}: {
  settings: SiteSettings;
  pageMeta: PublicPageMeta;
  socialLinks: LinksType[];
  origin: string;
}): SeoMetadata => {
  const title = pageMeta.seoTitle || settings.title;
  const description = pageMeta.seoDescription || settings.description;
  const canonical = `${origin}/`;
  const ogImage = absoluteAssetUrl(settings.ogImage || '/avatar.jpg', origin);

  return {
    title,
    description,
    canonical,
    ogImage,
    ogType: 'website',
    robots: 'index, follow, max-image-preview:large',
    jsonLd: [
      {
        '@context': 'https://schema.org',
        '@type': 'Person',
        name: settings.name,
        url: canonical,
        image: ogImage,
        jobTitle: 'Frontend Designer & Developer',
        description,
        sameAs: validSocialLinks(socialLinks),
      },
      {
        '@context': 'https://schema.org',
        '@type': 'WebSite',
        name: settings.name,
        url: canonical,
        description,
        inLanguage: 'en',
      },
    ],
  };
};

const formatProjectDate = (value: string | null): string | undefined => {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
};

export const buildProjectSeo = ({
  project,
  settings,
  origin,
}: {
  project: ProjectType;
  settings: SiteSettings;
  origin: string;
}): SeoMetadata => {
  const title = project.seoTitle?.trim() || project.title;
  const description =
    project.seoDescription?.trim() || project.summary || project.description || settings.description;
  const canonical = `${origin}/projects/${project.slug}`;
  const imageSource = project.coverUrl || project.gallery[0] || settings.ogImage || '/avatar.jpg';
  const ogImage = absoluteAssetUrl(imageSource, origin);
  const published = formatProjectDate(project.publishedAt ?? null);

  return {
    title,
    description,
    canonical,
    ogImage,
    ogType: 'article',
    robots: 'index, follow, max-image-preview:large',
    jsonLd: [
      {
        '@context': 'https://schema.org',
        '@type': 'CreativeWork',
        name: project.title,
        description,
        url: canonical,
        image: ogImage,
        keywords: project.tags.join(', '),
        datePublished: published,
        genre: project.category,
        author: { '@type': 'Person', name: settings.name, url: origin },
      },
    ],
  };
};

const setMeta = (attribute: 'name' | 'property', key: string, content: string) => {
  let element = document.head.querySelector<HTMLMetaElement>(
    `meta[${attribute}="${key}"][data-seo="true"]`,
  );
  if (!element) {
    element = document.createElement('meta');
    element.setAttribute(attribute, key);
    element.setAttribute('data-seo', 'true');
    document.head.appendChild(element);
  }
  element.setAttribute('content', content);
};

export const applySeoMetadata = (metadata: SeoMetadata): void => {
  if (typeof document === 'undefined') return;

  document.title = metadata.title;
  setMeta('name', 'description', metadata.description);
  setMeta('name', 'robots', metadata.robots);
  setMeta('property', 'og:type', metadata.ogType);
  setMeta('property', 'og:title', metadata.title);
  setMeta('property', 'og:description', metadata.description);
  setMeta('property', 'og:image', metadata.ogImage);
  setMeta('property', 'og:url', metadata.canonical);
  setMeta('property', 'og:site_name', 'Avazbek');
  setMeta('property', 'og:locale', 'en_US');
  setMeta('name', 'twitter:card', 'summary_large_image');
  setMeta('name', 'twitter:title', metadata.title);
  setMeta('name', 'twitter:description', metadata.description);
  setMeta('name', 'twitter:image', metadata.ogImage);

  let canonical = document.head.querySelector<HTMLLinkElement>(
    'link[rel="canonical"][data-seo="true"]',
  );
  if (!canonical) {
    canonical = document.createElement('link');
    canonical.rel = 'canonical';
    canonical.setAttribute('data-seo', 'true');
    document.head.appendChild(canonical);
  }
  canonical.href = metadata.canonical;

  let script = document.getElementById('site-jsonld') as HTMLScriptElement | null;
  if (!script) {
    script = document.createElement('script');
    script.id = 'site-jsonld';
    script.type = 'application/ld+json';
    script.setAttribute('data-seo', 'true');
    document.head.appendChild(script);
  }
  script.textContent = JSON.stringify(metadata.jsonLd);
};

export const seoHeadMarkup = (metadata: SeoMetadata): string => {
  const escape = (value: string) =>
    value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const meta = (attribute: 'name' | 'property', key: string, content: string) =>
    `<meta ${attribute}="${key}" content="${escape(content)}" data-seo="true" />`;
  return [
    `<title>${escape(metadata.title)}</title>`,
    meta('name', 'description', metadata.description),
    meta('name', 'robots', metadata.robots),
    meta('property', 'og:type', metadata.ogType),
    meta('property', 'og:title', metadata.title),
    meta('property', 'og:description', metadata.description),
    meta('property', 'og:image', metadata.ogImage),
    meta('property', 'og:url', metadata.canonical),
    meta('property', 'og:site_name', 'Avazbek'),
    meta('property', 'og:locale', 'en_US'),
    meta('name', 'twitter:card', 'summary_large_image'),
    meta('name', 'twitter:title', metadata.title),
    meta('name', 'twitter:description', metadata.description),
    meta('name', 'twitter:image', metadata.ogImage),
    `<link rel="canonical" href="${escape(metadata.canonical)}" data-seo="true" />`,
    `<script id="site-jsonld" type="application/ld+json" data-seo="true">${JSON.stringify(
      metadata.jsonLd,
    ).replace(/</g, '\\u003c')}</script>`,
  ].join('\n    ');
};
