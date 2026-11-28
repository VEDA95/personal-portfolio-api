import { postgresAdapter } from '@payloadcms/db-postgres'
import { BlocksFeature, CodeBlock, lexicalEditor } from '@payloadcms/richtext-lexical'
import path from 'path'
import { buildConfig } from 'payload'
import sharp from 'sharp'
import { fileURLToPath } from 'url'

import { logSsoMode, resolveSsoMode } from './auth/zitadel/probe'
import { Media } from './collections/Media'
import { Posts } from './collections/Posts'
import { Projects } from './collections/Projects'
import { Skills } from './collections/Skills'
import { createUsersCollection } from './collections/Users'
import { About, Contact, Landing, ProjectsPage, SkillsPage } from './globals/pages'
import { migrations } from './migrations'

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)

const serverURL = (process.env.PAYLOAD_PUBLIC_SERVER_URL || 'http://localhost:3001').replace(/\/+$/, '')
const frontendOrigins = (process.env.FRONTEND_ORIGINS || 'https://stefanscorner.dev,http://localhost:3000')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean)

// Probe Zitadel once at startup: reachable -> SSO-only, unreachable -> break-glass local login.
const sso = await resolveSsoMode()
logSsoMode(sso)

const Users = createUsersCollection(sso.mode)

export default buildConfig({
  serverURL,
  admin: {
    user: Users.slug,
    importMap: {
      baseDir: path.resolve(dirname),
    },
    meta: { titleSuffix: " - Stefan's Corner CMS" },
    components: {
      afterLogin: [
        {
          path: '/components/admin/SsoLoginButton#SsoLoginButton',
          clientProps: { ssoMode: sso.mode },
        },
      ],
      logout: {
        Button: '/components/admin/SsoLogoutButton#SsoLogoutButton',
      },
    },
  },
  collections: [Users, Media, Posts, Projects, Skills],
  globals: [Landing, About, Contact, ProjectsPage, SkillsPage],
  editor: lexicalEditor({
    features: ({ defaultFeatures }) => [
      ...defaultFeatures,
      BlocksFeature({ blocks: [CodeBlock({ defaultLanguage: 'plaintext' })] }),
    ],
  }),
  cors: [serverURL, ...frontendOrigins],
  csrf: [serverURL, ...frontendOrigins],
  secret: process.env.PAYLOAD_SECRET || '',
  custom: { ssoMode: sso.mode },
  typescript: {
    outputFile: path.resolve(dirname, 'payload-types.ts'),
  },
  db: postgresAdapter({
    pool: {
      connectionString: process.env.DATABASE_URL || '',
    },
    idType: 'uuid',
    migrationDir: path.resolve(dirname, 'migrations'),
    // Pending migrations run automatically when the production server starts.
    prodMigrations: migrations,
    // Schema changes go through migrations (`pnpm payload migrate:create`), never dev push in production.
    push: process.env.NODE_ENV !== 'production' && process.env.PAYLOAD_DB_PUSH !== 'false',
  }),
  sharp,
  plugins: [],
})
