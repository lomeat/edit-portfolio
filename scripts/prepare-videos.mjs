import { createHash, randomUUID } from 'node:crypto';
import { closeSync, createReadStream, openSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { discoverVideoSources } from './discover-videos.mjs';
import { MAX_WEB_VIDEO_BYTES, nextSizeLimitedCrf } from './video-size-limit.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sourceDirectory = path.join(root, 'public/videos');
const outputDirectory = path.join(sourceDirectory, 'web');
const manifestPath = path.join(outputDirectory, 'manifest.json');
const lockPath = path.join(os.tmpdir(), `reels-prepare-${createHash('sha256').update(root).digest('hex').slice(0, 20)}.lock`);
for (let attempt = 0; attempt < 2; attempt++) {
  try {
    const descriptor = openSync(lockPath, 'wx');
    writeFileSync(descriptor, String(process.pid));
    closeSync(descriptor);
    process.on('exit', () => { try { unlinkSync(lockPath); } catch {} });
    break;
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    const pid = Number(readFileSync(lockPath, 'utf8'));
    let running = true;
    if (Number.isInteger(pid) && pid > 0) {
      try { process.kill(pid, 0); }
      catch (probeError) { if (probeError.code === 'ESRCH') running = false; }
    }
    if (running || attempt === 1) throw new Error('Подготовка видео уже запущена для этого проекта');
    try { unlinkSync(lockPath); } catch (removeError) { if (removeError.code !== 'ENOENT') throw removeError; }
  }
}
const sources = await discoverVideoSources(root);
const encoding = {
  version: 1,
  videoCodec: 'libx264',
  preset: 'veryfast',
  crf: 21,
  maxrate: '6M',
  bufsize: '12M',
  filter: 'scale=w=1080:h=1920:force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1',
  pixelFormat: 'yuv420p',
  audioCodec: 'copy',
  faststart: true,
};

async function sha256(filename) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(filename)) hash.update(chunk);
  return hash.digest('hex');
}

function probe(filename) {
  return JSON.parse(execFileSync('ffprobe', [
    '-v', 'error', '-show_format', '-show_streams', '-of', 'json', filename,
  ], { encoding: 'utf8' }));
}

async function readManifest() {
  try { return JSON.parse(await readFile(manifestPath, 'utf8')); }
  catch (error) {
    if (error.code === 'ENOENT') return { encoding, videos: [] };
    throw error;
  }
}

function directFilename(filename) {
  return typeof filename === 'string' && filename !== '.' && filename !== '..' && path.basename(filename) === filename;
}

await mkdir(outputDirectory, { recursive: true });
const previous = await readManifest();
const videos = new Map();
const failures = [];
// Keep accepted, unprocessed files visible while a large batch is running.
for (const video of previous.videos) {
  if (!directFilename(video.output)) continue;
  try {
    if (await sha256(path.join(outputDirectory, video.output)) === video.outputSha256) {
      videos.set(video.id, JSON.stringify(previous.encoding) === JSON.stringify(encoding)
        ? video
        : { ...video, encoding: video.encoding ?? previous.encoding });
    }
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
}

async function checkpoint() {
  const ordered = sources.map(source => videos.get(source.id)).filter(Boolean);
  const temporary = `${manifestPath}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, JSON.stringify({ encoding, videos: ordered }, null, 2) + '\n');
    await rename(temporary, manifestPath);
  } finally { await rm(temporary, { force: true }); }
}

for (const entry of sources) {
  const temporaryPath = path.join(outputDirectory, `${entry.id}.preparing.mp4`);
  let stagedAudio;
  try {
    if (!directFilename(entry.source) || !directFilename(entry.output) || !/^[a-zA-Z0-9_-]+$/.test(entry.id)) {
      throw new Error('В реестре разрешены только прямые имена файлов и безопасный ID');
    }
    const sourcePath = path.join(sourceDirectory, entry.source);
    const outputPath = path.join(outputDirectory, entry.output);
    const oldEntry = videos.get(entry.id);
    let inputHash;
    try { inputHash = await sha256(sourcePath); }
    catch (error) {
      if (error.code !== 'ENOENT' || !oldEntry) throw error;
      if (oldEntry.outputBytes >= MAX_WEB_VIDEO_BYTES) throw new Error('Для уменьшения веб-копии до 50 МБ нужен исходник');
      await prepareAudio(outputPath, oldEntry.outputSha256);
      console.log(`Original missing; retained prepared: ${entry.id}`);
      continue;
    }
    const sameEncoding = JSON.stringify(oldEntry?.encoding ?? previous.encoding) === JSON.stringify(encoding);
    if (sameEncoding && oldEntry?.sourceSha256 === inputHash && oldEntry.output === entry.output && oldEntry.outputBytes < MAX_WEB_VIDEO_BYTES) {
      await prepareAudio(outputPath, oldEntry.outputSha256);
      videos.set(entry.id, { ...oldEntry, source: entry.source });
      await checkpoint();
      console.log(`Unchanged: ${entry.id}`);
      continue;
    }

    const original = probe(sourcePath);
    const originalVideo = original.streams.find(stream => stream.codec_type === 'video');
    const originalAudio = original.streams.find(stream => stream.codec_type === 'audio');
    const duration = Number(original.format.duration);
    if (!originalVideo || !Number.isFinite(duration) || duration <= 0) {
      throw new Error('Файл не содержит видео с определяемой длительностью');
    }
    console.log(`Preparing: ${entry.id} (${entry.source})`);
    const audioInput = originalAudio ? [] : ['-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000'];
    const audioMap = originalAudio ? '0:a:0' : '1:a:0';
    const audioOptions = originalAudio?.codec_name === 'aac'
      ? ['-c:a', 'copy']
      : ['-c:a', 'aac', '-b:a', '160k'];
    let appliedCrf = encoding.crf;
    // A matching oversized prior encode is already a measured default-profile pass.
    if (sameEncoding && oldEntry?.sourceSha256 === inputHash && oldEntry.outputBytes >= MAX_WEB_VIDEO_BYTES) {
      appliedCrf = nextSizeLimitedCrf(oldEntry.appliedCrf ?? encoding.crf, oldEntry.outputBytes);
    }
    while (true) {
      execFileSync('ffmpeg', [
        '-hide_banner', '-loglevel', 'warning', '-nostats', '-nostdin', '-y', '-i', sourcePath,
        ...audioInput, '-map', '0:v:0', '-map', audioMap,
        '-c:v', encoding.videoCodec, '-preset', encoding.preset, '-crf', String(appliedCrf),
        '-maxrate', encoding.maxrate, '-bufsize', encoding.bufsize,
        '-vf', encoding.filter, '-pix_fmt', encoding.pixelFormat, '-threads', '4',
        '-fps_mode', 'passthrough', ...audioOptions,
        ...(!originalAudio ? ['-t', String(duration)] : []),
        '-movflags', '+faststart', '-map_metadata', '0', temporaryPath,
      ], { stdio: 'inherit' });
      const bytes = (await stat(temporaryPath)).size;
      if (bytes < MAX_WEB_VIDEO_BYTES) break;
      const nextCrf = nextSizeLimitedCrf(appliedCrf, bytes);
      console.log(`Size limit: ${entry.id} ${bytes} bytes, CRF ${appliedCrf} → ${nextCrf}`);
      appliedCrf = nextCrf;
    }
    if (await sha256(sourcePath) !== inputHash) throw new Error('Исходник изменился во время подготовки');
    const output = probe(temporaryPath);
    const outputVideo = output.streams.find(stream => stream.codec_type === 'video');
    const outputAudio = output.streams.find(stream => stream.codec_type === 'audio');
    if (!outputVideo || outputAudio?.codec_name !== 'aac' || Math.abs(duration - Number(output.format.duration)) > 0.1) {
      throw new Error('Результат не прошёл проверку длительности и аудио');
    }
    const outputSha256 = await sha256(temporaryPath);
    stagedAudio = await prepareAudio(temporaryPath, outputSha256);
    const finalAudio = audioFilename(outputPath, outputSha256);
    await rename(stagedAudio, finalAudio);
    stagedAudio = undefined;
    await rename(temporaryPath, outputPath);
    videos.set(entry.id, {
      ...entry,
      src: `/videos/web/${entry.output}`,
      sourceSha256: inputHash,
      outputSha256,
      sourceBytes: (await stat(sourcePath)).size,
      outputBytes: (await stat(outputPath)).size,
      appliedCrf,
      sourceDuration: duration,
      outputDuration: Number(output.format.duration),
      width: outputVideo.width,
      height: outputVideo.height,
      audioCodec: outputAudio.codec_name,
      audioPreparation: !originalAudio ? 'silent' : originalAudio.codec_name === 'aac' ? 'copy' : 'aac',
    });
    await checkpoint();
    console.log(`Ready: ${entry.id} (${videos.get(entry.id).outputBytes} bytes)`);
  } catch (error) {
    failures.push(entry.id);
    console.error(`Failed: ${entry.id}: ${error.message}`);
  } finally {
    await rm(temporaryPath, { force: true });
    if (stagedAudio) await rm(stagedAudio, { force: true });
  }
}
await checkpoint();
console.log(`Prepared ${videos.size} videos; originals preserved. Manifest: public/videos/web/manifest.json`);
if (failures.length) {
  console.error(`Не подготовлены: ${failures.join(', ')}. Готовые работы сохранены.`);
  process.exitCode = 1;
}

function audioFilename(videoPath, hash) {
  return videoPath.replace(/\.mp4$/i, `.${hash.slice(0, 12)}.m4a`);
}

async function prepareAudio(videoPath, hash) {
  const audioPath = audioFilename(videoPath, hash);
  try { if ((await stat(audioPath)).size > 0) return audioPath; }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const temporary = `${audioPath}.preparing.m4a`;
  try {
    execFileSync('ffmpeg', ['-v', 'error', '-nostdin', '-y', '-i', videoPath,
      '-map', '0:a:0', '-c:a', 'copy', '-movflags', '+faststart', temporary], { stdio: 'inherit' });
    await rename(temporary, audioPath);
    return audioPath;
  } finally {
    await rm(temporary, { force: true });
  }
}
