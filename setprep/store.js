/* Set Prep - storage.
   Two backends with the same shape (rows of {coll, id, json}):
   - local: this browser only (used until shared storage is switched on)
   - shared: the hub's server (server.js) on Railway, behind a team passcode
   Switch by setting SP.CONFIG.apiUrl in setprep/config.js. */
(function (SP) {
  'use strict';
  var LS_ROWS = 'sp:rows', LS_PASS = 'sp:pass', LS_NAME = 'sp:name';
  var COLLS = ['songs', 'sets', 'people', 'settings'];

  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } }

  var store = SP.store = {
    data: { songs: {}, sets: {}, people: {}, settings: {} },
    mode: (SP.CONFIG && SP.CONFIG.apiUrl) ? 'shared' : 'local',
    status: 'idle',
    listeners: [],
    pass: function () { return lsGet(LS_PASS) || ''; },
    setPass: function (p) { lsSet(LS_PASS, p); },
    me: function () { return lsGet(LS_NAME) || ''; },
    setMe: function (n) { lsSet(LS_NAME, n); },
    onStatus: function (fn) { this.listeners.push(fn); },
    setStatus: function (s, msg) { this.status = s; this.statusMsg = msg || ''; this.listeners.forEach(function (f) { f(s, msg); }); }
  };

  function applyRows(rows) {
    var d = { songs: {}, sets: {}, people: {}, settings: {} };
    rows.forEach(function (r) {
      if (COLLS.indexOf(r.coll) < 0) return;
      try { d[r.coll][r.id] = JSON.parse(r.json); } catch (e) { /* skip bad row */ }
    });
    // merge settings over defaults
    var def = SP.defaults();
    Object.keys(def).forEach(function (k) {
      d.settings[k] = Object.assign({}, def[k], d.settings[k] || {});
    });
    store.data = d;
  }

  function localRows() {
    try { return JSON.parse(lsGet(LS_ROWS) || '[]'); } catch (e) { return []; }
  }
  function saveLocalRows(rows) { lsSet(LS_ROWS, JSON.stringify(rows)); }

  function upsertLocal(rows, coll, id, json) {
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].coll === coll && rows[i].id === id) {
        if (json === null) rows.splice(i, 1); else rows[i].json = json;
        return;
      }
    }
    if (json !== null) rows.push({ coll: coll, id: id, json: json });
  }

  function api(body) {
    return fetch(SP.CONFIG.apiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // simple request: no CORS preflight
      body: JSON.stringify(Object.assign({ pass: store.pass(), by: store.me() }, body))
    }).then(function (r) { return r.json(); }).then(function (j) {
      if (!j.ok) throw new Error(j.error || 'Save failed');
      return j;
    });
  }

  store.load = function () {
    if (store.mode === 'local') {
      applyRows(localRows());
      store.setStatus('local');
      return Promise.resolve();
    }
    store.setStatus('loading');
    return api({ action: 'all' }).then(function (j) {
      var local = localRows();
      if (!(j.rows || []).length && local.length) {
        // First time shared: copy what this device already has up to the server
        return api({ action: 'putMany', rows: local }).then(function () { return api({ action: 'all' }); });
      }
      return j;
    }).then(function (j) {
      applyRows(j.rows || []);
      saveLocalRows(j.rows || []); // offline copy for reading
      store.setStatus('saved');
    }).catch(function (e) {
      applyRows(localRows());
      store.setStatus(/passcode/i.test(e.message) ? 'passcode' : 'offline', e.message);
      throw e;
    });
  };

  var queue = Promise.resolve();
  store.putMany = function (list) { // list of [coll, rec] or [coll, id, null] for delete
    var rows = localRows(), payload = [];
    list.forEach(function (x) {
      var coll = x[0], rec = x[1];
      var id = typeof rec === 'string' ? rec : rec.id;
      if (x[2] === null || rec === null) {
        delete store.data[coll][id];
        upsertLocal(rows, coll, id, null);
        payload.push({ coll: coll, id: id, del: true });
      } else {
        rec.updatedAt = new Date().toISOString();
        if (store.me()) rec.updatedBy = store.me();
        store.data[coll][id] = rec;
        var json = JSON.stringify(rec);
        upsertLocal(rows, coll, id, json);
        payload.push({ coll: coll, id: id, json: json });
      }
    });
    saveLocalRows(rows);
    if (store.mode === 'local') { store.setStatus('local'); return Promise.resolve(); }
    store.setStatus('saving');
    queue = queue.then(function () {
      return api({ action: 'putMany', rows: payload });
    }).then(function () { store.setStatus('saved'); })
      .catch(function (e) { store.setStatus('error', e.message); });
    return queue;
  };
  store.put = function (coll, rec) { return store.putMany([[coll, rec]]); };
  store.del = function (coll, id) { return store.putMany([[coll, id, null]]); };

  store.exportAll = function () {
    return JSON.stringify({ exported: new Date().toISOString(), data: store.data }, null, 1);
  };

})(window.SP = window.SP || {});
