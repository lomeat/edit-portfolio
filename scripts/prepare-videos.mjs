import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sourceDirectory = path.join(root, 'public/videos');
const outputDirectory = path.join(sourceDirectory, 'web');
const sources = JSON.parse(await readFile(path.join(root, 'scripts/video-sources.json'), 'utf8'));
const manifestPath = path.join(outputDirectory, 'manifest.json');
const encoding = {
  version: 1,
  videoCodec: 'libx264',
  preset: 'veryfast',
  crf: 21,
  maxrate: '6M',
  bufsize: '12M',
  filter: "scale=w=1080:h=1920:force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1",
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

await mkdir(outputDirectory, { recursive: true });
const previous = await readManifest();
const videos = [];
for (const entry of sources) {
  if (path.basename(entry.source) !== entry.source || path.basename(entry.output) !== entry.output) {
    throw new Error(`Only direct source/output filenames are allowed: ${entry.id}`);
  }
  const sourcePath = path.join(sourceDirectory, entry.source);
  const outputPath = path.join(outputDirectory, entry.output);
  const inputHash = await sha256(sourcePath);
  const oldEntry = previous.videos.find((item) => item.id === entry.id);
  let reusable = false;
  if (JSON.stringify(previous.encoding) === JSON.stringify(encoding)
      && oldEntry?.sourceSha256 === inputHash && oldEntry.output === entry.output) {
    try { reusable = await sha256(outputPath) === oldEntry.outputSha256; }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  if (reusable) {
    await prepareAudio(outputPath, oldEntry.outputSha256);
    console.log(`Unchanged: ${entry.id}`);
    videos.push(oldEntry);
    continue;
  }
  const original = probe(sourcePath);
  const originalVideo = original.streams.find((stream) => stream.codec_type === 'video');
  const originalAudio = original.streams.find((stream) => stream.codec_type === 'audio');
  if (!originalVideo || originalAudio?.codec_name !== 'aac') {
    throw new Error(`${entry.id}: expected video with AAC audio; review the source before preparing it`);
  }
  const temporaryPath = path.join(outputDirectory, `${entry.id}.preparing.mp4`);
  console.log(`Preparing: ${entry.id}`);
  try {
    execFileSync('ffmpeg', [
      '-hide_banner', '-loglevel', 'warning', '-nostats', '-y', '-i', sourcePath,
      '-map', '0:v:0', '-map', '0:a:0',
      '-c:v', encoding.videoCodec, '-preset', encoding.preset, '-crf', String(encoding.crf),
      '-maxrate', encoding.maxrate, '-bufsize', encoding.bufsize,
      '-vf', encoding.filter, '-pix_fmt', encoding.pixelFormat, '-threads', '4',
      '-fps_mode', 'passthrough', '-c:a', encoding.audioCodec,
      '-movflags', '+faststart', '-map_metadata', '0', temporaryPath,
    ], { stdio: 'inherit' });
    if (await sha256(sourcePath) !== inputHash) throw new Error(`${entry.id}: source changed while encoding`);
    const output = probe(temporaryPath);
    const outputVideo = output.streams.find((stream) => stream.codec_type === 'video');
    if (Math.abs(Number(original.format.duration) - Number(output.format.duration)) > 0.1) {
      throw new Error(`${entry.id}: unexpected duration change; output not accepted`);
    }
    await rename(temporaryPath, outputPath);
    const outputSha256 = await sha256(outputPath);
    await prepareAudio(outputPath, outputSha256);
    videos.push({
      ...entry,
      src: `/videos/web/${entry.output}`,
      sourceSha256: inputHash,
      outputSha256,
      sourceBytes: (await stat(sourcePath)).size,
      outputBytes: (await stat(outputPath)).size,
      sourceDuration: Number(original.format.duration),
      outputDuration: Number(output.format.duration),
      width: outputVideo.width,
      height: outputVideo.height,
      audioCodec: originalAudio.codec_name,
    });
    // Checkpoint only entries accepted with these settings. Keeping unprocessed
    // entries here would incorrectly label old encodes after a settings change.
    await writeFile(manifestPath, JSON.stringify({ encoding, videos }, null, 2) + '\n');
    console.log(`Ready: ${entry.id} (${videos.at(-1).outputBytes} bytes)`);
  } finally {
    await rm(temporaryPath, { force: true });
  }
}
await writeFile(manifestPath, JSON.stringify({ encoding, videos }, null, 2) + '\n');
console.log(`Prepared ${videos.length} videos; originals preserved. Manifest: public/videos/web/manifest.json`);

async function prepareAudio(videoPath, hash) {
  const audioPath = videoPath.replace(/\.mp4$/i, `.${hash.slice(0, 12)}.m4a`);
  try { if ((await stat(audioPath)).size > 0) return; }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const temporary = `${audioPath}.preparing.m4a`;
  try {
    execFileSync('ffmpeg', ['-v', 'error', '-nostdin', '-y', '-i', videoPath,
      '-map', '0:a:0', '-c:a', 'copy', '-movflags', '+faststart', temporary], { stdio: 'inherit' });
    await rename(temporary, audioPath);
  } finally {
    await rm(temporary, { force: true });
  }
}
