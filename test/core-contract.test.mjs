import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { theaterFixture, until } from './helpers/theater-fixture.mjs';
const coreRoot = path.resolve(process.env.BURROW_CORE_ROOT || new URL('../../backend', import.meta.url).pathname);

test('SERVICE integration: Theater routes + actual Core service/PostgreSQL/provider HTTP, ordered cast, replay and reload',
  { skip: !process.env.BURROW_POSTGRES_TEST_URL, timeout: 90000 }, async t => {
    const { persistedSessionChatFixture } = await import(pathToFileURL(path.join(coreRoot, 'tests/helpers/persisted-session-chat.mjs')));
    const { createModConversationService } = await import(pathToFileURL(path.join(coreRoot, 'src/mod-conversations.mjs')));
    const { fictionalTranscriptIdentity } = await import(pathToFileURL(path.join(coreRoot, 'src/postgres-mod-conversation-store.mjs')));
    const fixture = await persistedSessionChatFixture({ modelDelta: prompt => {
      return { content: 'The emerald gate opens.\n<!-- BURROW_FORGE_IMAGE {"prompt":"Emerald gate"} -->' };
    } });
    const service = createModConversationService({ store: fixture.stores.modConversations, conversations: fixture.conversations,
      models: fixture.stores.models, runtimeRoot: fixture.root });
    t.after(async () => { await service.close(); await fixture.close(); });
    const { connectionId, model } = await fixture.stores.models.modelSelection('a');
    const selection = { connectionId, model };
    const fallback = (await service.request('burrow-theater',{operation:'create',idempotencyKey:'theater-legacy',...selection,instructions:'Preserved old fallback speech'})).conversation;
    const settings = new Map([['conversations', [{ id: 'legacy', coreConversationId:fallback.id, migrationVersion:1, roleId: 'house-goblin', ...selection,
      messages: Array.from({length:60}, (_,i) => ({ id: `old-${i}`, role: i%2 ? 'assistant' : 'user', roleId: i%2 ? 'house-goblin' : 'original-operator', content: `LEGACY-${String(i).padStart(3,'0')}  \n` + 'scene detail '.repeat(i%2 ? 100 : 665), createdAt: new Date(1700000000000+i).toISOString(), attachments: i===1 ? [{name:'legacy.png',type:'image/png',content:'data:image/png;base64,AQID'}] : [] })) }]]]);
    let importResponseLost = false;
    const f = await theaterFixture(t, { settings, request: async input => {
      const result = await service.request('burrow-theater', input);
      if(input.operation==='import'&&!importResponseLost){importResponseLost=true;throw Error('transport_lost');}
      return result;
    },
      models: [{ ...selection, supportsTemperature: true, reasoningEfforts: ['low', 'high'] }] });
    const legacy = await until(() => settings.get('conversations')[0].migrationVersion===2 && settings.get('conversations')[0]);
    assert.notEqual(legacy.coreConversationId,fallback.id);
    assert.equal((await service.request('burrow-theater', { operation: 'read', conversationId: legacy.coreConversationId })).conversation.instructions.includes('LEGACY-'), false);
    const imported = (await service.request('burrow-theater', { operation: 'importedHistory', conversationId: legacy.coreConversationId, limit:100 })).items;
    assert.equal(imported.length,60);
    for (let i=0;i<60;i++) {
      const original = settings.get('conversations')[0].messages[i];
      for (const key of ['content','createdAt','role']) assert.equal(imported[i][key],original[key]);
      assert.equal(imported[i].speakerId,original.roleId);
    }
    const reopened = await service.request('burrow-theater',{operation:'attachment',conversationId:legacy.coreConversationId,inputId:imported[1].id,attachmentId:imported[1].attachments[0].id});
    assert.ok(JSON.stringify(reopened).includes('AQID'));
    assert.equal(fixture.prompts.length,0);
    const connection = await fixture.stores.models.get(connectionId);
    await fixture.stores.models.save({id:connection.id,provider:connection.provider,apiType:connection.apiType,baseUrl:connection.baseUrl,models:[{id:model,selected:true,contextWindow:64000,outputTokens:2000}]});
    const continuation = await f.invoke('POST','/conversations/:id/turn',{content:'Continue.',idempotencyKey:'legacy-continue'},legacy.id);
    assert.equal(continuation.status,202,JSON.stringify(continuation.body));
    await until(async()=> (await service.request('burrow-theater',{operation:'status',conversationId:legacy.coreConversationId,turnId:continuation.body.turns[0].id})).turn.status === 'succeeded');
    const compressed = await fixture.conversations.sessionSnapshot(fictionalTranscriptIdentity('burrow-theater',legacy.coreConversationId));
    assert.ok(compressed.entries.some(e=>e.metadata?.compressionSummary?.sourceEntryIds.includes(imported[0].id)));
    assert.ok((await service.request('burrow-theater',{operation:'recall',conversationId:legacy.coreConversationId,query:'LEGACY-000'})).count>0);
    assert.equal((await service.request('burrow-theater',{operation:'inputs',conversationId:legacy.coreConversationId,limit:100})).items.length,31);
    assert.equal((await service.request('burrow-theater',{operation:'history',conversationId:legacy.coreConversationId})).items.length,1);
    await fixture.stores.models.save({id:connection.id,provider:connection.provider,apiType:connection.apiType,baseUrl:connection.baseUrl,models:connection.models});
    fixture.prompts.length=0;
    await f.invoke('GET','/bootstrap');
    const edited = await f.invoke('PUT', '/roles/:id', { soul: 'FIRST CHARACTER: a goblin keeper.', allowForgeImages: true }, 'house-goblin');
    assert.equal(edited.status,200,JSON.stringify(edited.body));
    const second = (await f.invoke('POST', '/roles', { name: 'Witness', soul: 'SECOND CHARACTER: speak as the witness.' })).body.role;
    const made = await f.invoke('POST', '/conversations', { roleIds: ['house-goblin', second.id], ...selection, effort: 'low', temperature: 0.6 });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    const c = made.body.conversation;
    const send = () => f.invoke('POST', '/conversations/:id/turn', { content: 'Open the gate once.', attachments: [{ name: 'key.txt', type: 'text/plain', content: 'The key is emerald.' }], idempotencyKey: 'operator-once' }, c.id);
    const accepted = await send(); assert.equal(accepted.status, 202, JSON.stringify(accepted.body));
    assert.deepEqual((await send()).body.turns, accepted.body.turns);
    const input = (await service.request('burrow-theater',{operation:'inputs',conversationId:c.coreConversationId})).items[0];
    assert.equal((await service.request('burrow-theater', { operation: 'attachment', conversationId: c.coreConversationId, inputId: input.id, attachmentId: input.attachments[0].id })).attachment.text, 'The key is emerald.');
    assert.deepEqual(accepted.body.turns.map(turn=>turn.speakerId), ['house-goblin',second.id]);
    await until(async () => (await service.request('burrow-theater', { operation: 'status', conversationId: c.coreConversationId, turnId: accepted.body.turns[1].id })).turn.status === 'succeeded');
    await f.invoke('GET','/bootstrap');
    await until(() => f.published.length === 1);
    assert.equal(fixture.prompts.length, 2);
    assert.ok(JSON.stringify(fixture.prompts[0]).includes('FIRST CHARACTER')); assert.ok(JSON.stringify(fixture.prompts[1]).includes('SECOND CHARACTER'));
    assert.ok(fixture.prompts.every(prompt => !prompt.tools?.length));
    const transcript = await fixture.conversations.sessionSnapshot(fictionalTranscriptIdentity('burrow-theater', c.coreConversationId));
    assert.equal(transcript.entries.filter(entry => entry.role === 'user').length, 1);
    assert.equal(transcript.entries.filter(entry => entry.role === 'assistant').length, 2);
    await f.stop();
    const reload = await theaterFixture(t, { settings, request: input => service.request('burrow-theater', input), models: [{ ...selection }] });
    const loaded = (await reload.invoke('GET', '/bootstrap')).body.conversations.find(item => item.id === c.id);
    assert.equal(loaded.coreConversationId, c.coreConversationId);
    assert.equal((await service.request('burrow-theater', { operation: 'history', conversationId: c.coreConversationId })).items.length, 2);
    assert.equal((await reload.invoke('DELETE', '/conversations/:id', {}, c.id)).status, 200);
    await assert.rejects(service.request('burrow-theater', { operation: 'read', conversationId: c.coreConversationId }), /not_found/);
    await reload.stop();
    await t.test('actual hosted child IPC calls the same Core service', async () => {
      const { discoverMods, createModRoute } = await import(pathToFileURL(path.join(coreRoot, 'src/mod-runtime.mjs')));
      const { startModHost } = await import(pathToFileURL(path.join(coreRoot, 'src/mod-host.mjs')));
      const theaterRoot = new URL('..', import.meta.url).pathname;
      const destination = path.join(fixture.root, 'mods', 'burrow-theater');
      await fs.mkdir(destination, { recursive: true });
      for (const name of ['server', 'ui', 'burrow.mod.json']) await fs.cp(path.join(theaterRoot, name), path.join(destination, name), { recursive: true });
      const [mod] = await discoverMods({ runtimeRoot: fixture.root, logger: { warn() {} } });
      assert.equal(mod.id, 'burrow-theater'); assert.notEqual(mod.status, 'failed', mod.error);
      const { PostgresModSettingsStore, POSTGRES_MOD_SCHEMA_SQL } = await import(pathToFileURL(path.join(coreRoot, 'src/postgres-mod-store.mjs')));
      await fixture.pool.query(POSTGRES_MOD_SCHEMA_SQL);
      const storage = new PostgresModSettingsStore({ modId: mod.id, pool: fixture.pool, key: fixture.encryptionKey });
      const host = startModHost({ mod, store: {
        get: storage.get.bind(storage), set: storage.set.bind(storage), delete: storage.delete.bind(storage),
        getSecret: async () => null, hasSecret: async () => false, close: async () => {},
      }, logger: { debug() {}, info() {}, warn() {}, error() {} }, capabilities: {
        listModels: async () => [{ ...selection }],
        requestModConversationV1: input => service.request('burrow-theater', input),
      } });
      try {
        const activation = await host.activated; assert.equal(activation.tools.length, 0);
        const invoke = async (method, routePath, body, params = {}) => {
          const entry = activation.find(item => item.method === method && item.path === routePath);
          assert.ok(entry, routePath);
          return host.invoke(entry.routeId, { auth: { enabled: false }, body, params, query: {}, headers: {}, method, path: routePath });
        };
        const name = 'Keeper ' + '👩‍💻'.repeat(26) + ' 雪';
        const playerName = 'Player ' + '🪶'.repeat(60) + ' 尾';
        const role = await invoke('POST', '/roles', { name, soul: 'Keep the key.' });
        assert.equal(role.status, 201, JSON.stringify(role.body));
        const player = await invoke('PUT', '/operator-profile', { name: playerName });
        assert.equal(player.status, 200, JSON.stringify(player.body));
        assert.equal((await storage.get('roles')).find(entry => entry.id === role.body.role.id).name, name);
        assert.equal((await storage.get('operatorProfile')).name, playerName);
        const created = await invoke('POST', '/conversations', { roleIds: [role.body.role.id], ...selection });
        assert.equal(created.status, 201, JSON.stringify(created.body));
        const scene = created.body.conversation;
        const body = { content: 'Hosted scene.', idempotencyKey: 'hosted-once' };
        const result = await invoke('POST', '/conversations/:id/turn', body, { id: scene.id });
        assert.equal(result.status, 202, JSON.stringify(result.body));
        assert.deepEqual((await invoke('POST', '/conversations/:id/turn', body, { id: scene.id })).body.turns, result.body.turns);
        await until(async () => (await service.request('burrow-theater', { operation: 'status', conversationId: scene.coreConversationId, turnId: result.body.turns[0].id })).turn.status === 'succeeded');
        const reopened = (await invoke('GET', '/bootstrap')).body;
        assert.equal(reopened.conversations[0].coreConversationId, scene.coreConversationId);
        assert.equal(reopened.roles.find(entry => entry.id === role.body.role.id).name, name);
        assert.equal(reopened.operator.name, playerName);
        assert.equal(result.body.turns[0].speakerId, role.body.role.id);
        const prompt = JSON.stringify(fixture.prompts.at(-1));
        assert.ok(prompt.includes(`Reply only as ${name}.`));
        assert.ok(prompt.includes(playerName));
        // Exercise the authenticated route handler and scoped diagnostic projection
        // against the real child, model fixture and database, without an exporter.
        const { pendingModOperations } = await import(pathToFileURL(path.join(coreRoot, 'src/mod-diagnostics.mjs')));
        const mods = [{...mod, status:'loaded', host}];
        const recent = () => pendingModOperations(mods, mod.id).recent;
        const route = createModRoute({mods, readJsonBody:async req=>req.body});
        const res = {writeHead(status){this.status=status},end(){}};
        await route({req:{method:'POST',body:{phase:'render',status:'error',turnId:result.body.turns[0].id}},res,
          url:new URL('http://fixture/api/mods/burrow-theater/_core/telemetry')});
        assert.equal(res.status,204);
        const browser = recent()[0];
        assert.equal(browser.phase,'browser.render');
        assert.equal(browser.status,'error');
        const phases = recent().filter(row=>row.traceId===browser.traceId).map(row=>row.phase);
        for(const phase of ['host.route','internal.persist','capability.requestModConversationV1','conversation.admission','conversation.provider','conversation.persistence']) assert.ok(phases.includes(phase),JSON.stringify(phases));
        const original = fixture.stores.modConversations.delta;
        fixture.stores.modConversations.delta = async () => { throw new Error('injected-private-detail'); };
        try {
          const failed = await invoke('POST','/conversations/:id/turn',{content:'isolated failure',idempotencyKey:'fail-stream'},{id:scene.id});
          assert.equal(failed.status,202);
          await until(async()=> (await service.request(mod.id,{operation:'status',conversationId:scene.coreConversationId,turnId:failed.body.turns[0].id})).turn.status==='failed');
          const failure = recent().find(row=>row.phase==='conversation.streaming'&&row.status==='error');
          assert.ok(failure && failure.traceId !== browser.traceId);
          assert.ok(recent().some(row=>row.phase==='host.route'&&row.traceId===failure.traceId));
          assert.doesNotMatch(JSON.stringify(recent()),/injected-private-detail|Hosted scene|isolated failure/);
        } finally {fixture.stores.modConversations.delta = original;}
      } finally { await host.close(); }
    });
    assert.deepEqual((await fixture.stores.agents.list()).map(agent => agent.id), ['a']);
  });
