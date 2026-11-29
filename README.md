# Stefan's Corner API

[Payload CMS](https://payloadcms.com/) 3 backend for [stefanscorner.dev](https://stefanscorner.dev). It replaces the old Directus instance at `api.stefanscorner.dev`. The Astro frontend ([personal-portfolio-site](../personal-portfolio-site)) reads content through the REST API.

- **Stack:** Payload 3 on Next.js 16, PostgreSQL, Lexical rich text, and local media storage.
- **Auth:** Zitadel OIDC single sign-on. If Zitadel can't be reached at startup, local password login opens for break-glass accounts.

## Content model

| Type | Slug | Notes |
|---|---|---|
| Collection | `posts` | Drafts and publishing. `category` is `general`, `software-and-tech`, or `after-hours`. `slug` is used in URLs. |
| Collection | `projects` | `panelImage`, `shortDescription`, `content` |
| Collection | `skills` | `icon` is a Font Awesome class string, e.g. `fa-brands fa-react` |
| Collection | `media` | Image uploads, stored in `MEDIA_DIR`. Generates `card` (600w) and `hero` (1600w) sizes. |
| Collection | `users` | Roles: `admin`, `editor`, `author` |
| Global | `landing` | `aboutSection` (its first H1 is used as the heading), plus `skills` and `projects` |
| Global | `about`, `contact`, `projectsPage`, `skillsPage` | `heading` and `content` |

Anyone can read published posts and all other content, with no API key. Writing content requires a role: authors can create posts and edit their own, editors can edit any content, and admins can manage users too.

Migrated documents keep their Directus UUID in `legacyId`, so the frontend can redirect old `/blog/<uuid>` links to the new slug URLs.

## Local development

```bash
cp .env.example .env              # then set PAYLOAD_SECRET (openssl rand -hex 32)
docker compose -f docker-compose.dev.yaml up -d   # Postgres on localhost:5433
pnpm install
pnpm payload migrate
pnpm dev                          # http://localhost:3001/admin
```

The frontend runs on `localhost:3000` and uses `PUBLIC_PAYLOAD_URL=http://localhost:3001`.

**Schema changes:** edit the collections or globals, then run `pnpm payload migrate:create <name>` and `pnpm generate:types`. After that, run `pnpm types:sync` in the frontend.

## Zitadel SSO

### How it works
- **Startup check.** On startup Payload calls Zitadel's discovery endpoint, waiting up to `ZITADEL_PROBE_TIMEOUT_SECONDS`.
  - **Zitadel reachable (SSO only):** the password form is hidden and `/api/users/login` is disabled.
  - **Zitadel unreachable or not configured (fallback):** the server log shows a large warning, and password login is enabled, but only for users with **Allow local login (break-glass)** checked. The mode stays fixed until the next restart. You can force a mode with `SSO_MODE=sso|fallback`.
- **Login flow.** The login page shows **Sign in with Zitadel** (`/api/users/oidc/login`), using authorization code + PKCE, with state and nonce checks. The callback (`/api/users/oidc/callback`) then:
  - maps Zitadel project roles to a Payload role;
  - creates the user on first login, or links an existing account with the same verified email;
  - updates the user's role and name on every login;
  - sets an httpOnly session cookie that lasts 8 hours.
- **No CMS role.** A user without a mapped role is refused, and any sessions they already have are revoked.
- **Logout.** Logging out revokes every SSO session for that user (by bumping `sessionVersion`) and ends the Zitadel session too.

### Zitadel setup
1. Create a **Project**, and turn on **Assert Roles on Authentication**.
2. Add the project roles `cms_admin`, `cms_editor`, and `cms_author`, then grant them to users.
3. Add an **Application** of type **Web**:
   - **Auth method:** PKCE. Or use *Code*, which means also setting `ZITADEL_CLIENT_SECRET`.
   - **Redirect URIs:**
     - `https://api.stefanscorner.dev/api/users/oidc/callback`
     - `http://localhost:3001/api/users/oidc/callback` (needs dev mode turned on)
   - **Post logout URIs:** `https://api.stefanscorner.dev/admin/login`, plus the localhost version.
   - **Token settings:** optional. If **User roles inside ID Token** and **User Info inside ID Token** are off, Payload fetches the email, name, and roles from Zitadel's userinfo endpoint instead.
4. Set `ZITADEL_ISSUER`, `ZITADEL_CLIENT_ID`, and `ZITADEL_PROJECT_ID` (plus the secret if you use one). To use other role keys, set `ZITADEL_ROLE_MAPPING` (e.g. `admins:admin,writers:author`).

### Break-glass account
Give at least one admin account a password and check **Allow local login (break-glass)**. Do this while the server is in fallback mode, or with `SSO_MODE=fallback`. Use a strong password: this is the only way in while Zitadel is down.

## Migrating from Directus

`src/scripts/migrate-from-directus.ts` uses the Payload Local API. It reads skills, projects, posts, files, and the singleton pages from Directus. Editor.js content is converted to Lexical.

```bash
DRY_RUN=1 pnpm migrate:directus   # prints the converted Lexical JSON and writes nothing
pnpm migrate:directus             # import. Safe to re-run: documents are matched on legacyId.
```

Set `DIRECTUS_TOKEN` to also migrate draft posts and files that aren't public.

**Cutover:**
1. Deploy Payload on a temporary host.
2. Run the migration against the live Directus.
3. Check the content in the admin.
4. Point `api.stefanscorner.dev` at Payload.
5. Deploy the frontend.

The old Directus compose files are kept in `legacy/` for reference.

## Production

```bash
cp .env.example .env     # set PAYLOAD_SECRET, POSTGRES_PASSWORD, and ZITADEL_*
docker compose up -d --build
```

- `docker-compose.yaml` runs Payload together with Postgres 17, using two volumes: `media` and `pgdata`. Payload joins the existing `core_network_IPSec` network.
- Pending migrations run automatically when the server starts (`prodMigrations`).
- Back up both the `pgdata` and `media` volumes.
