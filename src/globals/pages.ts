import type { GlobalConfig } from 'payload'

import { anyone, isEditor } from '../access/roles'

/** Replaces the Directus singletons: about, contactpage, projectpage, skillpage. */
const contentPage = (slug: string, label: string): GlobalConfig => ({
  slug,
  label,
  access: { read: anyone, update: isEditor },
  versions: { drafts: false, max: 25 },
  fields: [
    { name: 'heading', type: 'text' },
    { name: 'content', type: 'richText' },
  ],
})

export const About = contentPage('about', 'About Page')
export const Contact = contentPage('contact', 'Contact Page')
export const ProjectsPage = contentPage('projectsPage', 'Projects Page')
export const SkillsPage = contentPage('skillsPage', 'Skills Page')

/** Replaces the Directus `landingpage` singleton. */
export const Landing: GlobalConfig = {
  slug: 'landing',
  label: 'Landing Page',
  access: { read: anyone, update: isEditor },
  versions: { drafts: false, max: 25 },
  fields: [
    {
      name: 'aboutSection',
      type: 'richText',
      admin: { description: 'The first H1 is used as the section heading.' },
    },
    { name: 'skills', type: 'relationship', relationTo: 'skills', hasMany: true },
    { name: 'projects', type: 'relationship', relationTo: 'projects', hasMany: true },
  ],
}
