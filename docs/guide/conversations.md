# Conversations and group chats

## Find a conversation

Choose a role in the **Roles** rail, then use the conversation selector. The selector shows conversations that include that role, including groups. **New session** starts a separate transcript for the selected role.

While this Theater view remains open, unsent text and image drafts are kept separately for each conversation. Switching roles or conversations restores that conversation’s draft; drafts are not saved across a reload.

Use **Rename**, **Archive**, and **Delete** beside the conversation selector to manage a transcript. Archived conversations remain available in the selector and are clearly marked; Theater never silently expires them. Choose **Restore** before sending another message in an archived conversation. Delete opens **Delete conversation?**; choose **Cancel** to keep it or **Delete conversation** to permanently remove it. Escape cancels the dialog. Lifecycle actions are disabled while text or Forge image work is pending. New conversations receive a cast-and-time fallback title; the first submitted message supplies an automatic title unless you have named the conversation yourself.

While this Theater view remains open, it remembers each conversation’s scroll position. Updates preserve your position when reading older messages; near the bottom, the view follows new content and loaded images. Sending a message moves to the newest content, but scrolling up afterward stops following the eventual response. These positions are view-local, not saved across a reload.

Updates from other tabs catch up in place when Theater regains focus, becomes visible, or reconnects, and about every 10 seconds while visible. This does not reload Theater or reset the selected role/session, composer draft, caret, or reading position. Hidden views pause snapshot refreshes. Background updates leave selected transcript text, active IME composition, and open dialogs undisturbed; real transcript changes appear when that interaction ends. Unchanged responses and Gallery-publication receipts do not rebuild the transcript. Temporary catch-up failures keep the last usable view and retry on the next trigger. If another tab deletes the selected conversation while you have a draft, this view retains it until you send, clear, or copy the draft and change sessions; it never transfers the draft to another conversation.

## Choose a model

The toolbar exposes **Provider**, **Model**, **Effort**, and **Temp**.

- Provider and Model choose a configured Core text model.
- Effort is available only when the model advertises reasoning-effort options.
- Temp is available only when the model advertises temperature support. Its range is 0–2.
- Switching model keeps the transcript and applies the new model’s advertised defaults in the UI.

Theater does not expose Core chat's independent thinking-mode selector. Its generic model facade resolves the saved Core model configuration; do not interpret Effort as a separate thinking-mode control. If a legacy Off setting is incompatible with a selected model, correct it in Core rather than looking for a Theater-only override.

These settings belong to the conversation. A group uses the same selected model and controls for every participating role.

## Create a group

1. Create at least two saved roles.
2. Select **Group Chat**.
3. Check at least two participants.
4. Choose **Create group**.
5. Send a message to the group.

Each selected role answers once per operator message, in participant order. Generation is sequential: a later role sees the text that earlier roles produced in that turn. Replies keep their role attribution.

A group therefore makes one text-generation request per role per turn. A larger cast can take longer and consume more provider usage than a single-role conversation. Your message appears immediately while the group writes. Role replies arrive after the complete text turn; they are not streamed one by one.

## Theater operator profile

Open **Settings → Theater → Operator profile** to choose the preferred name and optional Markdown/context that Theater roles receive about you. This profile is Theater-specific: it does not change your normal Burrow identity or any agent profile. Your preferred name is also used to attribute your Theater messages. The name is required (up to 120 characters); profile/context is optional (up to 24,000). The profile is copied into the submitted turn’s snapshot, so edits do not rewrite an already pending turn.

The same Settings page has an **Avatar** control: **Change** or paste an image into it, wait for processing, then **Save profile**. Use **Remove** and save to restore the fallback initial. This avatar appears on your Theater messages; it is display data and is not supplied as image input to the text model. See [avatar limits](roles.md#choose-or-remove-an-avatar).

The same page also has a separate **Reference photo** control. Upload or paste an original PNG, JPEG, or WebP up to 20 MiB; this saves independently of **Save profile** and the display avatar. Replace/remove affects future Forge illustrations, not existing generated images. Operator-photo edits are blocked while any Theater conversation has pending text or image work. See [reference-photo behavior](forge-images.md#canonical-cast-reference-photos-server-contract).

## What each role receives

- Its own current SOUL.
- Theater’s fiction boundary.
- Your Theater-specific operator name and profile/context.
- Names of the participants and an instruction to reply as itself.
- The conversation’s text, including earlier replies from the current group turn.
- Every image attached to an operator message, supplied in original order with its message and filename identified in the transcript. Image input requires a vision-capable model. You can select a model without vision, but sending another turn in a conversation with uploaded images is rejected until you choose a capable model.
- Optional image-direction instructions when that role’s Forge images setting is enabled.

There is no Brains retrieval, agent tool execution, workspace loading, or automatic conversation compaction in this path. Forge-generated illustration cards are not sent back to text models; roles are not shown those generated image pixels.

## Image inputs

Attach PNG, JPEG, WebP, or GIF images to a message. Images are saved inline with the operator message and remain part of the conversation after reload. You can send images without text. Each image input is limited to 30,000,000 encoded characters, with no separate attachment-count limit. Theater accepts inline base64 image data only; URLs and file references are rejected. Image input is sent to every role in a group and again on later turns so each model request can see the conversation’s images. Image prompts include the filename and message order. A model must advertise vision support to accept image turns or continue a conversation that already contains images.

## Saving and failed turns

Conversations persist in Theater’s Core-managed settings. Submitting a turn saves your message and a pending text-generation record, then returns without waiting for the model. The active view reconciles it through Core’s durable generation jobs (about every 1.8 seconds while work is pending). Reopening/selecting a pending conversation resumes reconciliation; closing the view is not cancellation.

Group roles are generated sequentially, but their replies become visible together only after every participant succeeds. A later role failure does not publish a partial cast reply. The saved user message and a failed-generation card remain; provider requests already made may still count toward usage. There is no dedicated retry button for a failed text generation.

A request failure before the UI receives a successful submission response removes only its temporary optimistic message and restores the submitted text and images to their original conversation when its draft has not been edited since submission. Newer drafts, including deliberately cleared captions, are preserved. That is different from an accepted turn that later fails during generation. Reopen the conversation and inspect its saved state before resending after an uncertain response. Copy anything important before navigating away.

You can type your next message while a reply is being generated, but cannot send it until the active turn finishes. Ordinary operator messages and role replies render the same supported Markdown subset, including emphasis, lists, headings, links, quotations, and code blocks. Raw HTML is ignored, and Markdown image syntax does not load remote images; scene illustrations use Forge cards.

At the transcript limit, start a new session. That creates a fresh transcript; it does not automatically carry forward the old story. See [limits](troubleshooting.md#conversation-limits).

## Copy text and recall earlier input

Use **Copy message** on an ordinary text message to copy its saved content. Message text is copied as Markdown source, not rendered HTML. **Copy conversation** copies ordinary text messages with speaker headings; image and generation-status cards are excluded. These controls copy to the clipboard, not to an exported file. If copying fails, check the displayed result and browser clipboard permissions.

At the start of the composer (with no text selection), **Arrow Up** recalls your latest saved message in this conversation; further Up presses browse earlier entries. **Arrow Down** at the end advances through the recalled history and eventually restores the draft you had before recalling. Typing or inserting an emoji leaves recall mode. Switching conversations resets recall and restores the selected conversation’s draft; recalled input is never sent automatically.

## Assembled prompt limit

Theater limits each assembled role prompt—SOUL, operator profile, fiction/cast instructions and accumulated text—to **100,000 UTF-16 code units**, not tokens. If the first prompt is too large, submission is rejected before saving your message or a pending card. A later group-role prompt can exceed the limit after earlier replies: the accepted turn then fails without publishing partial cast replies. Shorten the SOUL/profile or start a fresh session; there is no automatic compaction. See [troubleshooting](troubleshooting.md#conversation-limits).
