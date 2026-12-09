// Theater-only regression probes; no Core source or deployed settings are changed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { theaterFixture, mockCore } from './helpers/theater-fixture.mjs';

test('Theater routes persist complete profile and role prompt contents beyond the former editor caps', async t => {
  const f = await theaterFixture(t, mockCore());
  const profile = `Player context\n${'p'.repeat(24007)}`;
  const soul = `# SOUL\n${'🧪'.repeat(24007)}`;
  const savedProfile = await f.invoke('PUT', '/operator-profile', { name: 'Player', profile });
  assert.equal(savedProfile.status, 200);
  assert.equal(savedProfile.body.operatorProfile.profile, profile);
  const savedRole = await f.invoke('PUT', '/roles/:id', { soul }, 'house-goblin');
  assert.equal(savedRole.status, 200);
  assert.equal(savedRole.body.role.soul, soul);
  const bootstrap = (await f.invoke('GET', '/bootstrap')).body;
  assert.equal(bootstrap.operatorProfile.profile, profile);
  assert.equal(bootstrap.roles.find(role => role.id === 'house-goblin').soul, soul);
  assert.equal(f.settings.get('operatorProfile').profile, profile);
  assert.equal(f.settings.get('roles').find(role => role.id === 'house-goblin').soul, soul);
});

test('migration guide minimum Core version matches the actual manifest', async () => {
  const manifest = JSON.parse(await readFile(new URL('../burrow.mod.json', import.meta.url), 'utf8'));
  const guide = await readFile(new URL('../docs/shared-core-migration.md', import.meta.url), 'utf8');
  const declared = guide.match(/\*\*Minimum Core: Development ([0-9.]+)\*\*/)?.[1];
  assert.equal(declared, manifest.minCoreVersion);
});
