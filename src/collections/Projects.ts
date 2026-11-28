import type { CollectionConfig } from 'payload'

import { anyone, isEditor } from '../access/roles'
import { legacyIdField, slugField } from '../fields/slug'

export const Projects: CollectionConfig = {
  slug: 'projects',
  admin: {
    useAsTitle: 'name',
    defaultColumns: ['name', 'shortDescription', 'updatedAt'],
  },
  access: {
    read: anyone,
    create: isEditor,
    update: isEditor,
    delete: isEditor,
  },
  defaultSort: 'createdAt',
  fields: [
    { name: 'name', type: 'text', required: true },
    { name: 'shortDescription', type: 'textarea' },
    { name: 'panelImage', type: 'upload', relationTo: 'media' },
    { name: 'content', type: 'richText' },
    slugField('name'),
    legacyIdField,
  ],
}
