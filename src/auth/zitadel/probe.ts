import { discoverZitadel } from './client'
import { getZitadelSettings } from './config'

export type SsoMode = 'sso' | 'fallback'

export interface SsoModeResult {
  mode: SsoMode
  reason?: string
}

/**
 * Probes Zitadel at startup.
 *
 * - Reachable           -> 'sso': SSO-only. Payload's local email/password login is disabled.
 * - Unreachable/unset   -> 'fallback': local login is re-enabled for break-glass accounts.
 *
 * The result is fixed until the next restart. Set SSO_MODE=sso|fallback to skip the probe.
 */
export async function resolveSsoMode(): Promise<SsoModeResult> {
  const forced = process.env.SSO_MODE
  if (forced === 'sso' || forced === 'fallback') {
    return { mode: forced, reason: 'forced by SSO_MODE' }
  }

  const settings = getZitadelSettings()
  if (!settings) {
    return { mode: 'fallback', reason: 'ZITADEL_ISSUER / ZITADEL_CLIENT_ID are not set' }
  }

  const timeout = Number(process.env.ZITADEL_PROBE_TIMEOUT_SECONDS ?? 5)
  try {
    await discoverZitadel(settings, Number.isFinite(timeout) && timeout > 0 ? timeout : 5)
    return { mode: 'sso' }
  } catch (error) {
    return {
      mode: 'fallback',
      reason: `Zitadel discovery failed for ${settings.issuer}: ${(error as Error).message}`,
    }
  }
}

export function logSsoMode({ mode, reason }: SsoModeResult): void {
  if (mode === 'sso') {
    console.info('[auth] Zitadel reachable: SSO-only mode (local password login disabled).')
    return
  }
  console.warn(
    [
      '',
      '!!! [auth] FALLBACK MODE: Zitadel SSO unavailable. Local password login is ENABLED',
      `!!! [auth] for break-glass accounts only (users with "Allow local login"). Reason: ${reason}`,
      '!!! [auth] Restart Payload once Zitadel is reachable to return to SSO-only mode.',
      '',
    ].join('\n'),
  )
}
