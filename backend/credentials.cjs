'use strict';
// The caller supplies a dedicated, trusted local path outside the web root.
// Never send read()'s return value to the browser, logs, or a child argument.
const fs = require('node:fs');
const path = require('node:path');
const child = require('node:child_process');
const {randomUUID} = require('node:crypto');
const fsp = fs.promises;

const powershell = process.platform === 'win32'
  ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  : '';
const supported = Boolean(powershell && path.isAbsolute(powershell) && fs.existsSync(powershell));
const header = Buffer.from('Clearleaf.DPAPI.v1\0', 'ascii');
const maxBlob = 16384;
const valid = value => typeof value === 'string' && /^[\x21-\x7e]{1,1024}$/.test(value);
const failure = () => Error('credentials');

// Raw bytes travel over private pipes. Windows PowerShell receives a constant
// script, never interpolated input. Do not use the machine-wide DPAPI scope.
function transform(input, encrypt) {
  const script = `
    $ErrorActionPreference = 'Stop'
    $ProgressPreference = 'SilentlyContinue'
    try {
      Add-Type -AssemblyName System.Security
      $scope = [System.Security.Cryptography.DataProtectionScope]::CurrentUser
      $context = [Text.Encoding]::UTF8.GetBytes('Clearleaf.OpenRouter.v1')
      $stream = New-Object System.IO.MemoryStream
      [Console]::OpenStandardInput().CopyTo($stream)
      $bytes = $stream.ToArray()
      $result = [System.Security.Cryptography.ProtectedData]::${encrypt ? 'Protect' : 'Unprotect'}($bytes, $context, $scope)
      $outputPipe = [Console]::OpenStandardOutput()
      $outputPipe.Write($result, 0, $result.Length)
      $outputPipe.Flush()
    } catch {
      exit 1
    } finally {
      if ($bytes) { [Array]::Clear($bytes, 0, $bytes.Length) }
      if ($result) { [Array]::Clear($result, 0, $result.Length) }
      if ($stream) { [Array]::Clear($stream.GetBuffer(), 0, $stream.Length); $stream.Dispose() }
    }
  `;
  return new Promise((resolve, reject) => {
    const proc = child.spawn(powershell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script], {
      windowsHide: true, shell: false, stdio: ['pipe','pipe','ignore'], timeout: 20000
    });
    const chunks = [];
    let length = 0, failed = false;
    const abort = () => { failed = true; proc.kill(); };
    proc.on('error', () => { failed = true; });
    proc.stdin.on('error', abort);
    proc.stdout.on('error', abort);
    proc.stdout.on('data', data => {
      length += data.length;
      if (length > (encrypt ? maxBlob : 1024)) {
        data.fill(0);
        abort();
      } else chunks.push(data);
    });
    proc.once('close', code => {
      if (failed || code !== 0 || !length) reject(failure());
      else resolve(Buffer.concat(chunks, length));
      for (const data of chunks) data.fill(0);
    });
    proc.stdin.end(input);
  });
}

class Credentials {
  #file;
  #tail = Promise.resolve();
  constructor(file) {
    if (typeof file !== 'string' || !path.isAbsolute(file)) throw failure();
    this.#file = file;
  }
  static get supported() { return supported; }
  get supported() { return supported; }
  saved() {
    if (!supported) return false;
    try { return fs.lstatSync(this.#file, {throwIfNoEntry:false})?.isFile() === true; }
    catch { return false; }
  }
  // Serialize rapid saves/clears in call order. No cached plaintext or failed
  // operation is retained on the instance.
  #run(operation) {
    const result = this.#tail.then(operation).catch(() => { throw failure(); });
    this.#tail = result.then(() => {}, () => {});
    return result;
  }
  async #existing() {
    let entry;
    try { entry = await fsp.lstat(this.#file); }
    catch (error) { if (error.code === 'ENOENT') return null; throw failure(); }
    if (!supported || !entry.isFile()) throw failure();
    return entry;
  }
  read() {
    return this.#run(async () => {
      const entry = await this.#existing();
      if (!entry) return '';
      if (entry.size > header.length + maxBlob || entry.size <= header.length) throw failure();
      const contents = await fsp.readFile(this.#file);
      if (!contents.subarray(0, header.length).equals(header)) throw failure();
      const bytes = await transform(contents.subarray(header.length), false);
      try {
        const value = bytes.toString('utf8');
        if (!valid(value)) throw failure();
        return value;
      } finally { bytes.fill(0); }
    });
  }
  save(key) {
    return this.#run(async () => {
      if (!supported || typeof key !== 'string' || !valid(key.trim())) throw failure();
      await this.#existing();
      const bytes = Buffer.from(key.trim());
      let encrypted;
      try { encrypted = await transform(bytes, true); }
      finally { bytes.fill(0); }
      const folder = path.dirname(this.#file);
      await fsp.mkdir(folder, {recursive:true, mode:0o700});
      const tmp = path.join(folder, randomUUID() + '.dpapi.tmp');
      const handle = await fsp.open(tmp, 'wx', 0o600);
      try {
        try {
          await handle.writeFile(Buffer.concat([header, encrypted]));
          await handle.sync();
        } finally { await handle.close(); }
        await fsp.rename(tmp, this.#file);
      } catch {
        await fsp.unlink(tmp).catch(() => {});
        throw failure();
      }
    });
  }
  clear() {
    return this.#run(async () => {
      if (await this.#existing()) await fsp.unlink(this.#file);
    });
  }
}

module.exports = { Credentials };
