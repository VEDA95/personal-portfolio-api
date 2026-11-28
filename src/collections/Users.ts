import { APIError, type CollectionConfig } from 'payload'

import { adminOrSelf, isAdmin, isAdminField, USER_ROLES } from '../access/roles'
import { zitadelEndpoints } from '../auth/zitadel/endpoints'
import type { SsoMode } from '../auth/zitadel/probe'
import { zitadelStrategy } from '../auth/zitadel/strategy'

export function createUsersCollection(ssoMode: SsoMode): CollectionConfig {
  return {
    slug: 'users',
    admin: {
      useAsTitle: 'email',
      defaultColumns: ['email', 'name', 'role', 'localLoginAllowed'],
    },
    auth: {
      strategies: [zitadelStrategy],
      // SSO mode: no password login. `enableFields` keeps the password columns, so the
      // schema and generated types are the same in both modes.
      disableLocalStrategy: ssoMode === 'sso' ? { enableFields: true } : undefined,
      tokenExpiration: 8 * 60 * 60,
    },
    access: {
      read: adminOrSelf,
      create: isAdmin,
      update: adminOrSelf,
      delete: isAdmin,
      admin: ({ req }) => Boolean(req.user),
    },
    endpoints: zitadelEndpoints,
    hooks: {
      beforeLogin: [
        ({ user }) => {
          // Only reachable in fallback mode (the local strategy is disabled otherwise).
          if (!user?.localLoginAllowed) {
            throw new APIError(
              'Password login is limited to break-glass accounts while Zitadel SSO is unavailable.',
              403,
              undefined,
              true,
            )
          }
          return user
        },
      ],
    },
    fields: [
      { name: 'name', type: 'text' },
      {
        name: 'role',
        type: 'select',
        required: true,
        defaultValue: 'author',
        options: USER_ROLES.map((value) => ({ label: value[0].toUpperCase() + value.slice(1), value })),
        access: { update: isAdminField, create: isAdminField },
        admin: {
          description: 'Synced from Zitadel project roles on every SSO login.',
        },
      },
      {
        name: 'localLoginAllowed',
        label: 'Allow local login (break-glass)',
        type: 'checkbox',
        defaultValue: false,
        access: { update: isAdminField, create: isAdminField },
        admin: {
          description:
            'Lets this account log in with email and password only when Zitadel is unreachable at CMS startup.',
        },
      },
      {
        name: 'zitadelSub',
        label: 'Zitadel subject',
        type: 'text',
        unique: true,
        index: true,
        access: { update: () => false, create: isAdminField },
        admin: { readOnly: true, position: 'sidebar' },
      },
      {
        name: 'sessionVersion',
        type: 'number',
        defaultValue: 0,
        access: { update: isAdminField },
        admin: {
          position: 'sidebar',
          description: 'Increase it to revoke all of this user’s SSO sessions.',
        },
      },
    ],
  }
}
