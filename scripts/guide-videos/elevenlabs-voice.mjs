#!/usr/bin/env node
// Narration (and optionally background music) for a tutorial video from ElevenLabs.
//
//   set -a; . ~/ops/secrets/elevenlabs.env; set +a        # ELEVENLABS_API_KEY, never printed or stored
//   node scripts/guide-videos/elevenlabs-voice.mjs <video-id> [--voice <voiceId>] [--model eleven_v4] [--music] [--only 3,7]
//
// One TTS call per segment of voiceover.json[<id>] (with the neighbouring lines as context, so the
// reading flows), so every caption's timing is exact without speech alignment. Writes
//   voice/<id>.m4a   all segments end to end (a short pause between them)
//   voice/<id>.json  { id, source, segments: [{ start, end }] }   (what run.mjs reads)
//   voice/<id>-music.mp3  with --music: an instrumental bed for run.mjs (looped under the voice)
// --only re-records just those segment numbers (cached clips of the others are reused).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const API = 'https://api.elevenlabs.io/v1';
// "Tuyết – Southern Vietnamese Storyteller": female, Southern accent, calm educational reading.
const DEFAULT_VOICE = 'xjyQliDr4k3i3iSr1wSb';
const GAP = 0.35; // seconds of silence after each segment

function parseArgs(argv) {
  const args = { id: '', voice: DEFAULT_VOICE, model: 'eleven_v4', music: false, only: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--voice') args.voice = argv[++i];
    else if (arg === '--model') args.model = argv[++i];
    else if (arg === '--music') args.music = true;
    else if (arg === '--only') args.only = new Set(argv[++i].split(',').map(Number));
    else if (!args.id) args.id = arg;
    else throw new Error(`Unknown argument ${arg}`);
  }
  if (!/^[a-z0-9-]+$/.test(args.id)) throw new Error('usage: elevenlabs-voice.mjs <video-id> [--music]');
  return args;
}

function apiKey() {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) throw new Error('ELEVENLABS_API_KEY is not set (set -a; . ~/ops/secrets/elevenlabs.env; set +a)');
  return key;
}

async function post(path, body) {
  for (let attempt = 1; ; attempt += 1) {
    const response = await fetch(`${API}${path}`, {
      method: 'POST',
      headers: { 'xi-api-key': apiKey(), 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
      body: JSON.stringify(body),
    });
    if (response.ok) return Buffer.from(await response.arrayBuffer());
    const detail = (await response.text()).slice(0, 300);
    if ((response.status === 429 || response.status >= 500) && attempt < 4) {
      await new Promise((r) => setTimeout(r, 1500 * attempt));
      continue;
    }
    throw new Error(`ElevenLabs ${path.split('?')[0]} → ${response.status}: ${detail}`);
  }
}

const seconds = (file) =>
  Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString().trim());

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const texts = JSON.parse(readFileSync(join(here, 'voiceover.json'), 'utf8'))[args.id];
  if (!Array.isArray(texts) || !texts.length) throw new Error(`voiceover.json has no lines for ${args.id}`);
  const work = join(tmpdir(), `lvt-voice-${args.id}`);
  mkdirSync(work, { recursive: true });

  const clips = [];
  for (const [index, text] of texts.entries()) {
    const clip = join(work, `${String(index).padStart(2, '0')}.mp3`);
    if (!existsSync(clip) || !args.only || args.only.has(index)) {
      const audio = await post(`/text-to-speech/${args.voice}?output_format=mp3_44100_128`, {
        text,
        model_id: args.model,
        language_code: 'vi',
        previous_text: texts[index - 1] || undefined,
        next_text: texts[index + 1] || undefined,
        voice_settings: { stability: 0.55, similarity_boost: 0.8, style: 0.15, use_speaker_boost: true },
      });
      writeFileSync(clip, audio);
      console.log(`  đoạn ${String(index).padStart(2, '0')}  ${text.length} ký tự`);
    }
    clips.push(clip);
  }

  // Trim the clip's own leading/trailing silence, then lay the segments end to end with a pause.
  const segments = [];
  const pieces = [];
  let at = 0;
  for (const [index, clip] of clips.entries()) {
    const trimmed = join(work, `t${String(index).padStart(2, '0')}.wav`);
    execFileSync('ffmpeg', [
      '-y', '-loglevel', 'error', '-i', clip, '-ac', '1', '-ar', '48000',
      '-af', 'silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.05,areverse,silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.08,areverse',
      trimmed,
    ]);
    const length = seconds(trimmed);
    segments.push({ start: Math.round(at * 1000) / 1000, end: Math.round((at + length) * 1000) / 1000 });
    pieces.push(trimmed);
    at += length + GAP;
  }
  const silence = join(work, 'gap.wav');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `anullsrc=r=48000:cl=mono`, '-t', String(GAP), silence]);
  const list = join(work, 'list.txt');
  writeFileSync(list, pieces.flatMap((file) => [`file '${file}'`, `file '${silence}'`]).join('\n'));
  const out = join(here, 'voice', `${args.id}.m4a`);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11', '-c:a', 'aac', '-b:a', '96k', out]);
  writeFileSync(
    join(here, 'voice', `${args.id}.json`),
    `${JSON.stringify({ id: args.id, source: `ElevenLabs ${args.model} · voice ${args.voice}`, aligned: 'per-segment TTS', segments }, null, 2)}\n`,
  );
  console.log(`✓ ${args.id}: ${segments.length} đoạn, ${at.toFixed(1)} s → voice/${args.id}.m4a`);

  if (args.music) {
    const length = Math.min(300, Math.ceil(at + 30));
    const audio = await post('/music?output_format=mp3_44100_128', {
      prompt:
        'Gentle, warm instrumental background music for a school software tutorial video: soft acoustic guitar and light piano, ' +
        'calm and positive, steady slow tempo around 90 BPM, no vocals, no drums build-ups, unobtrusive under a narrator.',
      music_length_ms: length * 1000,
      force_instrumental: true,
    });
    const musicFile = join(here, 'voice', `${args.id}-music.mp3`);
    writeFileSync(musicFile, audio);
    console.log(`✓ nhạc nền ${seconds(musicFile).toFixed(0)} s → voice/${args.id}-music.mp3`);
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
