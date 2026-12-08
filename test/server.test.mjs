import test from 'node:test';
import assert from 'node:assert/strict';
import { activate, theaterContract } from '../server/index.mjs';

function fixture() {
  const routes = new Map(); const settings = new Map(); const logs = [];
  const models = [{ connectionId: 'local', model: 'stheno', provider: 'ollama' }]; const generations = []; const generationJobs = new Map(); const forgeCreates = []; const forgeJobs = new Map(); const references = new Map();
  const referenceCalls = []; const reference = (key, image) => image ? ({ id: image.id, contentUrl: `/api/mod-reference-images/burrow-theater/${encodeURIComponent(key)}/content?id=${image.id}`, mimeType: image.mimeType, fileName: image.fileName, sizeBytes: image.sizeBytes, updatedAt: now }) : null;
  const context = {
    api: Object.fromEntries(['get', 'post', 'put', 'patch', 'delete'].map((method) => [method, (path, handler) => routes.set(`${method.toUpperCase()} ${path}`, handler)])),
    settings: { get: async (name, fallback = null) => settings.has(name) ? structuredClone(settings.get(name)) : fallback, set: async (name, value) => (settings.set(name, structuredClone(value)), value), delete: async (name) => settings.delete(name) },
    models: { list: async () => models, generateText: async (input) => (generations.push(input), { text: '*The curtain rises.* Welcome.' }), generations: { submit: async (input) => { const existing = [...generationJobs.values()].find(job => job.idempotencyKey === input.idempotencyKey); if (existing) return { job: structuredClone(existing), replayed: true }; const job = { id: `generation-${generationJobs.size + 1}`, idempotencyKey: input.idempotencyKey, status: 'running', text: null, error: null }; generationJobs.set(job.id, job); try { const result = await context.models.generateText(input); Object.assign(job, { status: 'succeeded', text: result.text }); } catch (error) { Object.assign(job, { status: 'failed', error: error.message }); } return { job: structuredClone(job), replayed: false }; }, read: async (jobId) => { const job = generationJobs.get(jobId); if (!job) throw Error('mod_generation_not_found'); return structuredClone(job); } } },
    forge: { images: { status: async () => ({ available: true }), create: async (input) => { forgeCreates.push(structuredClone(input)); const job = { id: `job-${forgeCreates.length}`, kind: 'image', status: 'queued', artifacts: [], error: null, createdAt: now, updatedAt: now }; forgeJobs.set(job.id, job); return { job, replayed: false }; } }, jobs: { read: async (jobId) => { const job = forgeJobs.get(jobId); if (!job) throw Error('forge_job_not_found'); return structuredClone(job); } }, references: {
      get: async key => (referenceCalls.push(['get', key]), reference(key, references.get(key))),
      put: async (key, body) => { referenceCalls.push(['put', key, body]); const image = { id: `ref-${referenceCalls.length}`, mimeType: body.content.match(/^data:(.*?);/)?.[1], fileName: body.fileName, sizeBytes: 24 }; references.set(key, image); return reference(key, image); },
      remove: async key => (referenceCalls.push(['remove', key]), references.delete(key), null),
    } },
    operator: { displayIdentity: async () => ({ id: 'operator', name: 'Rob' }) },
    logger: Object.fromEntries(['debug', 'info', 'warn', 'error'].map((level) => [level, (...args) => logs.push([level, ...args])]))
  };
  return { context, routes, settings, models, generations, generationJobs, forgeCreates, forgeJobs, references, referenceCalls, logs };
}
const now = '2026-10-21T12:00:00.000Z';
const req = (body = {}, params = {}, auth = { enabled: true, authenticated: true }) => ({ body, params, auth, query: {}, headers: {} });

async function createConversation(f, roleId = 'house-goblin') {
  return f.routes.get('POST /conversations')(req({ roleId, connectionId: 'local', model: 'stheno' }));
}
async function reconcileGeneration(f, conversationId) {
  return f.routes.get('POST /conversations/:id/generation/reconcile')(req({}, { id: conversationId }));
}
async function completeTurn(f, conversationId, content = 'Hello') {
  const accepted = await f.routes.get('POST /conversations/:id/turn')(req({ content }, { id: conversationId }));
  assert.equal(accepted.status, 202);
  let result = accepted;
  for (let index = 0; index < 20 && result.body.conversation.messages.some(message => message.type === 'text_generation' && message.status === 'pending'); index += 1) result = await reconcileGeneration(f, conversationId);
  return result;
}


test('activation exposes only SOUL role and conversation routes with no agent tools', async () => {
  const f = fixture(); const cleanup = await activate(f.context);
  assert.deepEqual([...f.routes.keys()], ['GET /bootstrap', 'PUT /operator-profile', 'GET /operator-profile/reference-image', 'PUT /operator-profile/reference-image', 'DELETE /operator-profile/reference-image', 'POST /roles', 'GET /roles/:id/reference-image', 'PUT /roles/:id/reference-image', 'DELETE /roles/:id/reference-image', 'PUT /roles/:id', 'DELETE /roles/:id', 'POST /conversations', 'PUT /conversations/:id', 'DELETE /conversations/:id', 'POST /conversations/:id/turn', 'POST /conversations/:id/generation/reconcile', 'POST /conversations/:id/forge/reconcile']);
  cleanup(); assert.deepEqual(f.logs.map((item) => item[1]), ['Burrow Theater activated', 'Burrow Theater stopped']);
});

test('bootstrap returns configured models, operator identity, default SOUL role, and conversations', async () => {
  const f = fixture(); await activate(f.context); const result = await f.routes.get('GET /bootstrap')(req());
  assert.equal(result.status, 200); assert.deepEqual(result.body.models, f.models); assert.equal(result.body.operator.name, 'Rob'); assert.deepEqual(result.body.operatorProfile, { name: 'Rob', profile: '', avatar: '' });
  assert.equal(result.body.roles[0].name, 'The House Goblin'); assert.match(result.body.roles[0].soul, /# SOUL/); assert.equal(result.body.roles[0].allowForgeImages, false); assert.deepEqual(result.body.conversations, []);
});

test('auth context protects Theater state when Burrow authentication is enabled', async () => {
  const f = fixture(); await activate(f.context);
  assert.equal((await f.routes.get('GET /bootstrap')(req({}, {}, { enabled: true, authenticated: false }))).status, 401);
  assert.equal((await f.routes.get('GET /bootstrap')(req({}, {}, { enabled: false, authenticated: false }))).status, 200);
});


test('Theater operator profile persists separately and is injected into current single and group turns', async () => {
  const f = await groupFixture();
  const saved = await f.routes.get('PUT /operator-profile')(req({ name: 'Goblin King', profile: '# Player\nBuilder of strange kingdoms.' }));
  assert.equal(saved.status, 200); assert.deepEqual(saved.body.operatorProfile, { name: 'Goblin King', profile: '# Player\nBuilder of strange kingdoms.', avatar: '' });
  assert.deepEqual(f.settings.get('operatorProfile'), saved.body.operatorProfile);
  const created = await groupCreate(f); await completeTurn(f, created.body.conversation.id, 'Open the gates.');
  assert.match(f.generations[0].prompt, /# Player\nName: Goblin King/); assert.match(f.generations[0].prompt, /Builder of strange kingdoms/); assert.match(f.generations[0].prompt, /Goblin King:\nOpen the gates/);
  assert.match(f.generations[1].prompt, /Goblin King:\nOpen the gates/);
  const bootstrap = await f.routes.get('GET /bootstrap')(req()); assert.equal(bootstrap.body.operator.name, 'Goblin King');
  assert.equal((await f.routes.get('PUT /operator-profile')(req({ name: '', profile: '' }))).status, 400);
  assert.equal((await f.routes.get('PUT /operator-profile')(req({ name: 'Valid', extra: true }))).status, 400);
});

test('roles are name plus SOUL markdown and cannot be deleted while in use', async () => {
  const f = fixture(); await activate(f.context);
  const made = await f.routes.get('POST /roles')(req({ name: 'Mara', soul: '# SOUL\nA dangerous librarian.', allowForgeImages: true }));
  assert.equal(made.status, 201); assert.equal(made.body.role.name, 'Mara'); assert.equal(made.body.role.allowForgeImages, true); assert.match(made.body.role.soul, /dangerous librarian/);
  const updated = await f.routes.get('PUT /roles/:id')(req({ name: 'Mara', soul: '# SOUL\nA very dangerous librarian.', allowForgeImages: false }, { id: made.body.role.id }));
  assert.match(updated.body.role.soul, /very dangerous/);
  await createConversation(f, made.body.role.id);
  assert.equal((await f.routes.get('DELETE /roles/:id')(req({}, { id: made.body.role.id }))).status, 409);
});

test('deleting the final persisted role preserves an empty role inventory', async () => {
  const f = fixture(); await activate(f.context);
  const made = await f.routes.get('POST /roles')(req({ name: 'Only Role', soul: '# SOUL\nThe last role.' }));
  f.settings.set('roles', [made.body.role]);
  assert.equal((await f.routes.get('DELETE /roles/:id')(req({}, { id: made.body.role.id }))).status, 200);
  const bootstrap = await f.routes.get('GET /bootstrap')(req());
  assert.deepEqual(bootstrap.body.roles, []);
});

test('conversation turn uses Core text generation with tools null and only SOUL plus transcript context', async () => {
  const f = fixture(); await activate(f.context); const created = await createConversation(f); const conversationId = created.body.conversation.id;
  const turn = await completeTurn(f, conversationId, 'Check the imaginary tank.');
  assert.equal(turn.status, 200); assert.deepEqual(turn.body.conversation.messages.map((item) => item.role), ['user', 'assistant']);
  assert.equal(f.generations[0].connectionId, 'local'); assert.equal(f.generations[0].model, 'stheno'); assert.equal(Object.hasOwn(f.generations[0], 'tools'), false);
  assert.match(f.generations[0].prompt, /# SOUL/); assert.match(f.generations[0].prompt, /Check the imaginary tank/); assert.match(f.generations[0].prompt, /never claim to have used tools/i);
  assert.doesNotMatch(f.generations[0].prompt, /scenario|pinned continuity|tool result/i);
  assert.deepEqual([...f.settings.keys()], ['conversations']);
});

test('image-only turns persist ordered inline images and carry image history through group replies and later turns', async () => {
  const f = await groupFixture(); const created = await groupCreate(f); const id = created.body.conversation.id;
  f.models[0].supportsVision = true;
  const images = [
    { name: 'first.png', type: 'image/png', size: 3, encoding: 'base64', content: 'data:image/png;base64,YWJj' },
    { name: 'second.webp', type: 'image/webp', size: 3, encoding: 'base64', content: 'data:image/webp;base64,ZGVm' },
  ];
  const accepted = await f.routes.get('POST /conversations/:id/turn')(req({ content: '', attachments: images }, { id }));
  assert.equal(accepted.status, 202); assert.deepEqual(accepted.body.conversation.messages[0].attachments, images);
  await reconcileGeneration(f, id); await reconcileGeneration(f, id);
  assert.deepEqual(f.generations[0].attachments, images); assert.deepEqual(f.generations[1].attachments, images);
  assert.match(f.generations[0].prompt, /Rob:\n\[Image 1: first.png\]\n\[Image 2: second.webp\]/);
  assert.match(f.generations[1].prompt, /Rob:\n\[Image 1: first.png\]/);
  await completeTurn(f, id, 'What was in those pictures?');
  assert.deepEqual(f.generations.at(-2).attachments, images); assert.deepEqual(f.generations.at(-1).attachments, images);
  assert.match(f.generations.at(-1).prompt, /Image 2: second.webp/);
  const third = { ...images[0], name: 'third.png' };
  const next = await f.routes.get('POST /conversations/:id/turn')(req({ content: 'Compare with earlier pictures', attachments: [third] }, { id }));
  assert.equal(next.status, 202);
  await reconcileGeneration(f, id); await reconcileGeneration(f, id);
  for (const generation of f.generations.slice(-2)) {
    assert.deepEqual(generation.attachments, [...images, third]);
    assert.match(generation.prompt, /Image 1: first.png/);
    assert.match(generation.prompt, /Image 2: second.webp/);
    assert.match(generation.prompt, /Rob:\nCompare with earlier pictures\n\[Image 3: third.png\]/);
    assert.equal((generation.prompt.match(/\[Image 1:/g) || []).length, 1);
  }
  const restarted = await activate(f.context);
  const bootstrap = await f.routes.get('GET /bootstrap')(req());
  assert.deepEqual(bootstrap.body.conversations.find(item => item.id === id).messages[0].attachments, images);
  restarted();
});

test('image inputs reject malformed data atomically and vision gate rejects without transcript mutation', async () => {
  const f = fixture(); await activate(f.context); const created = await createConversation(f); const id = created.body.conversation.id;
  const before = structuredClone(f.settings.get('conversations'));
  const valid = { name: 'x.png', type: 'image/png', size: 3, encoding: 'base64', content: 'data:image/png;base64,YWJj' };
  for (const bad of [
    { ...valid, extra: true }, { ...valid, content: 'https://example.com/a.png' },
    { ...valid, content: 'data:image/png;base64,YWJ=' }, { ...valid, type: 'image/svg+xml' },
    { ...valid, size: 2 }, { ...valid, encoding: 'url' },
  ]) {
    const result = await f.routes.get('POST /conversations/:id/turn')(req({ content: '', attachments: [bad] }, { id }));
    assert.equal(result.status, 400);
    assert.deepEqual(f.settings.get('conversations'), before);
  }
  const noContent = await f.routes.get('POST /conversations/:id/turn')(req({ content: ' ' }, { id }));
  assert.equal(noContent.status, 400); assert.deepEqual(f.settings.get('conversations'), before);
  const unsupported = await f.routes.get('POST /conversations/:id/turn')(req({ content: '', attachments: [valid] }, { id }));
  assert.equal(unsupported.status, 400); assert.equal(unsupported.body.error, 'model_vision_not_supported');
  assert.deepEqual(f.settings.get('conversations'), before);
  assert.equal(f.generations.length, 0);
});

test('conversation role and model can be changed while preserving transcript', async () => {
  const f = fixture(); await activate(f.context); const created = await createConversation(f); const conversationId = created.body.conversation.id;
  await completeTurn(f, conversationId, 'Hello');
  const made = await f.routes.get('POST /roles')(req({ name: 'Mara', soul: '# SOUL\nA librarian.' }));
  const updated = await f.routes.get('PUT /conversations/:id')(req({ roleId: made.body.role.id }, { id: conversationId }));
  assert.equal(updated.status, 200); assert.equal(updated.body.conversation.roleId, made.body.role.id); assert.equal(updated.body.conversation.messages.length, 2);
  assert.equal((await f.routes.get('PUT /conversations/:id')(req({ connectionId: 'missing', model: 'nope' }, { id: conversationId }))).status, 404);
});


test('conversation lifecycle derives titles, supports rename/archive/restore/delete, and unlocks role deletion', async () => {
  const f = fixture(); await activate(f.context);
  const made = await f.routes.get('POST /roles')(req({ name: 'Mara', soul: '# SOUL\nA librarian.' }));
  const created = await createConversation(f, made.body.role.id); const conversationId = created.body.conversation.id;
  assert.match(created.body.conversation.title, /^Mara · .* UTC$/); assert.equal(created.body.conversation.titleSource, 'fallback'); assert.equal(created.body.conversation.archivedAt, null);
  const accepted = await f.routes.get('POST /conversations/:id/turn')(req({ content: '**Investigate** the midnight archive and find the missing silver key.' }, { id: conversationId }));
  assert.equal(accepted.status, 202); assert.equal(accepted.body.conversation.title, 'Investigate the midnight archive and find the missing silver key.'); assert.equal(accepted.body.conversation.titleSource, 'automatic');
  await reconcileGeneration(f, conversationId);
  const renamed = await f.routes.get('PUT /conversations/:id')(req({ title: 'The Silver Key' }, { id: conversationId }));
  assert.equal(renamed.body.conversation.title, 'The Silver Key'); assert.equal(renamed.body.conversation.titleSource, 'manual');
  const archived = await f.routes.get('PUT /conversations/:id')(req({ archived: true }, { id: conversationId }));
  assert.ok(archived.body.conversation.archivedAt); assert.equal((await f.routes.get('POST /conversations/:id/turn')(req({ content: 'Still there?' }, { id: conversationId }))).body.error, 'conversation_archived');
  const restored = await f.routes.get('PUT /conversations/:id')(req({ archived: false }, { id: conversationId })); assert.equal(restored.body.conversation.archivedAt, null);
  assert.equal((await f.routes.get('DELETE /roles/:id')(req({}, { id: made.body.role.id }))).status, 409);
  assert.equal((await f.routes.get('DELETE /conversations/:id')(req({}, { id: conversationId }))).status, 200);
  assert.equal((await f.routes.get('DELETE /roles/:id')(req({}, { id: made.body.role.id }))).status, 200);
  assert.equal((await f.routes.get('DELETE /conversations/:id')(req({}, { id: conversationId }))).status, 404);
});

test('fallback titles remain bounded and lifecycle management survives removed models', async () => {
  const f = fixture(); await activate(f.context);
  const first = await f.routes.get('POST /roles')(req({ name: 'A'.repeat(120), soul: '# SOUL\nFirst.' }));
  const second = await f.routes.get('POST /roles')(req({ name: 'B'.repeat(120), soul: '# SOUL\nSecond.' }));
  const created = await f.routes.get('POST /conversations')(req({ roleIds: [first.body.role.id, second.body.role.id], connectionId: 'local', model: 'stheno' }));
  assert.ok(created.body.conversation.title.length <= theaterContract.MAX.name); assert.match(created.body.conversation.title, /… · .* UTC$/);
  f.models.splice(0);
  assert.equal((await f.routes.get('PUT /conversations/:id')(req({ title: 'Manage old transcript' }, { id: created.body.conversation.id }))).status, 200);
  assert.equal((await f.routes.get('PUT /conversations/:id')(req({ archived: true }, { id: created.body.conversation.id }))).status, 200);
  assert.equal((await f.routes.get('PUT /conversations/:id')(req({ archived: false }, { id: created.body.conversation.id }))).status, 200);
});

test('conversation lifecycle rejects blank titles and mutation/deletion during pending text or Forge work', async () => {
  const f = fixture(); await activate(f.context); const created = await createConversation(f); const id = created.body.conversation.id;
  assert.equal((await f.routes.get('PUT /conversations/:id')(req({ title: '   ' }, { id }))).status, 400);
  await f.routes.get('POST /conversations/:id/turn')(req({ content: 'Hello' }, { id }));
  assert.equal((await f.routes.get('PUT /conversations/:id')(req({ archived: true }, { id }))).status, 409);
  assert.equal((await f.routes.get('DELETE /conversations/:id')(req({}, { id }))).status, 409);
  await reconcileGeneration(f, id);
  const stored = f.settings.get('conversations'); stored[0].messages.push({ id: 'image-pending', type: 'forge_image', role: 'assistant', status: 'pending', prompt: 'Scene' }); f.settings.set('conversations', stored);
  assert.equal((await f.routes.get('PUT /conversations/:id')(req({ title: 'Nope' }, { id }))).status, 409);
  assert.equal((await f.routes.get('DELETE /conversations/:id')(req({}, { id }))).status, 409);
  assert.equal((await f.routes.get('PUT /roles/:id')(req({ name: 'Nope' }, { id: 'house-goblin' }))).status, 409);
});

test('the explicit fiction boundary excludes operational agent behavior', () => {
  assert.match(theaterContract.FICTION_BOUNDARY, /fictional roleplay conversation/); assert.match(theaterContract.FICTION_BOUNDARY, /never claim to have used tools/);
  assert.match(theaterContract.DEFAULT_ROLE.soul, /# SOUL/); assert.match(theaterContract.DEFAULT_ROLE.soul, /Stay in character/);
});

async function groupFixture() {
  const f = fixture(); await activate(f.context);
  const made = await f.routes.get('POST /roles')(req({ name: 'Mara', soul: '# SOUL\nA librarian.' }));
  f.roleIds = ['house-goblin', made.body.role.id];
  return f;
}
const groupCreate = (f, extra = {}) => f.routes.get('POST /conversations')(req({ roleIds: f.roleIds, connectionId: 'local', model: 'stheno', ...extra }));

test('legacy conversations normalize participant arrays and historical attribution without losing messages', async () => {
  const f = fixture(); await activate(f.context);
  f.settings.set('conversations', [{ id: 'legacy', roleId: 'house-goblin', connectionId: 'local', model: 'stheno', messages: [{ id: 'old', role: 'assistant', content: 'Hello' }] }]);
  const bootstrap = await f.routes.get('GET /bootstrap')(req());
  const conversation = bootstrap.body.conversations[0];
  assert.deepEqual(conversation.roleIds, ['house-goblin']); assert.equal(conversation.messages[0].roleId, 'house-goblin');
  const updated = await f.routes.get('PUT /conversations/:id')(req({ title: 'Migrated' }, { id: 'legacy' }));
  assert.equal(updated.status, 200); assert.deepEqual(f.settings.get('conversations')[0].roleIds, ['house-goblin']);
});

test('group turn generates ordered attributed replies with coherent cast and transcript', async () => {
  const f = await groupFixture(); const created = await groupCreate(f); const conversation = created.body.conversation;
  assert.equal(created.status, 201); assert.equal(conversation.roleId, f.roleIds[0]); assert.match(conversation.title, /^The House Goblin, Mara · .* UTC$/); assert.equal(conversation.titleSource, 'fallback');
  assert.equal((await f.routes.get('DELETE /roles/:id')(req({}, { id: f.roleIds[1] }))).status, 409);
  const turn = await completeTurn(f, conversation.id, 'Hello everyone');
  assert.equal(turn.status, 200); assert.deepEqual(turn.body.conversation.messages.map(m => m.role), ['user', 'assistant', 'assistant']);
  assert.deepEqual(turn.body.conversation.messages.slice(1).map(m => m.roleId), f.roleIds);
  assert.match(f.generations[1].prompt, /The House Goblin:\n\*The curtain rises/);
  assert.match(f.generations[1].prompt, /Reply only as Mara/);
  assert.equal(Object.hasOwn(f.generations[0], 'effort'), false); assert.equal(Object.hasOwn(f.generations[0], 'temperature'), false);
});

test('participant input validates empty, duplicate, malformed, missing and conflicting roles', async () => {
  const f = await groupFixture();
  for (const roleIds of [[], ['house-goblin', 'house-goblin'], ['bad id'], 'house-goblin']) assert.equal((await groupCreate(f, { roleIds })).status, 400);
  assert.equal((await groupCreate(f, { roleIds: ['missing'] })).status, 404);
  assert.equal((await groupCreate(f, { roleId: f.roleIds[1] })).status, 400);
  const created = await groupCreate(f);
  const updated = await f.routes.get('PUT /conversations/:id')(req({ roleIds: [...f.roleIds].reverse() }, { id: created.body.conversation.id }));
  assert.equal(updated.body.conversation.roleId, f.roleIds[1]);
});

test('model controls persist, validate capabilities and forward selected values only', async () => {
  const f = await groupFixture(); Object.assign(f.models[0], { reasoningEfforts: ['low', 'high'], supportsTemperature: true });
  for (const extra of [{ effort: 'bogus' }, { effort: 'medium' }, { temperature: -1 }, { temperature: 3 }, { temperature: '0.5' }]) assert.equal((await groupCreate(f, extra)).status, 400);
  const created = await groupCreate(f, { effort: 'high', temperature: 0 }); const conversationId = created.body.conversation.id;
  assert.equal(created.status, 201); assert.equal(f.settings.get('conversations')[0].temperature, 0);
  const turn = await completeTurn(f, conversationId, 'Hello');
  assert.equal(turn.status, 200);
  for (const generation of f.generations) { assert.equal(generation.effort, 'high'); assert.equal(generation.temperature, 0); }
  f.models.push({ connectionId: 'local', model: 'plain', reasoningEfforts: [], supportsTemperature: false });
  const updated = await f.routes.get('PUT /conversations/:id')(req({ model: 'plain' }, { id: conversationId }));
  assert.equal(updated.status, 200); assert.equal(updated.body.conversation.effort, null); assert.equal(updated.body.conversation.temperature, null);
  assert.equal((await f.routes.get('PUT /conversations/:id')(req({ temperature: 1 }, { id: conversationId }))).status, 400);
});

test('group generation failure is atomic and reserves room for the entire turn', async () => {
  const f = await groupFixture(); const created = await groupCreate(f); const conversationId = created.body.conversation.id;
  let calls = 0; f.context.models.generateText = async () => { if (++calls === 2) throw Error('provider_failed'); return { text: 'First reply' }; };
  const accepted = await f.routes.get('POST /conversations/:id/turn')(req({ content: 'Hello' }, { id: conversationId }));
  assert.equal(accepted.status, 202);
  assert.equal(Object.hasOwn(accepted.body.conversation.messages.at(-1), 'generationRequest'), false);
  assert.equal(Object.hasOwn(accepted.body.conversation.messages.at(-1), 'turnSnapshot'), false);
  await reconcileGeneration(f, conversationId); const failed = await reconcileGeneration(f, conversationId);
  assert.equal(failed.body.conversation.messages.at(-1).type, 'text_generation'); assert.equal(failed.body.conversation.messages.at(-1).status, 'failed');
  assert.equal(Object.hasOwn(failed.body.conversation.messages.at(-1), 'generationRequest'), false);
  assert.equal(Object.hasOwn(failed.body.conversation.messages.at(-1), 'turnSnapshot'), false);
  assert.equal(failed.body.conversation.messages.some(message => message.content === 'First reply'), false);
  const updated = await f.routes.get('PUT /conversations/:id')(req({ title: 'Failed turn' }, { id: conversationId }));
  assert.equal(updated.status, 200);
  assert.equal(Object.hasOwn(updated.body.conversation.messages.at(-1), 'generationRequest'), false);
  assert.equal(Object.hasOwn(updated.body.conversation.messages.at(-1), 'turnSnapshot'), false);
  const stored = f.settings.get('conversations'); stored[0].messages = Array.from({ length: theaterContract.MAX.transcript - 2 }, (_, i) => ({ id: `m${i}`, role: 'user', content: 'Hi' }));
  f.settings.set('conversations', stored);
  assert.equal((await f.routes.get('POST /conversations/:id/turn')(req({ content: 'Hello' }, { id: conversationId }))).body.error, 'conversation_message_limit');
  assert.equal(calls, 2);
});

test('active durable turns reject conversation and participating-role changes', async () => {
  const f = await groupFixture(); const created = await groupCreate(f); const conversationId = created.body.conversation.id;
  const accepted = await f.routes.get('POST /conversations/:id/turn')(req({ content: 'Hello' }, { id: conversationId }));
  assert.equal(accepted.status, 202);
  assert.equal((await f.routes.get('PUT /conversations/:id')(req({ title: 'New title' }, { id: conversationId }))).status, 409);
  assert.equal((await f.routes.get('PUT /roles/:id')(req({ name: 'New name' }, { id: f.roleIds[1] }))).status, 409);
});

test('a pending durable turn rejects another turn without overwriting the first', async () => {
  const f = fixture(); await activate(f.context); const created = await createConversation(f); const conversationId = created.body.conversation.id;
  const first = await f.routes.get('POST /conversations/:id/turn')(req({ content: 'First' }, { id: conversationId }));
  assert.equal(first.status, 202);
  const second = await f.routes.get('POST /conversations/:id/turn')(req({ content: 'Second' }, { id: conversationId }));
  assert.equal(second.status, 409); assert.equal(second.body.error, 'conversation_turn_in_progress');
  assert.equal(f.settings.get('conversations')[0].messages[0].content, 'First');
});


test('Forge permission defaults off, persists per role, and legacy conversation permission is ignored', async () => {
  const f = fixture(); await activate(f.context); const created = await createConversation(f); const conversationId = created.body.conversation.id;
  assert.equal(Object.hasOwn(created.body.conversation, 'allowForgeImages'), false);
  assert.equal((await f.routes.get('PUT /conversations/:id')(req({ allowForgeImages: true }, { id: conversationId }))).status, 400);
  assert.equal((await f.routes.get('PUT /roles/:id')(req({ allowForgeImages: 'yes' }, { id: 'house-goblin' }))).status, 400);
  const updated = await f.routes.get('PUT /roles/:id')(req({ allowForgeImages: true }, { id: 'house-goblin' }));
  assert.equal(updated.body.role.allowForgeImages, true); assert.equal(f.settings.get('roles')[0].allowForgeImages, true);
  const stored = f.settings.get('conversations'); stored[0].allowForgeImages = true; f.settings.set('conversations', stored);
  await f.routes.get('PUT /roles/:id')(req({ allowForgeImages: false }, { id: 'house-goblin' }));
  const bootstrap = await f.routes.get('GET /bootstrap')(req());
  assert.equal(Object.hasOwn(bootstrap.body.conversations[0], 'allowForgeImages'), false);
});

async function enableRoleImages(f, roleId = 'house-goblin') {
  const result = await f.routes.get('PUT /roles/:id')(req({ allowForgeImages: true }, { id: roleId }));
  assert.equal(result.status, 200);
}

test('enabled role turns durably return pending images before idempotent Forge enqueue and hide directives from prose', async () => {
  const f = fixture(); await activate(f.context); await enableRoleImages(f); const created = await createConversation(f); const conversationId = created.body.conversation.id;
  f.context.models.generateText = async input => (f.generations.push(input), { text: 'Behold the stage.\n<!-- BURROW_FORGE_IMAGE {"prompt":"A moonlit goblin theater, wide shot"} -->' });
  f.context.forge.images.create = async () => new Promise(() => {});
  const turn = await completeTurn(f, conversationId, 'Show me.');
  assert.equal(turn.status, 200); assert.match(f.generations[0].prompt, /BURROW_FORGE_IMAGE/); assert.equal(Object.hasOwn(f.generations[0], 'tools'), false);
  assert.equal(turn.body.conversation.messages[1].content, 'Behold the stage.'); assert.doesNotMatch(turn.body.conversation.messages[1].content, /FORGE_IMAGE/);
  const image = turn.body.conversation.messages[2]; assert.equal(image.type, 'forge_image'); assert.equal(image.roleId, 'house-goblin'); assert.equal(image.status, 'pending'); assert.equal(image.jobId, null);
  assert.equal(f.forgeCreates.length, 0); assert.equal(f.settings.get('conversations')[0].messages[2].status, 'pending');
  f.context.forge.images.create = async input => { f.forgeCreates.push(structuredClone(input)); const job = { id: 'job-1', status: 'succeeded', artifacts: [{ id: 'a1', previewUrl: '/api/forge/jobs/job-1/artifacts/a1' }] }; f.forgeJobs.set(job.id, job); return { job, replayed: false }; };
  const reconciled = await f.routes.get('POST /conversations/:id/forge/reconcile')(req({}, { id: conversationId }));
  const completed = reconciled.body.conversation.messages[2]; assert.equal(completed.status, 'completed'); assert.equal(completed.previewUrl, '/api/forge/jobs/job-1/artifacts/a1');
  assert.deepEqual(f.forgeCreates, [{ prompt: 'A moonlit goblin theater, wide shot', idempotencyKey: `message-${image.id}` }]);
});

test('disabled roles leave image directives as prose and do not create jobs', async () => {
  const f = fixture(); await activate(f.context); const created = await createConversation(f); const id = created.body.conversation.id;
  f.context.models.generateText = async input => (f.generations.push(input), { text: 'Nope\n<!-- BURROW_FORGE_IMAGE {"prompt":"x"} -->' });
  const turn = await completeTurn(f, id, 'Hello');
  assert.equal(turn.body.conversation.messages.length, 2); assert.match(turn.body.conversation.messages[1].content, /FORGE_IMAGE/); assert.doesNotMatch(f.generations[0].prompt, /# Optional image direction/); assert.equal(f.forgeCreates.length, 0);
});

test('mixed groups honor each role permission independently and reserve only enabled image capacity', async () => {
  const f = await groupFixture(); await enableRoleImages(f, f.roleIds[0]); const created = await groupCreate(f); let call = 0;
  f.context.models.generateText = async input => { f.generations.push(input); return call++ === 0 ? { text: 'First.\n<!-- BURROW_FORGE_IMAGE {"prompt":"First role scene"} -->' } : { text: 'Second.\n<!-- BURROW_FORGE_IMAGE {"prompt":"Denied second scene"} -->' }; };
  const turn = await completeTurn(f, created.body.conversation.id, 'Perform');
  assert.equal(turn.status, 200); const images = turn.body.conversation.messages.filter(message => message.type === 'forge_image'); assert.equal(images.length, 1); assert.equal(images[0].roleId, f.roleIds[0]);
  assert.match(f.generations[0].prompt, /BURROW_FORGE_IMAGE/); assert.doesNotMatch(f.generations[1].prompt, /# Optional image direction/); assert.match(turn.body.conversation.messages.at(-1).content, /Denied second scene/);
  assert.doesNotMatch(f.generations[1].prompt, /First role scene/); assert.match(f.generations[1].prompt, /First\./);
  const stored = f.settings.get('conversations'); stored[0].messages = Array.from({ length: theaterContract.MAX.transcript - 4 }, (_, i) => ({ id: `m${i}`, role: 'user', content: 'Hi' })); f.settings.set('conversations', stored);
  assert.equal((await completeTurn(f, created.body.conversation.id, 'Fits exactly')).status, 200);
});

test('failed Forge creation and reload reconciliation persist attributed terminal state', async () => {
  const f = fixture(); await activate(f.context); await enableRoleImages(f); const created = await createConversation(f); const id = created.body.conversation.id;
  f.context.models.generateText = async () => ({ text: 'Scene.\n<!-- BURROW_FORGE_IMAGE {"prompt":"A scene"} -->' });
  const turn = await completeTurn(f, id, 'Hello'); const image = turn.body.conversation.messages[2];
  assert.equal(image.status, 'pending'); assert.equal(image.jobId, null); assert.equal(image.roleId, 'house-goblin');
  f.context.forge.images.create = async input => { f.forgeCreates.push(input); const job = { id: 'job-recovered', status: 'failed', artifacts: [], error: 'provider_failed' }; f.forgeJobs.set(job.id, job); return { job, replayed: false }; };
  const retried = await f.routes.get('POST /conversations/:id/forge/reconcile')(req({}, { id })); assert.equal(retried.body.conversation.messages[2].status, 'failed'); assert.equal(retried.body.conversation.messages[2].jobId, 'job-recovered');
});

test('a stale enqueue failure cannot erase a job receipt persisted by another reconcile', async () => {
  const f = fixture(); await activate(f.context); const created = await createConversation(f); const id = created.body.conversation.id;
  const stored = f.settings.get('conversations');
  stored[0].messages.push({ id: 'image-1', type: 'forge_image', role: 'assistant', roleId: 'house-goblin', roleName: 'House Goblin', content: '', prompt: 'Stage', status: 'pending', jobId: null, previewUrl: null, error: null, createdAt: now, updatedAt: now });
  f.settings.set('conversations', stored);
  let calls = 0; let releaseStale; let releaseReceipt;
  const stale = new Promise(resolve => { releaseStale = resolve; });
  const receipt = new Promise(resolve => { releaseReceipt = resolve; });
  f.context.forge.images.create = async () => ++calls === 1 ? stale : receipt;
  const first = f.routes.get('POST /conversations/:id/forge/reconcile')(req({}, { id }));
  const second = f.routes.get('POST /conversations/:id/forge/reconcile')(req({}, { id }));
  await new Promise(resolve => setImmediate(resolve)); assert.equal(calls, 2);
  releaseReceipt({ job: { id: 'job-1', status: 'queued', artifacts: [] }, replayed: false });
  assert.equal((await second).body.conversation.messages[0].jobId, 'job-1');
  releaseStale({ job: null, replayed: false });
  assert.equal((await first).body.conversation.messages[0].jobId, 'job-1');
  assert.equal(f.settings.get('conversations')[0].messages[0].jobId, 'job-1');
});

test('overlapping Forge reconciles cannot regress a terminal image when completion order reverses', async () => {
  const f = fixture(); await activate(f.context); const created = await createConversation(f); const id = created.body.conversation.id;
  const stored = f.settings.get('conversations');
  stored[0].messages.push({ id: 'image-1', type: 'forge_image', role: 'assistant', roleId: 'house-goblin', roleName: 'House Goblin', content: '', prompt: 'Stage', status: 'pending', jobId: 'job-1', previewUrl: null, error: null, createdAt: now, updatedAt: now });
  f.settings.set('conversations', stored);
  let calls = 0; let releaseStale; let releaseTerminal;
  const stale = new Promise(resolve => { releaseStale = resolve; });
  const terminal = new Promise(resolve => { releaseTerminal = resolve; });
  f.context.forge.jobs.read = async () => ++calls === 1 ? stale : terminal;
  const first = f.routes.get('POST /conversations/:id/forge/reconcile')(req({}, { id }));
  const second = f.routes.get('POST /conversations/:id/forge/reconcile')(req({}, { id }));
  await new Promise(resolve => setImmediate(resolve)); assert.equal(calls, 2);
  releaseTerminal({ id: 'job-1', status: 'succeeded', artifacts: [{ id: 'a1', previewUrl: '/preview.png' }] });
  assert.equal((await second).body.conversation.messages[0].status, 'completed');
  releaseStale({ id: 'job-1', status: 'running', artifacts: [] });
  const afterStale = await first;
  assert.equal(afterStale.body.conversation.messages[0].status, 'completed');
  assert.equal(f.settings.get('conversations')[0].messages[0].status, 'completed');
  assert.equal(f.settings.get('conversations')[0].messages[0].previewUrl, '/preview.png');
});

test('oversized assembled prompt rejects a new turn without persisting a lock or transcript change', async () => {
  const f = fixture(); await activate(f.context); const created = await createConversation(f); const id = created.body.conversation.id;
  const stored = f.settings.get('conversations');
  stored[0].messages = Array.from({length: 5}, (_, i) => ({id: `large-${i}`, role: 'user', content: 'x'.repeat(24000)}));
  f.settings.set('conversations', stored);
  const before = structuredClone(stored);
  const result = await f.routes.get('POST /conversations/:id/turn')(req({content: 'Hello'}, {id}));
  assert.equal(result.status, 413); assert.equal(result.body.error, 'generation_prompt_limit');
  assert.deepEqual(f.settings.get('conversations'), before); assert.equal(f.generationJobs.size, 0);
  assert.equal((await f.routes.get('DELETE /conversations/:id')(req({}, {id}))).status, 200);
});

test('legacy oversized pending prompt settles failed and unlocks role edits and conversation deletion', async () => {
  const f = fixture(); await activate(f.context); const created = await createConversation(f); const id = created.body.conversation.id;
  await f.routes.get('POST /conversations/:id/turn')(req({content: 'Hello'}, {id}));
  const stored = f.settings.get('conversations'); stored[0].messages.at(-1).generationRequest.prompt = 'x'.repeat(100001); f.settings.set('conversations', stored);
  const result = await reconcileGeneration(f, id); assert.equal(result.body.conversation.messages.at(-1).status, 'failed');
  assert.equal(result.body.conversation.messages.at(-1).error, 'generation_prompt_limit'); assert.equal(f.generationJobs.size, 0);
  assert.equal((await f.routes.get('PUT /roles/:id')(req({name:'Updated'}, {id:'house-goblin'}))).status, 200);
  assert.equal((await f.routes.get('DELETE /conversations/:id')(req({}, {id}))).status, 200);
});

test('deterministic admission rejection settles while ambiguous failure retries identical idempotency key', async () => {
  const f = fixture(); await activate(f.context); const created = await createConversation(f); const id = created.body.conversation.id;
  await f.routes.get('POST /conversations/:id/turn')(req({content: 'Hello'}, {id}));
  const submit = f.context.models.generations.submit, keys = [];
  f.context.models.generations.submit = async input => { keys.push(input.idempotencyKey); throw Error('connection_lost'); };
  const retry = await reconcileGeneration(f,id); assert.equal(retry.body.conversation.messages.at(-1).status, 'pending');
  f.context.models.generations.submit = async input => { keys.push(input.idempotencyKey); return submit(input); };
  const done = await reconcileGeneration(f,id); assert.equal(done.body.conversation.messages.at(-1).content, '*The curtain rises.* Welcome.'); assert.equal(keys[0],keys[1]);
  await f.routes.get('POST /conversations/:id/turn')(req({content:'Again'},{id}));
  f.context.models.generations.submit = async () => { throw Error('mod_capability_input_invalid'); };
  const failed = await reconcileGeneration(f,id); assert.equal(failed.body.conversation.messages.at(-1).status,'failed');
});

test('later group prompt overflow settles atomically without publishing partial cast replies', async () => {
  const f = await groupFixture(); const made = await groupCreate(f); const id = made.body.conversation.id;
  await f.routes.get('POST /conversations/:id/turn')(req({content:'Hello'},{id}));
  const stored = f.settings.get('conversations'); const pending = stored[0].messages.at(-1);
  pending.turnSnapshot.roles[1].soul = 's'.repeat(48000);
  stored[0].messages.unshift(...Array.from({length:3},(_,i)=>({id:`history-${i}`,role:'user',content:'h'.repeat(18000)})));
  f.settings.set('conversations',stored);
  const result = await reconcileGeneration(f,id);
  assert.equal(result.body.conversation.messages.at(-1).status,'failed');
  assert.equal(result.body.conversation.messages.at(-1).error,'generation_prompt_limit');
  assert.equal(result.body.conversation.messages.filter(m=>m.role==='assistant'&&m.type!=='text_generation').length,0);
  assert.equal(f.generationJobs.size,1);
  assert.equal((await f.routes.get('DELETE /conversations/:id')(req({},{id}))).status,200);
});

test('role and operator avatars persist, survive partial edits, clear, and reject unsafe values', async () => {
  const f = fixture(); await activate(f.context);
  const avatar = 'data:image/png;base64,iVBORw0KGgo=';
  const created = await f.routes.get('POST /roles')(req({name:'Portrait',soul:'# SOUL',avatar}));
  assert.equal(created.status,201); assert.equal(created.body.role.avatar,avatar);
  const params = {id:created.body.role.id};
  assert.equal((await f.routes.get('PUT /roles/:id')(req({name:'Renamed'},params))).body.role.avatar,avatar);
  assert.equal((await f.routes.get('PUT /operator-profile')(req({avatar}))).status,200);
  assert.equal((await f.routes.get('PUT /operator-profile')(req({name:'Player'}))).body.operatorProfile.avatar,avatar);
  const reboot = fixture(); reboot.context.settings = f.context.settings; await activate(reboot.context);
  const boot = (await reboot.routes.get('GET /bootstrap')(req())).body;
  assert.equal(boot.operator.avatar,avatar); assert.equal(boot.roles.find(role=>role.id===params.id).avatar,avatar);
  for (const bad of ['javascript:alert(1)','data:image/svg+xml;base64,PHN2Zz4=', 'https://example.com/avatar.png', 'x'.repeat(512001), null, 123]) {
    assert.equal((await f.routes.get('PUT /roles/:id')(req({avatar:bad},params))).status,400);
    assert.equal((await f.routes.get('PUT /operator-profile')(req({avatar:bad}))).status,400);
  }
  assert.equal((await f.routes.get('PUT /roles/:id')(req({avatar:''},params))).body.role.avatar,'');
  assert.equal((await f.routes.get('PUT /operator-profile')(req({avatar:''}))).body.operatorProfile.avatar,'');
});

const portraitUpload = { fileName: 'party.png', content: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB' };
const referenceRoute = (f, method, path, body = {}, params = {}) => f.routes.get(`${method} ${path}`)(req(body, params));

test('role and player photos use independent Core metadata, never avatars; saved-role, auth and input guards', async () => {
  const f = fixture(); await activate(f.context);
  const role = await referenceRoute(f, 'POST', '/roles', { name: 'Mara', soul: '# SOUL', avatar: '🎭' });
  const path = '/roles/:id/reference-image', params = { id: role.body.role.id };
  assert.equal((await referenceRoute(f, 'GET', path, {}, { id: 'missing' })).status, 404);
  assert.deepEqual((await referenceRoute(f, 'GET', path, {}, params)).body, { ok: true, roleId: params.id, referenceImage: null });
  assert.deepEqual((await referenceRoute(f, 'GET', '/operator-profile/reference-image')).body, { ok: true, referenceImage: null });
  assert.equal((await f.routes.get('PUT /roles/:id/reference-image')(req(portraitUpload, params, { enabled: true, authenticated: false }))).status, 401);
  assert.equal(f.referenceCalls.filter(([method]) => method === 'put').length, 0);
  for (const content of ['data:image/gif;base64,AAAA', 'https://example.com/photo.png', 'data:image/png;base64,AAAAA', 'data:image/png;base64,' + 'A'.repeat(28_000_000)]) {
    const result = await referenceRoute(f, 'PUT', path, { ...portraitUpload, content }, params);
    assert.equal(result.status, content.length > 27_000_000 ? 413 : 400);
  }
  const uploaded = await referenceRoute(f, 'PUT', path, portraitUpload, params);
  assert.equal(uploaded.status, 200);
  assert.deepEqual(Object.keys(uploaded.body.referenceImage), ['id', 'contentUrl', 'mimeType', 'fileName', 'sizeBytes', 'updatedAt']);
  assert.equal(uploaded.body.roleId, params.id);
  assert.match(uploaded.body.referenceImage.contentUrl, /^\/api\/mod-reference-images\/burrow-theater\/role%3A/);
  assert.equal((await referenceRoute(f, 'GET', path, {}, params)).body.referenceImage.id, uploaded.body.referenceImage.id);
  const operator = await referenceRoute(f, 'PUT', '/operator-profile/reference-image', { ...portraitUpload, fileName: 'player.png' });
  assert.equal(operator.status, 200);
  assert.equal((await referenceRoute(f, 'GET', '/operator-profile/reference-image')).body.referenceImage.id, operator.body.referenceImage.id);
  const bootstrap = await referenceRoute(f, 'GET', '/bootstrap');
  assert.equal(bootstrap.body.roles.find(item => item.id === params.id).avatar, '🎭');
  assert.equal(bootstrap.body.roles.find(item => item.id === params.id).referenceImage, undefined);
  assert.equal(bootstrap.body.operatorProfile.referenceImage, undefined);
  assert.equal((await referenceRoute(f, 'DELETE', path, {}, params)).body.referenceImage, null);
  assert.deepEqual((await referenceRoute(f, 'DELETE', '/operator-profile/reference-image')).body, { ok: true, referenceImage: null });
  assert.equal(f.references.size, 0);
  assert.deepEqual([...f.settings.keys()], ['roles']);
});

test('Core portrait validation errors pass through to API instead of returning opaque 500', async () => {
  const f = fixture(); await activate(f.context);
  const original = f.context.forge.references.put;
  for (const [code, status] of [['agent_reference_image_invalid', 400], ['agent_reference_image_too_large', 413], ['mod_capability_input_invalid', 400]]) {
    f.context.forge.references.put = async () => { throw Error(code); };
    const result = await referenceRoute(f, 'PUT', '/operator-profile/reference-image', portraitUpload);
    assert.equal(result.status, status); assert.equal(result.body.error, code);
  }
  f.context.forge.references.put = original;
});

test('missing Core reference proxy reports unavailable without bricking text-only Theater', async () => {
  const f = fixture(); delete f.context.forge.references; await activate(f.context);
  assert.equal((await referenceRoute(f, 'GET', '/operator-profile/reference-image')).status, 503);
  assert.equal((await referenceRoute(f, 'PUT', '/operator-profile/reference-image', portraitUpload)).body.error, 'reference_images_unavailable');
  await enableRoleImages(f); const made = await createConversation(f);
  const turn = await completeTurn(f, made.body.conversation.id);
  assert.equal(turn.status, 200); assert.equal(turn.body.conversation.messages[1].role, 'assistant');
  assert.equal((await referenceRoute(f, 'GET', '/bootstrap')).status, 200);
});

test('portrait changes require settled relevant text and image work; role deletion cleans portrait before deleting role', async () => {
  const f = await groupFixture();
  const foreign = await referenceRoute(f, 'POST', '/roles', { name: 'Foreign', soul: '# SOUL' });
  const group = await groupCreate(f); const id = group.body.conversation.id;
  await referenceRoute(f, 'POST', '/conversations/:id/turn', { content: 'Hello' }, { id });
  const path = '/roles/:id/reference-image', params = { id: f.roleIds[1] };
  for (const method of ['PUT', 'DELETE']) {
    assert.equal((await referenceRoute(f, method, path, portraitUpload, params)).status, 409);
    assert.equal((await referenceRoute(f, method, '/operator-profile/reference-image', portraitUpload)).status, 409);
    assert.equal((await referenceRoute(f, method, path, portraitUpload, { id: foreign.body.role.id })).status, 200);
  }
  await reconcileGeneration(f, id); await reconcileGeneration(f, id);
  const stored = f.settings.get('conversations'); stored[0].messages.push({ id: 'image-pending', type: 'forge_image', status: 'pending' }); f.settings.set('conversations', stored);
  assert.equal((await referenceRoute(f, 'PUT', path, portraitUpload, params)).status, 409);
  assert.equal((await referenceRoute(f, 'DELETE', '/operator-profile/reference-image')).status, 409);
  assert.equal((await referenceRoute(f, 'PUT', path, portraitUpload, { id: foreign.body.role.id })).status, 200);
  const foreignId = foreign.body.role.id;
  f.context.forge.references.remove = async key => { if (key === `role:${foreignId}`) throw Error('lost_connection'); return null; };
  assert.equal((await referenceRoute(f, 'DELETE', '/roles/:id', {}, { id: foreignId })).status, 500);
  assert.equal((await referenceRoute(f, 'GET', '/bootstrap')).body.roles.some(item => item.id === foreignId), true);
  f.context.forge.references.remove = async key => (f.referenceCalls.push(['remove', key]), f.references.delete(key), null);
  assert.equal((await referenceRoute(f, 'DELETE', '/roles/:id', {}, { id: foreignId })).status, 200);
  assert.equal(f.references.has(`role:${foreignId}`), false);
});

test('group portraits are captured once, hidden from clients, and reused in order across both replies and stable Forge retry', async () => {
  const f = await groupFixture(); for (const roleId of f.roleIds) await enableRoleImages(f, roleId);
  const player = (await referenceRoute(f, 'PUT', '/operator-profile/reference-image', portraitUpload)).body.referenceImage;
  const mara = (await referenceRoute(f, 'PUT', '/roles/:id/reference-image', portraitUpload, { id: f.roleIds[1] })).body.referenceImage;
  const group = await groupCreate(f); const id = group.body.conversation.id;
  f.context.models.generateText = async input => (f.generations.push(input), { text: 'Scene.\n<!-- BURROW_FORGE_IMAGE {"prompt":"Party at the gates"} -->' });
  const accepted = await referenceRoute(f, 'POST', '/conversations/:id/turn', { content: 'Go.' }, { id });
  assert.equal(accepted.status, 202);
  const refs = [ { key: `role:${f.roleIds[1]}`, id: mara.id, name: 'Mara' }, { key: 'operator-profile', id: player.id, name: 'Rob' } ];
  const pending = f.settings.get('conversations')[0].messages.at(-1).turnSnapshot;
  assert.deepEqual(pending.referenceImages, refs);
  assert.equal(JSON.stringify(accepted.body).includes(player.id), false);
  assert.equal(JSON.stringify(accepted.body).includes(mara.id), false);
  assert.equal(Object.hasOwn(accepted.body.conversation.messages.at(-1), 'turnSnapshot'), false);
  // A saved portrait cannot be replaced mid-turn, even between two group text replies.
  assert.equal((await referenceRoute(f, 'DELETE', '/operator-profile/reference-image')).status, 409);
  const done = await completePendingGroup(f, id);
  assert.equal(done.body.conversation.messages.filter(item => item.type === 'forge_image').length, 2);
  assert.equal(f.generations.length, 2); assert.match(f.generations[0].prompt, /canonical appearances of these cast members: \["Mara","Rob"\]/);
  assert.match(f.generations[1].prompt, /canonical appearances of these cast members: \["Mara","Rob"\]/);
  assert.equal(f.generations.every(input => !Object.hasOwn(input, 'tools') && !Object.hasOwn(input, 'images')), true);
  const cards = done.body.conversation.messages.filter(item => item.type === 'forge_image');
  assert.equal(cards.every(card => !Object.hasOwn(card, 'referenceImages')), true);
  assert.equal(JSON.stringify(done.body).includes(mara.id), false);
  assert.deepEqual(f.settings.get('conversations')[0].messages.filter(item => item.type === 'forge_image').map(item => item.referenceImages), [refs, refs]);
  const calls = [];
  f.context.forge.images.create = async input => { calls.push(structuredClone(input)); if (calls.length === 1) throw Error('connection_lost'); return { job: { id: `job-${calls.length}`, status: 'queued', artifacts: [] } }; };
  const first = await referenceRoute(f, 'POST', '/conversations/:id/forge/reconcile', {}, { id });
  assert.equal(first.body.conversation.messages.find(item => item.id === cards[0].id).status, 'pending');
  const again = await referenceRoute(f, 'POST', '/conversations/:id/forge/reconcile', {}, { id });
  assert.equal(calls[0].idempotencyKey, calls[2].idempotencyKey);
  assert.deepEqual(calls.map(input => input.referenceImages), [refs, refs, refs]);
  assert.deepEqual(f.settings.get('conversations')[0].messages.filter(item => item.type === 'forge_image')[0].referenceImages, refs);
  assert.equal(again.body.conversation.messages.every(item => !Object.hasOwn(item, 'referenceImages')), true);
});

async function completePendingGroup(f, id) {
  let turn;
  for (let index = 0; index < 8; index += 1) {
    turn = await reconcileGeneration(f, id);
    if (!turn.body.conversation.messages.some(item => item.type === 'text_generation' && item.status === 'pending')) break;
  }
  return turn;
}

test('deterministic portrait admission failure settles a visible image, but legacy/no-reference cards retain plain requests', async () => {
  const f = fixture(); await activate(f.context); await enableRoleImages(f);
  const made = await createConversation(f); const id = made.body.conversation.id;
  f.context.models.generateText = async () => ({ text: 'Reply\n<!-- BURROW_FORGE_IMAGE {"prompt":"Plain scene"} -->' });
  const plainTurn = await completeTurn(f, id);
  const firstCard = plainTurn.body.conversation.messages.at(-1);
  assert.equal(Object.hasOwn(f.settings.get('conversations')[0].messages.at(-1), 'referenceImages'), false);
  const legacy = f.settings.get('conversations'); legacy[0].messages.push({ id: 'legacy-card', type: 'forge_image', status: 'pending', prompt: 'Old scene', role: 'assistant', jobId: null }); f.settings.set('conversations', legacy);
  const noRefs = await referenceRoute(f, 'POST', '/conversations/:id/forge/reconcile', {}, { id });
  assert.equal(noRefs.body.conversation.messages.find(item => item.id === firstCard.id).status, 'pending');
  assert.equal(f.forgeCreates.length, 2);
  assert.equal(f.forgeCreates.every(input => !Object.hasOwn(input, 'referenceImages')), true);
  for (const code of ['agent_reference_image_missing', 'agent_reference_image_invalid', 'agent_reference_image_unsupported', 'agent_reference_image_image_only', 'mod_capability_input_invalid']) {
    const stored = f.settings.get('conversations'); stored[0].messages.push({ id: `failed-${code}`, type: 'forge_image', status: 'pending', prompt: 'Portrait scene', role: 'assistant', jobId: null, referenceImages: [{ key: 'operator-profile', id: 'gone', name: 'Rob' }] }); f.settings.set('conversations', stored);
    f.context.forge.images.create = async input => { if (input.referenceImages) throw Error(code); return { job: { id: 'running', status: 'running', artifacts: [] } }; };
    const result = await referenceRoute(f, 'POST', '/conversations/:id/forge/reconcile', {}, { id });
    const failed = result.body.conversation.messages.find(item => item.id === `failed-${code}`);
    assert.equal(failed.status, 'failed'); assert.equal(failed.error, code);
    assert.equal(Object.hasOwn(failed, 'referenceImages'), false);
  }
});

test('illustrating role sees saved portraits of cast members without their own Forge permission, not unrelated roles or avatars', async () => {
  const f = await groupFixture(); await enableRoleImages(f, f.roleIds[0]);
  const outsider = await referenceRoute(f, 'POST', '/roles', { name: 'Outsider', soul: '# SOUL' });
  const portrait = (await referenceRoute(f, 'PUT', '/roles/:id/reference-image', portraitUpload, { id: f.roleIds[1] })).body.referenceImage;
  await referenceRoute(f, 'PUT', '/roles/:id/reference-image', portraitUpload, { id: outsider.body.role.id });
  const made = await groupCreate(f); const id = made.body.conversation.id;
  f.context.models.generateText = async input => (f.generations.push(input), { text: 'A scene.\n<!-- BURROW_FORGE_IMAGE {"prompt":"The party"} -->' });
  const turn = await completeTurn(f, id);
  assert.equal(turn.body.conversation.messages.filter(item => item.type === 'forge_image').length, 1);
  assert.match(f.generations[0].prompt, /Mara/);
  assert.doesNotMatch(f.generations[1].prompt, /canonical appearances/);
  await referenceRoute(f, 'POST', '/conversations/:id/forge/reconcile', {}, { id });
  assert.deepEqual(f.forgeCreates[0].referenceImages, [{ key: `role:${f.roleIds[1]}`, id: portrait.id, name: 'Mara' }]);
  assert.deepEqual(f.forgeCreates[0].prompt, 'The party');
  assert.equal(f.forgeCreates[0].referenceImages.some(item => item.name === 'Outsider'), false);
});

test('temporary Core portrait read unavailability never admits a reference-free replacement turn', async () => {
  const f = fixture(); await activate(f.context);
  await f.routes.get('PUT /roles/:id')(req({ allowForgeImages: true }, { id: 'house-goblin' }));
  f.context.forge.references = { get: async () => { throw Error('mod_capability_unavailable'); }, put() {}, remove() {} };
  const created = await createConversation(f); const conversationId = created.body.conversation.id;
  const accepted = await f.routes.get('POST /conversations/:id/turn')(req({ content: 'show us' }, { id: conversationId }));
  assert.equal(accepted.status, 503);
  assert.equal(accepted.body.error, 'mod_capability_unavailable');
  assert.equal(f.settings.get('conversations')[0].messages.length, 0);
  assert.equal(f.forgeCreates.length, 0);
});

test('finished illustrations publish once using their original Forge job; earlier completed cards backfill without generation', async () => {
  const f = fixture(), published = [];
  f.context.forge.jobs.publish = async jobId => (published.push(jobId), { jobId, published: true });
  await activate(f.context);
  assert.equal((await f.routes.get('GET /bootstrap')(req())).body.forgeImages.galleryPublishing, true);
  await f.routes.get('PUT /roles/:id')(req({ allowForgeImages: true }, { id: 'house-goblin' }));
  f.context.models.generateText = async () => ({ text: 'A scene.\n<!-- BURROW_FORGE_IMAGE {"prompt":"The curtain rises"} -->' });
  const made = await createConversation(f), id = made.body.conversation.id;
  await completeTurn(f, id);
  const reconcile = () => f.routes.get('POST /conversations/:id/forge/reconcile')(req({}, { id }));
  await reconcile();
  assert.equal(f.forgeCreates.length, 1); assert.deepEqual(published, []);
  Object.assign(f.forgeJobs.get('job-1'), { status: 'succeeded', artifacts: [{ id: 'a', previewUrl: '/api/forge/jobs/job-1/artifacts/a' }] });
  const completed = (await reconcile()).body.conversation.messages.find(m => m.type === 'forge_image');
  assert.equal(completed.status, 'completed'); assert.equal(completed.galleryPublished, true);
  await reconcile(); assert.deepEqual(published, ['job-1']);
  // A saved pre-upgrade illustration already completed; there is no new create/read.
  const saved = f.settings.get('conversations'); delete saved[0].messages.find(m => m.type === 'forge_image').galleryPublished;
  f.context.forge.jobs.read = () => assert.fail('Backfill must publish the existing ID, not re-read or recreate it');
  const backfilled = (await reconcile()).body.conversation.messages.find(m => m.type === 'forge_image');
  assert.equal(backfilled.galleryPublished, true); assert.deepEqual(published, ['job-1', 'job-1']);
  assert.equal(f.forgeCreates.length, 1);
});

test('Gallery failure leaves illustration visible, retries only publication, and preserves concurrent conversation edits', async () => {
  const f = fixture(); let attempts = 0;
  const image = { id: 'image', type: 'forge_image', role: 'assistant', roleId: 'house-goblin', status: 'completed', jobId: 'original', prompt: 'Stage', previewUrl: '/saved.png' };
  f.settings.set('conversations', [{ id: 'c', roleId: 'house-goblin', title: 'Earlier', messages: [image] }]);
  f.context.forge.jobs.publish = async jobId => {
    assert.equal(jobId, 'original'); attempts++;
    if (attempts === 1) throw Error('temporary_transport_error');
    f.settings.get('conversations')[0].title = 'Concurrent title';
    return { jobId, published: true };
  };
  await activate(f.context);
  const reconcile = () => f.routes.get('POST /conversations/:id/forge/reconcile')(req({}, { id: 'c' }));
  const first = (await reconcile()).body.conversation.messages[0];
  assert.equal(first.status, 'completed'); assert.equal(first.previewUrl, '/saved.png'); assert.notEqual(first.galleryPublished, true);
  const second = (await reconcile()).body.conversation;
  assert.equal(second.messages[0].galleryPublished, true); assert.equal(second.title, 'Concurrent title');
  await reconcile(); assert.equal(attempts, 2); assert.equal(f.forgeCreates.length, 0);
});

test('older Core remains usable without Gallery publication and missing old artifacts do not retry forever', async () => {
  for (const supported of [false, true]) {
    const f = fixture(); let attempts = 0;
    f.settings.set('conversations', [{ id: 'c', roleId: 'house-goblin', messages: [{ id: 'image', type: 'forge_image', role: 'assistant', status: 'completed', jobId: 'deleted', previewUrl: '/saved.png' }] }]);
    if (supported) f.context.forge.jobs.publish = async () => { attempts++; throw Error('forge_job_not_found'); };
    await activate(f.context);
    assert.equal((await f.routes.get('GET /bootstrap')(req())).body.forgeImages.galleryPublishing, supported);
    const reconcile = () => f.routes.get('POST /conversations/:id/forge/reconcile')(req({}, { id: 'c' }));
    const first = (await reconcile()).body.conversation.messages[0];
    assert.equal(first.status, 'completed');
    if (supported) assert.equal(first.galleryError, 'forge_job_not_found');
    await reconcile(); assert.equal(attempts, supported ? 1 : 0); assert.equal(f.forgeCreates.length, 0);
  }
});

test('a permanently missing pending Forge job settles failed without regeneration and unlocks conversation lifecycle', async () => {
  const f = fixture(); let reads = 0;
  f.settings.set('conversations', [{ id: 'c', roleId: 'house-goblin', messages: [{ id: 'image', type: 'forge_image', role: 'assistant', status: 'pending', jobId: 'deleted' }] }]);
  f.context.forge.jobs.read = async () => { reads++; throw Error('forge_job_not_found'); };
  await activate(f.context);
  const reconcile = () => f.routes.get('POST /conversations/:id/forge/reconcile')(req({}, { id: 'c' }));
  const first = (await reconcile()).body.conversation.messages[0];
  assert.equal(first.status, 'failed'); assert.equal(first.jobId, 'deleted'); assert.equal(first.error, 'forge_job_not_found');
  await reconcile(); assert.equal(reads, 1); assert.equal(f.forgeCreates.length, 0);
  assert.equal((await f.routes.get('DELETE /conversations/:id')(req({}, { id: 'c' }))).status, 200);
});
