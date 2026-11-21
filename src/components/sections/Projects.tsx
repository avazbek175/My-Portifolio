import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';

import { Reveal } from '@/components/Reveal';
import { SectionHeading } from '@/components/SectionHeading';
import { useSiteContent } from '@/context/ContentContext.hooks';
import { cn } from '@/lib/utils';
import type { ProjectType } from '@/types';

const projectYear = (project: ProjectType): string => {
  const source = project.endDate ?? project.startDate;
  if (!source) return '';
  const date = new Date(source);
  return Number.isNaN(date.getTime()) ? '' : String(date.getUTCFullYear());
};

export const Projects = () => {
  const { projects } = useSiteContent();

  return (
    <section id='projects' className='public-section scroll-mt-20'>
      <div className='public-container'>
        <SectionHeading
          eyebrow='Selected work'
          title='Projects with purpose.'
          description='A focused selection of interfaces, systems and products — with the details behind each build.'
        />

        {projects.length === 0 ? (
          <p className='mt-12 max-w-xl text-ink-muted'>
            Published projects will appear here once available.
          </p>
        ) : (
          <div className='mt-14 grid gap-5 md:grid-cols-2'>
            {projects.map((project, index) => {
              const featured = index === 0 && (projects[0]?.featured || projects.length === 1);
              const year = projectYear(project);

              return (
                <Reveal
                  key={project.id}
                  delay={index * 80}
                  className={cn(featured && 'md:col-span-2')}
                >
                  <Link
                    to={`/projects/${project.slug}`}
                    className='public-surface public-card group block h-full'
                    aria-label={`View ${project.title} project details`}
                  >
                    <div
                      className={cn(
                        'relative overflow-hidden bg-background',
                        featured ? 'aspect-[16/9]' : 'aspect-[4/3]',
                      )}
                    >
                      {project.imgSrc ? (
                        <img
                          src={project.imgSrc}
                          alt={project.title}
                          loading='lazy'
                          className='size-full object-cover transition-transform duration-700 group-hover:scale-[1.03]'
                        />
                      ) : (
                        <div className='flex size-full items-center justify-center p-8'>
                          <span className='public-heading text-center text-3xl text-ink-muted sm:text-5xl'>
                            {project.title}
                          </span>
                        </div>
                      )}
                      <span className='absolute left-4 top-4 bg-background/90 px-3 py-1.5 text-[0.65rem] font-bold uppercase tracking-[0.2em] text-ink'>
                        {String(index + 1).padStart(2, '0')}
                      </span>
                    </div>

                    <div className='flex items-start justify-between gap-6 p-6 sm:p-8'>
                      <div className='min-w-0'>
                        <p className='public-eyebrow'>
                          {project.category}
                          {year && <span className='text-ink-muted'> / {year}</span>}
                        </p>
                        <h3 className='public-heading mt-4 text-2xl text-ink transition-colors group-hover:text-brand-text sm:text-3xl'>
                          {project.title}
                        </h3>
                        <p className='mt-3 max-w-xl text-sm leading-relaxed text-ink-muted'>
                          {project.summary}
                        </p>
                        {project.tags.length > 0 && (
                          <div className='mt-5 flex flex-wrap gap-2'>
                            {project.tags.slice(0, 4).map((tag) => (
                              <span key={tag} className='public-tag'>
                                {tag}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                      <span className='flex size-11 shrink-0 items-center justify-center border border-line text-ink-muted transition-colors group-hover:border-brand-text group-hover:text-brand-text'>
                        <ArrowUpRight className='size-5' />
                      </span>
                    </div>
                  </Link>
                </Reveal>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
};
