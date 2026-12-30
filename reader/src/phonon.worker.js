import { speakWith } from './phonon.js';

// The page's address arrives as this worker's name, to find the voice files beside it.
const load = async () => {
  const { Phonon } = await import(/* @vite-ignore */ new URL('phonon/phonon.js', self.name).href);
  const tts = await Phonon.load({ progress: (p) => postMessage({ type: 'progress', got: p, all: 100 }) });
  tts.lost.then(() => (engine = undefined));
  return tts;
};
let engine;

onmessage = async ({ data: { id, texts, voice } }) => {
  try {
    engine ??= load();
    engine.catch(() => (engine = undefined)); // let the next request retry
    const tts = await engine;
    const { audio, starts } = await speakWith(texts, (text) => tts.speak(text, { voice }));
    const copy = new Float32Array(audio);
    postMessage({ type: 'audio', id, audio: copy, starts }, [copy.buffer]);
  } catch (err) {
    engine = undefined;
    postMessage({ type: 'error', id, message: err.message });
  }
};
