'use client'

import { LogOutIcon } from '@payloadcms/ui'
import { useState } from 'react'

/**
 * Replaces Payload's logout button. It revokes the Zitadel-backed session (and any local session cookie),
 * then sends the browser through Zitadel's end-session endpoint.
 */
export function SsoLogoutButton() {
  const [busy, setBusy] = useState(false)

  const onClick = async () => {
    if (busy) return
    setBusy(true)
    try {
      // Also end a local (fallback-mode) Payload session if there is one.
      await fetch('/api/users/logout', { method: 'POST', credentials: 'include' }).catch(() => undefined)
      const response = await fetch('/api/users/oidc/logout', { method: 'POST', credentials: 'include' })
      const { redirect } = (await response.json()) as { redirect?: string }
      window.location.href = redirect ?? '/admin/login'
    } catch {
      window.location.href = '/admin/login'
    }
  }

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Log out"
      title="Log out"
      disabled={busy}
      style={{ background: 'none', border: 0, cursor: 'pointer', padding: 0, color: 'inherit' }}
    >
      <LogOutIcon />
    </button>
  )
}
