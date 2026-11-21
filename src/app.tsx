import { lazy, Suspense, useEffect, type ReactNode } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';

import { LoadingState } from '@/admin/components/ui';
import { Footer } from '@/components/sections/Footer';
import { SiteHeader } from '@/components/SiteHeader';
import { ContentProvider } from '@/context/ContentContext';
import { useSiteContent } from '@/context/ContentContext.hooks';
import { ThemeProvider } from '@/context/ThemeProvider';
import type { PublicContent } from '@/lib/cms-types';
import { applySeoMetadata, buildHomeSeo, buildProjectSeo, getSeoOrigin } from '@/lib/seo';
import { ProjectDetail } from '@/pages/ProjectDetail';
import { PublicSite } from '@/pages/PublicSite';

const AdminShell = lazy(() =>
  import('@/admin/AdminShell').then((module) => ({ default: module.AdminShell })),
);

type AppRoutesProps = {
  initialContent?: PublicContent | null;
};

const safeDecode = (value: string): string => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

const ThemeBridge = ({ children }: { children: ReactNode }) => {
  const { settings } = useSiteContent();
  return (
    <ThemeProvider
      defaultTheme={settings.defaultTheme}
      accentColor={settings.accentColor}
      fontFamily={settings.fontFamily}
    >
      {children}
    </ThemeProvider>
  );
};

const SeoManager = () => {
  const content = useSiteContent();
  const { pathname } = useLocation();

  useEffect(() => {
    const origin = getSeoOrigin();
    const slug = pathname.match(/^\/projects\/([^/]+)\/?$/)?.[1];
    const project = slug
      ? content.projects.find((item) => item.slug === safeDecode(slug))
      : undefined;
    const metadata = project
      ? buildProjectSeo({ project, settings: content.settings, origin })
      : buildHomeSeo({
          settings: content.settings,
          pageMeta: content.pageMeta.home,
          socialLinks: content.socialLinks,
          origin,
        });
    applySeoMetadata(metadata);
  }, [content, pathname]);

  return null;
};

const ScrollManager = () => {
  const { pathname, hash } = useLocation();

  useEffect(() => {
    if (hash) {
      const id = safeDecode(hash.slice(1));
      document.getElementById(id)?.scrollIntoView({ behavior: 'auto', block: 'start' });
      return;
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [pathname, hash]);

  return null;
};

const PublicApp = ({
  children,
  initialContent,
}: {
  children: ReactNode;
  initialContent?: PublicContent | null;
}) => (
  <ContentProvider initialData={initialContent}>
    <ThemeBridge>
      <SeoManager />
      <ScrollManager />
      <div className='public-site'>
        <a
          href='#main-content'
          className='sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:bg-brand focus:px-4 focus:py-2 focus:text-sm focus:font-bold focus:text-brand-ink'
        >
          Skip to content
        </a>
        <SiteHeader />
        {children}
        <Footer />
      </div>
    </ThemeBridge>
  </ContentProvider>
);

export const AppRoutes = (props: AppRoutesProps) => {
  const { initialContent } = props;
  return (
    <Routes>
    <Route
      path='/admin/*'
      element={
        <Suspense fallback={<LoadingState label='Loading admin…' />}>
          <AdminShell />
        </Suspense>
      }
    />
    <Route
      path='/projects/:slug'
      element={
        <PublicApp initialContent={initialContent}>
          <ProjectDetail />
        </PublicApp>
      }
    />
    <Route
      path='/*'
      element={
        <PublicApp initialContent={initialContent}>
          <PublicSite />
        </PublicApp>
      }
    />
    </Routes>
  );
};
