// Things too big or too special for localStorage, kept in this browser (IndexedDB): the sound or
// video file of each song, and the folder on the computer that songs are saved in.

let opening = null;
function open() {
  opening ||= new Promise((resolve, reject) => {
    const req = indexedDB.open('psws', 1);
    req.onupgradeneeded = () => { req.result.createObjectStore('media'); req.result.createObjectStore('handles'); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => { opening = null; reject(req.error); };
  });
  return opening;
}

async function run(store, mode, action) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = action(tx.objectStore(store));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = tx.onabort = () => reject(tx.error || req.error);
  });
}

/** Keep the sound or video file of a song. Rejects when the browser has no space left. */
export const keepFile = (songId, file) => run('media', 'readwrite', (s) => s.put({ name: file.name, type: file.type, blob: file }, songId));
export async function keptFile(songId) {
  const f = await run('media', 'readonly', (s) => s.get(songId));
  return f ? new File([f.blob], f.name, { type: f.type }) : null;
}
export const dropFile = (songId) => run('media', 'readwrite', (s) => s.delete(songId));

export const keepHandle = (key, handle) => run('handles', 'readwrite', (s) => s.put(handle, key));
export const keptHandle = (key) => run('handles', 'readonly', (s) => s.get(key));
