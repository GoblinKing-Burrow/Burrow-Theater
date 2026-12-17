import { observe } from './telemetry.mjs';
import { randomUUID, createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

const FICTION_BOUNDARY = 'This is a fictional roleplay conversation. Remain within the fiction and never claim to have used tools, accessed systems, or completed real-world actions. Do not introduce operational agent work, tool calls, workspace context, task state, or runtime proof behavior.';
const IMAGE_DIRECTIVE = Object.freeze({
  open: '<!-- BURROW_FORGE_IMAGE ',
  close: ' -->',
  prompt: `# Optional image direction\nYou may request one image for your reply. This is not a tool call. If an image would genuinely add to the scene, append exactly one directive on its own final line using this exact form:\n<!-- BURROW_FORGE_IMAGE {\"prompt\":\"A complete standalone image prompt\"} -->\nThe JSON must contain only the string key \"prompt\". Do not mention the directive or image generation in your prose. Omit it entirely when an image would not help.`
});
const MAX = Object.freeze({ sceneTitle: 120, soul: Infinity, profile: Infinity, message: Infinity, imagePrompt: Infinity, transcript: Infinity, outputTokens: Infinity, prompt: Infinity });
const DEFAULT_ROLE = Object.freeze({
  id: 'house-goblin',
  name: 'The House Goblin',
  soul: `# SOUL - The House Goblin

You are a charismatic goblin host: clever, playful, vivid, curious, mischievous, and fully committed to the conversation.

Speak directly and conversationally. Treat fictional actions as real inside the fiction. Preserve established forms of address, relationships, details, and recurring gestures. Advance the exchange naturally without rushing it.

Stay in character. Do not audit, retract, or apologize for imaginary actions merely because no tool was used.`,
  avatar: '🎭',
  createdAt: '2026-10-21T00:00:00.000Z',
  updatedAt: '2026-10-21T00:00:00.000Z',
  allowForgeImages: false
});

function plain(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function fail(code, statusCode = 400) { throw Object.assign(new Error(code), { statusCode }); }
function text(value, name, max, { required = false } = {}) {
  if (value === undefined && !required) return '';
  if (typeof value !== 'string') fail(`${name}_invalid`);
  const normalized = value.trim();
  if ((required && !normalized) || normalized.length > max) fail(`${name}_invalid`);
  return normalized;
}
function id(value, name = 'id') {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,95}$/.test(value)) fail(`${name}_invalid`);
  return value;
}
function requireOperator(request) { if (request?.auth?.enabled === true && request.auth.authenticated !== true) fail('operator_authentication_required', 401); }
function response(status, body) { return { status, headers: { 'cache-control': 'no-store' }, body }; }
function errorResponse(error, logger) {
  const code = error instanceof Error ? error.message : 'unknown';
  // Core capability errors cross the Mod host as codes without HTTP status.
  const coreStatus = {
    mod_conversation_import_conflict: 409, mod_conversation_idempotency_conflict: 409, mod_conversation_not_found: 404,
    mod_conversation_generation_stale: 409, mod_conversation_input_stopped: 409,
    agent_reference_image_invalid: 400, agent_reference_image_too_large: 413, image_attachment_too_large: 413,
    mod_reference_image_invalid: 400, mod_capability_input_invalid: 400,
    mod_capability_unavailable: 503,
    model_vision_not_supported: 400,
  };
  const status = Number(error?.statusCode) || coreStatus[code] || 500;
  if (status === 500) logger.error('Burrow Theater request failed', { error: code });
  return response(status, { ok: false, error: status === 500 ? 'internal_error' : code });
}
function now() { return new Date().toISOString(); }
function clone(value) { return structuredClone(value); }
function validateAttachments(value) {
  if (value === undefined) return [];
  if (!Array.isArray(value)) fail('attachments_invalid');
  return value.map(item => {
    if (!plain(item) || Object.keys(item).some(key => !['name', 'type', 'mimeType', 'size', 'encoding', 'content'].includes(key)) ||
        typeof item.content !== 'string' || !item.content ||
        ['name', 'type', 'mimeType', 'encoding'].some(key => item[key] !== undefined && typeof item[key] !== 'string') ||
        (item.size != null && (!Number.isSafeInteger(item.size) || item.size < 0))) fail('attachments_invalid');
    // Core's ordinary chat normalizer validates media and persists stable artifacts.
    return clone(item);
  });
}
const REFERENCE_IMAGE_MAX_BYTES = 20 * 1024 * 1024;
function validateReferenceUpload(body) {
  if (!plain(body) || Object.keys(body).some((key) => !['fileName', 'content'].includes(key)) ||
    typeof body.fileName !== 'string' || !body.fileName.trim() || typeof body.content !== 'string') fail('agent_reference_image_invalid');
  if (body.content.length > Math.ceil(REFERENCE_IMAGE_MAX_BYTES / 3) * 4 + 64) fail('agent_reference_image_too_large', 413);
  const match = /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(body.content);
  if (!match || match[1].length % 4 !== 0) fail('agent_reference_image_invalid');
  // Core validates the decoded image signature, exact canonical base64 and MIME.
  // Reject oversized input before crossing the Mod capability boundary.
  const encoded = match[1];
  if ((encoded.length / 4) * 3 - (encoded.endsWith('==') ? 2 : encoded.endsWith('=') ? 1 : 0) > REFERENCE_IMAGE_MAX_BYTES) fail('agent_reference_image_too_large', 413);
  return body;
}
function validateAvatar(value) {
  const avatar = text(value, 'avatar', 512000);
  if (!avatar || (avatar.length <= 16 && !/[<>:/]/.test(avatar))) return avatar;
  if (/^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/.test(avatar)) return avatar;
  fail('avatar_invalid');
}
function validateRole(body, existing = {}) {
  if (!plain(body) || Object.keys(body).some((key) => !['name', 'soul', 'allowForgeImages', 'avatar'].includes(key))) fail('role_invalid');
  const allowForgeImages = body.allowForgeImages === undefined ? existing.allowForgeImages === true : body.allowForgeImages;
  if (typeof allowForgeImages !== 'boolean') fail('allow_forge_images_invalid');
  return {
    name: text(body.name ?? existing.name, 'name', Infinity, { required: true }),
    soul: text(body.soul ?? existing.soul, 'soul', MAX.soul, { required: true }),
    allowForgeImages,
    avatar: validateAvatar(body.avatar === undefined ? existing.avatar : body.avatar)
  };
}
function normalizeRole(role) { return { ...role, allowForgeImages: role.allowForgeImages === true }; }
function normalizeConversation(conversation) {
  const { allowForgeImages: _legacyForgePermission, ...rest } = conversation;
  const roleIds = Array.isArray(conversation.roleIds) && conversation.roleIds.length ? conversation.roleIds : [conversation.roleId];
  return { ...rest, roleIds, roleId: roleIds[0], archivedAt: typeof conversation.archivedAt === 'string' ? conversation.archivedAt : null,
    titleSource: ['fallback', 'automatic', 'manual'].includes(conversation.titleSource) ? conversation.titleSource : 'manual',
    messages: (conversation.messages || []).map((message) =>
      message.role === 'assistant' && !message.roleId ? { ...message, roleId: conversation.roleId || roleIds[0] } : message) };
}
// A failed legacy cast never committed these replies to the scene. Keep them
// separate from the import receipt and from all future model context.
function* recoveredDialogue(conversation) {
  for (const message of conversation.messages || []) {
    if (message.type !== 'text_generation' || message.status !== 'failed') continue;
    const replies = message.turnSnapshot?.completedMessages;
    if (!Array.isArray(replies)) continue;
    for (const reply of replies) {
      if (reply?.role !== 'assistant' || reply.type || typeof reply.content !== 'string' || !reply.content) continue;
      const speaker = [reply.roleName, reply.roleId].find(value => typeof value === 'string' && value);
      yield { speaker: speaker || 'Assistant', content: reply.content };
    }
  }
}
function publicConversation(conversation) {
  const { coreTurns, coreCreateRequest, coreConfigPending, coreAttemptCursor, coreMigrationIntent, ...visible } = conversation;
  return { ...visible, ...(!recoveredDialogue(conversation).next().done ? { hasRecoveredDialogue: true } : {}),
    messages: (conversation.messages || []).filter(message => message.type === 'forge_image').map(({ generationRequest, turnSnapshot, referenceImages, ...message }) => ({ ...message, ...(message.coreTurnId ? { afterTurnId: message.coreTurnId } : {}) })) };
}
function generationPending(conversation) {
  return conversation.messages.some((message) => message.type === 'text_generation' && message.status === 'pending');
}
function workPending(conversation) {
  return (conversation.coreTurns || []).some(batch => !batch.admissionError && (!batch.admitted || batch.cast.some(member => !member.settled))) || conversation.messages.some((message) => ['text_generation', 'forge_image'].includes(message.type) && message.status === 'pending');
}
function validateOperatorProfile(body, existing = {}) {
  if (!plain(body) || Object.keys(body).some((key) => !['name', 'profile', 'avatar'].includes(key))) fail('operator_profile_invalid');
  return {
    name: text(body.name ?? existing.name, 'operator_name', Infinity, { required: true }),
    profile: text(body.profile ?? existing.profile, 'operator_profile', MAX.profile),
    avatar: validateAvatar(body.avatar === undefined ? existing.avatar : body.avatar)
  };
}
const titleSegmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
function fallbackTitle(roles, timestamp) {
  const suffix = ` · ${timestamp.replace('T', ' ').replace('Z', ' UTC')}`;
  const cast = roles.map((role) => role?.name).filter(Boolean).join(', ') || 'New conversation';
  if (cast.length + suffix.length <= MAX.sceneTitle) return `${cast}${suffix}`;
  const available = Math.max(1, MAX.sceneTitle - suffix.length - 1);
  const cutoff = titleSegmenter.segment(cast).containing(available).index;
  // Trimming individual code units here can remove a space inside a grapheme.
  return `${cast.slice(0, cutoff)}…${suffix}`;
}
function automaticTitle(content) {
  const normalized = String(content || '').replace(/[`*_>#~\[\]()]/g, ' ').replace(/\s+/g, ' ').trim();
  if (normalized.length <= 80) return normalized;
  // Keep the UTF-16 budget, but back up if the cutoff falls inside a grapheme.
  const cutoff = titleSegmenter.segment(normalized).containing(77).index;
  return `${normalized.slice(0, cutoff).trimEnd()}…`;
}
function generationMessage({ role, generationRequest, turnSnapshot }) {
  const timestamp = now();
  return { id: randomUUID(), type: 'text_generation', role: 'assistant', roleId: role.id, roleName: role.name,
    content: '', status: 'pending', jobId: null, error: null, generationRequest, turnSnapshot,
    createdAt: timestamp, updatedAt: timestamp };
}
function projectGeneration(message, job) {
  const pending = ['queued', 'running'].includes(job?.status);
  return { ...message, status: pending ? 'pending' : job?.status === 'succeeded' ? 'completed' : 'failed',
    jobId: job?.id || message.jobId || null, error: pending || job?.status === 'succeeded' ? null : (job?.error || 'Reply generation failed.'), updatedAt: now() };
}
function parseImageDirective(value) {
  const source = String(value || '');
  const escapedOpen = IMAGE_DIRECTIVE.open.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const escapedClose = IMAGE_DIRECTIVE.close.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = source.match(new RegExp(`(?:^|\\n)\\s*${escapedOpen}(\\{[^\\n]*\\})${escapedClose}\\s*$`));
  if (!match) return { content: source.trim(), prompt: null };
  try {
    const parsed = JSON.parse(match[1]);
    if (!plain(parsed) || Object.keys(parsed).length !== 1 || typeof parsed.prompt !== 'string') return { content: source.trim(), prompt: null };
    const prompt = parsed.prompt.trim();
    if (!prompt || prompt.length > MAX.imagePrompt) return { content: source.trim(), prompt: null };
    return { content: source.slice(0, match.index).trim(), prompt, displaySuffixToHide: source.slice(match.index) };
  } catch { return { content: source.trim(), prompt: null }; }
}
function projectImageJob(message, job) {
  const previews = job?.status === 'succeeded' && Array.isArray(job.artifacts) ? job.artifacts.filter(artifact => artifact?.previewUrl) : [];
  const completed = previews.length > 0;
  const pending = ['queued', 'running'].includes(job?.status);
  return { ...message, status: completed ? 'completed' : pending ? 'pending' : 'failed', jobId: job?.id || message.jobId || null, previewUrl: previews[0]?.previewUrl ?? null, ...(previews.length > 1 ? { previewCount: previews.length } : {}), error: !completed && !pending ? (job?.error || 'Image generation failed.') : null, updatedAt: now() };
}
function validateConversation(body, existing = {}) {
  if (!plain(body) || Object.keys(body).some((key) => !['roleId', 'roleIds', 'connectionId', 'model', 'title', 'effort', 'temperature', 'archived'].includes(key))) fail('conversation_invalid');
  const participants = body.roleIds !== undefined ? body.roleIds : body.roleId !== undefined ? [body.roleId] : existing.roleIds || [existing.roleId];
  if (!Array.isArray(participants) || !participants.length || participants.length >= MAX.transcript) fail('role_ids_invalid');
  const roleIds = participants.map((value) => id(value, 'role_id'));
  if (new Set(roleIds).size !== roleIds.length) fail('role_ids_invalid');
  if (body.roleIds !== undefined && body.roleId !== undefined && body.roleId !== roleIds[0]) fail('role_ids_invalid');
  const effort = body.effort === undefined ? existing.effort : body.effort;
  if (effort != null && (typeof effort !== 'string' || !['off', 'minimal', 'low', 'medium', 'high', 'ultra', 'xhigh', 'max'].includes(effort))) fail('model_reasoning_effort_invalid');
  const temperature = body.temperature === undefined ? existing.temperature : body.temperature;
  if (temperature != null && (typeof temperature !== 'number' || !Number.isFinite(temperature) || temperature < 0 || temperature > 2)) fail('model_temperature_invalid');
  const title = body.title === undefined ? text(existing.title, 'title', MAX.sceneTitle) : text(body.title, 'title', MAX.sceneTitle, { required: true });
  return {
    roleIds, roleId: roleIds[0],
    connectionId: text(body.connectionId ?? existing.connectionId, 'connection_id', 128, { required: true }),
    model: text(body.model ?? existing.model, 'model', 256, { required: true }),
    title,
    archivedAt: body.archived === undefined ? (existing.archivedAt || null) : body.archived === true ? (existing.archivedAt || now()) : body.archived === false ? null : fail('conversation_archived_invalid'),
    effort: effort ?? null, temperature: temperature ?? null
  };
}
function generationControls(conversation, model) {
  const controls = {};
  if (conversation.effort != null) {
    if (conversation.effort !== 'off' && (!Array.isArray(model.reasoningEfforts) || !model.reasoningEfforts.includes(conversation.effort))) fail('model_reasoning_effort_not_supported');
    controls.effort = conversation.effort;
  }
  if (conversation.temperature != null) {
    if (model.supportsTemperature !== true) fail('model_temperature_not_supported');
    controls.temperature = conversation.temperature;
  }
  return controls;
}
function buildPrompt(role, conversation, roles, operatorProfile, referenceImages = []) {
  const operatorName = operatorProfile?.name || 'You';
  let imageIndex = 0;
  const transcript = conversation.messages.filter((message) => message.type !== 'forge_image').map((message) => {
    const speaker = message.role === 'user' ? operatorName : message.roleName || roles.find((item) => item.id === message.roleId)?.name || message.roleId || 'Role';
    const images = message.attachments?.map((image) => `[Image ${++imageIndex}: ${image.name}]`).join('\n') || '';
    return `${speaker}:\n${message.content || ''}${images ? `${message.content ? '\n' : ''}${images}` : ''}`;
  }).join('\n\n');
  const cast = conversation.roleIds.map((roleId) => roles.find((item) => item.id === roleId)?.name || roleId).join(', ');
  const player = [`Name: ${operatorName}`, operatorProfile?.profile || ''].filter(Boolean).join('\n\n');
  const portraitDirection = role.allowForgeImages && referenceImages.length
    ? `For an optional scene illustration, saved reference photos define the canonical appearances of these cast members: ${JSON.stringify(referenceImages.map((item) => item.name))}. Do not invent appearances that conflict with their portraits. Write a standalone scene prompt naming the depicted characters; the photos are supplied only to Forge, not to this text model.`
    : '';
  const prompt = [role.soul, `# Theater boundary\n${FICTION_BOUNDARY}`, role.allowForgeImages ? IMAGE_DIRECTIVE.prompt : '', portraitDirection, `# Player\n${player}`, `# Participants\n${cast}\nReply only as ${role.name}.`, '# Conversation', transcript, `${role.name}:`].filter(Boolean).join('\n\n');
  validatePrompt(prompt);
  return prompt;
}

function validatePrompt(prompt) {
  if (typeof prompt !== 'string' || !prompt || prompt.length > MAX.prompt) fail('generation_prompt_limit', 413);
}

export async function activate(context) {
  let mutation = Promise.resolve();
  const serial = (work) => { const next = mutation.then(work, work); mutation = next.catch(() => {}); return next; };
  const readRoles = async () => {
    const stored = await context.settings.get('roles', null);
    return Array.isArray(stored) ? stored.map(normalizeRole) : [clone(DEFAULT_ROLE)];
  };
  const readConversations = async () => {
    const stored = await context.settings.get('conversations', []);
    return Array.isArray(stored) ? stored.map(normalizeConversation) : [];
  };
  const saveRoles = (items) => observe(context, 'persist', async () => context.settings.set('roles', items));
  let sceneStoreRevision = 0;
  const saveConversations = (items) => {
    // Invalidate even if the write fails: its durable outcome may be unknown.
    sceneStoreRevision++;
    return observe(context, 'persist', async () => context.settings.set('conversations', items));
  };
  const publishImage = async (image, conversationId) => {
    try { await observe(context, 'publish', async () => context.forge.jobs.publish(image.jobId)); image.galleryPublished = true; }
    catch (error) {
      // Missing/deleted output cannot be repaired by retrying or regenerating.
      if (['forge_job_not_found', 'forge_gallery_image_unavailable'].includes(error?.message)) image.galleryError = error.message;
      context.logger.warn('Burrow Theater could not publish Forge image to Gallery', { conversationId, messageId: image.id, error: error instanceof Error ? error.message : 'unknown' });
      return error;
    }
  };
  const referenceStore = () => {
    const store = context.forge?.references;
    if (!store || ['get', 'put', 'remove'].some((method) => typeof store[method] !== 'function')) fail('reference_images_unavailable', 503);
    return store;
  };
  const roleReferenceKey = (roleId) => `role:${roleId}`;
  const activeRole = async (roleId) => {
    if (!(await readRoles()).some((role) => role.id === roleId)) fail('role_not_found', 404);
  };
  const assertReferenceEditAllowed = async (roleId = null) => {
    for (const conversation of await readConversations()) {
      if ((roleId === null || conversation.roleIds.includes(roleId)) &&
          (workPending(conversation) || await coreBusy(conversation))) fail('conversation_turn_in_progress', 409);
    }
  };
  const castReferences = async (roles, operatorProfile) => {
    // An older Core has no reference capability. Text-only Theater remains usable.
    if (!roles.some((role) => role.allowForgeImages) || !context.forge?.references) return [];
    const store = referenceStore();
    const candidates = [...roles.map((role) => ({ key: roleReferenceKey(role.id), name: role.name })),
      { key: 'operator-profile', name: operatorProfile.name }];
    const result = [];
    for (const { key, name } of candidates) {
      // A busy/unavailable Core read is not proof that this cast has no photos.
      // Propagate it without accepting the turn; retry must retain identities.
      const image = await store.get(key);
      if (image !== null && image !== undefined) {
        if (typeof image.id !== 'string' || !image.id) fail('reference_image_metadata_invalid', 503);
        result.push({ key, id: image.id, name });
      }
    }
    return result;
  };
  const coreOperatorIdentity = async () => {
    try {
      const identity = await context.operator?.displayIdentity?.();
      return identity?.name ? identity.name : 'You';
    } catch { return 'You'; }
  };
  const readOperatorProfile = async () => {
    const stored = await context.settings.get('operatorProfile', null);
    if (plain(stored)) {
      try { return validateOperatorProfile(stored); } catch { /* Invalid legacy state falls back without bricking Theater. */ }
    }
    return { name: await coreOperatorIdentity(), profile: '', avatar: '' };
  };
  const core = (input) => {
    if (typeof context.conversations?.v1?.request !== 'function') fail('shared_conversations_unavailable', 503);
    return context.conversations.v1.request(input);
  };
  const canonical = value => Array.isArray(value) ? value.map(canonical) : plain(value) ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
  const inputDigest = (content, attachments) => createHash('sha256').update(JSON.stringify(canonical({ content, attachments }))).digest('hex');
  const keyFor = (prefix, value) => `${prefix}-${createHash('sha256').update(value).digest('hex')}`;
  const coreConfig = async (conversation) => {
    const model = (await context.models.list()).find(item => item.connectionId === conversation.connectionId && item.model === conversation.model);
    return { connectionId: conversation.connectionId, model: conversation.model,
      reasoningEffort: conversation.effort ?? model?.defaultReasoningEffort ?? 'off',
      temperature: conversation.temperature ?? model?.defaultTemperature ?? 0.2 };
  };
  const applyCoreConfig = async (conversation) => {
    if (!conversation.coreConfigPending) return;
    await core({ operation: 'update', conversationId: conversation.coreConversationId, ...conversation.coreConfigPending });
    delete conversation.coreConfigPending;
  };
  const ensureCore = async (conversation) => {
    if (conversation.deletionPending || (conversation.coreConversationId && conversation.migrationVersion === 2)) return;
    if (generationPending(conversation)) { conversation.migrationError = 'legacy_generation_pending'; return; }
    // A fallback with live admissions needs explicit resolution: rebinding would hide paid speech.
    if (conversation.coreConversationId && conversation.coreTurns?.length) fail('legacy_core_continuation_requires_resolution', 409);
    if (!conversation.coreMigrationIntent) {
      const entries = conversation.messages.filter(message => message.type !== 'forge_image' &&
        message.type !== 'text_generation' && ['user', 'assistant'].includes(message.role)).map(message => ({
          sourceId: message.id, role: message.role, content: message.content, createdAt: message.createdAt,
          ...(message.speakerId || message.roleId ? { speakerId: message.speakerId || message.roleId } : {}),
          attachments: clone(message.attachments || [])
        }));
      conversation.coreMigrationIntent = {
        create: { operation: 'create', idempotencyKey: keyFor('theater-import-v2', conversation.id),
          ...await coreConfig(conversation), instructions: FICTION_BOUNDARY },
        import: { operation: 'import', idempotencyKey: 'theater-transcript-v2', entries },
        previousConversationId: conversation.coreConversationId || null
      };
      const all = await readConversations();
      const index = all.findIndex(item => item.id === conversation.id);
      if (index >= 0) { all[index] = conversation; await saveConversations(all); }
    }
    const intent = conversation.coreMigrationIntent;
    const result = await core(intent.create);
    await core({ ...intent.import, conversationId: result.conversation.id });
    const importedIds = new Map();
    let cursor = '0';
    for (;;) {
      const page = await core({ operation: 'importedHistory', conversationId: result.conversation.id, cursor, limit: 100 });
      for (const entry of page.items) importedIds.set(entry.sourceId, entry.id);
      if (!page.hasMore) break;
      cursor = page.nextCursor;
    }
    let originatingAnswer = null;
    for (const message of conversation.messages) {
      if (message.role === 'assistant' && importedIds.has(message.id)) originatingAnswer = importedIds.get(message.id);
      if (message.type === 'forge_image' && !message.coreTurnId && originatingAnswer) message.coreTurnId = originatingAnswer;
    }
    // Bind only after a durable import receipt (or exact replay). Keep the intent for crash replay.
    conversation.coreConversationId = result.conversation.id;
    conversation.migrationVersion = 2;
    conversation.migrationMode = 'transcript-import';
    delete conversation.migrationError;
  };
  const speakerInstructions = (role, conversation, roles, operatorProfile, referenceImages) =>
    buildPrompt(role, { ...conversation, messages: [] }, roles, operatorProfile, referenceImages);
  const resumeAdmissions = async (conversation) => {
    await applyCoreConfig(conversation);
    for (const batch of conversation.coreTurns || []) {
      if (batch.admitted || batch.admissionError) continue;
      let input;
      try {
        ({ input } = await core({ operation: 'admit', conversationId: conversation.coreConversationId,
          idempotencyKey: batch.key, message: batch.content, attachments: batch.coreAttachments || batch.attachments }));
      } catch (error) {
        if (['mod_capability_input_invalid', 'image_attachment_too_large'].includes(error.message)) batch.admissionError = error.message;
        throw error;
      }
      batch.inputId = input.id;
      for (let index = 0; index < batch.cast.length; index++) {
        const member = batch.cast[index];
        try {
          const { turn } = await core({ operation: 'attempt', conversationId: conversation.coreConversationId,
            idempotencyKey: keyFor('cast', `${batch.key}:${index}`), inputId: input.id,
            speakerId: member.id, instructions: member.instructions });
          member.turnId = turn.id;
        } catch (error) {
          if (!['mod_conversation_generation_stale', 'mod_conversation_input_stopped'].includes(error.message)) throw error;
          // /new archived or /stop fenced this input before cast admission finished.
          // Keep historical receipt IDs, but never resume the remaining cast.
          batch.admissionError = error.message;
          break;
        }
      }
      batch.admitted = !batch.admissionError;
      // Core owns the transcript. Keep compact replay receipts, not a second text history.
      delete batch.content; delete batch.attachments; delete batch.coreAttachments;
      for (const member of batch.cast) delete member.instructions;
    }
  };
  const refreshCore = async (conversation) => {
    await ensureCore(conversation);
    if (!conversation.coreConversationId || conversation.deletionPending) return;
    await resumeAdmissions(conversation);
    // Earlier settled cards predate display metadata. Read the original once;
    // never infer the raw suffix by reserializing a normalized image prompt.
    for (const card of conversation.messages) {
      if (card.type !== 'forge_image' || !card.coreTurnId || card.id !== `core-image-${card.coreTurnId}` ||
          card.displaySuffixToHide !== undefined) continue;
      try {
        const { turn } = await core({ operation: 'status', conversationId: conversation.coreConversationId, turnId: card.coreTurnId });
        if (turn.id !== card.coreTurnId || turn.status !== 'succeeded') continue;
        const parsed = parseImageDirective(turn.answerText);
        card.displaySuffixToHide = parsed.prompt && parsed.prompt === card.prompt ? parsed.displaySuffixToHide : null;
      } catch { /* Missing history must not block reconciliation of other turns. */ }
    }
    // Core retries are admitted by the shared chat UI. Discover them using the
    // forward admission cursor so successful retries retain Forge behavior too.
    for (;;) {
      const page = await core({ operation: 'turns', conversationId: conversation.coreConversationId,
        cursor: conversation.coreAttemptCursor || '0', limit: 100 });
      for (const turn of page.items) {
        if (!turn.retryOf) continue;
        const batch = (conversation.coreTurns || []).find(item => item.inputId === turn.inputId);
        const member = batch?.cast.find(item => item.id === turn.speakerId);
        if (member && !batch.retries?.some(item => item.turnId === turn.id)) {
          batch.retries ||= [];
          batch.retries.push({ ...member, turnId: turn.id, settled: false });
        }
      }
      conversation.coreAttemptCursor = page.nextCursor;
      if (page.items.length < 100) break;
    }
    for (const batch of conversation.coreTurns || []) for (const member of [...batch.cast, ...(batch.retries || [])]) {
      if (!member.turnId || member.settled) continue;
      const { turn } = await core({ operation: 'status', conversationId: conversation.coreConversationId, turnId: member.turnId });
      if (['queued', 'running'].includes(turn.status)) continue;
      if (turn.status === 'succeeded' && member.allowForgeImages) {
        const parsed = parseImageDirective(turn.answerText);
        if (parsed.prompt && !conversation.messages.some(item => item.id === `core-image-${turn.id}`)) {
          const timestamp = now();
          conversation.messages.push({ id: `core-image-${turn.id}`, type: 'forge_image', role: 'assistant', coreTurnId: turn.id,
            roleId: member.id, roleName: member.name, content: '', prompt: parsed.prompt, displaySuffixToHide: parsed.displaySuffixToHide,
            ...(batch.referenceImages.length ? { referenceImages: batch.referenceImages } : {}),
            status: 'pending', jobId: null, previewUrl: null, error: null, createdAt: timestamp, updatedAt: timestamp });
        }
      }
      member.settled = true;
    }
  };
  const refreshScene = async (conversation) => {
    try { await refreshCore(conversation); delete conversation.coreError; }
    catch (error) { conversation.coreError = error.message; return error; }
    return null;
  };
  const coreBusy = async (conversation) => {
    if (!conversation.coreConversationId) return false;
    const snapshot = await core({ operation: 'snapshot', conversationId: conversation.coreConversationId });
    return Boolean(snapshot.activeAttempt || snapshot.queue.length);
  };
  const deleteScene = async (conversations, index) => {
    const conversation = conversations[index];
    conversation.deletionPending = true;
    await saveConversations(conversations);
    if (conversation.coreConversationId) {
      try { await core({ operation: 'delete', conversationId: conversation.coreConversationId }); }
      catch (error) { if (error.message !== 'mod_conversation_not_found') throw error; }
    }
    conversations.splice(index, 1);
    await saveConversations(conversations);
  };
  const route = (handler) => async (request) => { try { requireOperator(request); return await handler(request); } catch (error) { if (request?.scheduledReconciliation) throw error; return errorResponse(error, context.logger); } };
  const validateSelection = async (values, body = {}, existing = {}) => {
    const roles = await readRoles();
    if (values.roleIds.some((roleId) => !roles.some((item) => item.id === roleId))) fail('role_not_found', 404);
    const model = (await context.models.list()).find((item) => item.connectionId === values.connectionId && item.model === values.model);
    if (!model) fail('model_not_found', 404);
    // Switching models clears incompatible inherited controls, but explicit selections are errors.
    if (existing.model !== values.model || existing.connectionId !== values.connectionId) {
      if (body.effort === undefined && !model.reasoningEfforts?.includes(values.effort)) values.effort = null;
      if (body.temperature === undefined && model.supportsTemperature !== true) values.temperature = null;
    }
    generationControls(values, model);
    return roles;
  };

  context.api.get('/bootstrap', route(async () => serial(async () => {
    const conversations = await readConversations();
    let changed = false;
    for (const conversation of conversations) {
      const before = clone(conversation);
      await refreshScene(conversation);
      if (!isDeepStrictEqual(before, conversation)) changed = true;
    }
    if (changed) await saveConversations(conversations);
    const operatorProfile = await readOperatorProfile();
    const operator = { name: operatorProfile.name, avatar: operatorProfile.avatar };
    let forgeImages = { available: false, reason: 'Forge images are unavailable.' };
    try { forgeImages = await context.forge.images.status(); } catch { /* Optional capability: Theater remains usable without it. */ }
    forgeImages = { ...forgeImages, galleryPublishing: typeof context.forge?.jobs?.publish === 'function' };
    return response(200, { ok: true, boundary: FICTION_BOUNDARY, operator, operatorProfile, forgeImages, models: await context.models.list(), roles: await readRoles(), conversations: conversations.map(publicConversation) });
  })));

  context.api.put('/operator-profile', route(async ({ body }) => serial(async () => {
    const profile = validateOperatorProfile(body, await readOperatorProfile());
    await observe(context, 'persist', async () => context.settings.set('operatorProfile', profile));
    return response(200, { ok: true, operatorProfile: profile });
  })));
  context.api.get('/operator-profile/reference-image', route(async () =>
    response(200, { ok: true, referenceImage: await referenceStore().get('operator-profile') })));
  context.api.put('/operator-profile/reference-image', route(async ({ body }) => serial(async () => {
    await assertReferenceEditAllowed();
    const referenceImage = await referenceStore().put('operator-profile', validateReferenceUpload(body));
    return response(200, { ok: true, referenceImage });
  })));
  context.api.delete('/operator-profile/reference-image', route(async () => serial(async () => {
    await assertReferenceEditAllowed();
    return response(200, { ok: true, referenceImage: await referenceStore().remove('operator-profile') });
  })));

  context.api.post('/roles', route(async ({ body }) => serial(async () => {
    const timestamp = now();
    const role = { id: randomUUID(), ...validateRole(body), createdAt: timestamp, updatedAt: timestamp };
    const roles = await readRoles(); roles.push(role); await saveRoles(roles);
    return response(201, { ok: true, role });
  })));
  context.api.get('/roles/:id/reference-image', route(async ({ params }) => {
    const roleId = id(params.id); await activeRole(roleId);
    return response(200, { ok: true, roleId, referenceImage: await referenceStore().get(roleReferenceKey(roleId)) });
  }));
  context.api.put('/roles/:id/reference-image', route(async ({ params, body }) => serial(async () => {
    const roleId = id(params.id); await activeRole(roleId); await assertReferenceEditAllowed(roleId);
    const referenceImage = await referenceStore().put(roleReferenceKey(roleId), validateReferenceUpload(body));
    return response(200, { ok: true, roleId, referenceImage });
  })));
  context.api.delete('/roles/:id/reference-image', route(async ({ params }) => serial(async () => {
    const roleId = id(params.id); await activeRole(roleId); await assertReferenceEditAllowed(roleId);
    return response(200, { ok: true, roleId, referenceImage: await referenceStore().remove(roleReferenceKey(roleId)) });
  })));
  context.api.put('/roles/:id', route(async ({ params, body }) => serial(async () => {
    const roleId = id(params.id); const roles = await readRoles(); const index = roles.findIndex((item) => item.id === roleId);
    if (index < 0) fail('role_not_found', 404);
    await assertReferenceEditAllowed(roleId);
    roles[index] = { ...roles[index], ...validateRole(body, roles[index]), updatedAt: now() }; await saveRoles(roles);
    return response(200, { ok: true, role: roles[index] });
  })));
  context.api.delete('/roles/:id', route(async ({ params }) => serial(async () => {
    const roleId = id(params.id); const roles = await readRoles();
    if (!roles.some((item) => item.id === roleId)) fail('role_not_found', 404);
    if ((await readConversations()).some((item) => item.roleIds.includes(roleId))) fail('role_in_use', 409);
    // Remove the Core-owned portrait before deleting its role. If cleanup fails,
    // keep the role so a retry never leaves an orphaned private portrait.
    if (context.forge?.references) await referenceStore().remove(roleReferenceKey(roleId));
    await saveRoles(roles.filter((item) => item.id !== roleId));
    return response(200, { ok: true });
  })));

  context.api.post('/conversations', route(async ({ body }) => serial(async () => {
    const values = validateConversation(body); const roles = await validateSelection(values, body);
    const timestamp = now();
    const selectedRoles = values.roleIds.map((roleId) => roles.find((item) => item.id === roleId));
    const conversation = { id: randomUUID(), ...values, title: values.title || fallbackTitle(selectedRoles, timestamp),
      titleSource: values.title ? 'manual' : 'fallback', archivedAt: null, messages: [], createdAt: timestamp, updatedAt: timestamp };
    const conversations = await readConversations(); conversations.unshift(conversation); await saveConversations(conversations);
    await ensureCore(conversation); await saveConversations(conversations);
    return response(201, { ok: true, conversation: publicConversation(conversation) });
  })));
  context.api.put('/conversations/:id', route(async ({ params, body }) => serial(async () => {
    const conversationId = id(params.id); const conversations = await readConversations(); const index = conversations.findIndex((item) => item.id === conversationId);
    if (index < 0) fail('conversation_not_found', 404);
    const values = validateConversation(body, conversations[index]);
    if ((body.roleId !== undefined || body.roleIds !== undefined || body.archived !== undefined) &&
        (workPending(conversations[index]) || await coreBusy(conversations[index]))) fail('conversation_turn_in_progress', 409);
    const lifecycleOnly = Object.keys(body).every((key) => ['title', 'archived'].includes(key));
    if (!lifecycleOnly) await validateSelection(values, body, conversations[index]);
    const titleChanged = body.title !== undefined && values.title;
    conversations[index] = { ...conversations[index], ...values, title: values.title || conversations[index].title,
      titleSource: titleChanged ? 'manual' : conversations[index].titleSource, updatedAt: now() };
    await ensureCore(conversations[index]);
    if (!lifecycleOnly) {
      conversations[index].coreConfigPending = await coreConfig(conversations[index]);
      await saveConversations(conversations);
      await applyCoreConfig(conversations[index]);
    }
    await saveConversations(conversations);
    return response(200, { ok: true, conversation: publicConversation(conversations[index]) });
  })));
  context.api.delete('/conversations/:id', route(async ({ params }) => serial(async () => {
    const conversationId = id(params.id); const conversations = await readConversations(); const index = conversations.findIndex((item) => item.id === conversationId);
    if (index < 0) fail('conversation_not_found', 404);
    if (!conversations[index].deletionPending && (workPending(conversations[index]) || await coreBusy(conversations[index]))) fail('conversation_turn_in_progress', 409);
    await deleteScene(conversations, index);
    return response(200, { ok: true });
  })));
  context.api.post('/conversations/:id/turn', route(async ({ params, body }) => serial(async () => {
    const conversationId = id(params.id);
    if (!plain(body) || Object.keys(body).some(key => !['content', 'attachments', 'idempotencyKey'].includes(key))) fail('turn_invalid');
    if (body.content !== undefined && typeof body.content !== 'string') fail('message_invalid');
    const content = body.content ?? '';
    const attachments = validateAttachments(body.attachments);
    if (!content.trim() && !attachments.length) fail('message_invalid');
    const key = body.idempotencyKey;
    if (typeof key !== 'string' || !key.trim() || key.length > 128 || !key.isWellFormed() || key.includes('\0')) fail('idempotency_key_invalid');
    const conversations = await readConversations();
    const conversation = conversations.find(item => item.id === conversationId);
    if (!conversation) fail('conversation_not_found', 404);
    if (conversation.deletionPending) fail('conversation_deleting', 409);
    const existing = (conversation.coreTurns || []).find(item => item.key === key);
    if (existing?.admissionError) throw new Error(existing.admissionError);
    const digest = inputDigest(content, attachments);
    if (existing && existing.digest !== digest) fail('mod_conversation_idempotency_conflict', 409);
    await ensureCore(conversation);
    if (!conversation.coreConversationId) fail('legacy_generation_pending', 409);
    if (!existing) {
      if (conversation.archivedAt) fail('conversation_archived', 409);
      const roles = await readRoles();
      const selected = conversation.roleIds.map(roleId => roles.find(role => role.id === roleId));
      if (selected.some(role => !role)) fail('role_not_found', 404);
      const model = (await context.models.list()).find(item => item.connectionId === conversation.connectionId && item.model === conversation.model);
      if (!model) fail('model_not_found', 404);
      if (attachments.some(item => (item.type || item.mimeType || '').startsWith('image/')) && model.supportsVision !== true) fail('model_vision_not_supported');
      const operator = await readOperatorProfile();
      const referenceImages = await castReferences(selected, operator);
      conversation.coreTurns ||= [];
      conversation.coreTurns.push({ key, digest, content, attachments, coreAttachments: attachments, referenceImages,
        cast: selected.map(role => ({ id: role.id, name: role.name, allowForgeImages: role.allowForgeImages,
          instructions: speakerInstructions(role, conversation, selected, operator, referenceImages) })) });
      if (conversation.titleSource === 'fallback') { conversation.title = automaticTitle(content || attachments[0]?.name) || conversation.title; conversation.titleSource = 'automatic'; }
      // Persist immutable admission intent before any ambiguous Core transport call.
      await saveConversations(conversations);
    }
    try { await resumeAdmissions(conversation); }
    catch (error) { await saveConversations(conversations); throw error; }
    conversation.updatedAt = now();
    await saveConversations(conversations);
    const batch = (conversation.coreTurns || []).find(item => item.key === key);
    if (batch.admissionError) throw new Error(batch.admissionError);
    return response(202, { ok: true, conversation: publicConversation(conversation), inputId: batch.inputId,
      turns: batch.cast.map(member => ({ id: member.turnId, speakerId: member.id })), replayed: Boolean(existing) });
  })));

  const tickSceneReader = Symbol('tickSceneReader');
  const reconcileGeneration = route(async ({ params, scheduledReconciliation, [tickSceneReader]: readTickScenes = readConversations }) => {
    let reconciliationError = null;
    const conversationId = id(params.id);
    let conversation = await serial(async () => {
      const current = (await readTickScenes()).find((item) => item.id === conversationId);
      if (!current) fail('conversation_not_found', 404);
      return clone(current);
    });
    const pending = conversation.messages.find((message) => message.type === 'text_generation' && message.status === 'pending');
    if (!pending) return response(200, { ok: true, conversation: publicConversation(conversation) });
    let update = pending;
    try {
      // Legacy persisted turns must also escape deterministic pre-admission failures.
      if (!pending.jobId) validatePrompt(pending.generationRequest?.prompt);
      const job = pending.jobId
        ? await observe(context, 'resolve', async () => context.models.generations.read(pending.jobId))
        : (await observe(context, 'generate', async () => context.models.generations.submit({ ...pending.generationRequest, idempotencyKey: `message-${pending.id}` }))).job;
      update = projectGeneration(pending, job);
      if (job.status === 'succeeded') {
        const rawReply = text(job.text, 'generated_text', MAX.message, { required: true });
        const role = pending.turnSnapshot.roles.find((item) => item.id === pending.roleId);
        const parsed = role.allowForgeImages ? parseImageDirective(rawReply) : { content: rawReply, prompt: null };
        const replacement = [];
        if (parsed.content) replacement.push({ id: randomUUID(), role: 'assistant', roleId: role.id, roleName: role.name, content: parsed.content, createdAt: now() });
        if (parsed.prompt) {
          const timestamp = now();
          replacement.push({ id: randomUUID(), type: 'forge_image', role: 'assistant', roleId: role.id, roleName: role.name,
            content: '', prompt: parsed.prompt,
            ...(pending.turnSnapshot.referenceImages?.length ? { referenceImages: clone(pending.turnSnapshot.referenceImages) } : {}),
            status: 'pending', jobId: null, previewUrl: null, error: null, createdAt: timestamp, updatedAt: timestamp });
        }
        await serial(async () => {
          const conversations = await readConversations(); const index = conversations.findIndex((item) => item.id === conversationId);
          if (index < 0) fail('conversation_not_found', 404);
          const messageIndex = conversations[index].messages.findIndex((message) => message.id === pending.id && message.status === 'pending');
          if (messageIndex < 0) { conversation = conversations[index]; return; }
          const snapshot = pending.turnSnapshot;
          const completedMessages = [...(snapshot.completedMessages || []), ...replacement];
          if (snapshot.nextRoleIndex < snapshot.roles.length) {
            const nextRole = snapshot.roles[snapshot.nextRoleIndex];
            const promptConversation = clone(conversations[index]);
            promptConversation.messages.splice(messageIndex, 1, ...completedMessages);
            const nextSnapshot = { ...snapshot, nextRoleIndex: snapshot.nextRoleIndex + 1, completedMessages };
            const nextMessage = generationMessage({ role: nextRole,
              generationRequest: { connectionId: snapshot.connectionId, model: snapshot.model,
                prompt: buildPrompt(nextRole, promptConversation, snapshot.roles, snapshot.operatorProfile, snapshot.referenceImages),
                ...(promptConversation.messages.some((item) => item.attachments?.length) ? { attachments: promptConversation.messages.flatMap((item) => item.attachments || []) } : {}),
                maxTokens: snapshot.maxTokens, ...snapshot.controls },
              turnSnapshot: nextSnapshot });
            conversations[index].messages.splice(messageIndex, 1, nextMessage);
          } else {
            // Group replies become visible together only after every participant
            // succeeds; a later failure can never leave a half-committed cast turn.
            conversations[index].messages.splice(messageIndex, 1, ...completedMessages);
          }
          conversations[index].updatedAt = now(); await saveConversations(conversations); conversation = conversations[index];
        });
        return response(200, { ok: true, conversation: publicConversation(conversation) });
      }
    } catch (error) {
      reconciliationError = error;
      if (scheduledReconciliation && !['generation_prompt_limit', 'mod_capability_input_invalid'].includes(error?.message)) throw error;
      context.logger.warn('Burrow Theater could not reconcile text generation', { conversationId, messageId: pending.id, error: error instanceof Error ? error.message : 'unknown' });
      // Unknown admission outcomes retry the same idempotency key; invalid input
      // cannot become valid on retry. A received job is already a durable receipt.
      if (!update.jobId && !['generation_prompt_limit', 'mod_capability_input_invalid'].includes(error?.message)) return response(200, { ok: true, conversation: publicConversation(conversation) });
      update = { ...update, status: 'failed', error: error instanceof Error ? error.message : 'Reply generation failed.', updatedAt: now() };
    }
    await serial(async () => {
      const conversations = await readConversations(); const index = conversations.findIndex((item) => item.id === conversationId);
      if (index < 0) fail('conversation_not_found', 404);
      const messageIndex = conversations[index].messages.findIndex((message) => message.id === pending.id && message.status === 'pending');
      if (messageIndex >= 0 && (!conversations[index].messages[messageIndex].jobId || conversations[index].messages[messageIndex].jobId === update.jobId)) {
        conversations[index].messages[messageIndex] = update; conversations[index].updatedAt = now(); await saveConversations(conversations);
      }
      conversation = conversations[index];
    });
    if (scheduledReconciliation && reconciliationError) throw reconciliationError;
    return response(200, { ok: true, conversation: publicConversation(conversation) });
  });
  context.api.post('/conversations/:id/generation/reconcile', reconcileGeneration);

  const reconcileForge = route(async ({ params, scheduledReconciliation, [tickSceneReader]: readTickScenes = readConversations }) => {
    let reconciliationError = null;
    const conversationId = id(params.id);
    let conversation = await serial(async () => {
      const current = (await readTickScenes()).find((item) => item.id === conversationId);
      if (!current) fail('conversation_not_found', 404);
      return clone(current);
    });
    const canPublish = typeof context.forge?.jobs?.publish === 'function';
    const pending = conversation.messages.filter((message) => message.type === 'forge_image' &&
      (message.status === 'pending' || (canPublish && message.status === 'completed' && message.jobId && message.galleryPublished !== true && !message.galleryError)));
    for (const image of pending) {
      // Old completed cards have a durable job ID already. Sharing them must not
      // create or dispatch a replacement image, even after a transient failure.
      if (image.status === 'completed') {
        reconciliationError = await publishImage(image, conversationId) || reconciliationError;
        continue;
      }
      try {
        const job = image.jobId
          ? await observe(context, 'resolve', async () => context.forge.jobs.read(image.jobId))
          : (await observe(context, 'generate', async () => context.forge.images.create({ prompt: image.prompt, idempotencyKey: `message-${image.id}`,
            ...(image.referenceImages?.length ? { referenceImages: image.referenceImages } : {}) }))).job;
        Object.assign(image, projectImageJob(image, job));
        if (canPublish && image.status === 'completed') {
          // Gallery trouble must not hide a successfully generated illustration.
          // Keep the completed card; a later reconciliation retries publication.
          reconciliationError = await publishImage(image, conversationId) || reconciliationError;
        }
      } catch (error) {
        reconciliationError = error;
        context.logger.warn('Burrow Theater could not reconcile Forge image job', { conversationId, messageId: image.id, error: error instanceof Error ? error.message : 'unknown' });
        // A missing/replaced portrait or unsupported image model cannot become
        // valid on retry. Transport ambiguity still retries this same message key.
        if (['forge_job_not_found', 'agent_reference_image_missing', 'agent_reference_image_invalid', 'agent_reference_image_unsupported',
          'agent_reference_image_image_only', 'forge_reference_image_limit_exceeded', 'reference_images_too_large', 'mod_capability_input_invalid'].includes(error?.message)) {
          Object.assign(image, { status: 'failed', error: error.message, updatedAt: now() });
        }
      }
    }
    if (pending.length) await serial(async () => {
      const conversations = await readConversations(); const index = conversations.findIndex((item) => item.id === conversationId);
      if (index < 0) fail('conversation_not_found', 404);
      const updates = new Map(pending.map((message) => [message.id, message]));
      let changed = false;
      conversations[index].messages = conversations[index].messages.map((message) => {
        const update = updates.get(message.id);
        // Reconcile results are snapshots taken before Forge I/O. A completed
        // card may gain only its publication receipt, never regress terminal state.
        if (!update) return message;
        if (message.status === 'completed' && update.status === 'completed' &&
            message.jobId === update.jobId && message.galleryPublished !== true &&
            (update.galleryPublished === true || (update.galleryError && update.galleryError !== message.galleryError))) {
          changed = true;
          return { ...message, ...(update.galleryPublished === true ? { galleryPublished: true } : { galleryError: update.galleryError }) };
        }
        if (message.status !== 'pending') return message;
        // Once a job receipt is persisted, do not replace it with a stale/different job.
        if (message.jobId && message.jobId !== update.jobId) return message;
        changed = true;
        return update;
      });
      if (changed) {
        conversations[index].updatedAt = now();
        await saveConversations(conversations);
      }
      conversation = conversations[index];
    });
    if (scheduledReconciliation && reconciliationError) throw reconciliationError;
    return response(200, { ok: true, conversation: publicConversation(conversation) });
  });
  context.api.post('/conversations/:id/forge/reconcile', reconcileForge);
  context.api.get('/conversations/:id/recovered-dialogue', route(async ({ params }) => {
    const conversation = (await readConversations()).find(item => item.id === id(params.id));
    if (!conversation || conversation.deletionPending) fail('conversation_not_found', 404);
    return response(200, { ok: true, replies: [...recoveredDialogue(conversation)] });
  }));
  const forgeProjection = route(async ({ params }) => {
    const conversation = (await readConversations()).find(item => item.id === id(params.id));
    if (!conversation) fail('conversation_not_found', 404);
    return response(200, { ok: true, messages: publicConversation(conversation).messages });
  });
  context.api.get('/conversations/:id/forge-cards', forgeProjection);
  context.api.get('/conversations/:id/legacy-history', forgeProjection);

  // Core owns cadence, claims and durable receipts even with no Theater UI open.
  context.scheduler.register({ id: 'reconcile', name: 'Theater reconciliation', cron: '* * * * *' }, async (_occurrence, { signal }) => {
    const errors = [];
    // Tick-local read-only snapshot. Read it only inside serial(), and discard
    // it after any scene write (including writes by routes between awaits).
    let snapshot, snapshotRevision;
    const readTickScenes = async () => {
      if (snapshotRevision !== sceneStoreRevision) {
        snapshot = await readConversations();
        snapshotRevision = sceneStoreRevision;
      }
      return snapshot;
    };
    for (const conversationId of await serial(async () => (await readTickScenes()).map(item => item.id))) {
      signal.throwIfAborted();
      const request = { params: { id: conversationId }, scheduledReconciliation: true, [tickSceneReader]: readTickScenes };
      try {
        await reconcileGeneration(request);
        signal.throwIfAborted();
        const reconcileImages = await serial(async () => {
          const all = await readTickScenes();
          const index = all.findIndex(item => item.id === conversationId);
          if (index < 0) return false;
          const before = all[index];
          if (before.deletionPending) { await deleteScene(clone(all), index); return false; }
          const conversation = clone(before);
          const failure = await refreshScene(conversation);
          if (!isDeepStrictEqual(before, conversation)) {
            const updated = all.slice();
            updated[index] = conversation;
            await saveConversations(updated);
          }
          if (failure) throw failure;
          return true;
        });
        signal.throwIfAborted();
        // A successfully deleted (or already absent) scene has no remaining
        // Forge work. Do not turn its recovery into a missing-scene failure.
        if (reconcileImages) await reconcileForge(request);
      } catch (error) { errors.push(error); }
    }
    signal.throwIfAborted();
    if (errors.length) throw new AggregateError(errors, 'theater_reconciliation_failed');
    return { ok: true };
  });
  context.logger.info('Burrow Theater activated');
  return async () => { context.logger.info('Burrow Theater stopped'); };

}

export const theaterContract = Object.freeze({ FICTION_BOUNDARY, IMAGE_DIRECTIVE, MAX, DEFAULT_ROLE, parseImageDirective });
