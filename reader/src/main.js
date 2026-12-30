import { openPdf, readPdf, chapters } from './pdf.js';
import { Player } from './player.js';
import * as library from './library.js';
import { spokenWords, findSpeech, castSpeech, looksLikeFiction, writeTakes } from './script.js';
import { VOICES, ENGINES, castVoices, label as voiceLabel, voice as voiceInfo } from './voices.js';

const $ = (id) => document.getElementById(id);
const RATES = Array.from({ length: 35 }, (_, i) => +(0.6 + i / 10).toFixed(1));

let book, pdf, doc, wordsByPage, observer;
let opening = 0;
let following = true;
let shown = []; // highlight elements on screen
let saveTimer;

const player = new Player({
  word(i) {
    highlight(i);
    clearTimeout(saveTimer);
    const b = book;
    saveTimer = setTimeout(() => b && library.save(Object.assign(b, { word: i })), 400);
  },
  state({ playing, waiting }) {
    $('play').classList.toggle('waiting', waiting);
    $('play').setAttribute('aria-label', playing ? 'Pause' : 'Play');
    $('icon').setAttribute('d', playing ? 'M6 4h4v16H6zM14 4h4v16h-4z' : 'M7 4v16l13-8z');
    $('status').textContent = waiting ? 'Getting the voice ready…' : '';
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = playing ? 'playing' : 'paused';
  },
  progress(got, all) {
    if (got < all) $('status').textContent = `Downloading the voice, one time only: ${Math.round((got / all) * 100)}%`;
    else $('status').textContent = 'Getting the voice ready…';
  },
  error: (m) => ($('status').textContent = `The voice stopped: ${m}. Check your connection and hit play again.`),
  end: () => ($('status').textContent = "That's the end."),
});

// ---- Shelf

async function showShelf() {
  const books = await library.list();
  $('books').replaceChildren(
    ...books.map((b) => {
      const li = document.createElement('li');
      const go = document.createElement('button');
      go.className = 'open';
      const name = document.createElement('span');
      name.textContent = b.title;
      const done = document.createElement('span');
      done.textContent = b.total ? `${Math.round((b.word / Math.max(1, b.total - 1)) * 100)}%` : '';
      go.append(name, done);
      go.onclick = () => openBook(b);
      const rm = document.createElement('button');
      rm.className = 'remove';
      rm.textContent = 'Remove';
      rm.setAttribute('aria-label', `Remove ${b.title}`);
      rm.onclick = async () => {
        if (!confirm(`Remove "${b.title}" from Earmark?`)) return;
        await library.remove(b.id);
        showShelf();
      };
      li.append(go, rm);
      return li;
    }),
  );
}

async function addFile(file) {
  if (!file) return;
  if (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) return ($('note').textContent = "That's not a PDF.");
  const b = { id: crypto.randomUUID(), title: file.name.replace(/\.pdf$/i, ''), word: 0, total: 0, opened: Date.now() };
  await openBook(b, file);
}

async function openBook(b, file) {
  const turn = ++opening;
  const note = (t) => ($('note').textContent = t);
  note('Opening…');
  let next;
  try {
    const blob = file || (await library.file(b.id));
    next = await openPdf(await blob.arrayBuffer());
    const scans = (!file && (await library.scans(b.id))) || {};
    const result = await readPdf(next, {
      scans,
      stopped: () => turn !== opening,
      onProgress: (n, all, scan) => turn === opening && note(scan ? `Page ${n} of ${all} is a picture. Reading the words off it…` : `Opening page ${n} of ${all}…`),
    });
    if (turn !== opening) return next.loadingTask.destroy();
    if (!result.words.length) {
      next.loadingTask.destroy();
      return note("Couldn't find any words in this PDF.");
    }
    Object.assign(b, { total: result.words.length, opened: Date.now() });
    if (file) await library.add(b, file);
    else await library.save(b);
    if (result.scanned) await library.saveScans(b.id, scans);
    doc = result;
  } catch (err) {
    next?.loadingTask.destroy();
    if (turn !== opening) return;
    console.error(err);
    return note(err.name === 'PasswordException' ? 'This PDF is locked with a password. Unlock it first.' : `Couldn't open that PDF: ${err.message}`);
  }
  note('');
  pdf = next;
  book = b;
  document.title = `${b.title} · Earmark`;
  $('title').textContent = b.title;
  $('shelf').hidden = true;
  $('reader').hidden = false;
  buildPages();
  $('seek').max = doc.words.length - 1;
  following = true;
  doc.speech = findSpeech(doc.words);
  doc.people = castSpeech(doc.words, doc.speech);
  doc.fiction = looksLikeFiction(doc.words, doc.speech);
  perform(b.word);
  if (doc.blank) $('status').textContent = `${doc.blank} page${doc.blank > 1 ? 's have' : ' has'} no text and will be skipped.`;
  if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title: b.title, artist: 'Earmark' });
  const list = (await chapters(pdf).catch(() => [])).filter((c) => firstWordFrom(c.page) >= 0);
  $('chapters').hidden = !list.length;
  $('chapters').replaceChildren(new Option('Chapters', ''), ...list.map((c) => new Option('\u2003'.repeat(c.depth) + c.title, c.page)));
}

/** Work out who says what in which voice, and what to leave out, then hand it to the player. */
function perform(word) {
  const style = book.style ?? 'auto';
  const acted = style === 'auto' ? doc.fiction : style === 'fiction';
  const narrator = $('voice').value;
  const cast = acted ? castVoices(doc.people, narrator, book.cast) : {};
  const skip = Object.fromEntries([...document.querySelectorAll('[data-skip]')].map((el) => [el.dataset.skip, el.checked]));
  const takes = writeTakes(doc.words, doc.chunks, acted ? doc.speech : [], (who) => cast[who] ?? narrator);
  player.perform({ texts: spokenWords(doc.words, skip), takes, sentences: doc.chunks }, word);

  $('style').value = style;
  $('style-note').textContent = style !== 'auto' ? '' : doc.fiction ? 'This looks like fiction, so characters get their own voices.' : 'This looks like nonfiction, so one voice reads all of it.';
  $('cast').hidden = !acted || !doc.people.length;
  $('people').replaceChildren(
    ...doc.people.slice(0, 40).map((p) => {
      const li = document.createElement('li');
      const label = document.createElement('label');
      const name = document.createElement('span');
      name.textContent = p.name;
      const sel = document.createElement('select');
      sel.append(...voiceOptions(voiceInfo(narrator).engine));
      sel.value = cast[p.name];
      sel.onchange = () => {
        book.cast = { ...book.cast, [p.name]: sel.value };
        library.save(book);
        perform();
      };
      label.append(name, sel);
      li.append(label);
      return li;
    }),
  );
}
const voiceOptions = (engine) => VOICES.filter((v) => v.engine === engine).map((v) => new Option(voiceLabel(v), v.id));

function closeBook() {
  $('settings').close();
  player.pause();
  observer.disconnect();
  pdf.loadingTask.destroy();
  pdf = book = null;
  document.title = 'Earmark';
  $('pages').replaceChildren();
  $('reader').hidden = true;
  $('shelf').hidden = false;
  showShelf();
}

// ---- Pages

function buildPages() {
  wordsByPage = doc.pages.map(() => []);
  doc.words.forEach((w, i) => w.rects.forEach((r) => wordsByPage[r.page].push([i, r])));
  observer?.disconnect();
  observer = new IntersectionObserver(
    (entries) => entries.forEach((e) => (e.target.visible = e.isIntersecting) ? draw(e.target) : e.target.querySelector('canvas')?.remove()),
    { root: $('pages'), rootMargin: '100% 0px' },
  );
  shown = [];
  $('pages').replaceChildren(
    ...doc.pages.map((p) => {
      const el = document.createElement('div');
      el.className = 'page';
      el.dataset.page = p.index;
      el.style.aspectRatio = `${p.width} / ${p.height}`;
      observer.observe(el);
      return el;
    }),
  );
  $('pages').scrollTop = 0;
}

async function draw(el) {
  if (el.querySelector('canvas') || el.drawing) return;
  el.drawing = true;
  try {
    const page = await pdf.getPage(+el.dataset.page + 1);
    const scale = (el.clientWidth * Math.min(devicePixelRatio, 2)) / page.getViewport({ scale: 1 }).width;
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    await page.render({ canvas, viewport }).promise;
    if (el.visible) el.prepend(canvas);
  } catch (err) {
    if (pdf) console.error(err);
  } finally {
    el.drawing = false;
  }
}

function highlight(i) {
  if (!doc?.words.length) return;
  const mode = $('mark').value;
  const chunk = doc.chunks.find((c) => i < c.end);
  shown.forEach((el) => el.remove());
  shown = [];
  if (mode !== 'word') mergeRects(doc.words.slice(chunk.start, chunk.end)).forEach((r) => paint(r, 'sentence'));
  if (mode !== 'sentence') doc.words[i].rects.forEach((r) => paint(r, 'word'));
  const page = doc.words[i].rects[0].page;
  $('seek').value = i;
  $('where').textContent = `Page ${page + 1} of ${doc.pages.length}`;
  if (following) keepInView(doc.words[i].rects[0]);
}

function paint(r, cls) {
  const el = document.createElement('i');
  el.className = cls;
  const pad = r.h * 0.12;
  el.style.cssText = `left:${r.x * 100}%;top:${(r.y - pad) * 100}%;width:${r.w * 100}%;height:${(r.h + pad * 2) * 100}%`;
  $('pages').children[r.page].append(el);
  shown.push(el);
}

/** Join neighbouring words on a line into one bar. */
function mergeRects(words) {
  const out = [];
  for (const r of words.flatMap((w) => w.rects)) {
    const last = out.at(-1);
    if (last && last.page === r.page && Math.abs(last.y + last.h - r.y - r.h) < r.h * 0.5 && r.x >= last.x && r.x - (last.x + last.w) < 0.06) {
      const bottom = Math.max(last.y + last.h, r.y + r.h);
      last.y = Math.min(last.y, r.y);
      last.h = bottom - last.y;
      last.w = r.x + r.w - last.x;
    } else out.push({ ...r });
  }
  return out;
}

function keepInView(r) {
  const box = $('pages');
  const page = box.children[r.page];
  const y = page.offsetTop - box.offsetTop + r.y * page.offsetHeight;
  if (y < box.scrollTop + box.clientHeight * 0.1 || y > box.scrollTop + box.clientHeight * 0.75) {
    box.scrollTo({ top: y - box.clientHeight * 0.3, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }
}

const firstWordFrom = (page) => doc.words.findIndex((w) => w.rects[0].page >= page);
function jump(i) {
  if (i < 0) return;
  refollow();
  player.seek(i);
}
function refollow() {
  following = true;
  $('follow').hidden = true;
}

// ---- Controls

$('file').onchange = (e) => {
  addFile(e.target.files[0]);
  e.target.value = '';
};
addEventListener('dragover', (e) => (e.preventDefault(), document.body.classList.add('dragging')));
addEventListener('dragleave', () => document.body.classList.remove('dragging'));
addEventListener('drop', (e) => {
  e.preventDefault();
  document.body.classList.remove('dragging');
  if (!book) addFile(e.dataTransfer.files[0]);
});

$('back').onclick = closeBook;
const toggle = () => (player.playing ? player.pause() : player.play());
$('play').onclick = toggle;
$('prev').onclick = () => (refollow(), player.skip(-1));
$('next').onclick = () => (refollow(), player.skip(1));
$('seek').onchange = (e) => jump(+e.target.value);
$('chapters').onchange = (e) => {
  if (e.target.value !== '') jump(firstWordFrom(+e.target.value));
  e.target.value = '';
};
$('follow').onclick = () => {
  refollow();
  highlight(player.word);
};
for (const type of ['wheel', 'touchmove']) {
  $('pages').addEventListener(type, () => ((following = false), ($('follow').hidden = false)), { passive: true });
}

$('pages').onclick = (e) => {
  const el = e.target.closest('.page');
  if (!el) return;
  const box = el.getBoundingClientRect();
  const x = (e.clientX - box.left) / box.width;
  const y = (e.clientY - box.top) / box.height;
  const hit = wordsByPage[el.dataset.page].find(([, r]) => x >= r.x - 0.005 && x <= r.x + r.w + 0.005 && y >= r.y - r.h * 0.3 && y <= r.y + r.h * 1.3);
  if (hit) jump(hit[0]);
};

addEventListener('keydown', (e) => {
  if (!book || $('settings').open || e.target.closest('select, input, button') || e.metaKey || e.ctrlKey || e.altKey) return;
  const act = { ' ': toggle, ArrowLeft: $('prev').onclick, ArrowRight: $('next').onclick }[e.key];
  if (act) (e.preventDefault(), act());
});

const pref = (id, fallback, apply) => {
  const el = $(id);
  el.value = localStorage.getItem(id) ?? fallback;
  if (el.selectedIndex < 0) el.value = fallback;
  apply(el.value);
  el.onchange = () => (localStorage.setItem(id, el.value), apply(el.value));
};
$('voice').append(
  ...Object.entries(ENGINES).map(([id, name]) => {
    const group = document.createElement('optgroup');
    group.label = `${name} voices`;
    group.append(...voiceOptions(id));
    return group;
  }),
);
$('rate').append(...RATES.map((r) => new Option(`${r}×`, r)));
pref('voice', 'Everly', () => book && perform());
pref('rate', '1', (v) => player.setRate(+v));
pref('mark', 'both', () => book && highlight(player.word));

for (const el of document.querySelectorAll('[data-skip]')) {
  const key = `skip-${el.dataset.skip}`;
  el.checked = JSON.parse(localStorage.getItem(key) ?? String(el.defaultChecked));
  el.onchange = () => (localStorage.setItem(key, el.checked), perform());
}
$('dark').checked = localStorage.getItem('dark') === 'true';
$('dark').onchange = (e) => (localStorage.setItem('dark', e.target.checked), document.documentElement.classList.toggle('dark', e.target.checked));
document.documentElement.classList.toggle('dark', $('dark').checked);

$('more').onclick = () => $('settings').showModal();
$('settings').onclick = (e) => {
  if (e.target === $('settings')) $('settings').close(); // clicked outside it
};
$('style').onchange = (e) => {
  book.style = e.target.value;
  library.save(book);
  perform();
};
$('goto').onsubmit = (e) => {
  e.preventDefault();
  $('settings').close();
  jump(firstWordFrom(Math.max(1, Math.min(doc.pages.length, +$('page').value || 1)) - 1));
};

// Sleep timer and speed-up count listening time only.
let sleepLeft = 0;
let listened = 0;
$('sleep').onchange = (e) => (sleepLeft = +e.target.value * 60);
$('ramp').checked = localStorage.getItem('ramp') === 'true';
$('ramp').onchange = (e) => (localStorage.setItem('ramp', e.target.checked), (listened = 0));
setInterval(() => {
  if (!player.playing || player.audio.paused) return;
  if (sleepLeft && --sleepLeft === 0) {
    player.pause();
    $('sleep').value = 0;
    $('status').textContent = 'Sleep timer: paused here.';
  }
  if ($('ramp').checked && ++listened % 300 === 0 && +$('rate').value < 3) {
    $('rate').selectedIndex++;
    $('rate').onchange();
  }
}, 1000);

if ('mediaSession' in navigator) {
  const on = (a, f) => navigator.mediaSession.setActionHandler(a, () => book && f());
  on('play', () => player.play());
  on('pause', () => player.pause());
  on('previoustrack', () => player.skip(-1));
  on('nexttrack', () => player.skip(1));
}

showShelf();
