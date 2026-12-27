import { joinSave, splitSave, type ReportBlock, type StoredSave } from './reportArchive';
import type { CareerSaveSnapshot, SaveSlotMeta } from '../types';
import { parseHistoricalYear } from '../data/eras/historicalSeasons';
import { internationalVenue } from '../data/eras/internationalVenues';

const DB_NAME = 'vct_esports_manager_db';
const DB_VERSION = 2;
const META='career_meta';
const BLOCKS='career_reports';
const blockRange=(slot:string)=>IDBKeyRange.bound([slot],[slot,[]]);
const STORE_NAME = 'career_saves';
const stores=[META,BLOCKS,STORE_NAME];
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

export function hasLocalStorage(): boolean {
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
    case 'CHALLENGERS':
      summaryLabel = '草根模式 · 次级联赛';
      break;
    case 'KICKOFF':
      summaryLabel = '赛区启点赛 Kickoff';
      break;
    case 'MASTERS_SANTIAGO':
      summaryLabel = snapshot.seasonYear < 2027 && snapshot.mastersSantiago?.nameZh
        || internationalVenue(snapshot.seasonYear,'MASTERS_SANTIAGO',snapshot.historical?.format==='cups-2027').city + '大师赛';
      break;
    case 'STAGE_1_REGULAR':
      summaryLabel = `Stage 1 第 ${snapshot.currentWeek} 周`;
      break;
    case 'STAGE_1_PLAYOFFS':
      summaryLabel = snapshot.historical?.format==='cups-2027'?'Cup 1 第一杯赛':'Stage 1 赛区季后赛';
      break;
    case 'MASTERS_LONDON':
      summaryLabel = snapshot.seasonYear < 2027 && snapshot.mastersLondon?.nameZh
        || internationalVenue(snapshot.seasonYear,'MASTERS_LONDON',snapshot.historical?.format==='cups-2027').city + '大师赛';
      break;
    case 'STAGE_2_REGULAR':
      summaryLabel = `Stage 2 第 ${snapshot.currentWeek} 周`;
      break;
    case 'STAGE_2_PLAYOFFS':
      summaryLabel = snapshot.historical?.format==='cups-2027'?'Cup 2 第二杯赛':'Stage 2 赛区季后赛';
      break;
    case 'CHAMPIONS_SHANGHAI':
      summaryLabel = internationalVenue(snapshot.seasonYear,'CHAMPIONS_SHANGHAI',snapshot.historical?.format==='cups-2027').city + '全球冠军赛';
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
      if(!db.objectStoreNames.contains(META))db.createObjectStore(META,{keyPath:'slotId'});
      if(!db.objectStoreNames.contains(BLOCKS))db.createObjectStore(BLOCKS);
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'slotId' });
      }
    };
    let blocked = false;
    request.onblocked = () => { blocked = true; reject(new Error('请关闭其他游戏标签页后重试。')); };
    request.onsuccess = () => {
      const db = request.result;
      if (blocked) { db.close(); return; }
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () => reject(request.error ?? new Error('Failed to open IndexedDB'));
  });
}

// All three stores commit together, including recovery copies. Unchanged blocks
// are identified by key only; ordinary saves neither fetch nor rewrite them.
function writeSave(tx:IDBTransaction,save:CareerSaveSnapshot,insert=false){
  const {body,blocks}=splitSave(save);
  const store=tx.objectStore(STORE_NAME);
  if(insert)store.add(body);else store.put(body);
  tx.objectStore(META).put(toSlotMeta(save));
  const archive=tx.objectStore(BLOCKS);
  const keys=archive.getAllKeys(blockRange(save.slotId));
  keys.onsuccess=()=>{
    const retained=new Set<number>();
    for(const key of keys.result as [string,number,string][]){
      if(blocks[key[1]]?.token===key[2])retained.add(key[1]);
      else archive.delete(key);
    }
    blocks.forEach((block,i)=>{
      if(!retained.has(i))archive.put(block,[save.slotId,i,block.token]);
    });
  };
}

function readSave(tx:IDBTransaction,slot:string,done:(save?:CareerSaveSnapshot)=>void,fail:(error:unknown)=>void){
  const body=tx.objectStore(STORE_NAME).get(slot);
  const blocks=tx.objectStore(BLOCKS).getAll(blockRange(slot));
  blocks.onsuccess=()=>{
    try{done(body.result?joinSave(body.result as StoredSave,blocks.result as ReportBlock[]):undefined);}
    catch(error){fail(error);}
  };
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

// The IndexedDB write is already durable. Coalesce the optional synchronous
// backup for rapid background saves so multiple fixtures don't each stringify
// the same growing career on the UI thread.
const pendingMirrors = new Map<string,CareerSaveSnapshot>();
const mirrorEpoch = new Map<string,number>();
let mirrorScheduled = false;
// These histories already exceed Web Storage quota. Avoid serializing them on every autosave.
function largeSave(save:CareerSaveSnapshot){
  return save.matchReports && Object.keys(save.matchReports).length>3000;
}
function queueMirror(snapshot:CareerSaveSnapshot) {
  pendingMirrors.set(snapshot.slotId,snapshot);
  if(mirrorScheduled)return;
  mirrorScheduled=true;
  const flush=()=>{
    mirrorScheduled=false;
    const pending=[...pendingMirrors.values()];
    pendingMirrors.clear();
    for(const item of pending){
      try {saveToLocalStorage(item);}
      catch { /* IndexedDB is the primary copy; localStorage quota may be smaller. */ }
    }
  };
  // Give successive fixture actions a small coalescing window before using idle time.
  window.setTimeout(()=>{
    if(typeof window.requestIdleCallback==='function')window.requestIdleCallback(flush,{timeout:1200});
    else flush();
  },350);
}

export async function saveCareerSnapshot(
  snapshot: CareerSaveSnapshot,
  background = false,
): Promise<StorageBackendKind> {
  const archive = archiveNamespace(snapshot.slotId);
  if (archive !== (snapshot.version === 4 && Boolean(snapshot.historical))) {
    throw Error('存档版本与命名空间不一致');
  }
  const sequence=(mirrorEpoch.get(snapshot.slotId)??0)+1;
  mirrorEpoch.set(snapshot.slotId,sequence);
  if(!background)pendingMirrors.delete(snapshot.slotId);
  if (hasIndexedDB()) {
    try {
      const db = await openDatabase(archive);
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(stores, 'readwrite');
        try { writeSave(tx,snapshot); }
        catch(error){tx.abort();db.close();reject(error);return;}
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onabort = () => {
          db.close();
          reject(tx.error ?? new Error('IndexedDB write failed'));
        };
      });
      if (hasLocalStorage() && mirrorEpoch.get(snapshot.slotId)===sequence && !largeSave(snapshot)) {
        try {
          if(background&&typeof window!=='undefined')queueMirror(snapshot);
          else saveToLocalStorage(snapshot);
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
      if(mirrorEpoch.get(snapshot.slotId)===sequence){
        pendingMirrors.delete(snapshot.slotId);
        saveToLocalStorage(snapshot);
      }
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
        const tx=db.transaction([STORE_NAME,BLOCKS],'readonly');
        tx.onabort=()=>reject(tx.error);
        readSave(tx,slotId,save=>resolve(save??null),error=>reject(new RestoreConflict(String(error))));
        db.close();
      });
      if(result)return result;
    } catch(error) {
      if(error instanceof RestoreConflict)throw error;
      // Fall through to localStorage only when the primary is unavailable.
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
      const all = await new Promise<SaveSlotMeta[]>((resolve,reject)=>{
        const tx=db.transaction([STORE_NAME,META],'readwrite');
        const saves=tx.objectStore(STORE_NAME),meta=tx.objectStore(META);
        const keys=saves.getAllKeys(),rows=meta.getAll();
        const result:SaveSlotMeta[]=[];
        rows.onsuccess=()=>{
          const bySlot=new Map((rows.result as SaveSlotMeta[]).map(row=>[row.slotId,row]));
          for(const slot of keys.result as string[]){
            const existing=bySlot.get(slot);
            if(existing){result.push(existing);continue;}
            // v1 slots: backfill only a missing summary, leaving the original intact.
            const request=saves.get(slot);
            request.onsuccess=()=>{
              const summary=toSlotMeta(request.result);
              result.push(summary);
              meta.put(summary);
            };
          }
        };
        tx.oncomplete=()=>resolve(result);
        tx.onabort=()=>reject(tx.error);
        db.close();
      });
      return all.sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));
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
  pendingMirrors.delete(slotId);
  mirrorEpoch.set(slotId,(mirrorEpoch.get(slotId)??0)+1);
  if (hasIndexedDB()) {
    try {
      const db = await openDatabase(archiveNamespace(slotId));
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(stores, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        store.delete(slotId);
        tx.objectStore(META).delete(slotId);
        tx.objectStore(BLOCKS).delete(blockRange(slotId));
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onabort = () => {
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

/** Only the preflighted slot may be restored. If it exists the backup is a
 * normal, independently playable slot, never an opaque "undo" queue. */
export const isRecoverySlot = (id: string) => /^(?:hist-\d{4}:)?before-import:/.test(id);
export class RestoreConflict extends Error {}

export interface RestoreTarget {
  previous: CareerSaveSnapshot | null;
  /** A newer, matching checkpoint may have reached localStorage before the career. */
  checkpoint: string | null;
}

function checkpointKey(slotId: string) {
  return archiveNamespace(slotId) ? 'vct_history_v4_live_' + slotId : 'vct2026_active_live_match_v1';
}

function checkpointFor(slotId: string) {
  if (!hasLocalStorage()) return null;
  return globalThis.localStorage.getItem(checkpointKey(slotId));
}

export async function readRestoreTarget(slotId: string): Promise<RestoreTarget> {
  return { previous: await loadCareerSnapshot(slotId), checkpoint: checkpointFor(slotId) };
}

export async function commitCareerRestore(
  snapshot: CareerSaveSnapshot,
  expected: RestoreTarget,
  backup?: CareerSaveSnapshot,
): Promise<void> {
  const {slotId} = snapshot;
  const archive = archiveNamespace(slotId);
  const correctNamespace = (s:CareerSaveSnapshot) => archiveNamespace(s.slotId) === archive &&
    archive === (s.version === 4 && !!s.historical);
  if (!correctNamespace(snapshot) || slotId === 'meta_index' ||
      (!!expected.previous !== !!backup) || (expected.previous && expected.previous.slotId !== slotId) ||
      (backup && (!correctNamespace(backup) || !isRecoverySlot(backup.slotId) || backup.slotId === slotId))) {
    throw new RestoreConflict('存档槽与恢复目标不一致。');
  }
  const expectedJson = JSON.stringify(expected.previous);
  function check(current: CareerSaveSnapshot | undefined) {
    const fallback = (id:string) => hasLocalStorage() ? loadFromLocalStorage(id) : null;
    if (JSON.stringify(current ?? fallback(slotId)) !== expectedJson || checkpointFor(slotId) !== expected.checkpoint ||
        (backup && fallback(backup.slotId))) {
      throw new RestoreConflict('核对期间存档发生变化，请关闭其他游戏标签页后重新校验。');
    }
  }
  if (hasIndexedDB()) {
    // No fallback on an aborted transaction: a stale mirror must never be
    // reported as success if the primary was busy or exceeded quota.
    const db = await openDatabase(archive);
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(stores, 'readwrite');
        let issue:unknown;
        tx.onabort = () => reject(issue ?? tx.error ?? new Error('恢复事务失败'));
        tx.oncomplete = () => resolve();
        readSave(tx,slotId,current=>{
          check(current);
          if(backup)writeSave(tx,backup,true);
          writeSave(tx,snapshot,!current);
        },error=>{issue=error;tx.abort();});
      });
    } finally { db.close(); }
    for(const save of backup?[snapshot,backup]:[snapshot]){
      pendingMirrors.delete(save.slotId);
      mirrorEpoch.set(save.slotId,(mirrorEpoch.get(save.slotId)??0)+1);
    }
    if (hasLocalStorage()) {
      try { if(!largeSave(snapshot))saveToLocalStorage(snapshot); if (backup&&!largeSave(backup)) saveToLocalStorage(backup); }
      catch { /* IndexedDB has committed both records; mirror is best effort. */ }
    }
  } else if (hasLocalStorage()) {
    // Write the recovery copy first; roll back all touched keys on quota failure.
    const storage = globalThis.localStorage;
    const write = () => {
      check(undefined);
      const keys = [metadataKey(archive), savePrefix(archive) + slotId];
      if (backup) keys.push(savePrefix(archive) + backup.slotId);
      const before = keys.map(k => storage.getItem(k));
      try { if (backup) saveToLocalStorage(backup); saveToLocalStorage(snapshot); }
      catch (e) {
        keys.forEach((key,i) => { if (before[i] === null) storage.removeItem(key); });
        keys.forEach((key,i) => {
          const prior = before[i];
          if (prior != null && storage.getItem(key) !== prior) storage.setItem(key, prior);
        });
        throw e;
      }
    };
    if (globalThis.navigator?.locks) {
      // Never let a synchronous storage exception escape the lock callback:
      // release first, then surface the original CAS/quota failure to the UI.
      const failure = await navigator.locks.request(DB_NAME + ':import', async () => {
        try { write(); return null; }
        catch (error) { return {error}; }
      });
      if (failure) throw failure.error;
    } else write();
  } else throw new Error('此浏览器不允许持久化存储。');
  memoryFallback.delete(slotId);
  if (expected.checkpoint) {
    try {
      // Preserve all other slots and any newer sidecar from a different tab.
      const stored = JSON.parse(expected.checkpoint);
      if (stored.scope === JSON.stringify([slotId,snapshot.careerId,snapshot.seasonYear]) &&
          checkpointFor(slotId) === expected.checkpoint) globalThis.localStorage.removeItem(checkpointKey(slotId));
    } catch { /* The normal loader ignores unreadable sidecars. */ }
  }
}
