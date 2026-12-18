/* Classic, parser-blocking script: shims precede any bundle evaluation. Recovery
 * intentionally has no dependencies on React, the bundle, or a storage migration. */
(function () {
  'use strict';
  var win = window, doc = document;
  function define(target, key, value) {
    if (target && typeof target[key] !== 'function') {
      Object.defineProperty(target, key, { configurable: true, writable: true, value: value });
    }
  }
  function at(index) {
    if (this == null) throw new TypeError('at receiver is null');
    var len = Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, Math.floor(Number(this.length) || 0)));
    var n = Math.trunc(+index || 0);
    if (n < 0) n += len;
    return n < 0 || n >= len ? undefined : this[n];
  }
  function reverseCopy() { return Array.from(this).reverse(); }
  function sortedCopy(compare) { return Array.from(this).sort(compare); }
  function lastIndex(test, receiver) {
    if (this == null || typeof test !== 'function') throw new TypeError('invalid findLast arguments');
    var length = Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, Math.floor(Number(this.length) || 0)));
    for (var i = length - 1; i >= 0; i--) if (test.call(receiver, this[i], i, this)) return i;
    return -1;
  }
  define(Array.prototype, 'at', at);
  define(String.prototype, 'at', at);
  define(Object.getPrototypeOf(Uint8Array.prototype), 'at', at);
  define(Array.prototype, 'toSorted', sortedCopy);
  define(Array.prototype, 'toReversed', reverseCopy);
  define(Array.prototype, 'findLastIndex', lastIndex);
  define(Array.prototype, 'findLast', function (test, receiver) {
    var i = lastIndex.call(this, test, receiver);
    return i < 0 ? undefined : this[i];
  });
  define(Object, 'hasOwn', function (value, key) { return Object.prototype.hasOwnProperty.call(value, key); });
  // The game clones plain simulation records. Preserve undefined, NaN, cycles,
  // arrays and typed values; unlike a JSON round-trip this retains checkpoints.
  define(win, 'structuredClone', function (value) {
    var seen = new Map();
    function copy(input) {
      if (typeof input === 'function' || typeof input === 'symbol') throw new DOMException('Cannot clone value', 'DataCloneError');
      if (input === null || typeof input !== 'object') return input;
      if (seen.has(input)) return seen.get(input);
      var out;
      if (input instanceof Date) out = new Date(input.getTime());
      else if (input instanceof RegExp) out = new RegExp(input.source, input.flags);
      else if (input instanceof ArrayBuffer) out = input.slice(0);
      else if (ArrayBuffer.isView(input)) out = input instanceof DataView
        ? new DataView(copy(input.buffer), input.byteOffset, input.byteLength)
        : new input.constructor(copy(input.buffer), input.byteOffset, input.length);
      else if (input instanceof Map) out = new Map();
      else if (input instanceof Set) out = new Set();
      else if (Array.isArray(input)) out = new Array(input.length);
      else if (Object.getPrototypeOf(input) === Object.prototype || Object.getPrototypeOf(input) === null) out = {};
      else throw new DOMException('Unsupported game data', 'DataCloneError');
      seen.set(input, out);
      if (input instanceof Map) input.forEach(function (v, k) { out.set(copy(k), copy(v)); });
      else if (input instanceof Set) input.forEach(function (v) { out.add(copy(v)); });
      else if (Array.isArray(input) || Object.getPrototypeOf(input) === Object.prototype || Object.getPrototypeOf(input) === null) {
        Object.keys(input).forEach(function (key) {
          Object.defineProperty(out, key, { value: copy(input[key]), configurable: true, writable: true, enumerable: true });
        });
      }
      return out;
    }
    return copy(value);
  });
  define(win.crypto, 'randomUUID', function () {
    var bytes = win.crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = bytes[6] & 15 | 64;
    bytes[8] = bytes[8] & 63 | 128;
    return Array.from(bytes, function (n, i) {
      return ([4,6,8,10].indexOf(i) >= 0 ? '-' : '') + n.toString(16).padStart(2, '0');
    }).join('');
  });

  var get = function (id) { return doc.getElementById(id); };
  var retryParam = '__vct_recover', traceKey = '__vct_recovery_trace', phase = 'starting', issue, autoscheduled = false, loadingTimer;
  var trace = [];
  try {
    if (new URL(win.location.href).searchParams.has(retryParam)) {
      var prior = JSON.parse(win.sessionStorage.getItem(traceKey) || '[]');
      if (Array.isArray(prior)) trace = prior.filter(function (msg) { return typeof msg === 'string'; }).slice(-4);
    }
    win.sessionStorage.removeItem(traceKey);
  } catch (error) { /* storage permissions must not prevent recovery */ }
  function record(message) { trace.push(String(message).slice(0, 200)); if (trace.length > 6) trace.shift(); }
  function localModule(element) {
    return element && element.tagName === 'SCRIPT' && element.type === 'module' && element.src &&
      new URL(element.src, win.location.href).origin === win.location.origin;
  }
  function recoveryUrl() {
    var url = new URL(win.location.href);
    url.searchParams.set(retryParam, String(Date.now()));
    return url.href;
  }
  function describe(error) {
    return String(error && (error.message || error.reason) || error || '未获得错误详情').slice(0, 320);
  }
  function display() {
    var card = get('startup-recovery');
    if (!card) return;
    card.hidden = phase === 'ready';
    get('startup-refresh').href = recoveryUrl();
    if (phase !== 'failed') return;
    var root = get('root');
    if (root) root.hidden = true;
    get('startup-title').textContent = '游戏暂时没有打开';
    get('startup-message').textContent = '请先强制刷新。如果仍无法进入，可以安全导出此浏览器中已保存的旧档。';
    get('startup-detail').hidden = false;
    get('startup-error').textContent = [issue,'浏览器：'+ String(navigator.userAgent || '未提供').slice(0, 360),
      '模块记录：', trace.length ? trace.join('\n') : '没有收到模块加载完成或 error 事件。'].join('\n');
  }
  function fail(error) {
    if (phase === 'failed') return;
    clearTimeout(loadingTimer);
    phase = 'failed';
    issue = describe(error);
    display();
  }
  function fresh() {
    if (autoscheduled) return true;
    if (new URL(win.location.href).searchParams.has(retryParam)) return false;
    autoscheduled = true;
    try { win.sessionStorage.setItem(traceKey, JSON.stringify(trace)); } catch (err) { /* optional */ }
    win.location.replace(recoveryUrl());
    return true;
  }
  win.vctStartup = {
    ready: function () {
      if (phase === 'failed') return;
      clearTimeout(loadingTimer);
      phase = 'ready';
      display();
    },
    fail: fail
  };
  win.addEventListener('vite:preloadError', function (event) {
    record('vite:preloadError · ' + describe(event.payload));
    // A navigation while offline would destroy the working lobby and its
    // in-memory career. Let the mounted view's error boundary handle it.
    if (phase === 'ready' && win.navigator.onLine === false) return;
    if (fresh()) event.preventDefault();
    else { event.preventDefault(); fail(event.payload || '更新资源仍无法加载。'); }
  });
  win.addEventListener('error', function (event) {
    if (autoscheduled) return;
    var element = event.target;
    if (localModule(element)) {
      if (phase === 'ready' && win.navigator.onLine === false) return;
      record('模块脚本 error · ' + new URL(element.src).pathname + '（浏览器未提供 HTTP 状态或解析原因）');
      if (!fresh()) fail('游戏脚本无法加载：' + new URL(element.src).pathname);
    } else if (event instanceof ErrorEvent && (!event.filename ||
        new URL(event.filename, win.location.href).origin === win.location.origin)) {
      // Ignore opaque cross-origin analytics and deliberately caught WebGL failures.
      if (event.message !== 'Script error.') fail(event.error || event.message);
    }
  }, true);
  win.addEventListener('load', function (event) {
    if (localModule(event.target)) record('模块脚本 load · ' + new URL(event.target.src).pathname);
  }, true);
  win.addEventListener('unhandledrejection', function (event) {
    if (phase === 'starting' && !autoscheduled) fail(event.reason);
  });
  loadingTimer = setTimeout(function () {
    if (phase === 'starting' && !autoscheduled) fail('启动超时。请检查网络后刷新，或先导出旧档。');
  }, 15000);

  function fromDatabase(name) {
    // Abort an accidental create on a new browser; never migrate or write here.
    return new Promise(function (resolve) {
      var timer = setTimeout(function () { resolve([]); }, 2500);
      var finish = function (rows) { clearTimeout(timer); resolve(rows); };
      try {
        var req = win.indexedDB.open(name);
        req.onupgradeneeded = function () { req.transaction.abort(); };
        req.onerror = req.onblocked = function () { finish([]); };
        req.onsuccess = function () {
          var db = req.result;
          if (!db.objectStoreNames.contains('career_saves')) { db.close(); finish([]); return; }
          var packed = db.objectStoreNames.contains('career_reports');
          var tx = db.transaction(packed ? ['career_saves', 'career_reports'] : 'career_saves', 'readonly');
          var query = tx.objectStore('career_saves').getAll();
          // Rescue mode also runs when the main bundle cannot start. Carry
          // compressed blocks verbatim for the regular importer to verify.
          if (packed) query.onsuccess = function () {
            query.result.forEach(function (row) {
              if (!row.reportBlocks) return;
              var parts = tx.objectStore('career_reports').getAll(IDBKeyRange.bound([row.slotId], [row.slotId, []]));
              parts.onsuccess = function () {
                row.reportData = parts.result.map(function (block) {
                  var bytes = block.details, encoded = [];
                  for (var i = 0; i < bytes.length; i += 24576) {
                    encoded.push(btoa(String.fromCharCode.apply(null, bytes.subarray(i, i + 24576))));
                  }
                  block.details = encoded.join('');
                  return block;
                });
              };
            });
          };
          tx.oncomplete = function () { db.close(); finish(query.result || []); };
          tx.onabort = tx.onerror = function () { db.close(); finish([]); };
        };
      } catch (error) { finish([]); }
    });
  }
  function fromLocal() {
    var rows = [];
    try {
      var local = win.localStorage;
      for (var i = 0; i < local.length; i++) {
        var key = local.key(i);
        if (!key || !/^(vct2026_save_|vct_history_v4_save_)/.test(key)) continue;
        try { rows.push(JSON.parse(local.getItem(key))); } catch (error) { /* leave unreadable originals alone */ }
      }
    } catch (error) { /* storage may be restricted by the browser */ }
    return rows;
  }
  function usable(row) {
    return row && typeof row.slotId === 'string' && typeof row.userTeamId === 'string' &&
      typeof row.updatedAt === 'string' && !!row.teams && Object.prototype.hasOwnProperty.call(row.teams, row.userTeamId);
  }
  function scans() {
    return Promise.all([fromDatabase('vct_esports_manager_db'), fromDatabase('vct_esports_manager_db_history_v4')]).then(function (dbs) {
      var distinct = new Map();
      fromLocal().concat(dbs[0], dbs[1]).filter(usable).sort(function (a,b) {
        return b.updatedAt.localeCompare(a.updatedAt);
      }).forEach(function (row) { if (!distinct.has(row.slotId)) distinct.set(row.slotId, row); });
      return Array.from(distinct.values());
    });
  }
  function wire() {
    display();
    var exportButton = get('startup-export'), download = get('startup-download'), picker = get('startup-slot');
    if (!exportButton || !download || !picker) return;
    var rows = [];
    get('startup-refresh').addEventListener('click', function (event) {
      event.preventDefault();
      win.location.replace(recoveryUrl());
    });
    exportButton.addEventListener('click', function () {
      exportButton.disabled = true;
      get('startup-status').textContent = '正在只读查找本地存档…';
      scans().then(function (result) {
        rows = result;
        picker.textContent = '';
        rows.forEach(function (row, i) {
          var team = row.teams[row.userTeamId];
          var option = doc.createElement('option');
          option.value = String(i);
          option.textContent = (team && team.shortName || '俱乐部') + ' · ' + row.seasonYear + ' · ' + row.updatedAt.slice(0, 16).replace('T', ' ');
          picker.appendChild(option);
        });
        get('startup-slot-picker').hidden = rows.length === 0;
        get('startup-status').textContent = rows.length ? '请选择存档。下载不会清空或修改旧档。' : '没有找到可读取的存档。请确认是原本玩游戏的网址和浏览器。';
      }).catch(function (error) {
        get('startup-status').textContent = '无法读取旧档：' + describe(error);
      }).then(function () { exportButton.disabled = false; });
    });
    download.addEventListener('click', function () {
      var row = rows[Number(picker.value)];
      if (!row) return;
      try {
        if (row.reportBlocks && (!row.reportData || row.reportData.length !== row.reportBlocks.length)) throw Error('战报分块缺失');
        // A raw snapshot is also accepted by the existing strict game import.
        var href = URL.createObjectURL(new Blob([JSON.stringify(row)], { type:'application/json' }));
        var link = doc.createElement('a');
        link.download = '电竞经理-' + row.seasonYear + '-恢复备份.json';
        link.href = href;
        doc.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(function () { URL.revokeObjectURL(href); }, 30000);
        get('startup-status').textContent = '已发起下载。可在游戏恢复后通过「导入存档」读取。';
      } catch (error) { get('startup-status').textContent = '下载失败：' + describe(error); }
    });
  }
  doc.addEventListener('DOMContentLoaded', wire, { once: true });
}());
