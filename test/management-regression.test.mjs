// Retained management/portrait/Forge regressions. Core and Forge are mocks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { activate, theaterContract } from '../server/index.mjs';

import { mockCore } from './helpers/theater-fixture.mjs';

function fixture() {
  const routes = new Map(); const settings = new Map(); const logs = [];
  const models = [{ connectionId: 'local', model: 'stheno', provider: 'ollama' }]; const generations = []; const generationJobs = new Map(); const forgeCreates = []; const forgeJobs = new Map(); const references = new Map();
  const referenceCalls = []; const reference = (key, image) => image ? ({ id: image.id, contentUrl: `/api/mod-reference-images/burrow-theater/${encodeURIComponent(key)}/content?id=${image.id}`, mimeType: image.mimeType, fileName: image.fileName, sizeBytes: image.sizeBytes, updatedAt: now }) : null;
  const context = {
    scheduler: { register() {} },
    conversations: { v1: { request: mockCore().request } },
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
test('bootstrap returns configured models, operator identity, default SOUL role, and conversations', async t => {
  const f = fixture(); t.after(await activate(f.context)); const result = await f.routes.get('GET /bootstrap')(req());
  assert.equal(result.status, 200); assert.deepEqual(result.body.models, f.models); assert.equal(result.body.operator.name, 'Rob'); assert.deepEqual(result.body.operatorProfile, { name: 'Rob', profile: '', avatar: '' });
  assert.equal(result.body.roles[0].name, 'The House Goblin'); assert.match(result.body.roles[0].soul, /# SOUL/); assert.equal(result.body.roles[0].allowForgeImages, false); assert.deepEqual(result.body.conversations, []);
});

test('auth context protects Theater state when Burrow authentication is enabled', async t => {
  const f = fixture(); t.after(await activate(f.context));
  assert.equal((await f.routes.get('GET /bootstrap')(req({}, {}, { enabled: true, authenticated: false }))).status, 401);
  assert.equal((await f.routes.get('GET /bootstrap')(req({}, {}, { enabled: false, authenticated: false }))).status, 200);
});


test('roles are name plus SOUL markdown and cannot be deleted while in use', async t => {
  const f = fixture(); t.after(await activate(f.context));
  const made = await f.routes.get('POST /roles')(req({ name: 'Mara', soul: '# SOUL\nA dangerous librarian.', allowForgeImages: true }));
  assert.equal(made.status, 201); assert.equal(made.body.role.name, 'Mara'); assert.equal(made.body.role.allowForgeImages, true); assert.match(made.body.role.soul, /dangerous librarian/);
  const updated = await f.routes.get('PUT /roles/:id')(req({ name: 'Mara', soul: '# SOUL\nA very dangerous librarian.', allowForgeImages: false }, { id: made.body.role.id }));
  assert.match(updated.body.role.soul, /very dangerous/);
  await createConversation(f, made.body.role.id);
  assert.equal((await f.routes.get('DELETE /roles/:id')(req({}, { id: made.body.role.id }))).status, 409);
});

test('deleting the final persisted role preserves an empty role inventory', async t => {
  const f = fixture(); t.after(await activate(f.context));
  const made = await f.routes.get('POST /roles')(req({ name: 'Only Role', soul: '# SOUL\nThe last role.' }));
  f.settings.set('roles', [made.body.role]);
  assert.equal((await f.routes.get('DELETE /roles/:id')(req({}, { id: made.body.role.id }))).status, 200);
  const bootstrap = await f.routes.get('GET /bootstrap')(req());
  assert.deepEqual(bootstrap.body.roles, []);
});

test('the explicit fiction boundary excludes operational agent behavior', () => {
  assert.match(theaterContract.FICTION_BOUNDARY, /fictional roleplay conversation/); assert.match(theaterContract.FICTION_BOUNDARY, /never claim to have used tools/);
  assert.match(theaterContract.DEFAULT_ROLE.soul, /# SOUL/); assert.match(theaterContract.DEFAULT_ROLE.soul, /Stay in character/);
});

async function groupFixture(t) {
  const f = fixture(); t.after(await activate(f.context));
  const made = await f.routes.get('POST /roles')(req({ name: 'Mara', soul: '# SOUL\nA librarian.' }));
  f.roleIds = ['house-goblin', made.body.role.id];
  return f;
}
const groupCreate = (f, extra = {}) => f.routes.get('POST /conversations')(req({ roleIds: f.roleIds, connectionId: 'local', model: 'stheno', ...extra }));

test('legacy conversations normalize participant arrays and historical attribution without losing messages', async t => {
  const f = fixture(); t.after(await activate(f.context));
  f.settings.set('conversations', [{ id: 'legacy', roleId: 'house-goblin', connectionId: 'local', model: 'stheno', messages: [{ id: 'old', role: 'assistant', content: 'Hello' }] }]);
  const bootstrap = await f.routes.get('GET /bootstrap')(req());
  const conversation = bootstrap.body.conversations[0];
  assert.deepEqual(conversation.roleIds, ['house-goblin']); assert.deepEqual(conversation.messages, []); assert.equal(f.settings.get('conversations')[0].messages[0].content, 'Hello');
  const updated = await f.routes.get('PUT /conversations/:id')(req({ title: 'Migrated' }, { id: 'legacy' }));
  assert.equal(updated.status, 200); assert.deepEqual(f.settings.get('conversations')[0].roleIds, ['house-goblin']);
});

test('participant input validates empty, duplicate, malformed, missing and conflicting roles', async t => {
  const f = await groupFixture(t);
  for (const roleIds of [[], ['house-goblin', 'house-goblin'], ['bad id'], 'house-goblin']) assert.equal((await groupCreate(f, { roleIds })).status, 400);
  assert.equal((await groupCreate(f, { roleIds: ['missing'] })).status, 404);
  assert.equal((await groupCreate(f, { roleId: f.roleIds[1] })).status, 400);
  const created = await groupCreate(f);
  const updated = await f.routes.get('PUT /conversations/:id')(req({ roleIds: [...f.roleIds].reverse() }, { id: created.body.conversation.id }));
  assert.equal(updated.body.conversation.roleId, f.roleIds[1]);
});

test('Forge permission defaults off, persists per role, and legacy conversation permission is ignored', async t => {
  const f = fixture(); t.after(await activate(f.context)); const created = await createConversation(f); const conversationId = created.body.conversation.id;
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

test('role and operator avatars persist, survive partial edits, clear, and reject unsafe values', async t => {
  const f = fixture(); t.after(await activate(f.context));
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

test('role and player photos use independent Core metadata, never avatars; saved-role, auth and input guards', async t => {
  const f = fixture(); t.after(await activate(f.context));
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
  assert.deepEqual([...f.settings.keys()], ['roles', 'conversations']);
});

test('Core portrait validation errors pass through to API instead of returning opaque 500', async t => {
  const f = fixture(); t.after(await activate(f.context));
  const original = f.context.forge.references.put;
  for (const [code, status] of [['agent_reference_image_invalid', 400], ['agent_reference_image_too_large', 413], ['mod_capability_input_invalid', 400]]) {
    f.context.forge.references.put = async () => { throw Error(code); };
    const result = await referenceRoute(f, 'PUT', '/operator-profile/reference-image', portraitUpload);
    assert.equal(result.status, status); assert.equal(result.body.error, code);
  }
  f.context.forge.references.put = original;
});

test('Gallery failure leaves illustration visible, retries only publication, and preserves concurrent conversation edits', async t => {
  const f = fixture(); let attempts = 0;
  const image = { id: 'image', type: 'forge_image', role: 'assistant', roleId: 'house-goblin', status: 'completed', jobId: 'original', prompt: 'Stage', previewUrl: '/saved.png' };
  f.settings.set('conversations', [{ id: 'c', roleId: 'house-goblin', title: 'Earlier', messages: [image] }]);
  f.context.forge.jobs.publish = async jobId => {
    assert.equal(jobId, 'original'); attempts++;
    if (attempts === 1) throw Error('temporary_transport_error');
    f.settings.get('conversations')[0].title = 'Concurrent title';
    return { jobId, published: true };
  };
  t.after(await activate(f.context));
  const reconcile = () => f.routes.get('POST /conversations/:id/forge/reconcile')(req({}, { id: 'c' }));
  const first = (await reconcile()).body.conversation.messages[0];
  assert.equal(first.status, 'completed'); assert.equal(first.previewUrl, '/saved.png'); assert.notEqual(first.galleryPublished, true);
  const second = (await reconcile()).body.conversation;
  assert.equal(second.messages[0].galleryPublished, true); assert.equal(second.title, 'Concurrent title');
  await reconcile(); assert.equal(attempts, 2); assert.equal(f.forgeCreates.length, 0);
});

test('older Core remains usable without Gallery publication and missing old artifacts do not retry forever', async t => {
  for (const supported of [false, true]) {
    const f = fixture(); let attempts = 0;
    f.settings.set('conversations', [{ id: 'c', roleId: 'house-goblin', messages: [{ id: 'image', type: 'forge_image', role: 'assistant', status: 'completed', jobId: 'deleted', previewUrl: '/saved.png' }] }]);
    if (supported) f.context.forge.jobs.publish = async () => { attempts++; throw Error('forge_job_not_found'); };
    t.after(await activate(f.context));
    assert.equal((await f.routes.get('GET /bootstrap')(req())).body.forgeImages.galleryPublishing, supported);
    const reconcile = () => f.routes.get('POST /conversations/:id/forge/reconcile')(req({}, { id: 'c' }));
    const first = (await reconcile()).body.conversation.messages[0];
    assert.equal(first.status, 'completed');
    if (supported) assert.equal(first.galleryError, 'forge_job_not_found');
    await reconcile(); assert.equal(attempts, supported ? 1 : 0); assert.equal(f.forgeCreates.length, 0);
  }
});

test('a permanently missing pending Forge job settles failed without regeneration and unlocks conversation lifecycle', async t => {
  const f = fixture(); let reads = 0;
  f.settings.set('conversations', [{ id: 'c', roleId: 'house-goblin', messages: [{ id: 'image', type: 'forge_image', role: 'assistant', status: 'pending', jobId: 'deleted' }] }]);
  f.context.forge.jobs.read = async () => { reads++; throw Error('forge_job_not_found'); };
  t.after(await activate(f.context));
  const reconcile = () => f.routes.get('POST /conversations/:id/forge/reconcile')(req({}, { id: 'c' }));
  const first = (await reconcile()).body.conversation.messages[0];
  assert.equal(first.status, 'failed'); assert.equal(first.jobId, 'deleted'); assert.equal(first.error, 'forge_job_not_found');
  await reconcile(); assert.equal(reads, 1); assert.equal(f.forgeCreates.length, 0);
  assert.equal((await f.routes.get('DELETE /conversations/:id')(req({}, { id: 'c' }))).status, 200);
});
