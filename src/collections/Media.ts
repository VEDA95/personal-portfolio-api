import path from 'node:path'

import type { CollectionConfig } from 'payload'

import { anyone, isAuthor, isEditor } from '../access/roles'

export const Media: CollectionConfig = {
  slug: 'media',
  access: {
    read: anyone,
    create: isAuthor,
    update: isAuthor,
    delete: isEditor,
  },
  upload: {
    staticDir: path.resolve(process.env.MEDIA_DIR || 'media'),
    mimeTypes: ['image/*'],
    focalPoint: true,
    imageSizes: [
      { name: 'card', width: 600 },
      { name: 'hero', width: 1600 },
    ],
  },
  fields: [
    { name: 'alt', type: 'text' },
    { name: 'caption', type: 'text' },
    {
      name: 'legacyId',
      type: 'text',
      index: true,
      admin: { readOnly: true, position: 'sidebar', description: 'Directus file ID (migration only).' },
    },
  ],
}
