# ATProto Spaces & Private Forum Setup

Follow these one-time Cloudflare & DNS steps before clicking **Bootstrap Spaces** in `/admin` (or `/forums`):

## 1. Create & bind the free-tier Cloudflare D1 database

```sh
npx wrangler d1 create black-hole-spaces
```

Copy the returned `database_id` into `wrangler.json` (`d1_databases[0].database_id`), replacing `REPLACE_WITH_D1_DATABASE_ID`, then apply the schema migration:

```sh
npx wrangler d1 migrations apply black-hole-spaces --remote
```

*(For local `wrangler dev` testing, run `npx wrangler d1 migrations apply black-hole-spaces --local`.)*

## 2. Add DNS records in Cloudflare

1. **Lexicon authority TXT records** (allow PDSes & Bluesky OAuth to resolve `agency.lastnpcalex.*` schemas):
   - Type: `TXT`, Name: `_lexicon` (`_lexicon.lastnpcalex.agency`), Content: `did=did:plc:ccxl3ictrlvtrrgh5swvvg47`
   - Type: `TXT`, Name: `_lexicon.forum` (`_lexicon.forum.lastnpcalex.agency`), Content: `did=did:plc:ccxl3ictrlvtrrgh5swvvg47`
2. **Forum subdomain route** (`forums.lastnpcalex.agency`):
   - Add `forums.lastnpcalex.agency` as a **Custom Domain** under the `black-hole` Worker in the Cloudflare Dashboard (Workers & Pages → `black-hole` → Settings → Domains & Routes → Add → Custom Domain: `forums.lastnpcalex.agency`).

## 3. Deploy & Bootstrap as Owner

1. Deploy the Worker (`npx wrangler deploy`).
2. Visit `https://forums.lastnpcalex.agency` (or `https://lastnpcalex.agency/admin`) and sign in as **`lastnpcalex.agency`** (`did:plc:ccxl3ictrlvtrrgh5swvvg47`).
3. Follow the 3-step Owner setup in **Mod / Admin → Admins** (or **// ATPROTO SPACES** on `/admin`):
   1. Click **1. Publish Space Lexicons** (writes `com.atproto.lexicon.schema` records to your PDS so OAuth `space:` scopes validate).
   2. Click **2. Authorize Owner Space Management** (grants OAuth `space:...?manage=create&manage=update`).
   3. Click **3. Bootstrap Spaces & Seed Boards** (creates both Spaces, registers Worker webhooks, and seeds starter boards).

## Role Summary

- **Owner (`lastnpcalex.agency`)**: Bootstraps Spaces, publishes Lexicons, grants/revokes `admin` role (`/forums/mod?tab=admins`), and syncs PDS membership lists.
- **Delegated Admin**: Creates/locks/deletes boards, pins/announces/locks/moves/hides topics & posts, admits/removes regular members, and revokes/restores regular commenters. Cannot promote, demote, or remove Admins or the Owner.
- **Comments Space**: Open to all ATProto accounts by default (`publicRead: true`, `publicWrite: true`). Revoked commenters are blocked by D1 + `putMembers(..., write: false)` + `removeWriter`.
- **Forum Space (`forums.lastnpcalex.agency`)**: Strictly invite-only (`publicRead: false`, `publicWrite: false`).
