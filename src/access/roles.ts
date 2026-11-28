import type { Access, FieldAccess, PayloadRequest } from 'payload'

export const USER_ROLES = ['admin', 'editor', 'author'] as const
export type UserRole = (typeof USER_ROLES)[number]

/** Higher number = more privileges. */
export const ROLE_RANK: Record<UserRole, number> = {
  author: 1,
  editor: 2,
  admin: 3,
}

type RoleUser = { id: string | number; role?: UserRole | null } | null | undefined

export function hasRole(user: RoleUser, minimum: UserRole): boolean {
  if (!user?.role) return false
  return ROLE_RANK[user.role] >= ROLE_RANK[minimum]
}

const userOf = (req: PayloadRequest): RoleUser => req.user as RoleUser

export const isAdmin: Access = ({ req }) => hasRole(userOf(req), 'admin')
export const isEditor: Access = ({ req }) => hasRole(userOf(req), 'editor')
export const isAuthor: Access = ({ req }) => hasRole(userOf(req), 'author')
export const isAdminField: FieldAccess = ({ req }) => hasRole(userOf(req), 'admin')
export const anyone: Access = () => true

/** Editors and admins can do anything; authors only touch documents they created. */
export const editorOrOwnDocument: Access = ({ req }) => {
  const user = userOf(req)
  if (hasRole(user, 'editor')) return true
  if (hasRole(user, 'author') && user) return { author: { equals: user.id } }
  return false
}

/** Logged-in staff see drafts; everyone else only sees published documents. */
export const publishedOrStaff: Access = ({ req }) => {
  if (hasRole(userOf(req), 'author')) return true
  return { _status: { equals: 'published' } }
}

/** Admins see every user; everyone else only sees themselves. */
export const adminOrSelf: Access = ({ req }) => {
  const user = userOf(req)
  if (hasRole(user, 'admin')) return true
  if (user) return { id: { equals: user.id } }
  return false
}
