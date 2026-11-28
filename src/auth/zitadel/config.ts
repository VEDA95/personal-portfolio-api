import type { UserRole } from '../../access/roles'

export interface ZitadelSettings {
  /** Zitadel instance URL, e.g. https://auth.example.com */
  issuer: string
  clientId: string
  /** Optional. Omit for a PKCE-only (public) client. */
  clientSecret?: string
  /** Zitadel project ID. Used to request the project audience and project roles. */
  projectId?: string
  /** Zitadel project role key -> Payload role. */
  roleMapping: Record<string, UserRole>
  /** Public URL of this Payload instance (used to build redirect URIs). */
  serverURL: string
  /** Allow plain http issuers (local development only). */
  allowInsecure: boolean
}

export const ZITADEL_ROLES_CLAIM = 'urn:zitadel:iam:org:project:roles'

export const DEFAULT_ROLE_MAPPING: Record<string, UserRole> = {
  cms_admin: 'admin',
  cms_editor: 'editor',
  cms_author: 'author',
}

function parseRoleMapping(raw: string | undefined): Record<string, UserRole> {
  if (!raw) return DEFAULT_ROLE_MAPPING
  // Format: "zitadelRole:payloadRole,zitadelRole2:payloadRole2"
  const mapping: Record<string, UserRole> = {}
  for (const pair of raw.split(',')) {
    const [key, value] = pair.split(':').map((part) => part.trim())
    if (key && (value === 'admin' || value === 'editor' || value === 'author')) {
      mapping[key] = value
    }
  }
  return Object.keys(mapping).length > 0 ? mapping : DEFAULT_ROLE_MAPPING
}

/**
 * Returns the Zitadel settings, or null when SSO isn't configured.
 */
export function getZitadelSettings(): ZitadelSettings | null {
  const issuer = process.env.ZITADEL_ISSUER?.trim()
  const clientId = process.env.ZITADEL_CLIENT_ID?.trim()
  if (!issuer || !clientId) return null

  return {
    issuer: issuer.replace(/\/+$/, ''),
    clientId,
    clientSecret: process.env.ZITADEL_CLIENT_SECRET?.trim() || undefined,
    projectId: process.env.ZITADEL_PROJECT_ID?.trim() || undefined,
    roleMapping: parseRoleMapping(process.env.ZITADEL_ROLE_MAPPING),
    serverURL: (process.env.PAYLOAD_PUBLIC_SERVER_URL || 'http://localhost:3001').replace(/\/+$/, ''),
    allowInsecure: process.env.ZITADEL_ALLOW_INSECURE === 'true',
  }
}

export const callbackPath = '/api/users/oidc/callback'
