// Small JSON files encrypted with a key the operating system keeps (DPAPI on Windows, the login keyring on Linux).
import { safeStorage } from 'electron';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

/** On Linux without a keyring Chromium "encrypts" with a fixed password. That protects nothing, so it does not count. */
export async function canKeepSecrets() {
  if (process.platform === 'linux' && ['basic_text', 'unknown'].includes(safeStorage.getSelectedStorageBackend())) return false;
  return safeStorage.isAsyncEncryptionAvailable().catch(() => false);
}

export function createSecretFile(file, empty) {
  let loading = null;
  let last = Promise.resolve();

  async function read() {
    let sealed;
    try { sealed = await readFile(file); } catch (error) {
      if (error.code === 'ENOENT') return structuredClone(empty);
      throw error;
    }
    // A file that cannot be opened is reported, never replaced: the keyring may only be locked.
    const { result } = await safeStorage.decryptStringAsync(sealed);
    return JSON.parse(result);
  }

  return {
    async load() {
      loading ??= read().catch((error) => { loading = null; throw new Error('The saved secrets could not be opened', { cause: error }); });
      return loading;
    },
    /** `change` edits the data in place. Changes run one after another. */
    async update(change) {
      const run = async () => {
        if (!(await canKeepSecrets())) throw new Error('This system has no keyring to keep secrets in');
        const data = await this.load();
        const before = structuredClone(data);
        const answer = change(data);
        try {
          await mkdir(path.dirname(file), { recursive: true });
          await writeFile(file + '.tmp', await safeStorage.encryptStringAsync(JSON.stringify(data)), { flush: true });
          await rename(file + '.tmp', file);
        } catch (error) { loading = Promise.resolve(before); throw error; }
        return answer;
      };
      const result = last.then(run, run);
      last = result.catch(() => {});
      return result;
    },
  };
}
