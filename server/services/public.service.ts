/**
 * Public content aggregation for the portfolio frontend.
 *
 * Only published and visible content is returned. Draft projects and hidden
 * collections are never exposed through these functions.
 */

import {
  experiencesCollection,
  getPage,
  getSettings,
  navCollection,
  servicesCollection,
  skillsCollection,
  type Experience,
  type NavLink,
  type Page,
  type ServiceItem,
  type Skill,
} from './content.service';
import { sanitizeUrlLikeValues } from '../lib/urls';
import { listPublishedProjects, type Project } from './projects.service';

export type PublicPageMeta = {
  title: string;
  seoTitle: string;
  seoDescription: string;
};

export type PublicContent = {
  settings: Record<string, Record<string, unknown>>;
  pages: {
    home: Record<string, unknown> | null;
    about: Record<string, unknown> | null;
    contact: Record<string, unknown> | null;
  };
  pageMeta: {
    home: PublicPageMeta;
    about: PublicPageMeta;
    contact: PublicPageMeta;
  };
  nav: {
    header: NavLink[];
    footer: NavLink[];
    social: NavLink[];
  };
  skills: Skill[];
  experiences: Experience[];
  services: ServiceItem[];
  projects: Project[];
};

const pageMeta = (page: Page | null, fallback: PublicPageMeta): PublicPageMeta => ({
  title: page?.title?.trim() || fallback.title,
  seoTitle: page?.seoTitle?.trim() || fallback.seoTitle,
  seoDescription: page?.seoDescription?.trim() || fallback.seoDescription,
});

const DEFAULT_PAGE_META: Record<keyof PublicContent['pageMeta'], PublicPageMeta> = {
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

export const getPublicContent = async (): Promise<PublicContent> => {
  const [settings, home, about, contact] = await Promise.all([
    getSettings(),
    getPage('home'),
    getPage('about'),
    getPage('contact'),
  ]);

  const [header, footer, social, skills, experiences, services, projects] =
    await Promise.all([
      navCollection.list({ visible: true, location: 'header' }),
      navCollection.list({ visible: true, location: 'footer' }),
      navCollection.list({ visible: true, location: 'social' }),
      skillsCollection.list({ visible: true }),
      experiencesCollection.list({ visible: true }),
      servicesCollection.list({ visible: true }),
      listPublishedProjects(),
    ]);

  const safe = <T>(value: T): T => sanitizeUrlLikeValues(value) as T;

  return {
    settings: safe(settings),
    pages: {
      home: safe(home?.content ?? null),
      about: safe(about?.content ?? null),
      contact: safe(contact?.content ?? null),
    },
    pageMeta: safe({
      home: pageMeta(home, DEFAULT_PAGE_META.home),
      about: pageMeta(about, DEFAULT_PAGE_META.about),
      contact: pageMeta(contact, DEFAULT_PAGE_META.contact),
    }),
    nav: {
      header: safe(header),
      footer: safe(footer),
      social: safe(social),
    },
    skills: safe(skills),
    experiences: safe(experiences),
    services: safe(services),
    projects: safe(projects),
  };
};

export type { Project, NavLink, Skill, Experience, ServiceItem, Page };
