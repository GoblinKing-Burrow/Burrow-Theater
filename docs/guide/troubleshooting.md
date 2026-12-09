# Limits and troubleshooting

## Theater could not load

Use **Try again**. If it still fails, check that Theater is enabled and that Burrow and the mod are compatible.

When Burrow authentication is enabled, Theater requires the authenticated request context. With authentication disabled, its route guard does not add a separate login requirement. Theater does not provide a per-role or per-conversation access-control interface.

## No configured text model

Theater obtains its model list from Core. Configure a text model in Burrow, then reopen Theater. It does not discover models or accept credentials independently.

## Model or role no longer available

The conversation still references a model or role that Core or Theater cannot find. Select an available model where possible. Refresh the view after changing model configuration or roles.

## Effort or temperature is disabled

The selected model has not advertised support for that control. This is expected for some models. Theater validates these settings server-side as well as disabling unsupported UI controls.

## A reply failed or the conversation changed

Shared Core attempts settle independently; earlier successful cast replies remain visible after a later failure. Inspect Core history/snapshot/status before resending an uncertain input, and reuse the same idempotency key for transport retries. The server worker progresses without an open view. Explicit retry/cancel behavior belongs to shared Core chat.

The generic `internal_error` response deliberately does not include the internal exception. Theater logs server errors as **Burrow Theater request failed**. Image reconciliation warnings use **Burrow Theater could not reconcile Forge image job**. Consult the host’s available logs; this mod does not supply a dedicated log viewer.

## Conversation limits

The server adds no text, output or conversation-lifetime cap. Shared Core owns model budgets, artifact validation, context preservation/compression and explicit capacity failures. Legacy speech/media is imported once as genuine transcript entries and participates in shared compression and original recall. Pending legacy paid jobs settle before migration; unresolved prototype continuations fail explicitly rather than hiding newer speech. See [migration safety and recovery](../shared-core-migration.md).

## Deleting an in-use role

The role is protected while any active or archived conversation references it. Select those conversations in Theater and use **Delete**, confirming the permanent transcript removal, before deleting the role in Settings. Wait for pending text or Forge image work before lifecycle actions; archiving alone does not free the role.

## Features not present in this snapshot

There is no conversation file export, branching, regenerate button, or message editing. **Copy message** and **Copy conversation** provide clipboard text; images and generation-status cards are not included. The current UI creates a cast for a new group; it does not offer a participant editor for an existing conversation.

## Data handling

Roles, scene metadata, preserved legacy records, Forge cards and the Theater-specific operator profile live in Theater’s Core-managed settings namespace. New transcript authority is the shared Core conversation store. They are distinct from agent sessions and Brains, but there is no Theater-specific encryption or per-conversation isolation policy in this implementation.

Selected providers receive conversation text for generation. Forge receives requested image prompts and any saved cast reference photos selected for the turn; the configured image provider receives those image inputs. Reference-photo bytes are Core-owned and served through authenticated media access, separately from display avatars. They are not supplied to the role text model. Treat model/provider selection and access to the Burrow installation as part of your data-handling decision.

## An avatar will not save

Wait for **Processing image…** to finish and then save the role/profile; selecting an image only changes the preview. The browser rejects non-image files, unreadable images and source files over 50,000,000 bytes. It shrinks/optimizes accepted images to fit the saved 512,000-character data-URL limit. Try a smaller ordinary image if processing fails.

The API accepts an empty avatar, short plain-text fallback (up to 16 UTF-16 units, excluding `<`, `>`, `:`, `/`), or a base64 PNG/JPEG/WebP/GIF image data URL within that limit. External URLs and SVG data URLs are not accepted. Omitting `avatar` on an edit preserves it; an empty string clears it. Role edits remain blocked while a referring conversation has pending text or Forge image work. These are avatars, not character-card imports.

## A reference photo will not save or an illustration fails

Use the separate **Reference photo** control, not **Avatar**. Save a new role before adding its photo. PNG, JPEG and WebP are supported up to 20 MiB; GIF, SVG and remote URLs are not accepted. Photos save independently of role/profile text and avatar drafts. **Retry** after a preview failure reloads the saved preview rather than uploading again.

Wait for pending work to finish before edits: a role photo is protected while a conversation using that role has pending text or images, and the player photo is protected while any conversation has pending work. If reference-photo support is unavailable, update to compatible Core and Theater versions; this shared-chat implementation requires the Core version declared by the installed Theater package.

Forge must support reference-image generation for the selected model. A missing, replaced or invalid saved reference or an unsupported model fails the illustration visibly without silently substituting an identity. Existing failed image cards have no dedicated retry button; correct the configuration/photo before requesting a new illustration. A transient Core reference read failure before turn admission rejects that submission rather than treating the cast as having no photos. Check the error and retry after service recovers.
