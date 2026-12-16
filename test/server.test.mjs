import test from 'node:test';
import assert from 'node:assert/strict';
import { theaterFixture, mockCore, until } from './helpers/theater-fixture.mjs';
const create = f => f.invoke('POST', '/conversations', { roleIds: ['house-goblin'], connectionId: 'local', model: 'fiction' });
const send = (f, id, extra = {}) => f.invoke('POST', '/conversations/:id/turn', { content: 'Open the gates', idempotencyKey: 'send-1', ...extra }, id);

test('MOCK Core: stable IDs, ordered cast, distinct instructions, one input and replay conflicts', async t => {
  const core = mockCore(), f = await theaterFixture(t, core);
  const role = (await f.invoke('POST', '/roles', { name: 'Librarian', soul: 'Keep the emerald key.' })).body.role;
  const made = await f.invoke('POST', '/conversations', { roleIds: [role.id, 'house-goblin'], connectionId: 'local', model: 'fiction' });
  const c = made.body.conversation; assert.ok(c.coreConversationId);
  const result = await send(f, c.id); assert.equal(result.status, 202);
  assert.equal(core.inputs.size, 1); assert.deepEqual([...core.turns.values()].map(turn => turn.speakerId), [role.id, 'house-goblin']);
  const instructions = [...core.turns.values()].map(turn => turn.instructions);
  assert.match(instructions[0], /Keep the emerald key/); assert.match(instructions[0], /Reply only as Librarian/);
  assert.match(instructions[1], /Reply only as The House Goblin/); assert.match(instructions[0], /never claim to have used tools/);
  assert.equal((await send(f, c.id)).body.replayed, true); assert.equal(core.inputs.size, 1); assert.equal(core.turns.size, 2);
  assert.equal((await send(f, c.id, { content: 'Changed' })).status, 409);
  assert.equal((await f.invoke('GET', '/bootstrap')).body.conversations[0].coreConversationId, c.coreConversationId);
  assert.equal(JSON.stringify(result.body).includes('coreTurns'), false);
});

test('MOCK Core: lost attempt response resumes without viewing scene or duplicate paid admissions', async t => {
  const core = mockCore(), f = await theaterFixture(t, core), c = (await create(f)).body.conversation;
  core.loseAttempt(); assert.equal((await send(f, c.id)).status, 500);
  await until(() => f.settings.get('conversations')[0].coreTurns[0].admitted);
  assert.equal(core.inputs.size, 1); assert.equal(core.turns.size, 1);
  assert.equal((await send(f, c.id)).body.turns[0].id, [...core.turns.keys()][0]);
});

test('MOCK Core: migration preserves complete legacy data and immutable create receipt across lost response', async t => {
  const core = mockCore(); core.loseCreate();
  const messages = Array.from({ length: 450 }, (_, i) => ({ id: `m-${i}`, role: i % 2 ? 'assistant' : 'user', content: `${i}: ${'fiction '.repeat(100)}` }));
  const settings = new Map([['conversations', [{ id: 'legacy', roleId: 'house-goblin', connectionId: 'local', model: 'fiction', messages }]]]);
  const f = await theaterFixture(t, { ...core, settings });
  const c = await until(() => settings.get('conversations')[0].coreConversationId && settings.get('conversations')[0]);
  assert.equal(core.conversations.size, 1); assert.equal(core.turns.size, 0);
  assert.equal(c.coreMigrationIntent.create.instructions.includes(messages.at(-1).content), false);
  assert.equal(c.coreMigrationIntent.import.entries.at(-1).content, messages.at(-1).content);
  assert.deepEqual((await f.invoke('GET', '/conversations/:id/legacy-history', {}, 'legacy')).body.messages, []);
  assert.equal((await f.invoke('GET', '/bootstrap')).body.conversations[0].coreConversationId, c.coreConversationId);
  assert.deepEqual(settings.get('conversations')[0].messages.map(m => m.content), messages.map(m => m.content));
});

test('MOCK Core: settings map effort, temperature and provider; deletion removes Core authority', async t => {
  const core = mockCore(), f = await theaterFixture(t, core), c = (await create(f)).body.conversation;
  const changed = await f.invoke('PUT', '/conversations/:id', { effort: 'high', temperature: 0.7 }, c.id);
  assert.equal(changed.status, 200); assert.equal(core.conversations.get(c.coreConversationId).reasoningEffort, 'high');
  assert.equal(core.conversations.get(c.coreConversationId).temperature, 0.7);
  assert.equal((await f.invoke('PUT', '/conversations/:id', { temperature: 3 }, c.id)).status, 400);
  assert.equal((await f.invoke('DELETE', '/conversations/:id', {}, c.id)).status, 200); assert.equal(core.conversations.size, 0);
});

test('MOCK Core/Forge: terminal reply produces one durable image and gallery publication without an open view', async t => {
  const core = mockCore(), f = await theaterFixture(t, core);
  await f.invoke('PUT', '/roles/:id', { allowForgeImages: true }, 'house-goblin');
  const c = (await create(f)).body.conversation; await send(f, c.id);
  const turn = [...core.turns.values()][0]; turn.status = 'succeeded'; turn.answerText = 'The gate opens.\n<!-- BURROW_FORGE_IMAGE {"prompt":"Emerald gates"} -->';
  await until(() => f.published.length);
  assert.equal(f.images.length, 1); assert.equal(f.images[0].prompt, 'Emerald gates');
  const cards = f.settings.get('conversations')[0].messages; assert.equal(cards.length, 1); assert.equal(cards[0].galleryPublished, true);
  const projection = (await f.invoke('GET', '/bootstrap')).body.conversations[0].messages;
  assert.equal(projection[0].displaySuffixToHide, turn.answerText.slice('The gate opens.'.length));
  delete cards[0].displaySuffixToHide;
  const restored = (await f.invoke('GET', '/bootstrap')).body.conversations[0].messages;
  assert.equal(restored[0].displaySuffixToHide, projection[0].displaySuffixToHide);
  assert.equal(turn.answerText, 'The gate opens.' + projection[0].displaySuffixToHide);
  assert.equal(projection[0].coreTurnId, turn.id); assert.equal(projection[0].afterTurnId, turn.id); assert.equal(f.images.length, 1);
});

test('MOCK Core: complete large input, image preservation, validation and authentication', async t => {
  const core = mockCore(), f = await theaterFixture(t, core), c = (await create(f)).body.conversation;
  const content = 'fiction '.repeat(20000), attachments = [{ name: 'stage.png', type: 'image/png', size: 3, encoding: 'base64', content: 'data:image/png;base64,YWJj' }];
  assert.equal((await send(f, c.id, { content, attachments })).status, 202);
  assert.equal([...core.inputs.values()][0].message, content); assert.deepEqual([...core.inputs.values()][0].attachments, attachments);
  assert.equal((await send(f, c.id, { idempotencyKey: undefined })).status, 400);
  assert.equal((await f.invoke('GET', '/bootstrap', {}, undefined, { enabled: true, authenticated: false })).status, 401);
  assert.equal((await f.invoke('DELETE', '/conversations/:id', {}, c.id)).status, 409);
});

test('MOCK Core: durable admission survives process reload; settled journals discard input text', async t => {
  const core = mockCore(), f = await theaterFixture(t, core), c = (await create(f)).body.conversation;
  core.loseAttempt(); await send(f, c.id); await f.stop();
  const reload = await theaterFixture(t, { ...core, settings: f.settings });
  await until(() => f.settings.get('conversations')[0].coreTurns[0].admitted);
  assert.equal(core.inputs.size, 1); assert.equal(core.turns.size, 1);
  const receipt = f.settings.get('conversations')[0].coreTurns[0];
  assert.equal(receipt.content, undefined); assert.equal(receipt.attachments, undefined); assert.equal(receipt.cast[0].instructions, undefined);
  assert.equal((await send(reload, c.id)).body.turns[0].id, [...core.turns.keys()][0]);
});

test('MOCK Core: text attachments pass through and legacy images import once without resubmission', async t => {
  const core = mockCore(), image = { name: 'old.png', type: 'image/png', content: 'data:image/png;base64,YWJj' };
  const settings = new Map([['conversations', [{ id: 'legacy-media', roleId: 'house-goblin', connectionId: 'local', model: 'fiction', messages: [{ id: 'old', role: 'user', content: 'Look', attachments: [image] }] }]]]);
  const f = await theaterFixture(t, { ...core, settings });
  const note = { name: 'key.txt', type: 'text/plain', content: 'An emerald key.' };
  assert.equal((await send(f, 'legacy-media', { attachments: [note] })).status, 202);
  assert.deepEqual([...core.inputs.values()][0].attachments, [note]);
  assert.deepEqual(f.calls.find(call=>call.operation==='import').entries[0].attachments,[image]);
  assert.equal((await send(f, 'legacy-media', { idempotencyKey: 'second' })).status, 202);
  assert.deepEqual([...core.inputs.values()][1].attachments, []);
});

test('MOCK Core: settings intent recovers an ambiguous update without dropping queued cast', async t => {
  const core = mockCore(), f = await theaterFixture(t, core), c = (await create(f)).body.conversation;
  await send(f, c.id);
  const request = f.context.conversations.v1.request;
  let fail = true;
  f.context.conversations.v1.request = async input => { const result = await request(input); if (input.operation === 'update' && fail) { fail = false; throw Error('transport_lost'); } return result; };
  assert.equal((await f.invoke('PUT', '/conversations/:id', { temperature: 0.8 }, c.id)).status, 500);
  await until(() => !f.settings.get('conversations')[0].coreConfigPending);
  assert.equal(core.conversations.get(c.coreConversationId).temperature, 0.8);
  assert.equal(core.turns.size, 1);
});

test('MOCK Core/Forge: explicit Core retry is discovered in the background and retains illustration behavior', async t => {
  const core = mockCore(), f = await theaterFixture(t, core);
  await f.invoke('PUT', '/roles/:id', { allowForgeImages: true }, 'house-goblin');
  const c = (await create(f)).body.conversation; const accepted = await send(f, c.id);
  const original = [...core.turns.values()][0]; original.status = 'failed';
  await until(() => f.settings.get('conversations')[0].coreTurns[0].cast[0].settled);
  core.turns.set('retry-1', { ...original, id: 'retry-1', retryOf: original.id, status: 'succeeded', answerText: 'Open.\n<!-- BURROW_FORGE_IMAGE {"prompt":"Gate after retry"} -->' });
  await until(() => f.published.length === 1);
  assert.equal(f.images[0].prompt, 'Gate after retry');
  assert.deepEqual((await send(f, c.id)).body.turns, accepted.body.turns);
  assert.equal(core.inputs.size, 1);
});

test('MOCK Core: rejected attachment admission does not poison later valid outboxes', async t => {
  const core = mockCore(), f = await theaterFixture(t, { request: input => {
    if (input.operation === 'admit' && input.message === 'invalid') throw Error('mod_capability_input_invalid');
    return core.request(input);
  } }), c = (await create(f)).body.conversation;
  assert.equal((await send(f, c.id, { content: 'invalid' })).status, 400);
  assert.equal((await send(f, c.id, { content: 'valid', idempotencyKey: 'valid' })).status, 202);
  assert.equal(core.inputs.size, 1); assert.equal(core.turns.size, 1);
});

test('MOCK Core: unknown deletion outcome is repaired by durable deletion intent', async t => {
  const core = mockCore(); let lose = true;
  const f = await theaterFixture(t, { request: async input => {
    const result = await core.request(input);
    if (input.operation === 'delete' && lose) { lose = false; throw Error('transport_lost'); }
    return result;
  } });
  const c = (await create(f)).body.conversation;
  assert.equal((await f.invoke('DELETE', '/conversations/:id', {}, c.id)).status, 500);
  assert.equal(f.settings.get('conversations')[0].deletionPending, true);
  await assert.doesNotReject(f.tick(), 'successful scheduled deletion recovery must not report a missing-scene failure');
  assert.equal(f.settings.get('conversations').length, 0);
  assert.equal(core.conversations.size, 0);
});

test('MOCK migration: fallback replacement replays lost import response and anchors Forge without legacy speech', async t => {
  const core = mockCore();
  const old = (await core.request({operation:'create',idempotencyKey:'theater-fallback',instructions:'old speech'})).conversation;
  const messages = [{id:'user',role:'user',content:'  question\n',createdAt:'2020-01-01T00:00:00Z'},
    {id:'answer',role:'assistant',roleId:'house-goblin',content:'  answer\n',createdAt:'2020-01-01T00:00:01Z'},
    {id:'card',type:'forge_image',status:'completed',previewUrl:'/old.png'}];
  const settings = new Map([['conversations',[{id:'fallback',roleId:'house-goblin',connectionId:'local',model:'fiction',coreConversationId:old.id,migrationVersion:1,migrationMode:'preserved-legacy-instructions',messages}]]]);
  let lost = false;
  const f = await theaterFixture(t,{settings,request:async input=>{
    const result=await core.request(input);
    if(input.operation==='import'&&!lost){lost=true;throw Error('transport_lost');}
    return result;
  }});
  await until(()=>settings.get('conversations')[0].migrationVersion===2);
  const scene = settings.get('conversations')[0];
  assert.notEqual(scene.coreConversationId,old.id);
  assert.equal(core.conversations.size,2);
  assert.equal(core.turns.size,0);
  const imports=f.calls.filter(call=>call.operation==='import');
  assert.ok(imports.length>=2); assert.deepEqual(imports[0],imports[1]);
  assert.deepEqual(imports[0].entries.map(entry=>entry.content),['  question\n','  answer\n']);
  const projection=(await f.invoke('GET','/conversations/:id/legacy-history',{},'fallback')).body.messages;
  assert.deepEqual((await f.invoke('GET','/conversations/:id/forge-cards',{},'fallback')).body.messages,projection);
  assert.equal(projection.length,1); assert.equal(projection[0].coreTurnId,'imported-1'); assert.equal(projection[0].afterTurnId,'imported-1');
  assert.equal(scene.coreMigrationIntent.previousConversationId,old.id);
  assert.deepEqual(scene.messages.slice(0,2),messages.slice(0,2));
});

for (const [command, code] of [
  ['/new', 'mod_conversation_generation_stale'],
  ['/stop', 'mod_conversation_input_stopped'],
]) {
  test(`MOCK Core: ${command} fences the remainder of a partially admitted cast without blocking fresh sends`, async t => {
    const core = mockCore();
    let staleInput, staleAttempts = 0;
    const f = await theaterFixture(t, { ...core, request: async input => {
      if (input.operation === 'attempt' && input.speakerId === 'house-goblin' && input.inputId === staleInput) {
        staleAttempts++;
        throw Error(code);
      }
      const result = await core.request(input);
      if (input.operation === 'admit' && input.idempotencyKey === 'send-1') staleInput = result.input.id;
      return result;
    } });
    const role = (await f.invoke('POST', '/roles', { name: 'Archivist', soul: 'Keep old scenes.' })).body.role;
    const c = (await f.invoke('POST', '/conversations', {
      roleIds: [role.id, 'house-goblin'], connectionId: 'local', model: 'fiction',
    })).body.conversation;
    assert.equal((await send(f, c.id)).status, 409);
    const [batch] = f.settings.get('conversations')[0].coreTurns;
    assert.equal(batch.admissionError, code);
    assert.deepEqual(batch.cast.map(member => member.turnId), ['turn-1', undefined]);
    assert.equal(batch.content, undefined);
    assert.equal(batch.attachments, undefined);
    assert.equal(batch.coreAttachments, undefined);
    assert.ok(batch.cast.every(member => member.instructions === undefined));
    await f.invoke('GET', '/bootstrap');
    assert.equal((await send(f, c.id)).status, 409);
    assert.equal(staleAttempts, 1);
    assert.equal((await send(f, c.id, { idempotencyKey: 'after-fence' })).status, 202);
    assert.equal(core.inputs.size, 2);
    assert.equal(core.turns.size, 3);
  });
}

test('MOCK Core: scheduled legacy-generation transport failure fails the run and retains the same pending receipt for recovery', async t => {
  const core = mockCore();
  const settings = new Map([['conversations', [{ id: 'legacy', roleId: 'house-goblin', roleIds: ['house-goblin'], connectionId: 'local', model: 'fiction', messages: [{ id: 'message', type: 'text_generation', status: 'pending', jobId: 'legacy-job' }] }]]]);
  const f = await theaterFixture(t, { ...core, settings }); let reads = 0;
  f.context.models.generations = { read: async jobId => { reads++; assert.equal(jobId, 'legacy-job'); throw Error('transport_unavailable'); } };
  await assert.rejects(f.tick(), /theater_reconciliation_failed/);
  assert.equal(settings.get('conversations')[0].messages[0].status, 'pending');
  await assert.rejects(f.tick(), /theater_reconciliation_failed/);
  assert.equal(reads, 2); assert.equal(settings.get('conversations')[0].messages[0].jobId, 'legacy-job');
});

test('automatic scene title keeps whole graphemes within the existing cutoff and preserves full input', async t => {
  const core = mockCore(), f = await theaterFixture(t, core);
  for (const [content, title] of [
    ['x'.repeat(80), 'x'.repeat(80)],
    ['x'.repeat(81), 'x'.repeat(77) + '…'],
    ['x'.repeat(76) + '🪶yyyy', 'x'.repeat(76) + '…'],
    ['x'.repeat(75) + '🪶yyyy', 'x'.repeat(75) + '🪶…'],
    ['x'.repeat(75) + '👩‍💻yyyy', 'x'.repeat(75) + '…'],
  ]) {
    const c = (await create(f)).body.conversation;
    assert.equal((await send(f, c.id, { content })).status, 202);
    const input = [...core.inputs.values()].at(-1);
    assert.equal(input.message, content);
    const { conversations } = (await f.invoke('GET', '/bootstrap')).body;
    assert.equal(conversations.find(scene => scene.id === c.id).title, title);
  }
});

test('MOCK Core: idle reconciliation and Bootstrap reuse scene reads and write only changes', async t => {
  const ids = ['scene-a', 'scene-b', 'scene-c'];
  const settings = new Map([['conversations', ids.map(id => ({
    id, coreConversationId: `core-${id}`, migrationVersion: 2, coreAttemptCursor: '0',
    roleId: 'house-goblin', connectionId: 'local', model: 'fiction', messages: [],
  }))]]);
  const cursors = new Map();
  const f = await theaterFixture(t, { settings, request: async input => {
    assert.equal(input.operation, 'turns');
    return { items: [], nextCursor: cursors.get(input.conversationId) ?? input.cursor };
  } });
  const reads = [], writes = [];
  const { get, set } = f.context.settings;
  f.context.settings.get = async (...args) => {
    const value = await get(...args);
    if (args[0] === 'conversations') reads.push(value.map(scene => scene.id));
    return value;
  };
  f.context.settings.set = async (...args) => {
    if (args[0] === 'conversations') writes.push(structuredClone(args[1]));
    return set(...args);
  };
  const reset = () => { reads.length = writes.length = f.calls.length = 0; };
  const bootstrap = async () => {
    const result = await f.invoke('GET', '/bootstrap');
    assert.equal(result.status, 200);
    assert.deepEqual(result.body.conversations.map(scene => scene.id), ids);
  };
  assert.deepEqual(await f.tick(), [{ ok: true }]);
  assert.deepEqual(reads, [ids]);
  assert.deepEqual(writes, []);
  assert.deepEqual(f.calls.map(call => call.conversationId), ids.map(id => `core-${id}`));

  reset();
  cursors.set('core-scene-a', '1');
  cursors.set('core-scene-b', '2');
  await f.tick();
  assert.deepEqual(reads, [ids, ids, ids]);
  assert.equal(writes.length, 2);
  assert.deepEqual(settings.get('conversations').map(scene => scene.coreAttemptCursor), ['1', '2', '0']);

  reset();
  await bootstrap();
  await bootstrap();
  assert.deepEqual(reads, [ids, ids]);
  assert.deepEqual(writes, []);
  assert.deepEqual(f.calls.map(call => call.cursor), ['1', '2', '0', '1', '2', '0']);

  reset();
  cursors.set('core-scene-c', '3');
  await bootstrap();
  assert.equal(writes.length, 1);
  assert.deepEqual(settings.get('conversations').map(scene => scene.coreAttemptCursor), ['1', '2', '3']);
});

for (const count of [1, 2]) test(`scene projects first of ${count} eligible Forge previews`, async t => {
  const core = mockCore(), f = await theaterFixture(t, core);
  let creates = 0;
  f.context.forge.images.create = async () => {
    creates++;
    return { job: { id: 'image', status: 'succeeded', artifacts: [{}, ...['/first.png', '/second.png'].slice(0,count).map(previewUrl => ({ previewUrl }))] } };
  };
  await f.invoke('PUT', '/roles/:id', { allowForgeImages: true }, 'house-goblin');
  const c = (await create(f)).body.conversation;
  await send(f, c.id);
  Object.assign([...core.turns.values()][0], { status: 'succeeded', answerText: 'Scene.\n<!-- BURROW_FORGE_IMAGE {"prompt":"Stage"} -->' });
  await until(() => f.published.length === 1);
  const response = (await f.invoke('GET','/bootstrap')).body;
  const image = response.conversations[0].messages.find(item => item.type === 'forge_image');
  assert.equal(image.previewUrl, '/first.png');
  if (count === 1) assert.ok(!Object.hasOwn(image,'previewCount')); else assert.equal(image.previewCount,2);
  assert.doesNotMatch(JSON.stringify(response), /second\.png/);
  assert.equal(creates,1);
});


test('reference limit rejection settles terminally, preserves inputs and unlocks editing and subsequent work', async t => {
  const core = mockCore(), f = await theaterFixture(t, core);
  const made = await create(f), id = made.body.conversation.id;
  const refs = Array.from({ length: 6 }, (_, i) => ({ key: `role:r${i}`, id: `ref${i}`, name: `R${i}` }));
  const saved = f.settings.get('conversations');
  saved[0].messages.push({ id: 'overrefs', type: 'forge_image', role: 'assistant', status: 'pending', prompt: 'Exact scene prompt', jobId: null, referenceImages: refs });
  f.settings.set('conversations', saved);
  const calls = [];
  f.context.forge.images.create = async input => { calls.push(structuredClone(input)); throw Error('forge_reference_image_limit_exceeded'); };
  const reconcile = () => f.invoke('POST', '/conversations/:id/forge/reconcile', {}, id);
  const result = await reconcile();
  assert.equal(result.status, 200);
  const failed = result.body.conversation.messages.find(item => item.id === 'overrefs');
  assert.equal(failed.status, 'failed'); assert.equal(failed.error, 'forge_reference_image_limit_exceeded'); assert.equal(failed.jobId, null);
  await reconcile(); await reconcile(); assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], { prompt: 'Exact scene prompt', idempotencyKey: 'message-overrefs', referenceImages: refs });
  const retained = f.settings.get('conversations')[0].messages.find(item => item.id === 'overrefs');
  assert.deepEqual(retained.referenceImages, refs); assert.equal(retained.prompt, 'Exact scene prompt');
  const edited = await f.invoke('PUT', '/conversations/:id', { title: 'Edited after rejection' }, id);
  assert.equal(edited.status, 200); assert.equal(edited.body.conversation.title, 'Edited after rejection');
  const next = await send(f, id, { content: 'Continue after rejection' });
  assert.equal(next.status, 202); assert.equal(core.inputs.size, 1); assert.equal(core.turns.size, 1);
  const turn = [...core.turns.values()][0]; turn.status = 'succeeded'; turn.answerText = 'Continued safely.';
  await f.tick();
  assert.equal(f.settings.get('conversations')[0].coreTurns[0].cast[0].settled, true);
  assert.equal(calls.length, 1);
});


test('MOCK Core: oversized image rejection settles intent without dropping originals or blocking later work', async t => {
  const core = mockCore(); let rejected = 0;
  const f = await theaterFixture(t, { request: input => {
    if (input.operation === 'admit' && input.message === 'original image') {
      rejected++; throw Error('image_attachment_too_large');
    }
    return core.request(input);
  } }), c = (await create(f)).body.conversation;
  const attachments = [{ name: 'original.png', type: 'image/png', content: 'data:image/png;base64,' + 'A'.repeat(30000000) }];
  const original = { content: 'original image', attachments, idempotencyKey: 'oversize' };
  const first = await send(f, c.id, original);
  assert.equal(first.status, 413); assert.equal(first.body.error, 'image_attachment_too_large');
  for (let i = 0; i < 3; i++) await f.tick();
  const replay = await send(f, c.id, original);
  assert.equal(replay.status, 413); assert.equal(replay.body.error, 'image_attachment_too_large');
  assert.equal(rejected, 1); assert.equal(core.inputs.size, 0); assert.equal(core.turns.size, 0);
  const receipt = f.settings.get('conversations')[0].coreTurns[0];
  assert.equal(receipt.admissionError, 'image_attachment_too_large');
  assert.equal(receipt.content, original.content); assert.deepEqual(receipt.attachments, attachments);
  assert.deepEqual(receipt.coreAttachments, attachments);
  assert.equal((await f.invoke('PUT', '/conversations/:id', { roleIds: ['house-goblin'] }, c.id)).status, 200);
  assert.equal((await send(f, c.id, { content: 'valid next', idempotencyKey: 'next' })).status, 202);
  assert.equal(core.inputs.size, 1); assert.equal(core.turns.size, 1);
  assert.equal([...core.inputs.values()][0].message, 'valid next'); assert.equal(rejected, 1);
});

test('MOCK Core: oversized image rejection preserves an explicit Core HTTP status', async t => {
  const f = await theaterFixture(t, { request: input => {
    if (input.operation === 'admit') throw Object.assign(Error('image_attachment_too_large'), { statusCode: 422 });
    return core.request(input);
  } }), core = mockCore(), c = (await create(f)).body.conversation;
  assert.equal((await send(f, c.id)).status, 422);
});

test('long Theater display names survive save, reopen and cast admission without becoming IDs', async t => {
  const core = mockCore(), f = await theaterFixture(t, core);
  const roleName = 'Archivist ' + '界'.repeat(77) + '👩‍💻' + ' of the Winter Court'.repeat(4);
  const operatorName = 'Player ' + '🪶'.repeat(60) + ' 尾';
  const created = await f.invoke('POST', '/roles', { name: roleName, soul: 'Keep the key.' });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const { id: roleId } = created.body.role;
  assert.equal(created.body.role.name, roleName);
  const profile = await f.invoke('PUT', '/operator-profile', { name: operatorName, profile: 'Here to borrow a book.' });
  assert.equal(profile.status, 200, JSON.stringify(profile.body));
  assert.equal(profile.body.operatorProfile.name, operatorName);
  assert.equal((await f.invoke('PUT', '/roles/:id', { name: '   ' }, roleId)).body.error, 'name_invalid');
  assert.equal((await f.invoke('PUT', '/operator-profile', { name: '   ' })).body.error, 'operator_name_invalid');
  const made = await f.invoke('POST', '/conversations', { roleIds: [roleId], connectionId: 'local', model: 'fiction' });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const { id, title } = made.body.conversation;
  assert.match(title, /… · .* UTC$/u);
  assert.equal(title.split('…')[0], 'Archivist ' + '界'.repeat(77));
  assert.ok(title.length <= 120 && title.isWellFormed());
  assert.equal((await send(f, id)).status, 202);
  const [turn] = core.turns.values();
  assert.equal(turn.speakerId, roleId);
  assert.ok(turn.instructions.includes(`Reply only as ${roleName}.`));
  assert.ok(turn.instructions.includes(operatorName));
  await f.stop();
  const reopened = await theaterFixture(t, { ...core, settings: f.settings });
  const { body } = await reopened.invoke('GET', '/bootstrap');
  assert.equal(body.roles.find(role => role.id === roleId).name, roleName);
  assert.equal(body.operatorProfile.name, operatorName);
  assert.equal(body.operator.name, operatorName);
  assert.deepEqual(body.conversations.find(scene => scene.id === id).roleIds, [roleId]);
});


test('fallback title preserves whitespace that is part of a retained grapheme', async t => {
  const f = await theaterFixture(t, mockCore());
  const prefix = 'A'.repeat(85) + '\u0600 ';
  const { body: { role } } = await f.invoke('POST', '/roles', { name: prefix + '👩‍💻' + 'Z'.repeat(40), soul: 'Keep the key.' });
  const { body: { conversation } } = await f.invoke('POST', '/conversations', { roleIds: [role.id], connectionId: 'local', model: 'fiction' });
  assert.equal(conversation.title.split('…')[0], prefix);
});

test('failed legacy cast exposes only completed dialogue before and after migration, without regeneration', async t => {
  const core = mockCore();
  const content = 'EARLIER-PAID-SUCCESS 🐲\n  ';
  const completedMessages = [
    { role: 'assistant', id: 'early', roleName: 'Mara', content, referenceImages: ['private'] },
    { role: 'assistant', type: 'forge_image', content: 'private' },
    { role: 'user', content: 'private' }
  ];
  const pending = { type: 'text_generation', id: 'later', role: 'assistant', roleId: 'house-goblin',
    status: 'pending', jobId: 'receipt', generationRequest: { prompt: 'private' }, turnSnapshot: { completedMessages } };
  const settings = new Map([['conversations', [{ id: 'scene', roleId: 'house-goblin', connectionId: 'local', model: 'fiction', messages: [pending] }]]]);
  const f = await theaterFixture(t, { ...core, settings });
  let submissions = 0, reads = 0;
  f.context.models.generations = { submit() { submissions++; throw Error('unexpected'); }, read(id) { reads++; return { id, status: 'failed' }; } };
  const scene = async () => (await f.invoke('GET', '/bootstrap')).body.conversations[0];
  assert.equal((await scene()).hasRecoveredDialogue, undefined);
  await f.invoke('POST', '/conversations/:id/generation/reconcile', {}, 'scene');
  const saved = settings.get('conversations')[0].messages[0];
  assert.equal(saved.status, 'failed'); assert.equal(saved.jobId, 'receipt');
  assert.deepEqual(saved.turnSnapshot, pending.turnSnapshot);
  const check = async () => {
    const projected = await scene();
    assert.doesNotMatch(JSON.stringify(projected), /private|EARLIER-PAID-SUCCESS/);
    assert.equal(projected.hasRecoveredDialogue, true);
    const read = await f.invoke('GET', '/conversations/:id/recovered-dialogue', {}, 'scene');
    assert.deepEqual(read.body, { ok: true, replies: [{ speaker: 'Mara', content }] });
  };
  await check(); await f.tick(); await check();
  assert.equal(settings.get('conversations')[0].migrationVersion, 2);
  assert.deepEqual(settings.get('conversations')[0].messages[0], saved);
  assert.equal((await f.invoke('GET', '/conversations/:id/recovered-dialogue', {}, 'other')).status, 404);
  assert.equal(reads, 1); assert.equal(submissions, 0); assert.equal(core.turns.size, 0); assert.equal(f.images.length, 0);
});
