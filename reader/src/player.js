import { SAMPLE_RATE } from './speech.js';

const AHEAD = 6; // sentences to prepare in advance
const KEEP_BEHIND = 3;

function wavUrl(samples) {
  const buf = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buf);
  const str = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); str(8, 'WAVEfmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, SAMPLE_RATE, true); v.setUint32(28, SAMPLE_RATE * 2, true);
  v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i])) * 32767, true);
  return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
}

/** Plays chunks in order, generating ahead. Events: word(index), state({playing, waiting}), progress, error, end. */
export class Player {
  constructor(on) {
    this.on = on;
    this.audio = new Audio();
    this.audio.preservesPitch = true;
    this.worker = new Worker(new URL('./voice.worker.js', import.meta.url), { type: 'module' });
    this.worker.onmessage = ({ data }) => this.#receive(data);
    this.worker.onerror = (e) => this.#fail(e.message || 'The voice could not start.');
    this.audio.onended = () => this.#advance();
    this.clips = new Map();
    this.words = [];
    this.chunks = [];
    this.word = 0;
    this.chunk = 0;
    this.playing = false;
    this.rate = 1;
    this.voice = 'af_heart';
    this.job = null;
    this.loaded = null; // chunk currently in the audio element
    const tick = () => {
      this.#track();
      requestAnimationFrame(tick);
    };
    tick();
  }

  open(words, chunks, word = 0) {
    this.pause();
    this.#clear();
    this.words = words;
    this.chunks = chunks;
    this.seek(Math.min(word, Math.max(0, words.length - 1)));
  }

  setVoice(voice) {
    if (voice === this.voice) return;
    this.voice = voice;
    this.#clear();
    this.seek(this.word);
  }

  setRate(rate) {
    this.rate = this.audio.defaultPlaybackRate = this.audio.playbackRate = rate;
  }

  play() {
    if (!this.chunks.length) return;
    this.playing = true;
    this.#start();
  }

  pause() {
    this.playing = false;
    this.audio.pause();
    this.#state();
  }

  seek(word) {
    this.word = word;
    this.chunk = Math.max(0, this.chunks.findIndex((c) => word < c.end));
    this.audio.pause();
    this.loaded = null;
    this.on.word(word);
    if (this.playing) this.#start();
  }

  skip(delta) {
    // "Back" restarts the sentence first if you're well into it.
    if (delta < 0 && this.word > this.chunks[this.chunk].start + 3) delta += 1;
    const c = this.chunks[Math.max(0, Math.min(this.chunks.length - 1, this.chunk + delta))];
    if (c) this.seek(c.start);
  }

  #start() {
    const clip = this.clips.get(this.chunk);
    if (clip) {
      if (this.loaded !== this.chunk) {
        this.audio.src = clip.url;
        this.audio.currentTime = clip.starts[this.word - this.chunks[this.chunk].start] || 0;
        this.loaded = this.chunk;
      }
      this.audio.playbackRate = this.rate;
      this.audio.play().catch((e) => e.name === 'AbortError' || (this.pause(), this.on.error(e.message)));
    }
    this.#state();
    this.#pump();
  }

  #advance() {
    if (!this.playing) return;
    if (this.chunk + 1 >= this.chunks.length) {
      this.pause();
      return this.on.end?.();
    }
    this.chunk++;
    this.word = this.chunks[this.chunk].start;
    this.loaded = null;
    this.on.word(this.word);
    this.#start();
  }

  #track() {
    if (this.loaded === null || this.audio.paused) return;
    const { start } = this.chunks[this.loaded];
    const { starts } = this.clips.get(this.loaded);
    const t = this.audio.currentTime + 0.03;
    let i = 0;
    while (i + 1 < starts.length && starts[i + 1] <= t) i++;
    if (start + i !== this.word) this.on.word((this.word = start + i));
  }

  // One request at a time, always the next one needed, so jumping around never waits on a stale queue.
  #pump() {
    for (const [i, clip] of this.clips) {
      if (i < this.chunk - KEEP_BEHIND || i > this.chunk + AHEAD) {
        URL.revokeObjectURL(clip.url);
        this.clips.delete(i);
      }
    }
    if (this.job || !this.playing) return;
    for (let i = this.chunk; i <= Math.min(this.chunk + AHEAD, this.chunks.length - 1); i++) {
      if (this.clips.has(i)) continue;
      const { start, end } = this.chunks[i];
      this.job = { id: crypto.randomUUID(), chunk: i };
      this.worker.postMessage({ id: this.job.id, voice: this.voice, texts: this.words.slice(start, end).map((w) => w.text) });
      return;
    }
  }

  #receive(msg) {
    if (msg.type === 'progress') return this.on.progress(msg.got, msg.all);
    const { job } = this;
    this.job = null;
    if (!job || job.id !== msg.id || job.stale) return this.#pump();
    if (msg.type === 'error') return this.#fail(msg.message);
    this.clips.set(job.chunk, { url: wavUrl(msg.audio), starts: msg.starts });
    if (this.playing && job.chunk === this.chunk && this.loaded === null) this.#start();
    else this.#pump();
  }

  #fail(message) {
    this.job = null;
    this.pause();
    this.on.error(message);
  }

  #clear() {
    this.audio.pause();
    this.loaded = null;
    if (this.job) this.job.stale = true;
    for (const clip of this.clips.values()) URL.revokeObjectURL(clip.url);
    this.clips.clear();
  }

  #state() {
    this.on.state({ playing: this.playing, waiting: this.playing && !this.clips.has(this.chunk) });
  }
}
