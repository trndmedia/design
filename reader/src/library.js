// Books and reading positions, stored in this browser only.
const open = new Promise((ok, no) => {
  const r = indexedDB.open('earmark', 1);
  r.onupgradeneeded = () => {
    r.result.createObjectStore('books', { keyPath: 'id' });
    r.result.createObjectStore('files');
  };
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});

async function tx(stores, mode, fn) {
  const db = await open;
  return new Promise((ok, no) => {
    const t = db.transaction(stores, mode);
    const req = fn(...stores.map((s) => t.objectStore(s)));
    t.oncomplete = () => ok(req?.result);
    t.onerror = t.onabort = () => no(t.error);
  });
}

export const list = async () => (await tx(['books'], 'readonly', (b) => b.getAll())).sort((a, b) => b.opened - a.opened);
// Text read from scanned pages, so each scan is only read once
export const scans = (id) => tx(['files'], 'readonly', (f) => f.get(`${id}:scans`));
export const saveScans = (id, s) => tx(['files'], 'readwrite', (f) => f.put(s, `${id}:scans`));
export const file = (id) => tx(['files'], 'readonly', (f) => f.get(id));
export const save = (book) => tx(['books'], 'readwrite', (b) => b.put(book));
export const add = (book, blob) => tx(['books', 'files'], 'readwrite', (b, f) => (b.put(book), f.put(blob, book.id)));
export const remove = (id) => tx(['books', 'files'], 'readwrite', (b, f) => (b.delete(id), f.delete(id), f.delete(`${id}:scans`)));
