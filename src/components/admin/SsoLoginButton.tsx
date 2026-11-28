'use client'

import { Banner, Button } from '@payloadcms/ui'
import { useSearchParams } from 'next/navigation'

const ERROR_MESSAGES: Record<string, string> = {
  forbidden: 'Your Zitadel account has no CMS role. Ask an administrator to grant cms_admin, cms_editor, or cms_author.',
  invalid_state: 'Your sign-in session expired or was tampered with. Please try again.',
  missing_claims: 'Zitadel did not return an email address for your account.',
  sso_failed: 'Sign-in with Zitadel failed. Please try again.',
  sso_unavailable: 'Zitadel is unreachable right now.',
}

export function SsoLoginButton({ ssoMode }: { ssoMode?: 'sso' | 'fallback' }) {
  const searchParams = useSearchParams()
  const errorCode = searchParams.get('sso_error')
  const redirect = searchParams.get('redirect')
  const href = `/api/users/oidc/login${redirect ? `?returnTo=${encodeURIComponent(redirect)}` : ''}`

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', marginTop: '1rem' }}>
      {ssoMode === 'fallback' ? (
        <Banner type="info">
          Zitadel SSO was unreachable when the CMS started, so local login is enabled for break-glass
          accounts.
        </Banner>
      ) : null}
      {errorCode ? (
        <Banner type="error">{ERROR_MESSAGES[errorCode] ?? 'Sign-in failed.'}</Banner>
      ) : null}
      <Button el="anchor" url={href} buttonStyle="primary" size="large">
        Sign in with Zitadel
      </Button>
    </div>
  )
}
