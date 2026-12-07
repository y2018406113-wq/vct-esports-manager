import type { CareerSaveSnapshot, SaveSlotMeta } from '../types';

const DB_NAME = 'vct_esports_manager_db';
const DB_VERSION = 1;
const STORE_NAME = 'career_saves';
const LS_PREFIX = 'vct2026_save_';
const LS_META_KEY = 'vct2026_save_meta_index';

const memoryFallback = new Map<string, CareerSaveSnapshot>();

export type StorageBackendKind = 'indexeddb' | 'localstorage' | 'memory';

function hasIndexedDB(): boolean {
  return typeof globalThis !== 'undefined' && typeof globalThis.indexedDB !== 'undefined';
}

function hasLocalStorage(): boolean {
  try {
    return (
      typeof globalThis !== 'undefined' &&
      typeof globalThis.localStorage !== 'undefined' &&
      globalThis.localStorage !== null
    );
  } catch {
    return false;
  }
}

function toSlotMeta(snapshot: CareerSaveSnapshot): SaveSlotMeta {
  const userTeam = snapshot.userTeamId ? snapshot.teams?.[snapshot.userTeamId] : undefined;
  const championTeam = snapshot.championTeamId
    ? snapshot.teams?.[snapshot.championTeamId]
    : undefined;

  let summaryLabel = `第 ${snapshot.currentWeek} 周常规赛`;
  switch (snapshot.phase) {
    case 'KICKOFF':
      summaryLabel = '赛区启点赛 Kickoff';
      break;
    case 'MASTERS_SANTIAGO':
      summaryLabel = '圣地亚哥大师赛';
      break;
    case 'STAGE_1_REGULAR':
      summaryLabel = `Stage 1 第 ${snapshot.currentWeek} 周`;
      break;
    case 'STAGE_1_PLAYOFFS':
      summaryLabel = 'Stage 1 赛区季后赛';
      break;
    case 'MASTERS_LONDON':
      summaryLabel = '伦敦大师赛';
      break;
    case 'STAGE_2_REGULAR':
      summaryLabel = `Stage 2 第 ${snapshot.currentWeek} 周`;
      break;
    case 'STAGE_2_PLAYOFFS':
      summaryLabel = 'Stage 2 赛区季后赛';
      break;
    case 'CHAMPIONS_SHANGHAI':
      summaryLabel = '上海全球冠军赛';
      break;
    case 'INTERNATIONAL_PLAYOFFS':
      summaryLabel = '8 强双败世界赛';
      break;
    case 'COMPLETED':
      summaryLabel = championTeam
        ? `赛季完结 · 冠军 ${championTeam.shortName}`
        : '赛季完结';
      break;
  }

  return {
    mode: 'season',
    slotId: snapshot.slotId,
    teamId: snapshot.userTeamId ?? '',
    teamShortName: userTeam?.shortName ?? 'N/A',
    seasonYear: snapshot.seasonYear,
    phase: snapshot.phase,
    updatedAt: snapshot.updatedAt,
    championTeamId: snapshot.championTeamId,
    summaryLabel,
  };
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = globalThis.indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'slotId' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open IndexedDB'));
  });
}

function saveToLocalStorage(snapshot: CareerSaveSnapshot): void {
  globalThis.localStorage.setItem(`${LS_PREFIX}${snapshot.slotId}`, JSON.stringify(snapshot));
  const currentIndex = listFromLocalStorage();
  const nextMeta = toSlotMeta(snapshot);
  const filtered = currentIndex.filter((item) => item.slotId !== snapshot.slotId);
  filtered.unshift(nextMeta);
  globalThis.localStorage.setItem(LS_META_KEY, JSON.stringify(filtered));
}

function loadFromLocalStorage(slotId: string): CareerSaveSnapshot | null {
  const raw = globalThis.localStorage.getItem(`${LS_PREFIX}${slotId}`);
  if (!raw) return null;
  return JSON.parse(raw) as CareerSaveSnapshot;
}

function listFromLocalStorage(): SaveSlotMeta[] {
  const raw = globalThis.localStorage.getItem(LS_META_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as SaveSlotMeta[];
    return parsed
      .map((slot): SaveSlotMeta => ({ ...slot, mode: 'season' }))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch {
    return [];
  }
}

function deleteFromLocalStorage(slotId: string): void {
  globalThis.localStorage.removeItem(`${LS_PREFIX}${slotId}`);
  const next = listFromLocalStorage().filter((item) => item.slotId !== slotId);
  globalThis.localStorage.setItem(LS_META_KEY, JSON.stringify(next));
}

export async function saveCareerSnapshot(
  snapshot: CareerSaveSnapshot,
): Promise<StorageBackendKind> {
  if (hasIndexedDB()) {
    try {
      const db = await openDatabase();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        store.put(snapshot);
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error ?? new Error('IndexedDB write failed'));
        };
      });
      if (hasLocalStorage()) {
        try {
          saveToLocalStorage(snapshot);
        } catch {
          // Ignore quota issues on mirror write
        }
      }
      return 'indexeddb';
    } catch {
      // Fall through to localStorage
    }
  }

  if (hasLocalStorage()) {
    try {
      saveToLocalStorage(snapshot);
      return 'localstorage';
    } catch {
      // Fall through to memory
    }
  }

  memoryFallback.set(snapshot.slotId, snapshot);
  return 'memory';
}

export async function loadCareerSnapshot(
  slotId: string,
): Promise<CareerSaveSnapshot | null> {
  if (hasIndexedDB()) {
    try {
      const db = await openDatabase();
      const result = await new Promise<CareerSaveSnapshot | null>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.get(slotId);
        req.onsuccess = () => {
          db.close();
          resolve((req.result as CareerSaveSnapshot | undefined) ?? null);
        };
        req.onerror = () => {
          db.close();
          reject(req.error ?? new Error('IndexedDB read failed'));
        };
      });
      if (result) return result;
    } catch {
      // Fall through to localStorage
    }
  }

  if (hasLocalStorage()) {
    try {
      const fromLs = loadFromLocalStorage(slotId);
      if (fromLs) return fromLs;
    } catch {
      // Fall through to memory
    }
  }

  return memoryFallback.get(slotId) ?? null;
}

export async function listCareerSaveSlots(): Promise<SaveSlotMeta[]> {
  if (hasIndexedDB()) {
    try {
      const db = await openDatabase();
      const all = await new Promise<CareerSaveSnapshot[]>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.getAll();
        req.onsuccess = () => {
          db.close();
          resolve((req.result as CareerSaveSnapshot[] | undefined) ?? []);
        };
        req.onerror = () => {
          db.close();
          reject(req.error ?? new Error('IndexedDB getAll failed'));
        };
      });
      return all
        .map(toSlotMeta)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    } catch {
      // Fall through
    }
  }

  if (hasLocalStorage()) {
    return listFromLocalStorage();
  }

  return Array.from(memoryFallback.values())
    .map(toSlotMeta)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function deleteCareerSaveSlot(slotId: string): Promise<void> {
  if (hasIndexedDB()) {
    try {
      const db = await openDatabase();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        store.delete(slotId);
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error ?? new Error('IndexedDB delete failed'));
        };
      });
    } catch {
      // Continue cleanup in fallback layers
    }
  }

  if (hasLocalStorage()) {
    try {
      deleteFromLocalStorage(slotId);
    } catch {
      // Ignore
    }
  }

  memoryFallback.delete(slotId);
}
