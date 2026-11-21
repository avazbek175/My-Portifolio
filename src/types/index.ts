/**
 * @copyright 2025 cyberavaz
 * @license Apache-2.0
 */

import type { ElementType, JSX } from 'react';

export type ProjectType = {
  id: string;
  slug: string;
  title: string;
  summary: string;
  description: string;
  category: string;
  tags: string[];
  coverUrl: string | null;
  gallery: string[];
  repoUrl: string | null;
  liveUrl: string | null;
  featured: boolean;
  startDate: string | null;
  endDate: string | null;
  publishedAt: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  imgSrc: string;
  projectLink: string;
};

export type ExperienceType = {
  id: string;
  year: string;
  title: string;
  institute: string;
  desc: string;
  link: string | null;
};

export type ServiceType = {
  id: string;
  title: string;
  desc: string;
  meta: string;
  icon: JSX.Element;
};

export type ToolsType = {
  id: string;
  label: string;
  category: string;
  description: string;
  imgSrc: string | null;
};

export type StatsType = {
  number: string;
  label: string;
};

export type LinksType = {
  label: string;
  link: string;
  icon: ElementType;
  external: boolean;
};

export type HeroType = {
  badge: string;
  greeting: string;
  name: string;
  role: string;
  description: string;
  primaryCta: { label: string; href: string };
  secondaryCta: { label: string; href: string };
};

export type AboutType = {
  title: string;
  description: string;
  bio: string[];
  highlights: string[];
};

export type ContactInfoType = {
  title: string;
  description: string;
  email: string;
  phone: string;
  location: string;
};

export type SeoMeta = {
  title: string;
  description: string;
};
