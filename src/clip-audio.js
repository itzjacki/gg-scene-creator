/*
 * Audio for exports: one audio track per video clip a shot uses, named after
 * the clip, so the edit gets each clip's sound on its own track to mix. Each
 * track is the clip's audio over the whole shot, in sync with its picture
 * (from the in point plus the shot's clip offset, looping like the video),
 * whether or not the clip is on screen at that moment.
 */
import { Input, UrlSource, ALL_FORMATS, AudioBufferSink, AudioSampleSource, AudioSample, getFirstEncodableAudioCodec } from 'mediabunny';
import { clipPool } from './shots.js';

/**
 * Adds a track to `output` (before output.start()) for each clip of `shot`
 * that has a video file with sound. Returns a function that writes the audio
 * (call it before output.finalize()) and the track names.
 */
export async function addClipAudio(output, shot, clips) {
  const tracks = [];
  for (const i of clipPool(shot.use, clips.length)) {
    const clip = clips[i];
    if (!clip.src || clip.error) continue;
    const input = new Input({ source: new UrlSource(new URL(clip.src, location.href)), formats: ALL_FORMATS });
    try {
      const track = await input.getPrimaryAudioTrack();
      if (!track || !(await track.canDecode())) {
        input.dispose();
        continue;
      }
      const sampleRate = track.sampleRate;
      const channels = Math.min(2, track.numberOfChannels);
      const codec = await getFirstEncodableAudioCodec(['aac', 'opus'], { numberOfChannels: channels, sampleRate, bitrate: 320e3 });
      if (!codec) throw new Error('this browser cannot encode audio');
      const source = new AudioSampleSource({ codec, bitrate: 320e3 });
      const name = `Clip ${String(i + 1).padStart(2, '0')} · ${decodeURIComponent(clip.src.split('/').pop())}`;
      output.addAudioTrack(source, { name });
      tracks.push({ clip, input, track, source, sampleRate, channels, name, codec });
    } catch (err) {
      input.dispose();
      throw new Error(`Audio of clip ${i + 1}: ${err.message}`);
    }
  }

  async function write() {
    for (const t of tracks) {
      try {
        await writeTrack(t, shot);
      } finally {
        t.input.dispose();
      }
    }
  }
  return { tracks, write };
}

async function writeTrack({ clip, track, source, sampleRate: sr, channels }, shot) {
  const n = Math.round(shot.duration * sr);
  const out = Array.from({ length: channels }, () => new Float32Array(n));
  const sink = new AudioBufferSink(track);
  await clip.ready;

  // The stretches of the file that play during the shot, as the picture
  // does: from localTime(clipStart) to the end of the file, then from the in
  // point again.
  const d = clip.video.duration;
  const start = clip.in < d ? clip.in : 0;
  const end = d;
  let pos = clip.localTime(shot.clipStart);
  for (let u = 0; u < shot.duration - 1e-6; ) {
    const len = Math.min(shot.duration - u, end - pos);
    if (len <= 1e-6) {
      pos = start;
      continue;
    }
    for await (const { buffer, timestamp } of sink.buffers(pos, pos + len)) {
      const ch = Array.from({ length: channels }, (_, c) => buffer.getChannelData(Math.min(c, buffer.numberOfChannels - 1)));
      for (let j = 0; j < buffer.length; j++) {
        const ft = timestamp + j / buffer.sampleRate;
        if (ft < pos || ft >= pos + len) continue;
        const oi = Math.round((ft - pos + u) * sr);
        if (oi < 0 || oi >= n) continue;
        for (let c = 0; c < channels; c++) out[c][oi] = ch[c][j];
      }
    }
    u += len;
    pos = start;
  }

  // Feed it to the encoder a second at a time.
  for (let f = 0; f < n; f += sr) {
    const m = Math.min(sr, n - f);
    const data = new Float32Array(m * channels);
    for (let c = 0; c < channels; c++) data.set(out[c].subarray(f, f + m), c * m);
    const sample = new AudioSample({ data, format: 'f32-planar', numberOfChannels: channels, sampleRate: sr, timestamp: f / sr });
    await source.add(sample);
    sample.close();
  }
  source.close();
}
