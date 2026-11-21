/**
 * Idempotent default-content seeder.
 *
 * Runs once per database. A sentinel row in `settings` marks completion so it
 * never re-creates content that an administrator has deliberately removed.
 */

import { createHash } from 'node:crypto';
import { json, type Db } from '../db';
import {
  defaultExperiences,
  defaultNavLinks,
  defaultPages,
  defaultProjects,
  defaultServices,
  defaultSettings,
  defaultSkills,
} from '../data/defaults';

const seededId = (kind: string, key: string): string => {
  const hash = createHash('sha1').update(`${kind}:${key}`).digest();
  const bytes = hash.subarray(0, 16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x50;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};

/**
 * Insert default content using the caller's transaction. Safe to call more than
 * once; all inserts use conflict handling and never overwrite existing rows.
 */
export const seedDefaultsOn = async (db: Db): Promise<void> => {
  const marker = await db.query<{ value: unknown }>(
    "select value from settings where key = 'seeded'",
  );
  if (marker.length > 0) return;

  for (const [key, value] of Object.entries(defaultSettings)) {
    await db.query(
      `insert into settings (key, value) values ($1, $2::jsonb)
       on conflict (key) do nothing`,
      [key, json(value)],
    );
  }

  for (const page of defaultPages) {
    await db.query(
      `insert into pages (id, title, content, seo_title, seo_description)
       values ($1, $2, $3::jsonb, $4, $5)
       on conflict (id) do nothing`,
      [page.id, page.title, json(page.content), page.seoTitle, page.seoDescription],
    );
  }

  for (const link of defaultNavLinks) {
    await db.query(
      `insert into nav_links (id, label, href, location, external, sort_order, visible)
       values ($1, $2, $3, $4, $5, $6, $7)
       on conflict (id) do nothing`,
      [
        seededId('nav', `${link.location}:${link.label}`),
        link.label,
        link.href,
        link.location,
        link.external,
        link.sortOrder,
        link.visible,
      ],
    );
  }

  for (const skill of defaultSkills) {
    await db.query(
      `insert into skills (id, name, category, icon, proficiency, sort_order, visible)
       values ($1, $2, $3, $4, $5, $6, true)
       on conflict (id) do nothing`,
      [
        seededId('skill', skill.name),
        skill.name,
        skill.category,
        skill.icon || null,
        skill.proficiency,
        skill.sortOrder,
      ],
    );
  }

  for (const item of defaultExperiences) {
    await db.query(
      `insert into experiences (id, kind, company, position, description, period, link, sort_order, visible)
       values ($1, $2, $3, $4, $5, $6, $7, $8, true)
       on conflict (id) do nothing`,
      [
        seededId('experience', `${item.kind}:${item.company}`),
        item.kind,
        item.company,
        item.position,
        item.description,
        item.period,
        item.link,
        item.sortOrder,
      ],
    );
  }

  for (const service of defaultServices) {
    await db.query(
      `insert into services (id, title, description, icon, price, sort_order, visible)
       values ($1, $2, $3, $4, $5, $6, true)
       on conflict (id) do nothing`,
      [
        seededId('service', service.title),
        service.title,
        service.description,
        service.icon,
        service.price,
        service.sortOrder,
      ],
    );
  }

  for (const project of defaultProjects) {
    await db.query(
      `insert into projects
         (id, slug, title, summary, description, cover_url, gallery, category, tags,
          repo_url, live_url, featured, status, sort_order, published_at)
       values ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9::jsonb,$10,$11,$12,$13,$14,
          case when $13 = 'published' then now() else null end)
       on conflict (slug) do nothing`,
      [
        seededId('project', project.slug),
        project.slug,
        project.title,
        project.summary,
        project.description,
        project.coverUrl,
        json(project.gallery),
        project.category,
        json(project.tags),
        project.repoUrl,
        project.liveUrl,
        project.featured,
        project.status,
        project.sortOrder,
      ],
    );
  }

  await db.query(
    `insert into settings (key, value) values ('seeded', 'true'::jsonb)
     on conflict (key) do nothing`,
  );
};

export const seedDefaults = async (db: Db): Promise<void> => {
  await db.transaction(async (tx) => {
    await seedDefaultsOn(tx);
  });
};
