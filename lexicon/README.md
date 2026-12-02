# agency.lastnpcalex.* — site lexicons

Custom ATProto lexicon namespace for `lastnpcalex.agency` and `forums.lastnpcalex.agency`.
Comments and forum records live inside each author's PDS Space repository under the
authority of `did:plc:ccxl3ictrlvtrrgh5swvvg47` (`lastnpcalex.agency`), synced via Space
credentials and `notifySpaceUpdate` webhooks into Cloudflare D1.

## Space Types

| nsid | skey | policy | purpose |
|------|------|--------|---------|
| `agency.lastnpcalex.comments` | `main` | `com.atproto.memberspace.policy` (`publicRead: true`, `publicWrite: true`) | Open transmission comments, likes, and `!takedown` labels; admin revokes abusers (`write: false`) |
| `agency.lastnpcalex.forum` | `main` | `com.atproto.memberspace.policy` (`publicRead: false`, `publicWrite: false`) | Invite-only private classic forum space (`forums.lastnpcalex.agency`) |

## Record Schemas

| nsid | rkey | space / scope | purpose |
|------|------|---------------|---------|
| `agency.lastnpcalex.transmission` | `<slug>` | synthetic URI | anchors comment threads per transmission |
| `agency.lastnpcalex.comment` | `tid` | `agency.lastnpcalex.comments` | comment on a transmission (`subject`, optional `replyTo`) |
| `agency.lastnpcalex.like` | `any` | `agency.lastnpcalex.comments` | like on a comment |
| `agency.lastnpcalex.forum.board` | `any` | `agency.lastnpcalex.forum` | board metadata (category, title, sortOrder, locked) |
| `agency.lastnpcalex.forum.topic` | `tid` | `agency.lastnpcalex.forum` | thread root topic in a board |
| `agency.lastnpcalex.forum.post` | `tid` | `agency.lastnpcalex.forum` | reply post inside a topic |
| `agency.lastnpcalex.forum.profile` | `self` (literal) | `agency.lastnpcalex.forum` | display name, rank title, signature, location |
| `agency.lastnpcalex.forum.modAction` | `tid` | `agency.lastnpcalex.forum` | pin, announce, lock, move, hide moderation log entries |
| `agency.lastnpcalex.forum.role` | `any` | `agency.lastnpcalex.forum` | Owner-only `admin` / `member` role assignments |
| `agency.lastnpcalex.player` | `self` (literal) | public repo | game opt-in (dormant) |

## Publishing Lexicons

Before creating Spaces on a live PDS, ensure `_lexicon.lastnpcalex.agency` TXT points to
`did=did:plc:ccxl3ictrlvtrrgh5swvvg47` and either click **Bootstrap Spaces** as the Owner
in `/admin` or run `node scripts/publish-space-lexicons.mjs`.
