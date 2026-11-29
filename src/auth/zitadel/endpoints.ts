import { randomBytes } from 'node:crypto'

import type { Endpoint, PayloadRequest } from 'payload'

import { ROLE_RANK, type UserRole } from '../../access/roles'
import { getZitadelClient, oidc } from './client'
import { callbackPath, ZITADEL_ROLES_CLAIM, type ZitadelSettings } from './config'
import {
  isSecureServer,
  readCookie,
  serializeCookie,
  SESSION_COOKIE,
  SESSION_TTL_SECONDS,
  signToken,
  STATE_COOKIE,
  STATE_TTL_SECONDS,
  verifyToken,
} from './cookies'
import type { ZitadelSessionClaims } from './strategy'

const ADMIN_ROUTE = '/admin'

interface StateClaims {
  state: string
  nonce: string
  verifier: string
  returnTo: string
}

function redirect(location: string, cookies: string[] = []): Response {
  const headers = new Headers({ Location: location, 'Cache-Control': 'no-store' })
  for (const cookie of cookies) headers.append('Set-Cookie', cookie)
  return new Response(null, { status: 302, headers })
}

function loginError(settings: ZitadelSettings | null, code: string, extraCookies: string[] = []): Response {
  const base = settings?.serverURL ?? ''
  return redirect(`${base}${ADMIN_ROUTE}/login?sso_error=${encodeURIComponent(code)}`, extraCookies)
}

/** Only allow redirects back into the admin panel. */
function safeReturnTo(value: string | null): string {
  if (value && value.startsWith(`${ADMIN_ROUTE}`) && !value.startsWith('//')) return value
  return ADMIN_ROUTE
}

/**
 * Zitadel puts role grants in `urn:zitadel:iam:org:project:roles` and
 * `urn:zitadel:iam:org:project:<projectId>:roles`. Both are objects keyed by role key.
 */
export function extractZitadelRoles(claims: Record<string, unknown>, projectId?: string): string[] {
  const keys = new Set<string>()
  const candidates = [claims[ZITADEL_ROLES_CLAIM]]
  if (projectId) candidates.push(claims[`urn:zitadel:iam:org:project:${projectId}:roles`])
  for (const value of candidates) {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      for (const key of Object.keys(value)) keys.add(key)
    }
  }
  return [...keys]
}

export function mapHighestRole(
  zitadelRoles: string[],
  mapping: Record<string, UserRole>,
): UserRole | null {
  let best: UserRole | null = null
  for (const key of zitadelRoles) {
    const mapped = mapping[key]
    if (mapped && (!best || ROLE_RANK[mapped] > ROLE_RANK[best])) best = mapped
  }
  return best
}

const loginEndpoint: Endpoint = {
  path: '/oidc/login',
  method: 'get',
  handler: async (req: PayloadRequest) => {
    let client
    try {
      client = await getZitadelClient()
    } catch (error) {
      req.payload.logger.error({ err: error }, '[auth] Zitadel discovery failed during login')
      return loginError(null, 'sso_unavailable')
    }
    const { config, settings } = client

    const verifier = oidc.randomPKCECodeVerifier()
    const state = oidc.randomState()
    const nonce = oidc.randomNonce()
    const returnTo = safeReturnTo(req.searchParams?.get('returnTo') ?? null)

    const scopes = ['openid', 'profile', 'email', 'urn:zitadel:iam:org:projects:roles']
    if (settings.projectId) {
      scopes.push(`urn:zitadel:iam:org:project:id:${settings.projectId}:aud`)
    }

    const authorizationUrl = oidc.buildAuthorizationUrl(config, {
      redirect_uri: `${settings.serverURL}${callbackPath}`,
      scope: scopes.join(' '),
      code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
      code_challenge_method: 'S256',
      state,
      nonce,
    })

    const stateToken = await signToken(
      req.payload.secret,
      'state',
      { state, nonce, verifier, returnTo } satisfies StateClaims,
      STATE_TTL_SECONDS,
    )

    return redirect(authorizationUrl.href, [
      serializeCookie(STATE_COOKIE, stateToken, {
        maxAge: STATE_TTL_SECONDS,
        secure: isSecureServer(settings.serverURL),
        path: '/api/users/oidc',
      }),
    ])
  },
}

const callbackEndpoint: Endpoint = {
  path: '/oidc/callback',
  method: 'get',
  handler: async (req: PayloadRequest) => {
    const { payload } = req
    let client
    try {
      client = await getZitadelClient()
    } catch (error) {
      payload.logger.error({ err: error }, '[auth] Zitadel discovery failed during callback')
      return loginError(null, 'sso_unavailable')
    }
    const { config, settings } = client
    const secure = isSecureServer(settings.serverURL)
    const clearState = serializeCookie(STATE_COOKIE, '', { maxAge: 0, secure, path: '/api/users/oidc' })

    const stored = await verifyToken<StateClaims & Record<string, unknown>>(
      payload.secret,
      'state',
      readCookie(req.headers, STATE_COOKIE),
    )
    if (!stored) return loginError(settings, 'invalid_state', [clearState])

    // Rebuild the callback URL from the public server URL: behind a reverse proxy req.url is the internal address.
    const incoming = new URL(req.url ?? `${settings.serverURL}${callbackPath}`)
    const currentUrl = new URL(`${settings.serverURL}${callbackPath}${incoming.search}`)

    let claims: Record<string, unknown>
    let idToken: string | undefined
    try {
      const tokens = await oidc.authorizationCodeGrant(config, currentUrl, {
        pkceCodeVerifier: stored.verifier,
        expectedState: stored.state,
        expectedNonce: stored.nonce,
        idTokenExpected: true,
      })
      claims = (tokens.claims() ?? {}) as Record<string, unknown>
      idToken = tokens.id_token

      // By default Zitadel keeps profile/email (and role) claims out of the ID token and serves
      // them from the userinfo endpoint. Fetch them there when the ID token doesn't have them.
      const sub = typeof claims.sub === 'string' ? claims.sub : null
      const missingProfile = typeof claims.email !== 'string'
      const missingRoles = extractZitadelRoles(claims, settings.projectId).length === 0
      if (sub && (missingProfile || missingRoles)) {
        const userInfo = (await oidc.fetchUserInfo(config, tokens.access_token, sub)) as Record<string, unknown>
        // ID token claims win; userinfo only fills the gaps.
        claims = { ...userInfo, ...claims }
        if (missingRoles) {
          for (const [key, value] of Object.entries(userInfo)) {
            if (key.startsWith('urn:zitadel:iam:org:project:')) claims[key] = value
          }
        }
      }
    } catch (error) {
      payload.logger.warn({ err: error }, '[auth] Zitadel code exchange or userinfo request failed')
      return loginError(settings, 'sso_failed', [clearState])
    }

    const sub = typeof claims.sub === 'string' ? claims.sub : null
    const email = typeof claims.email === 'string' ? claims.email.toLowerCase() : null
    const emailVerified = claims.email_verified === true
    const name =
      (typeof claims.name === 'string' && claims.name) ||
      (typeof claims.preferred_username === 'string' && claims.preferred_username) ||
      email ||
      undefined
    if (!sub || !email) return loginError(settings, 'missing_claims', [clearState])

    const role = mapHighestRole(extractZitadelRoles(claims, settings.projectId), settings.roleMapping)

    // Look up by Zitadel subject first, then link a pre-existing account by verified email.
    let user =
      (
        await payload.find({
          collection: 'users',
          where: { zitadelSub: { equals: sub } },
          limit: 1,
          depth: 0,
          overrideAccess: true,
        })
      ).docs[0] ?? null

    if (!user && emailVerified) {
      user =
        (
          await payload.find({
            collection: 'users',
            where: { email: { equals: email } },
            limit: 1,
            depth: 0,
            overrideAccess: true,
          })
        ).docs[0] ?? null
    }

    if (!role) {
      // Role was removed in Zitadel: revoke any outstanding SSO sessions for this account.
      if (user) {
        await payload.update({
          collection: 'users',
          id: user.id,
          data: { sessionVersion: (user.sessionVersion ?? 0) + 1 },
          overrideAccess: true,
        })
      }
      payload.logger.warn(`[auth] Zitadel user ${sub} has no CMS role; login refused.`)
      return loginError(settings, 'forbidden', [clearState])
    }

    if (user) {
      user = await payload.update({
        collection: 'users',
        id: user.id,
        data: { zitadelSub: sub, role, name, email },
        overrideAccess: true,
        depth: 0,
      })
    } else {
      user = await payload.create({
        collection: 'users',
        data: {
          email,
          name,
          role,
          zitadelSub: sub,
          localLoginAllowed: false,
          // Local login stays unusable for SSO-provisioned accounts unless an admin sets a password.
          password: randomBytes(32).toString('base64url'),
        },
        overrideAccess: true,
        depth: 0,
      })
      payload.logger.info(`[auth] Provisioned ${email} (${role}) from Zitadel.`)
    }

    const sessionToken = await signToken(
      payload.secret,
      'session',
      { uid: String(user.id), ver: user.sessionVersion ?? 0, idt: idToken } satisfies ZitadelSessionClaims,
      SESSION_TTL_SECONDS,
    )

    return redirect(`${settings.serverURL}${stored.returnTo}`, [
      clearState,
      serializeCookie(SESSION_COOKIE, sessionToken, { maxAge: SESSION_TTL_SECONDS, secure }),
    ])
  },
}

/**
 * POST /api/users/oidc/logout
 * Revokes SSO sessions, clears cookies, and returns the Zitadel end-session URL to navigate to.
 */
const logoutEndpoint: Endpoint = {
  path: '/oidc/logout',
  method: 'post',
  handler: async (req: PayloadRequest) => {
    const { payload } = req
    const serverURL = (process.env.PAYLOAD_PUBLIC_SERVER_URL || 'http://localhost:3001').replace(/\/+$/, '')
    const secure = isSecureServer(serverURL)
    const loginUrl = `${serverURL}${ADMIN_ROUTE}/login`

    const claims = await verifyToken<ZitadelSessionClaims & Record<string, unknown>>(
      payload.secret,
      'session',
      readCookie(req.headers, SESSION_COOKIE),
    )

    if (claims?.uid) {
      const user = await payload
        .findByID({ collection: 'users', id: claims.uid, depth: 0, overrideAccess: true })
        .catch(() => null)
      if (user) {
        await payload.update({
          collection: 'users',
          id: user.id,
          data: { sessionVersion: (user.sessionVersion ?? 0) + 1 },
          overrideAccess: true,
        })
      }
    }

    let redirectTo = loginUrl
    if (claims) {
      try {
        const { config } = await getZitadelClient()
        const params: Record<string, string> = { post_logout_redirect_uri: loginUrl }
        if (claims.idt) params.id_token_hint = claims.idt
        redirectTo = oidc.buildEndSessionUrl(config, params).href
      } catch {
        // Zitadel unreachable: local logout only.
      }
    }

    const headers = new Headers({ 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    headers.append('Set-Cookie', serializeCookie(SESSION_COOKIE, '', { maxAge: 0, secure }))
    headers.append(
      'Set-Cookie',
      serializeCookie(`${payload.config.cookiePrefix}-token`, '', { maxAge: 0, secure }),
    )
    return new Response(JSON.stringify({ redirect: redirectTo }), { status: 200, headers })
  },
}

export const zitadelEndpoints: Endpoint[] = [loginEndpoint, callbackEndpoint, logoutEndpoint]
