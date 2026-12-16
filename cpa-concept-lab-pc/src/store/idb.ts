// 아주 작은 IndexedDB 래퍼: 'rec'(학습기록 레코드, 키 = kind:key)와 'kv'(설정·동기화 상태)
const DB_NAME = 'cpa-concept-lab-pc';
const VERSION = 1;

let dbp: Promise<IDBDatabase> | null = null;
function open(): Promise<IDBDatabase> {
  dbp ??= new Promise((resolve, reject) => {
    const r = indexedDB.open(DB_NAME, VERSION);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains('rec')) db.createObjectStore('rec');
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  return dbp;
}

const done = (tx: IDBTransaction) => new Promise<void>((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error); });

export async function readAll(store: 'rec' | 'kv'): Promise<[string, unknown][]> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readonly');
    const os = tx.objectStore(store);
    const keys = os.getAllKeys();
    const vals = os.getAll();
    tx.oncomplete = () => resolve((keys.result as string[]).map((k, i) => [k, vals.result[i]]));
    tx.onerror = () => reject(tx.error);
  });
}

/** 한 트랜잭션으로 여러 개 쓰기/지우기(value === undefined 면 삭제) */
export async function writeMany(store: 'rec' | 'kv', entries: [string, unknown][]) {
  if (!entries.length) return;
  const db = await open();
  const tx = db.transaction(store, 'readwrite');
  const os = tx.objectStore(store);
  for (const [k, v] of entries) v === undefined ? os.delete(k) : os.put(v, k);
  await done(tx);
}

export async function clearStore(store: 'rec' | 'kv') {
  const db = await open();
  const tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).clear();
  await done(tx);
}

/** 테스트용: 연결을 닫고 다음 open 에서 새로 연다 */
export function resetConnectionForTests() { dbp = null; }
