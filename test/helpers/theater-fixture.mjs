// Theater route harness. Core/Forge implementations are explicit test doubles unless supplied.
import { activate } from '../../server/index.mjs';
import assert from 'node:assert/strict';
const scheduledFixtures = new Set();
export async function theaterFixture(t, { request, settings = new Map(), models } = {}) {
  const routes = new Map(), calls = [], images = [], published = [];
  const callbacks = new Map();
  scheduledFixtures.add(callbacks); t.after(() => scheduledFixtures.delete(callbacks));
  const context = {
    scheduler: { register: (input, handler) => callbacks.set(input.id, handler) },
    api: Object.fromEntries(['get', 'post', 'put', 'delete'].map(method => [method, (path, handler) => routes.set(`${method.toUpperCase()} ${path}`, handler)])),
    settings: { get: async (key, fallback) => structuredClone(settings.has(key) ? settings.get(key) : fallback),
      set: async (key, value) => settings.set(key, structuredClone(value)) },
    conversations: { v1: { request: async input => { calls.push(structuredClone(input)); return request(input); } } },
    models: { list: async () => models || [{ connectionId: 'local', model: 'fiction', supportsVision: true, supportsTemperature: true, reasoningEfforts: ['low', 'high'] }] },
    forge: { images: { status: async () => ({ available: true }), create: async input => { images.push(input); return { job: { id: `image-${images.length}`, status: 'succeeded', artifacts: [{ previewUrl: '/scene.png' }] } }; } },
      jobs: { publish: async id => published.push(id) }, references: { get: async () => null, put: async () => ({}), remove: async () => null } },
    logger: { info() {}, warn() {}, error() {} }, operator: { displayIdentity: async () => ({ name: 'Player' }) },
  };
  const stop = await activate(context); t.after(stop);
  const invoke = async (method, path, body = {}, id, auth) => {
    const handler = routes.get(`${method} ${path}`); assert.ok(handler, path);
    return handler({ body, params: { id }, auth, query: {} });
  };
  return { context, settings, calls, images, published, invoke, stop, tick: () => Promise.all([...callbacks.values()].map(handler => handler({}, { signal: new AbortController().signal }))) };
}
export function mockCore() {
  const conversations = new Map(), inputs = new Map(), turns = new Map(), receipts = new Map(), imported = new Map();
  let failAfterAttempt = false, failCreate = false;
  const request = async input => {
    const { operation, conversationId, idempotencyKey } = input;
    const scope = `${operation}:${conversationId || ''}:${idempotencyKey}`;
    if (['create', 'import', 'admit', 'attempt'].includes(operation) && receipts.has(scope)) return structuredClone(receipts.get(scope));
    let result;
    if (operation === 'create') {
      const conversation = { id: `core-${conversations.size + 1}`, ...input }; conversations.set(conversation.id, conversation); result = { conversation };
    } else if (operation === 'import') { imported.set(conversationId, input.entries.map((entry,i)=>({...entry,id:`imported-${i}`}))); result = { importedCount: input.entries.length, replayed: false };
    } else if (operation === 'importedHistory') { const start=Number(input.cursor||0); const all=imported.get(conversationId)||[]; result = { items: all.slice(start,start+input.limit), nextCursor:String(start+input.limit), hasMore:start+input.limit<all.length };
    } else if (operation === 'admit') { const item = { id: `input-${inputs.size + 1}`, ...input }; inputs.set(item.id, item); result = { input: item };
    } else if (operation === 'attempt') { const turn = { id: `turn-${turns.size + 1}`, ...input, status: 'queued' }; turns.set(turn.id, turn); result = { turn };
    } else if (operation === 'turns') { const all = [...turns.values()].filter(turn => turn.conversationId === conversationId); const start = Number(input.cursor || 0); result = { items: all.slice(start, start + (input.limit || 50)), nextCursor: String(Math.min(all.length, start + (input.limit || 50))) };
    } else if (operation === 'status') result = { turn: turns.get(input.turnId) };
    else if (operation === 'snapshot') result = { activeAttempt: null, queue: [...turns.values()].filter(turn => turn.conversationId === conversationId && turn.status === 'queued') };
    else if (operation === 'update') { Object.assign(conversations.get(conversationId), input); result = { conversation: conversations.get(conversationId) }; }
    else if (operation === 'delete') { conversations.delete(conversationId); result = { deleted: true }; }
    else throw Error(`unhandled ${operation}`);
    if (['create', 'import', 'admit', 'attempt'].includes(operation)) receipts.set(scope, structuredClone(result));
    if (operation === 'attempt' && failAfterAttempt) { failAfterAttempt = false; throw Error('transport_lost'); }
    if (operation === 'create' && failCreate) { failCreate = false; throw Error('transport_lost'); }
    return structuredClone(result);
  };
  return { request, conversations, inputs, turns, loseAttempt: () => { failAfterAttempt = true; }, loseCreate: () => { failCreate = true; } };
}
export async function until(fn) {
  const deadline = Date.now() + 10000;
  for (;;) { for (const callbacks of scheduledFixtures) for (const handler of callbacks.values()) { try { await handler({}, { signal: new AbortController().signal }); } catch {} } const result = await fn(); if (result) return result; assert.ok(Date.now() < deadline, 'background reconciliation timed out'); await new Promise(resolve => setTimeout(resolve, 50)); }
}
