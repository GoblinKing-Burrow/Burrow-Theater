<p align="center">
  <img src="docs/assets/hero.png" width="720" alt="Burrow Theater — New role. Same bad influence." />
</p>

# Burrow Theater

**New role. Same bad influence.**

Burrow Theater is an optional lightweight roleplay mod that keeps Burrow's familiar conversation experience while removing the operational machinery.

A Theater conversation is deliberately small:

```text
SOUL role + conversation transcript → selected text model → reply
```

The role is defined with the same SOUL-style Markdown used by Burrow agents. Theater does not provide tools, workspace context, task state, Brains, handoffs, subagents, or runtime-proof behavior. It uses the revised shared Core conversation service for tool-free fictional execution and durable transcripts. Theater retains roles, scene metadata, legacy history and image receipts in its Mod settings. See the [server migration contract and acceptance gaps](docs/shared-core-migration.md).

## Current experience

- Familiar Burrow-style chat and composer
- Reusable SOUL roles and a Theater-specific operator profile managed through Burrow Settings, with locally optimized avatar images
- View-local conversation scroll positions that preserve reading older messages during updates
- Rename, archive/restore and permanently delete conversations when no work is pending
- Optional Forge images enabled independently for each role when Core has an image model available
- Configured model selection, including local text-only models
- Persistent conversations with immediate operator-message feedback and shared Core input admission and ordered character attempts
- Explicit fiction boundary with no operational agent behavior
- Responsive desktop and mobile layouts

## User guide

Start with the [Theater guide](docs/guide/index.md) for roles, group conversations, Forge images, and current limits.

## Development

Requires Node.js 22.13+ and the revised sibling backend for service integration. See the [integration recipe](docs/shared-core-migration.md#integration-and-verification-recipe).

```sh
npm run build
npm test
```

Install through **Settings → Mods → Mod sources**:

1. Add `https://github.com/GoblinKing-Burrow/Burrow-Theater.git`.
2. Refresh and install a tagged version.
3. Explicitly enable the mod.

Burrow Theater is distributed under the [Burrow Sustainable Use License](LICENSE).


### Shared conversation context and recovery

New turns use Core's regular provider configuration, context preparation and preservation/compression. Theater adds no narrative/output/lifetime cap. Stable input and cast keys recover ambiguous admissions without duplicating requests. Existing speech and media are imported as genuine Core history with retained originals and idempotent migration. See [migration safety](docs/shared-core-migration.md#stored-state-and-migration-safety) and the UI/Core behavioral acceptance records for exercised comparisons and unverified cases.

### Canonical reference photos

In Theater Settings, saved roles and the operator/player profile have a separate
**Reference photo** control. Choose **Paste** to read a clipboard image, or use
the focused Ctrl+V/⌘V field when direct clipboard access is unavailable. You can
also upload or focus that control and paste an original
PNG, JPEG, or WebP (up to 20 MiB). Photos save independently of name/SOUL/profile
and display-avatar drafts; display avatars are unchanged. The **Avatar** control
also offers **Paste**, with the same keyboard fallback; avatar images are optimized
and saved with the role/profile form. Save a new role before
adding its reference photo. Replace/remove changes the canonical photo used for
future illustrations, not existing generated images. Pending text/image work can
block changes; retry after that work finishes. Preview loading uses Burrow's
authenticated content bridge and does not expose a public image URL.
