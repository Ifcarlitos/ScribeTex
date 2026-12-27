// Drafts live in IndexedDB: localStorage stops at about 5 MB, less than a document with a few photos.
const legacyKey = 'scribetex-draft-v1';

function request<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open('scribetex', 1);
    opening.onupgradeneeded = () => { opening.result.createObjectStore('drafts'); };
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const database = opening.result;
      const transaction = database.transaction('drafts', mode);
      const result = action(transaction.objectStore('drafts'));
      transaction.oncomplete = () => { database.close(); resolve(result.result); };
      transaction.onabort = transaction.onerror = () => { database.close(); reject(transaction.error); };
    };
  });
}

export type Draft = { document: string; modified: boolean };

export async function loadDraft(): Promise<Draft | null> {
  const stored = await request<Draft | undefined>('readonly', store => store.get('current')).catch(() => undefined);
  if (stored) return stored;
  const legacy = localStorage.getItem(legacyKey);
  return legacy ? { document: legacy, modified: true } : null;
}
export async function saveDraft(draft: Draft): Promise<void> {
  await request('readwrite', store => store.put(draft, 'current'));
  localStorage.removeItem(legacyKey);
}
