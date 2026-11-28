import { createHash } from 'node:crypto'

import { jwtVerify, SignJWT, type JWTPayload } from 'jose'

export const SESSION_COOKIE = 'payload-zitadel'
export const STATE_COOKIE = 'payload-zitadel-state'
export const SESSION_TTL_SECONDS = 8 * 60 * 60
export const STATE_TTL_SECONDS = 10 * 60

const ISSUER = 'payload-zitadel'

/** Derive a dedicated signing key from the Payload secret so tokens can't be swapped with Payload's own JWTs. */
function signingKey(secret: string, purpose: 'session' | 'state'): Uint8Array {
  return createHash('sha256').update(`${secret}:zitadel:${purpose}`).digest()
}

export async function signToken(
  secret: string,
  purpose: 'session' | 'state',
  claims: JWTPayload,
  ttlSeconds: number,
): Promise<string> {
  return new SignJWT(claims)
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(ISSUER)
    .setAudience(purpose)
    .setIssuedAt()
    .setExpirationTime(`${ttlSeconds}s`)
    .sign(signingKey(secret, purpose))
}

export async function verifyToken<T extends JWTPayload>(
  secret: string,
  purpose: 'session' | 'state',
  token: string | undefined,
): Promise<T | null> {
  if (!token) return null
  try {
    const { payload } = await jwtVerify(token, signingKey(secret, purpose), {
      issuer: ISSUER,
      audience: purpose,
      algorithms: ['HS256'],
    })
    return payload as T
  } catch {
    return null
  }
}

export function readCookie(headers: Headers, name: string): string | undefined {
  const raw = headers.get('cookie')
  if (!raw) return undefined
  for (const part of raw.split(';')) {
    const index = part.indexOf('=')
    if (index === -1) continue
    if (part.slice(0, index).trim() === name) {
      return decodeURIComponent(part.slice(index + 1).trim())
    }
  }
  return undefined
}

export function serializeCookie(
  name: string,
  value: string,
  { maxAge, secure, path = '/' }: { maxAge: number; secure: boolean; path?: string },
): string {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    `Path=${path}`,
    `Max-Age=${maxAge}`,
    'HttpOnly',
    'SameSite=Lax',
  ]
  if (maxAge === 0) parts.push('Expires=Thu, 01 Jan 1970 00:00:00 GMT')
  if (secure) parts.push('Secure')
  return parts.join('; ')
}

export const isSecureServer = (serverURL: string): boolean => serverURL.startsWith('https://')
