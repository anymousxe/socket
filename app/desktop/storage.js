// The interface's saved state: one JSON file, replaced atomically, with the last good copy kept beside it.
import { readFile, open, rename, copyFile, mkdir } from 'node:fs/promises';
import { writeFileSync, renameSync, mkdirSync } from 'node:fs';
import path from 'node:path';

const MAX = 64 * 1024 * 1024;

export function createStorage(dir) {
  const file = path.join(dir, 'socket.json');
  const temp = file + '.tmp';
  const backup = file + '.bak';
  let waiting = null;   // newest JSON not on disk yet
  let writing = null;   // the loop that writes it

  async function readValid(name) {
    try {
      const text = await readFile(name, 'utf8');
      JSON.parse(text);
      return text;
    } catch { return null; }
  }

  async function load() {
    if (waiting !== null) return waiting;
    const text = await readValid(file);
    if (text !== null) {
      await copyFile(file, backup).catch(() => {});
      return text;
    }
    return readValid(backup);
  }

  async function replace(text) {
    await mkdir(dir, { recursive: true });
    const handle = await open(temp, 'w');
    try { await handle.writeFile(text, 'utf8'); await handle.sync(); } finally { await handle.close(); }
    for (let attempt = 0; ; attempt++) {
      try { return await rename(temp, file); } catch (error) {
        // Antivirus and indexers briefly lock files on Windows.
        if (attempt >= 5 || !['EPERM', 'EACCES', 'EBUSY'].includes(error.code)) throw error;
        await new Promise((r) => setTimeout(r, 30 * 2 ** attempt));
      }
    }
  }

  function save(json) {
    if (typeof json !== 'string' || json.length > MAX) throw new TypeError('save: expected a JSON string');
    JSON.parse(json);
    waiting = json;
    writing ??= (async () => {
      try {
        while (waiting !== null) {
          const text = waiting;
          await replace(text);
          if (waiting === text) waiting = null;
        }
      } finally { writing = null; }
    })();
    return writing;
  }

  // Last chance while quitting, when nothing asynchronous will finish.
  function flushSync() {
    if (waiting === null) return;
    const name = file + '.quit';
    mkdirSync(dir, { recursive: true });
    writeFileSync(name, waiting, { encoding: 'utf8', flush: true });
    renameSync(name, file);
    waiting = null;
  }

  return { load, save, flushSync };
}
