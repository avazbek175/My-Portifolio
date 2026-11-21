import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';

import { AppRoutes } from '@/app';
import { publicContentFixture } from './fixtures/public-content';

const renderPath = (path: string): string =>
  renderToString(
    createElement(
      MemoryRouter,
      { initialEntries: [path] },
      createElement(AppRoutes, { initialContent: publicContentFixture }),
    ),
  );

describe('public app server rendering', () => {
  it('renders the home shell with semantic landmarks and CMS content', () => {
    const html = renderPath('/');

    expect(html).toContain('id="main-content"');
    expect(html).toContain('aria-label="Primary"');
    expect(html).toContain('Skip to content');
    expect(html).toContain('Demo');
    expect(html).not.toMatch(/testimonial/i);
  });

  it('renders a published project detail page', () => {
    const html = renderPath('/projects/demo');

    expect(html).not.toContain('Project not found');
    expect(html).toContain('Project details');
    expect(html).toContain('Visit live site');
    expect(html).toContain('Demo');
  });
});
