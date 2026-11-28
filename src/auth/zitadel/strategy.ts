import type { AuthStrategy } from 'payload'

import { readCookie, SESSION_COOKIE, verifyToken } from './cookies'

export interface ZitadelSessionClaims {
  /** Payload user ID */
  uid: string
  /** Must match users.sessionVersion. Logout bumps the version, which revokes every outstanding cookie. */
  ver: number
  /** Zitadel ID token, kept for RP-initiated logout (id_token_hint). */
  idt?: string
}

/**
 * Authenticates admin/API requests from the signed `payload-zitadel` session cookie
 * issued by the OIDC callback endpoint.
 */
export const zitadelStrategy: AuthStrategy = {
  name: 'zitadel',
  authenticate: async ({ headers, payload }) => {
    const claims = await verifyToken<ZitadelSessionClaims & Record<string, unknown>>(
      payload.secret,
      'session',
      readCookie(headers, SESSION_COOKIE),
    )
    if (!claims?.uid) return { user: null }

    const user = await payload
      .findByID({ collection: 'users', id: claims.uid, depth: 0, overrideAccess: true })
      .catch(() => null)

    if (!user || !user.role || (user.sessionVersion ?? 0) !== claims.ver) {
      return { user: null }
    }

    return { user: { ...user, collection: 'users', _strategy: 'zitadel' } }
  },
}
