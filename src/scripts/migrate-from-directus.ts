/**
 * One-off migration: Directus -> Payload.
 *
 *   pnpm migrate:directus            # import
 *   DRY_RUN=1 pnpm migrate:directus  # print converted Lexical JSON, write nothing
 *
 * Env:
 *   DIRECTUS_URL    (default https://api.stefanscorner.dev)
 *   DIRECTUS_TOKEN  optional static token (needed to read drafts / non-public files)
 *
 * Idempotent: documents are matched on `legacyId` (the Directus UUID) and updated in place.
 */
import config from '@payload-config'
import { getPayload, type Payload } from 'payload'

import {
  editorJsToLexical,
  imageFileIds,
  type EditorJsDocument,
  type LexicalDocument,
} from './lib/editorjs-to-lexical'

const DIRECTUS_URL = (process.env.DIRECTUS_URL || 'https://api.stefanscorner.dev').replace(/\/+$/, '')
const DIRECTUS_TOKEN = process.env.DIRECTUS_TOKEN
const DRY_RUN = process.env.DRY_RUN === '1' || process.argv.includes('--dry-run')

// ---------------------------------------------------------------------------
// Directus shapes (only the fields we use)
// ---------------------------------------------------------------------------

interface DirectusFile {
  id: string
  filename_download: string
  title: string | null
  description: string | null
  type: string | null
}

interface DirectusSkill {
  id: string
  date_created: string
  name: string
  icon: string | null
  category: string | null
  shortdescription: string | null
  longdescription: string | null
}

interface DirectusProject {
  id: string
  date_created: string
  name: string
  shortdescription: string | null
  panelimg: DirectusFile | string | null
  content: EditorJsDocument | null
}

interface DirectusPost {
  id: string
  status: string
  date_created: string
  title: string
  category: string | null
  postimg: DirectusFile | string | null
  content: EditorJsDocument | null
}

interface DirectusPage {
  heading: string | null
  content: EditorJsDocument | null
}

interface DirectusLanding {
  aboutsection: EditorJsDocument | null
  skills: Array<{ id: string } | string> | null
  projects: Array<{ id: string } | string> | null
}

// ---------------------------------------------------------------------------
// Directus REST helpers
// ---------------------------------------------------------------------------

const directusHeaders = (): HeadersInit => (DIRECTUS_TOKEN ? { Authorization: `Bearer ${DIRECTUS_TOKEN}` } : {})

async function directus<T>(path: string): Promise<T> {
  const response = await fetch(`${DIRECTUS_URL}${path}`, { headers: directusHeaders() })
  if (!response.ok) throw new Error(`Directus ${path} -> ${response.status} ${await response.text()}`)
  return ((await response.json()) as { data: T }).data
}

async function directusOptional<T>(path: string): Promise<T | null> {
  try {
    return await directus<T>(path)
  } catch (error) {
    console.warn(`[directus] ${(error as Error).message}`)
    return null
  }
}

const fileIdOf = (file: DirectusFile | string | null | undefined): string | null =>
  !file ? null : typeof file === 'string' ? file : file.id

// ---------------------------------------------------------------------------
// Payload helpers
// ---------------------------------------------------------------------------

type CollectionWithLegacyId = 'media' | 'posts' | 'projects' | 'skills'

async function findByLegacyId(payload: Payload, collection: CollectionWithLegacyId, legacyId: string) {
  const result = await payload.find({
    collection,
    where: { legacyId: { equals: legacyId } },
    limit: 1,
    depth: 0,
    draft: true,
    overrideAccess: true,
  })
  return result.docs[0] ?? null
}

async function migrateFile(payload: Payload, fileId: string, media: Map<string, string>): Promise<void> {
  if (media.has(fileId)) return

  const existing = await findByLegacyId(payload, 'media', fileId)
  if (existing) {
    media.set(fileId, String(existing.id))
    return
  }

  const meta = await directus<DirectusFile>(`/files/${fileId}`)
  if (DRY_RUN) {
    media.set(fileId, `dry-run:${fileId}`)
    console.log(`[dry-run] would upload ${meta.filename_download}`)
    return
  }

  const response = await fetch(`${DIRECTUS_URL}/assets/${fileId}`, { headers: directusHeaders() })
  if (!response.ok) throw new Error(`Directus asset ${fileId} -> ${response.status}`)
  const data = Buffer.from(await response.arrayBuffer())

  const doc = await payload.create({
    collection: 'media',
    data: {
      alt: meta.description ?? meta.title ?? '',
      caption: meta.title ?? undefined,
      legacyId: fileId,
    },
    file: {
      data,
      mimetype: meta.type ?? response.headers.get('content-type') ?? 'application/octet-stream',
      name: meta.filename_download,
      size: data.length,
    },
    overrideAccess: true,
  })
  media.set(fileId, String(doc.id))
  console.log(`[media] ${meta.filename_download} -> ${doc.id}`)
}

async function migrateFiles(payload: Payload, ids: Iterable<string | null>, media: Map<string, string>) {
  for (const id of new Set([...ids].filter((value): value is string => Boolean(value)))) {
    await migrateFile(payload, id, media)
  }
}

function convert(doc: EditorJsDocument | null, media: Map<string, string>, label: string): LexicalDocument | null {
  const lexical = editorJsToLexical(doc, {
    mediaIdFor: (id) => media.get(id),
    warn: (message) => console.warn(`${label}: ${message}`),
  })
  if (DRY_RUN && lexical) console.log(`\n[dry-run] ${label}\n${JSON.stringify(lexical, null, 2)}`)
  return lexical
}

/** Create or update a document keyed on legacyId. Returns the Payload ID. */
async function upsert(
  payload: Payload,
  collection: Exclude<CollectionWithLegacyId, 'media'>,
  legacyId: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- data shape differs per collection
  data: Record<string, any>,
): Promise<string> {
  if (DRY_RUN) return `dry-run:${legacyId}`
  const existing = await findByLegacyId(payload, collection, legacyId)
  // `draft: false` so posts land with the `_status` we pass instead of always as drafts.
  const doc = existing
    ? await payload.update({ collection, id: existing.id, data, draft: false, overrideAccess: true, depth: 0 })
    : await payload.create({
        collection,
        data: { ...data, legacyId } as never,
        draft: false,
        overrideAccess: true,
        depth: 0,
      })
  console.log(`[${collection}] ${existing ? 'updated' : 'created'} ${legacyId} -> ${doc.id}`)
  return String(doc.id)
}

// ---------------------------------------------------------------------------
// Migration
// ---------------------------------------------------------------------------

async function run(): Promise<void> {
  const payload = await getPayload({ config })
  const media = new Map<string, string>()
  console.log(`Migrating from ${DIRECTUS_URL}${DRY_RUN ? ' (dry run)' : ''}`)

  // Skills
  const skills = await directus<DirectusSkill[]>('/items/skills?fields=*&limit=-1&sort=date_created')
  const skillIds = new Map<string, string>()
  for (const skill of skills) {
    skillIds.set(
      skill.id,
      await upsert(payload, 'skills', skill.id, {
        name: skill.name,
        icon: skill.icon ?? undefined,
        category: skill.category ?? 'general',
        shortDescription: skill.shortdescription ?? undefined,
        longDescription: skill.longdescription ?? undefined,
        createdAt: skill.date_created,
      }),
    )
  }

  // Projects
  const projects = await directus<DirectusProject[]>('/items/projects?fields=*,panelimg.*&limit=-1&sort=date_created')
  await migrateFiles(payload, projects.flatMap((p) => [fileIdOf(p.panelimg), ...imageFileIds(p.content)]), media)
  const projectIds = new Map<string, string>()
  for (const project of projects) {
    const panelImage = fileIdOf(project.panelimg)
    projectIds.set(
      project.id,
      await upsert(payload, 'projects', project.id, {
        name: project.name,
        shortDescription: project.shortdescription ?? undefined,
        panelImage: panelImage ? media.get(panelImage) : undefined,
        content: convert(project.content, media, `project "${project.name}"`),
        createdAt: project.date_created,
      }),
    )
  }

  // Posts (drafts are only visible to Directus with a token)
  const posts = await directus<DirectusPost[]>('/items/posts?fields=*,postimg.*&limit=-1&sort=date_created')
  await migrateFiles(payload, posts.flatMap((p) => [fileIdOf(p.postimg), ...imageFileIds(p.content)]), media)
  for (const post of posts) {
    const featuredImage = fileIdOf(post.postimg)
    await upsert(payload, 'posts', post.id, {
      title: post.title,
      category: post.category ?? 'general',
      featuredImage: featuredImage ? media.get(featuredImage) : undefined,
      content: convert(post.content, media, `post "${post.title}"`),
      _status: post.status === 'published' ? 'published' : 'draft',
      createdAt: post.date_created,
    })
  }

  // Singleton pages -> globals
  const pages: Array<[directusSlug: string, globalSlug: 'about' | 'contact' | 'projectsPage' | 'skillsPage']> = [
    ['about', 'about'],
    ['contactpage', 'contact'],
    ['projectpage', 'projectsPage'],
    ['skillpage', 'skillsPage'],
  ]
  for (const [directusSlug, globalSlug] of pages) {
    const page = await directusOptional<DirectusPage>(`/items/${directusSlug}?fields=*`)
    if (!page) continue
    await migrateFiles(payload, imageFileIds(page.content), media)
    const content = convert(page.content, media, `global "${globalSlug}"`)
    if (!DRY_RUN) {
      await payload.updateGlobal({
        slug: globalSlug,
        data: { heading: page.heading ?? undefined, content },
        overrideAccess: true,
      })
      console.log(`[globals] ${globalSlug} updated`)
    }
  }

  // Landing page
  const landing = await directusOptional<DirectusLanding>('/items/landingpage?fields=aboutsection,skills.id,projects.id')
  if (landing) {
    await migrateFiles(payload, imageFileIds(landing.aboutsection), media)
    const idOf = (value: { id: string } | string) => (typeof value === 'string' ? value : value.id)
    const aboutSection = convert(landing.aboutsection, media, 'global "landing"')
    if (!DRY_RUN) {
      await payload.updateGlobal({
        slug: 'landing',
        data: {
          aboutSection,
          skills: (landing.skills ?? []).map(idOf).map((id) => skillIds.get(id)).filter(Boolean) as string[],
          projects: (landing.projects ?? []).map(idOf).map((id) => projectIds.get(id)).filter(Boolean) as string[],
        },
        overrideAccess: true,
      })
      console.log('[globals] landing updated')
    }
  }

  console.log(
    `\nDone: ${skills.length} skills, ${projects.length} projects, ${posts.length} posts, ${media.size} files.`,
  )
}

try {
  await run()
  process.exit(0)
} catch (error) {
  console.error(error)
  process.exit(1)
}
