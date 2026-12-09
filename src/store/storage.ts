import type { CareerSaveSnapshot, SaveSlotMeta } from '../types';
import { parseHistoricalYear } from '../data/eras/historicalSeasons';

const DB_NAME = 'vct_esports_manager_db';
const DB_VERSION = 1;
const STORE_NAME = 'career_saves';
const LS_PREFIX = 'vct2026_save_';
const LS_META_KEY = 'vct2026_save_meta_index';
// Separate storage so older builds cannot list or accidentally migrate historical slots.
const archiveNamespace = (slot: string) => parseHistoricalYear(slot) !== null;
const savePrefix = (archive: boolean) => archive ? 'vct_history_v4_save_' : LS_PREFIX;
const metadataKey = (archive: boolean) => archive ? 'vct_history_v4_save_index' : LS_META_KEY;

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
      summaryLabel = snapshot.historical?.year === 2024 ? '马德里大师赛' : '圣地亚哥大师赛';
      break;
    case 'STAGE_1_REGULAR':
      summaryLabel = `Stage 1 第 ${snapshot.currentWeek} 周`;
      break;
    case 'STAGE_1_PLAYOFFS':
      summaryLabel = 'Stage 1 赛区季后赛';
      break;
    case 'MASTERS_LONDON':
      summaryLabel = snapshot.historical?.year === 2024 ? '上海大师赛' : '伦敦大师赛';
      break;
    case 'STAGE_2_REGULAR':
      summaryLabel = `Stage 2 第 ${snapshot.currentWeek} 周`;
      break;
    case 'STAGE_2_PLAYOFFS':
      summaryLabel = 'Stage 2 赛区季后赛';
      break;
    case 'CHAMPIONS_SHANGHAI':
      summaryLabel = snapshot.historical?.year === 2024 ? '首尔全球冠军赛' : '上海全球冠军赛';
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
    slotId: snapshot.slotId,
    teamId: snapshot.userTeamId ?? '',
    teamShortName: userTeam?.shortName ?? 'N/A',
    seasonYear: snapshot.seasonYear,
    phase: snapshot.phase,
    updatedAt: snapshot.updatedAt,
    championTeamId: snapshot.championTeamId,
    summaryLabel: snapshot.historical?.dynasty?.offseason ? '休赛期 · 转会窗口' : summaryLabel,
    ...(snapshot.historical ? { historical: snapshot.historical } : {}),
  };
}

function openDatabase(archive: boolean): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = globalThis.indexedDB.open(archive ? `${DB_NAME}_history_v4` : DB_NAME, DB_VERSION);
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
  const archive = archiveNamespace(snapshot.slotId);
  globalThis.localStorage.setItem(`${savePrefix(archive)}${snapshot.slotId}`, JSON.stringify(snapshot));
  const currentIndex = listFromLocalStorage(archive);
  const nextMeta = toSlotMeta(snapshot);
  const filtered = currentIndex.filter((item) => item.slotId !== snapshot.slotId);
  filtered.unshift(nextMeta);
  globalThis.localStorage.setItem(metadataKey(archive), JSON.stringify(filtered));
}

function loadFromLocalStorage(slotId: string): CareerSaveSnapshot | null {
  const raw = globalThis.localStorage.getItem(`${savePrefix(archiveNamespace(slotId))}${slotId}`);
  if (!raw) return null;
  return JSON.parse(raw) as CareerSaveSnapshot;
}

function listFromLocalStorage(archive: boolean): SaveSlotMeta[] {
  const raw = globalThis.localStorage.getItem(metadataKey(archive));
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as SaveSlotMeta[];
    return parsed.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch {
    return [];
  }
}

function deleteFromLocalStorage(slotId: string): void {
  const archive = archiveNamespace(slotId);
  globalThis.localStorage.removeItem(`${savePrefix(archive)}${slotId}`);
  const next = listFromLocalStorage(archive).filter((item) => item.slotId !== slotId);
  globalThis.localStorage.setItem(metadataKey(archive), JSON.stringify(next));
}

export async function saveCareerSnapshot(
  snapshot: CareerSaveSnapshot,
): Promise<StorageBackendKind> {
  const archive = archiveNamespace(snapshot.slotId);
  if (archive !== (snapshot.version === 4 && Boolean(snapshot.historical))) {
    throw Error('存档版本与命名空间不一致');
  }
  if (hasIndexedDB()) {
    try {
      const db = await openDatabase(archive);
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
      const db = await openDatabase(archiveNamespace(slotId));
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

async function listNamespace(archive: boolean): Promise<SaveSlotMeta[]> {
  if (hasIndexedDB()) {
    try {
      const db = await openDatabase(archive);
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
    return listFromLocalStorage(archive);
  }

  return Array.from(memoryFallback.values())
    .filter((s) => archiveNamespace(s.slotId) === archive)
    .map(toSlotMeta)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function listCareerSaveSlots(): Promise<SaveSlotMeta[]> {
  const [classic, historical] = await Promise.all([listNamespace(false), listNamespace(true)]);
  return [...classic, ...historical].sort((a,b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function deleteCareerSaveSlot(slotId: string): Promise<void> {
  if (hasIndexedDB()) {
    try {
      const db = await openDatabase(archiveNamespace(slotId));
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
