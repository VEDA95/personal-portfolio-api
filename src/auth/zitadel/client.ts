import * as oidc from 'openid-client'

import { getZitadelSettings, type ZitadelSettings } from './config'

let cached: { config: oidc.Configuration; settings: ZitadelSettings } | null = null
let pending: Promise<{ config: oidc.Configuration; settings: ZitadelSettings }> | null = null

/**
 * Runs OIDC discovery against Zitadel. `timeoutSeconds` caps the discovery request.
 */
export async function discoverZitadel(
  settings: ZitadelSettings,
  timeoutSeconds = 10,
): Promise<oidc.Configuration> {
  const clientAuth = settings.clientSecret
    ? oidc.ClientSecretBasic(settings.clientSecret)
    : oidc.None()

  return oidc.discovery(
    new URL(settings.issuer),
    settings.clientId,
    settings.clientSecret ? undefined : { token_endpoint_auth_method: 'none' },
    clientAuth,
    {
      timeout: timeoutSeconds,
      execute: settings.allowInsecure ? [oidc.allowInsecureRequests] : undefined,
    },
  )
}

/**
 * Returns a cached openid-client Configuration for Zitadel. The cache is filled
 * lazily, so a Zitadel outage at startup doesn't stop SSO from working once
 * Zitadel comes back.
 */
export async function getZitadelClient(): Promise<{
  config: oidc.Configuration
  settings: ZitadelSettings
}> {
  if (cached) return cached
  if (pending) return pending

  const settings = getZitadelSettings()
  if (!settings) throw new Error('Zitadel SSO is not configured (ZITADEL_ISSUER / ZITADEL_CLIENT_ID).')

  pending = discoverZitadel(settings)
    .then((config) => {
      cached = { config, settings }
      return cached
    })
    .finally(() => {
      pending = null
    })

  return pending
}

export { oidc }
