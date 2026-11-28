import type { CollectionConfig } from 'payload'

import { editorOrOwnDocument, isAuthor, publishedOrStaff } from '../access/roles'
import { legacyIdField, slugField } from '../fields/slug'

export const POST_CATEGORIES = [
  { label: 'General', value: 'general' },
  { label: 'Software / Tech', value: 'software-and-tech' },
  { label: 'After Hours', value: 'after-hours' },
]

export const Posts: CollectionConfig = {
  slug: 'posts',
  admin: {
    useAsTitle: 'title',
    defaultColumns: ['title', 'category', '_status', 'updatedAt'],
  },
  versions: {
    drafts: true,
    maxPerDoc: 25,
  },
  access: {
    read: publishedOrStaff,
    create: isAuthor,
    update: editorOrOwnDocument,
    delete: editorOrOwnDocument,
  },
  defaultSort: '-createdAt',
  fields: [
    { name: 'title', type: 'text', required: true },
    {
      name: 'category',
      type: 'select',
      required: true,
      defaultValue: 'general',
      options: POST_CATEGORIES,
      index: true,
    },
    { name: 'featuredImage', type: 'upload', relationTo: 'media' },
    { name: 'content', type: 'richText' },
    slugField('title'),
    {
      name: 'author',
      type: 'relationship',
      relationTo: 'users',
      admin: { position: 'sidebar' },
      hooks: {
        beforeChange: [({ req, value, operation }) => (operation === 'create' && !value ? req.user?.id : value)],
      },
    },
    legacyIdField,
  ],
}
