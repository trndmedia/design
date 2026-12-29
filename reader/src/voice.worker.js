import { StyleTextToSpeech2Model, AutoTokenizer, Tensor } from '@huggingface/transformers';
import { phonemize } from 'phonemizer';
import { speak } from './speech.js';

const MODEL = 'onnx-community/Kokoro-82M-v1.0-ONNX-timestamped';
const VOICES = 'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/voices/';
const voices = new Map();
let engine;

function load() {
  engine ??= (async () => {
    const files = {};
    const progress_callback = (e) => {
      if (e.status !== 'progress' || !e.total) return;
      files[e.file] = [e.loaded, e.total];
      const [got, all] = Object.values(files).reduce((s, f) => [s[0] + f[0], s[1] + f[1]], [0, 0]);
      postMessage({ type: 'progress', got, all });
    };
    const [model, tok] = await Promise.all([
      StyleTextToSpeech2Model.from_pretrained(MODEL, { dtype: 'q8', device: 'wasm', progress_callback }),
      AutoTokenizer.from_pretrained(MODEL),
    ]);
    return { model, tokenizer: (s) => (s ? tok.encode(s, { add_special_tokens: false }) : []) };
  })();
  engine.catch(() => (engine = undefined)); // let the next request retry
  return engine;
}

async function voiceData(id) {
  if (voices.has(id)) return voices.get(id);
  const url = `${VOICES}${id}.bin`;
  const cache = await caches.open('voices').catch(() => null);
  let res = await cache?.match(url);
  if (!res) {
    res = await fetch(url);
    if (!res.ok) throw new Error(`Voice download failed (${res.status})`);
    await cache?.put(url, res.clone()).catch(() => {});
  }
  const data = new Float32Array(await res.arrayBuffer());
  voices.set(id, data);
  return data;
}

onmessage = async ({ data: { id, texts, voice } }) => {
  try {
    const [{ model, tokenizer }, styles] = await Promise.all([load(), voiceData(voice)]);
    const run = async (ids) => {
      const at = Math.min(ids.length - 2, 509) * 256;
      const out = await model({
        input_ids: new Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]),
        style: new Tensor('float32', styles.slice(at, at + 256), [1, 256]),
        speed: new Tensor('float32', [1], [1]),
      });
      return { waveform: out.waveform.data, durations: out.durations.data };
    };
    const { audio, starts } = await speak(texts, { phonemize, tokenizer, run, lang: voice[0] === 'b' ? 'en' : 'en-us' });
    const copy = new Float32Array(audio);
    postMessage({ type: 'audio', id, audio: copy, starts }, [copy.buffer]);
  } catch (err) {
    postMessage({ type: 'error', id, message: err.message });
  }
};
