/**
 * @copyright 2025 cyberavaz
 * @license Apache-2.0
 *
 * Emergency-only fallback content. The CMS is authoritative; these values are
 * deliberately minimal and contain no invented achievements or reviews.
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
import { Briefcase, FileText, Github, Home, Mail, Settings, User } from 'lucide-react';

const heroData: HeroType = {
  badge: '',
  greeting: "Hello, I'm",
  name: 'Avazbek',
  role: 'Frontend Designer & Developer',
  description:
    'I design and build modern, high-performance web interfaces with React, TypeScript and Tailwind CSS.',
  primaryCta: { label: 'View Projects', href: '#projects' },
  secondaryCta: { label: 'Contact Me', href: '#contact' },
};

const aboutData: AboutType = {
  title: 'About',
  description: '',
  bio: ['Portfolio details are temporarily unavailable. Please try again shortly.'],
  highlights: [],
};

const contactInfo: ContactInfoType = {
  title: 'Get in touch',
  description: 'Send a message using the form and I will get back to you.',
  email: 'avazbek.bug@gmail.com',
  phone: '',
  location: '',
};

const navLinks: LinksType[] = [
  { label: 'Home', link: '#hero', icon: Home, external: false },
  { label: 'Projects', link: '#projects', icon: Briefcase, external: false },
  { label: 'About', link: '#about', icon: User, external: false },
  { label: 'Services', link: '#services', icon: Settings, external: false },
  { label: 'Resume', link: '#resume', icon: FileText, external: false },
  { label: 'Contact', link: '#contact', icon: Mail, external: false },
];

const socialLinks: LinksType[] = [
  {
    label: 'GitHub',
    link: 'https://github.com/avazbek175',
    icon: Github,
    external: true,
  },
];

const projectsData: ProjectType[] = [];
const education: ExperienceType[] = [];
const experience: ExperienceType[] = [];
const tools: ToolsType[] = [];
const services: ServiceType[] = [];
const statsData: StatsType[] = [];

export {
  aboutData,
  contactInfo,
  education,
  experience,
  heroData,
  navLinks,
  projectsData,
  services,
  socialLinks,
  statsData,
  tools,
};
