import { SAMPLE_RATE } from './speech.js';
import { voice as voiceInfo } from './voices.js';

const AHEAD = 7; // takes to prepare in advance
const KEEP_BEHIND = 3;

function wavUrl(voiced, pause = 0) {
  const samples = new Float32Array(voiced.length + Math.round(pause * SAMPLE_RATE));
  samples.set(voiced);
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

/** Plays takes ({ start, end, voice, pause }) in order, generating ahead. Events: word(index), state({playing, waiting}), progress, error, end. */
export class Player {
  constructor(on) {
    this.on = on;
    this.audio = new Audio();
    this.audio.preservesPitch = true;
    this.workers = {};
    this.audio.onended = () => this.#advance();
    this.clips = new Map();
    this.texts = []; // what to say for each word
    this.takes = [];
    this.sentences = [];
    this.word = 0;
    this.take = 0;
    this.playing = false;
    this.rate = 1;
    this.job = null;
    this.loaded = null; // take currently in the audio element
    const tick = () => {
      this.#track();
      requestAnimationFrame(tick);
    };
    tick();
  }

  /** Load a book, or a new way of reading the same one. */
  perform({ texts, takes, sentences }, word = this.word) {
    this.#clear();
    Object.assign(this, { texts, takes, sentences });
    this.seek(Math.max(0, Math.min(word, texts.length - 1)));
  }

  setRate(rate) {
    this.rate = this.audio.defaultPlaybackRate = this.audio.playbackRate = rate;
  }

  play() {
    if (!this.takes.length) return;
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
    this.take = Math.max(0, this.takes.findIndex((c) => word < c.end));
    this.audio.pause();
    this.loaded = null;
    this.on.word(word);
    if (this.playing) this.#start();
  }

  skip(delta) {
    const at = this.sentences.findIndex((s) => this.word < s.end);
    // "Back" restarts the sentence first if you're well into it.
    if (delta < 0 && this.word > this.sentences[at].start + 3) delta += 1;
    const s = this.sentences[Math.max(0, Math.min(this.sentences.length - 1, at + delta))];
    if (s) this.seek(s.start);
  }

  #start() {
    const clip = this.clips.get(this.take);
    if (clip) {
      if (this.loaded !== this.take) {
        this.audio.src = clip.url;
        this.audio.currentTime = clip.starts[this.word - this.takes[this.take].start] || 0;
        this.loaded = this.take;
      }
      this.audio.playbackRate = this.rate;
      this.audio.play().catch((e) => e.name === 'AbortError' || (this.pause(), this.on.error(e.message)));
    }
    this.#state();
    this.#pump();
  }

  #advance() {
    if (!this.playing) return;
    if (this.take + 1 >= this.takes.length) {
      this.pause();
      return this.on.end?.();
    }
    this.take++;
    this.word = this.takes[this.take].start;
    this.loaded = null;
    this.on.word(this.word);
    this.#start();
  }

  #track() {
    if (this.loaded === null || this.audio.paused) return;
    const { start } = this.takes[this.loaded];
    const { starts } = this.clips.get(this.loaded);
    const t = this.audio.currentTime + 0.03;
    let i = 0;
    while (i + 1 < starts.length && starts[i + 1] <= t) i++;
    if (start + i !== this.word) this.on.word((this.word = start + i));
  }

  // Each engine starts the first time one of its voices is used.
  #worker(engine) {
    if (this.workers[engine]) return this.workers[engine];
    const w =
      engine === 'phonon'
        ? new Worker(new URL('./phonon.worker.js', import.meta.url), { type: 'module', name: document.baseURI })
        : new Worker(new URL('./voice.worker.js', import.meta.url), { type: 'module' });
    w.onmessage = ({ data }) => this.#receive(data);
    w.onerror = (e) => {
      delete this.workers[engine];
      this.#fail(e.message || 'The voice could not start.');
    };
    return (this.workers[engine] = w);
  }

  // One request at a time, always the next one needed, so jumping around never waits on a stale queue.
  #pump() {
    for (const [i, clip] of this.clips) {
      if (i < this.take - KEEP_BEHIND || i > this.take + AHEAD) {
        URL.revokeObjectURL(clip.url);
        this.clips.delete(i);
      }
    }
    if (this.job || !this.playing) return;
    for (let i = this.take; i <= Math.min(this.take + AHEAD, this.takes.length - 1); i++) {
      if (this.clips.has(i)) continue;
      const { start, end, voice } = this.takes[i];
      this.job = { id: crypto.randomUUID(), take: i };
      this.#worker(voiceInfo(voice).engine).postMessage({ id: this.job.id, voice, texts: this.texts.slice(start, end) });
      return;
    }
  }

  #receive(msg) {
    if (msg.type === 'progress') return this.on.progress(msg.got, msg.all);
    const { job } = this;
    this.job = null;
    if (!job || job.id !== msg.id || job.stale) return this.#pump();
    if (msg.type === 'error') return this.#fail(msg.message);
    this.clips.set(job.take, { url: wavUrl(msg.audio, this.takes[job.take].pause), starts: msg.starts });
    if (this.playing && job.take === this.take && this.loaded === null) this.#start();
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
    this.on.state({ playing: this.playing, waiting: this.playing && !this.clips.has(this.take) });
  }
}
