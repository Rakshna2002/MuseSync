// Creates a short synthetic test track (WAV) and an HTML page that plays it
// through a browser so the Windows media session and system audio are active.
// Usage: node scripts/make-test-audio.mjs [outDir]
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const outDir = process.argv[2] || join(tmpdir(), "musesync-test");
mkdirSync(outDir, { recursive: true });

const rate = 44100;
const seconds = 45;
const n = rate * seconds;
const samples = new Float32Array(n);
const beatEvery = 0.5;
const bassNotes = [55, 65.41, 49, 73.42, 55, 82.41, 61.74, 55];
const leadNotes = [440, 523.25, 659.25, 587.33, 493.88, 659.25, 523.25, 440];
let rng = 123456789;
const noise = () => {
  rng = (rng * 1103515245 + 12345) & 0x7fffffff;
  return (rng / 0x7fffffff) * 2 - 1;
};
for (let i = 0; i < n; i++) {
  const t = i / rate;
  const beatIndex = Math.floor(t / beatEvery);
  const beatPhase = t - beatIndex * beatEvery;
  const bassEnv = Math.exp(-beatPhase * 5.5);
  const bassFreq = bassNotes[beatIndex % bassNotes.length];
  const bass = Math.sin(2 * Math.PI * bassFreq * t) * 0.45 * bassEnv;
  const bass2 = Math.sin(2 * Math.PI * bassFreq * 2 * t) * 0.12 * bassEnv;
  const leadFreq = leadNotes[Math.floor(t / 2) % leadNotes.length];
  const lead = Math.sin(2 * Math.PI * leadFreq * t) * 0.1 * (0.6 + 0.4 * Math.sin(t * 2.2));
  const pad = Math.sin(2 * Math.PI * 220 * t) * 0.05 + Math.sin(2 * Math.PI * 330 * t) * 0.04;
  const hatEnv = Math.exp(-((beatPhase + beatEvery / 2) % beatEvery) * 60);
  const hat = noise() * 0.22 * hatEnv;
  const fade = Math.min(1, t / 0.05, (seconds - t) / 0.2);
  samples[i] = (bass + bass2 + lead + pad + hat) * fade * 0.85;
}

const dataBytes = n * 2;
const buf = Buffer.alloc(44 + dataBytes);
buf.write("RIFF", 0);
buf.writeUInt32LE(36 + dataBytes, 4);
buf.write("WAVE", 8);
buf.write("fmt ", 12);
buf.writeUInt32LE(16, 16);
buf.writeUInt16LE(1, 20);
buf.writeUInt16LE(1, 22);
buf.writeUInt32LE(rate, 24);
buf.writeUInt32LE(rate * 2, 28);
buf.writeUInt16LE(2, 32);
buf.writeUInt16LE(16, 34);
buf.write("data", 36);
buf.writeUInt32LE(dataBytes, 40);
for (let i = 0; i < n; i++) {
  const v = Math.max(-1, Math.min(1, samples[i]));
  buf.writeInt16LE(Math.round(v * 32767), 44 + i * 2);
}
writeFileSync(join(outDir, "muse-test-track.wav"), buf);

// 1x1 transparent PNG artwork data URL is not allowed by MediaMetadata (needs an image);
// use a small inline SVG data URL.
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#d92b5a"/><stop offset="1" stop-color="#1fb98a"/></linearGradient></defs><rect width="256" height="256" fill="url(#g)"/><circle cx="128" cy="128" r="60" fill="#f6d34a"/></svg>`;
const artUrl = `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;

const html = `<!doctype html>
<html><head><meta charset="utf-8"><title>Muse Test Track</title></head>
<body style="background:#111;color:#eee;font-family:sans-serif">
<h1 id="h">Muse Test Track</h1>
<audio id="a" src="muse-test-track.wav" autoplay></audio>
<script>
const a = document.getElementById('a');
a.volume = 0.9;
navigator.mediaSession.metadata = new MediaMetadata({
  title: 'Muse Test Track', artist: 'MuseSync Test', album: 'Test Album',
  artwork: [{ src: '${artUrl}', sizes: '256x256', type: 'image/svg+xml' }]
});
navigator.mediaSession.playbackState = 'playing';
a.addEventListener('ended', () => { a.currentTime = 0; a.play(); });
</script>
</body></html>`;
writeFileSync(join(outDir, "test-page.html"), html);
console.log("wrote", join(outDir, "muse-test-track.wav"), "and test-page.html");
