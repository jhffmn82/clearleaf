'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const child = require('node:child_process');
const {Credentials} = require('../backend/credentials.cjs');

function setup(t) {
  const root = path.resolve(__dirname, '..', 'work');
  fs.mkdirSync(root, {recursive:true});
  const dir = fs.mkdtempSync(path.join(root,'credentials-test-'));
  const file = path.join(dir, 'openrouter.dpapi');
  t.after(() => {
    fs.rmSync(dir, {recursive:true,force:true});
    try { fs.rmdirSync(root); } catch {}
  });
  return {dir,file,store:new Credentials(file)};
}

const fake = 'unit-test-dummy-credential.alpha';
const windows = {skip:!Credentials.supported};

test('empty storage, strict inputs and idempotent clearing', async t => {
  const {store,dir} = setup(t);
  assert.equal(store.supported, Credentials.supported);
  assert.throws(() => new Credentials('relative/path'), /^Error: credentials$/);
  assert.equal(store.saved(),false);
  assert.equal(await store.read(),'');
  await store.clear();
  for (const input of ['', '  ', 'abc\ndef', 'tab\there', '\0abc', null, {}, 'x'.repeat(1025)]) {
    await assert.rejects(store.save(input), /^Error: credentials$/);
  }
  if (!store.supported) await assert.rejects(store.save(fake), /^Error: credentials$/);
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('Windows DPAPI round trip, no plaintext files, command arguments or inherited stdio', windows, async t => {
  const {file,dir,store} = setup(t);
  const original = child.spawn;
  let calls = 0;
  t.mock.method(child,'spawn', (exe, args, opts) => {
    calls++;
    assert.ok(path.isAbsolute(exe));
    assert.match(exe, /\\WindowsPowerShell\\v1\.0\\powershell\.exe$/i);
    assert.equal([exe,...args].join(' ').includes(fake),false);
    assert.match(args.at(-1), /::CurrentUser/);
    assert.equal(opts.windowsHide,true);
    assert.equal(opts.shell,false);
    assert.equal(opts.env,undefined);
    assert.deepEqual(opts.stdio,['pipe','pipe','ignore']);
    return original(exe,args,opts);
  });
  await store.save(' '+fake+' ');
  assert.equal(store.saved(),true);
  const protectedBytes = fs.readFileSync(file);
  for (const plain of [Buffer.from(fake),Buffer.from(fake,'utf16le'),Buffer.from(Buffer.from(fake).toString('base64'))]) {
    assert.equal(protectedBytes.includes(plain),false);
  }
  assert.deepEqual(fs.readdirSync(dir), [path.basename(file)]);
  assert.equal(await new Credentials(file).read(),fake);
  assert.equal(calls,2);
  const changed = fake+'-changed';
  const save = store.save(changed);
  const read = store.read();
  await save;
  assert.equal(await read,changed);
  assert.notDeepEqual(fs.readFileSync(file),protectedBytes);
  const clear = store.clear();
  const absent = store.read();
  await clear;
  assert.equal(await absent,'');
  assert.equal(store.saved(),false);
  await store.clear();
  assert.deepEqual(fs.readdirSync(dir),[]);
});

test('damaged ciphertext rejects, failed replacement preserves existing file and hides errors', windows, async t => {
  const {file,dir,store} = setup(t);
  await store.save(fake);
  const bytes = fs.readFileSync(file);
  const mock = t.mock.method(child, 'spawn', () => { throw Error('simulated '+fake); });
  await assert.rejects(store.save(fake+'-new'), /^Error: credentials$/);
  mock.mock.restore();
  assert.deepEqual(fs.readFileSync(file),bytes);
  assert.equal(fs.readdirSync(dir).length,1);
  bytes[bytes.length-1] ^= 1;
  fs.writeFileSync(file,bytes);
  await assert.rejects(store.read(), /^Error: credentials$/);
  fs.writeFileSync(file,'not a valid credential envelope');
  await assert.rejects(store.read(), /^Error: credentials$/);
  await store.clear();
  assert.equal(await store.read(),'');
});
