import type { CollectionConfig } from 'payload'

import { anyone, isEditor } from '../access/roles'
import { legacyIdField, slugField } from '../fields/slug'

export const Skills: CollectionConfig = {
  slug: 'skills',
  admin: {
    useAsTitle: 'name',
    defaultColumns: ['name', 'category', 'icon'],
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
    {
      name: 'icon',
      type: 'text',
      admin: { description: 'Font Awesome class string, e.g. "fa-brands fa-react".' },
    },
    {
      name: 'category',
      type: 'select',
      required: true,
      defaultValue: 'general',
      options: [
        { label: 'General', value: 'general' },
        { label: 'Network Engineering', value: 'network_engineering' },
        { label: 'System Administration', value: 'sys_administration' },
        { label: 'Software Development', value: 'software_development' },
      ],
    },
    { name: 'shortDescription', type: 'textarea' },
    { name: 'longDescription', type: 'textarea' },
    slugField('name'),
    legacyIdField,
  ],
}
