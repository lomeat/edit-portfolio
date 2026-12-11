import { createHash } from 'node:crypto';
import { open, readFile, unlink } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

export async function acquireMediaLock(root) {
  const filename = path.join(os.tmpdir(), `reels-prepare-${createHash('sha256').update(path.resolve(root)).digest('hex').slice(0, 20)}.lock`);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const handle = await open(filename, 'wx');
      await handle.writeFile(String(process.pid));
      await handle.close();
      const release = async () => { try { await unlink(filename); } catch (error) { if (error.code !== 'ENOENT') throw error; } };
      return release;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const pid = Number(await readFile(filename, 'utf8'));
      let running = true;
      if (Number.isInteger(pid) && pid > 0) {
        try { process.kill(pid, 0); } catch (probeError) { if (probeError.code === 'ESRCH') running = false; }
      }
      if (running || attempt === 1) throw new Error('Подготовка видео уже запущена для этого проекта');
      await unlink(filename);
    }
  }
}
