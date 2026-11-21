/**
 * Maps API `PublicContent` into the view models used by the public sections.
 * CMS data is authoritative. Fallbacks are deliberately minimal and never
 * invent achievements, reviews, or contact details.
 */

import type {
  AboutType,
  ContactInfoType,
  ExperienceType,
  HeroType,
  LinksType,
  ProjectType,
  ServiceType,
  StatsType,
  ToolsType,
} from '@/types';
import {
  aboutData as fallbackAbout,
  contactInfo as fallbackContact,
  education as fallbackEducation,
  experience as fallbackExperience,
  heroData as fallbackHero,
  navLinks as fallbackNav,
  projectsData as fallbackProjects,
  services as fallbackServices,
  socialLinks as fallbackSocial,
  statsData as fallbackStats,
  tools as fallbackTools,
} from '@/constants';
import type { NavLink, PublicContent, PublicPageMeta } from './cms-types';
import { navIcon, serviceIcon, socialIcon } from './icons';

export type SiteSettings = {
  name: string;
  title: string;
  description: string;
  accentColor: string;
  fontFamily: string;
  defaultTheme: 'dark' | 'light';
  footerNote: string;
  ogImage: string;
};

export type SiteContent = {
  hero: HeroType;
  stats: StatsType[];
  about: AboutType;
  contact: ContactInfoType;
  projects: ProjectType[];
  services: ServiceType[];
  education: ExperienceType[];
  experience: ExperienceType[];
  tools: ToolsType[];
  navLinks: LinksType[];
  footerLinks: LinksType[];
  socialLinks: LinksType[];
  pageMeta: Record<'home' | 'about' | 'contact', PublicPageMeta>;
  settings: SiteSettings;
};

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const str = (value: unknown, fallback: string): string =>
  typeof value === 'string' && value.trim().length > 0 ? value.trim() : fallback;

const strArray = (value: unknown, fallback: string[]): string[] => {
  if (Array.isArray(value)) {
    const items = value.filter(
      (item): item is string => typeof item === 'string' && item.trim().length > 0,
    );
    if (items.length > 0) return items;
  }
  return fallback;
};

const PLACEHOLDER_STAT_LABELS = new Set([
  'happy clients',
  'years of experience',
  'projects done',
]);

const isPlaceholderStat = (stat: StatsType): boolean =>
  PLACEHOLDER_STAT_LABELS.has(stat.label.trim().toLowerCase());

const toStats = (value: unknown, fallback: StatsType[]): StatsType[] => {
  if (!Array.isArray(value)) return fallback;
  const stats = value
    .map((item) => asRecord(item))
    .map((item) => ({
      number: str(item.number, ''),
      label: str(item.label, ''),
    }))
    .filter((item) => item.number && item.label && !isPlaceholderStat(item));
  return stats.length > 0 ? stats : fallback;
};

const GENERIC_SOCIAL_ROOTS = new Set([
  'https://github.com',
  'https://www.linkedin.com',
  'https://linkedin.com',
  'https://twitter.com',
  'https://x.com',
  'https://www.instagram.com',
  'https://instagram.com',
]);

const normalizedUrl = (value: string): string => value.trim().replace(/\/+$/, '').toLowerCase();

const isGenericSocial = (href: string): boolean =>
  GENERIC_SOCIAL_ROOTS.has(normalizedUrl(href));

const isPlaceholderPhone = (value: string): boolean => /0{6,}/.test(value.replace(/\D/g, ''));

const toLinks = (
  links: NavLink[],
  iconFor: (label: string) => LinksType['icon'],
  fallback: LinksType[],
): LinksType[] => {
  const mapped = links
    .filter((link) => link.href && link.href !== '#testimonials')
    .filter((link) => !isGenericSocial(link.href))
    .map((link) => ({
      label: link.label,
      link: link.href,
      icon: iconFor(link.label),
      external: link.external || /^https?:\/\//i.test(link.href),
    }));
  return mapped.length > 0 ? mapped : fallback;
};

const FALLBACK_META: Record<'home' | 'about' | 'contact', PublicPageMeta> = {
  home: {
    title: 'Home',
    seoTitle: 'CYBERAVAZ | Frontend Designer & Developer',
    seoDescription:
      'Portfolio of Avazbek — frontend designer and developer building fast, accessible web experiences.',
  },
  about: {
    title: 'About',
    seoTitle: 'About — Avazbek',
    seoDescription:
      'Frontend developer and designer focused on accessible, high-performance interfaces.',
  },
  contact: {
    title: 'Contact',
    seoTitle: 'Contact — Avazbek',
    seoDescription: 'Get in touch with Avazbek for freelance projects and collaboration.',
  },
};

const FALLBACK_SITE: SiteSettings = {
  name: 'Avazbek',
  title: 'CYBERAVAZ | Frontend Designer & Developer',
  description: fallbackHero.description,
  accentColor: '#4ade80',
  fontFamily: "'Syne', sans-serif",
  defaultTheme: 'dark',
  footerNote: '',
  ogImage: '/avatar.jpg',
};

const toPageMeta = (
  value: PublicContent['pageMeta'] | undefined,
  key: keyof typeof FALLBACK_META,
): PublicPageMeta => {
  const meta = asRecord(value?.[key]);
  return {
    title: str(meta.title, FALLBACK_META[key].title),
    seoTitle: str(meta.seoTitle, FALLBACK_META[key].seoTitle),
    seoDescription: str(meta.seoDescription, FALLBACK_META[key].seoDescription),
  };
};

export const buildSiteContent = (data: PublicContent | null): SiteContent => {
  if (!data) {
    return {
      hero: fallbackHero,
      stats: fallbackStats,
      about: fallbackAbout,
      contact: fallbackContact,
      projects: fallbackProjects,
      services: fallbackServices,
      education: fallbackEducation,
      experience: fallbackExperience,
      tools: fallbackTools,
      navLinks: fallbackNav,
      footerLinks: fallbackNav,
      socialLinks: fallbackSocial,
      pageMeta: FALLBACK_META,
      settings: FALLBACK_SITE,
    };
  }

  const home = asRecord(data.pages.home);
  const about = asRecord(data.pages.about);
  const contact = asRecord(data.pages.contact);
  const site = asRecord(data.settings.site);
  const appearance = asRecord(data.settings.appearance);
  const defaultTheme = str(
    site.defaultTheme ?? appearance.defaultTheme,
    FALLBACK_SITE.defaultTheme,
  );

  const cta = (value: unknown, fallback: { label: string; href: string }) => {
    const record = asRecord(value);
    return {
      label: str(record.label, fallback.label),
      href: str(record.href, fallback.href),
    };
  };

  const badge = str(home.badge, fallbackHero.badge);
  const phone = str(contact.phone, fallbackContact.phone);
  const hero: HeroType = {
    badge: badge.toLowerCase() === 'available for freelance work' ? '' : badge,
    greeting: str(home.greeting, fallbackHero.greeting),
    name: str(home.name, fallbackHero.name),
    role: str(home.role, fallbackHero.role),
    description: str(home.description, fallbackHero.description),
    primaryCta: cta(home.primaryCta, fallbackHero.primaryCta),
    secondaryCta: cta(home.secondaryCta, fallbackHero.secondaryCta),
  };

  const experienceView = (item: (typeof data.experiences)[number]): ExperienceType => ({
    id: item.id,
    year: item.period ?? '',
    title: item.position,
    institute: item.company,
    desc: item.description ?? '',
    link: item.link,
  });

  const educationItems = data.experiences
    .filter((item) => item.kind === 'education')
    .map(experienceView);
  const workItems = data.experiences
    .filter((item) => item.kind === 'work')
    .map(experienceView);

  const tools: ToolsType[] = data.skills.map((skill) => ({
    id: skill.id,
    label: skill.name,
    category: skill.category?.trim() || 'Skills',
    description: skill.description ?? '',
    imgSrc: skill.icon?.trim() || null,
  }));

  const projects: ProjectType[] = data.projects.map((project) => ({
    id: project.id,
    slug: project.slug,
    title: project.title,
    summary: project.summary,
    description: project.description,
    category: project.category,
    tags: project.tags,
    coverUrl: project.coverUrl,
    gallery: project.gallery,
    repoUrl: project.repoUrl,
    liveUrl: project.liveUrl,
    featured: project.featured,
    startDate: project.startDate,
    endDate: project.endDate,
    publishedAt: project.publishedAt,
    seoTitle: project.seoTitle,
    seoDescription: project.seoDescription,
    imgSrc: project.coverUrl ?? project.gallery[0] ?? '',
    projectLink: project.liveUrl ?? project.repoUrl ?? '',
  }));

  const services: ServiceType[] = data.services.map((service) => ({
    id: service.id,
    title: service.title,
    desc: service.description ?? '',
    meta: service.price?.trim() || '',
    icon: serviceIcon(service.icon),
  }));

  return {
    hero,
    stats: toStats(home.stats, fallbackStats),
    about: {
      title: str(about.title, fallbackAbout.title),
      description: str(about.description, fallbackAbout.description),
      bio: strArray(about.bio, fallbackAbout.bio),
      highlights: strArray(about.highlights, fallbackAbout.highlights),
    },
    contact: {
      title: str(contact.title, fallbackContact.title),
      description: str(contact.description, fallbackContact.description),
      email: str(contact.email, fallbackContact.email),
      phone: isPlaceholderPhone(phone) ? '' : phone,
      location: str(contact.location, fallbackContact.location),
    },
    projects: projects.length > 0 ? projects : fallbackProjects,
    services: services.length > 0 ? services : fallbackServices,
    education: educationItems.length > 0 ? educationItems : fallbackEducation,
    experience: workItems.length > 0 ? workItems : fallbackExperience,
    tools: tools.length > 0 ? tools : fallbackTools,
    navLinks: toLinks(data.nav.header, navIcon, fallbackNav),
    footerLinks: toLinks(data.nav.footer, navIcon, fallbackNav),
    socialLinks: toLinks(data.nav.social, socialIcon, fallbackSocial),
    pageMeta: {
      home: toPageMeta(data.pageMeta, 'home'),
      about: toPageMeta(data.pageMeta, 'about'),
      contact: toPageMeta(data.pageMeta, 'contact'),
    },
    settings: {
      name: str(site.name, FALLBACK_SITE.name),
      title: str(site.title, FALLBACK_SITE.title),
      description: str(site.description, FALLBACK_SITE.description),
      accentColor: str(site.accentColor, FALLBACK_SITE.accentColor),
      fontFamily: str(site.fontFamily, FALLBACK_SITE.fontFamily),
      defaultTheme: defaultTheme === 'light' ? 'light' : 'dark',
      footerNote: str(site.footerNote, FALLBACK_SITE.footerNote),
      ogImage: str(site.ogImage, FALLBACK_SITE.ogImage),
    },
  };
};
