import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowUpRight, Github } from 'lucide-react';

import { Reveal } from '@/components/Reveal';
import { useSiteContent } from '@/context/ContentContext.hooks';

const formatPeriod = (start: string | null, end: string | null): string => {
  const year = (value: string | null) => {
    if (!value) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? value : String(date.getUTCFullYear());
  };
  const from = year(start);
  const to = year(end);
  if (from && to) return from === to ? from : `${from} — ${to}`;
  return from ?? to ?? '';
};

const isSafeExternal = (value: string | null): value is string =>
  Boolean(value && /^https:\/\//i.test(value));

export const ProjectDetail = () => {
  const { slug } = useParams<{ slug: string }>();
  const { projects, settings } = useSiteContent();
  const index = projects.findIndex((project) => project.slug === slug);
  const project = index >= 0 ? projects[index] : undefined;

  if (!project) {
    return (
      <main id='main-content' className='public-container public-section'>
        <p className='public-eyebrow'>404 / Project</p>
        <h1 className='public-heading mt-5 text-4xl sm:text-6xl'>Project not found</h1>
        <p className='mt-5 max-w-xl text-ink-muted'>
          This project is unavailable or the link is incorrect.
        </p>
        <Link to='/' className='public-button public-button-primary mt-8'>
          <ArrowLeft className='size-4' />
          Back to portfolio
        </Link>
      </main>
    );
  }

  const next = projects[(index + 1) % projects.length];
  const paragraphs = project.description
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);

  return (
    <main id='main-content' className='min-w-0'>
      <article>
        <header className='public-container pb-10 pt-14 sm:pb-16 sm:pt-20'>
          <Link to='/' className='public-link inline-flex items-center gap-2 text-sm text-ink-muted'>
            <ArrowLeft className='size-4' />
            All projects
          </Link>

          <div className='mt-10 grid gap-10 lg:grid-cols-[1.6fr_1fr] lg:items-end'>
            <div>
              <p className='public-eyebrow'>
                <span aria-hidden className='h-px w-8 bg-brand-text' />
                {project.category || 'Project'}
              </p>
              <h1 className='public-display mt-6 text-5xl text-ink sm:text-7xl lg:text-8xl'>
                {project.title}
              </h1>
            </div>
            <p className='max-w-xl text-base leading-relaxed text-ink-muted sm:text-lg'>
              {project.summary}
            </p>
          </div>

          <dl className='mt-12 grid grid-cols-2 gap-px border border-line bg-line sm:grid-cols-4'>
            <div className='bg-background p-4'>
              <dt className='text-[0.65rem] font-bold uppercase tracking-[0.2em] text-ink-muted'>
                Category
              </dt>
              <dd className='mt-2 text-sm font-medium text-ink'>{project.category || '—'}</dd>
            </div>
            <div className='bg-background p-4'>
              <dt className='text-[0.65rem] font-bold uppercase tracking-[0.2em] text-ink-muted'>
                Timeline
              </dt>
              <dd className='mt-2 text-sm font-medium text-ink'>
                {formatPeriod(project.startDate, project.endDate) || '—'}
              </dd>
            </div>
            <div className='bg-background p-4'>
              <dt className='text-[0.65rem] font-bold uppercase tracking-[0.2em] text-ink-muted'>
                Stack
              </dt>
              <dd className='mt-2 text-sm font-medium text-ink'>
                {project.tags.slice(0, 3).join(', ') || '—'}
              </dd>
            </div>
            <div className='bg-background p-4'>
              <dt className='text-[0.65rem] font-bold uppercase tracking-[0.2em] text-ink-muted'>
                Featured
              </dt>
              <dd className='mt-2 text-sm font-medium text-ink'>
                {project.featured ? 'Yes' : 'No'}
              </dd>
            </div>
          </dl>
        </header>

        {project.imgSrc && (
          <Reveal className='public-container'>
            <div className='public-surface overflow-hidden'>
              <img
                src={project.imgSrc}
                alt={`${project.title} cover`}
                className='max-h-[70vh] w-full object-cover'
              />
            </div>
          </Reveal>
        )}

        <div className='public-container public-section grid gap-12 lg:grid-cols-[1.4fr_1fr]'>
          <Reveal>
            <p className='public-eyebrow'>
              <span aria-hidden className='h-px w-8 bg-brand-text' />
              Overview
            </p>
            <div className='public-prose mt-6 text-lg sm:text-xl'>
              {paragraphs.length > 0 ? (
                paragraphs.map((paragraph) => <p key={paragraph.slice(0, 40)}>{paragraph}</p>)
              ) : (
                <p>{project.summary}</p>
              )}
            </div>

            {project.gallery.length > 0 && (
              <div className='mt-12 grid gap-4 sm:grid-cols-2'>
                {project.gallery.map((image, imageIndex) => (
                  <figure key={image} className='public-surface overflow-hidden'>
                    <img
                      src={image}
                      alt={`${project.title} screenshot ${imageIndex + 1}`}
                      loading='lazy'
                      className='aspect-[4/3] w-full object-cover'
                    />
                  </figure>
                ))}
              </div>
            )}
          </Reveal>

          <Reveal delay={120}>
            <aside className='public-surface p-6 sm:p-8'>
              <h2 className='font-display text-xl font-bold uppercase tracking-[0.12em] text-ink'>
                Project details
              </h2>

              {project.tags.length > 0 && (
                <div className='mt-6 flex flex-wrap gap-2'>
                  {project.tags.map((tag) => (
                    <span key={tag} className='public-tag'>
                      {tag}
                    </span>
                  ))}
                </div>
              )}

              <div className='mt-8 flex flex-col gap-3'>
                {isSafeExternal(project.liveUrl) && (
                  <a
                    href={project.liveUrl}
                    target='_blank'
                    rel='noreferrer noopener'
                    className='public-button public-button-primary'
                  >
                    Visit live site
                    <ArrowUpRight className='size-4' />
                  </a>
                )}
                {isSafeExternal(project.repoUrl) && (
                  <a
                    href={project.repoUrl}
                    target='_blank'
                    rel='noreferrer noopener'
                    className='public-button public-button-outline'
                  >
                    <Github className='size-4' />
                    View source
                  </a>
                )}
                {!isSafeExternal(project.liveUrl) && !isSafeExternal(project.repoUrl) && (
                  <p className='text-sm text-ink-muted'>External links are not available.</p>
                )}
              </div>

              <p className='mt-8 border-t border-line pt-6 text-xs text-ink-muted'>
                A project by {settings.name}.
              </p>
            </aside>
          </Reveal>
        </div>

        {next && next.id !== project.id && (
          <div className='border-t border-line'>
            <Link
              to={`/projects/${next.slug}`}
              className='public-container group flex flex-col gap-3 py-14 sm:py-20'
            >
              <span className='public-eyebrow'>Next project</span>
              <span className='public-heading text-3xl text-ink transition-colors group-hover:text-brand-text sm:text-5xl'>
                {next.title}
              </span>
            </Link>
          </div>
        )}
      </article>
    </main>
  );
};
