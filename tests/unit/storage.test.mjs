import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Storage, MemoryBackend } from '../../src/io/storage.js';

test('saves can be created, listed, overwritten, renamed and deleted', () => {
  const s = new Storage(new MemoryBackend());
  assert.deepEqual(s.listSaves(), []);
  const id = s.saveContraption({ name: 'Car', fileText: '{"a":1}', parts: 3 });
  assert.ok(id);
  assert.equal(s.listSaves().length, 1);
  assert.equal(s.loadSave(id), '{"a":1}');
  assert.equal(s.saveContraption({ id, name: 'Car v2', fileText: '{"a":2}' }), id);
  assert.equal(s.listSaves().length, 1);
  assert.equal(s.listSaves()[0].name, 'Car v2');
  assert.equal(s.loadSave(id), '{"a":2}');
  const id2 = s.saveContraption({ name: 'Bridge', fileText: '{}' });
  assert.notEqual(id2, id);
  assert.equal(s.listSaves().length, 2);
  assert.ok(s.renameSave(id2, 'Big Bridge'));
  assert.ok(s.listSaves().some((x) => x.name === 'Big Bridge'));
  s.deleteSave(id);
  assert.equal(s.listSaves().length, 1);
  assert.equal(s.loadSave(id), null);
});

test('a full storage returns null instead of throwing', () => {
  const backend = new MemoryBackend();
  backend.setItem = () => { throw new Error('QuotaExceededError'); };
  const s = new Storage(backend);
  assert.equal(s.saveContraption({ name: 'x', fileText: '{}' }), null);
  assert.equal(s.autosave({ file: '{}' }), false);
});

test('progress keeps the best time', () => {
  const s = new Storage(new MemoryBackend());
  assert.equal(s.isComplete('first-drive'), false);
  s.markComplete('first-drive', 12.345);
  s.markComplete('first-drive', 20);
  assert.equal(s.progress().completed['first-drive'].best, 12.35);
  s.markComplete('first-drive', 9.9);
  assert.equal(s.progress().completed['first-drive'].best, 9.9);
  assert.ok(s.isComplete('first-drive'));
});

test('settings merge with defaults; autosave and attempts round-trip', () => {
  const s = new Storage(new MemoryBackend());
  assert.deepEqual(s.loadSettings({ snap: true, sound: true }), { snap: true, sound: true });
  s.saveSettings({ snap: false });
  assert.deepEqual(s.loadSettings({ snap: true, sound: true }), { snap: false, sound: true });
  s.autosave({ file: 'F', camera: { x: 1 } });
  assert.deepEqual(s.loadAutosave(), { file: 'F', camera: { x: 1 } });
  s.saveChallengeAttempt('gap', 'T');
  assert.equal(s.loadChallengeAttempt('gap'), 'T');
});

test('corrupt JSON in storage falls back safely', () => {
  const b = new MemoryBackend();
  b.setItem('ssb2d.saves', '{broken');
  b.setItem('ssb2d.settings', 'nope');
  const s = new Storage(b);
  assert.deepEqual(s.listSaves(), []);
  assert.deepEqual(s.loadSettings({ a: 1 }), { a: 1 });
});
