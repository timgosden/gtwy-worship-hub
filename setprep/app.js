/* Set Prep - UI. Builds drafts only: nothing is ever sent, posted or emailed from here. */
(function () {
  'use strict';
  const SP = window.SP, D = SP.date, store = SP.store;

  /* ── helpers ── */
  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => Array.from((el || document).querySelectorAll(s));
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const data = () => store.data;
  const settings = () => store.data.settings;
  const songsList = () => Object.values(data().songs).sort((a, b) => a.title.localeCompare(b.title));
  const setsList = () => Object.values(data().sets).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
  const ctx = () => ({ songs: data().songs, songsList: songsList(), settings: settings() });
  const today = () => D.today();
  const lsGet = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } };

  const S = {
    view: lsGet('sp:view') || 'dash',
    setId: null, draft: null,
    outTab: 'wa', songQ: '', libQ: '',
    filters: { leader: '', svc: '', range: 'all' },
    schedFrom: null, importRes: null, tplLeader: '', editSong: null
  };

  function toast(msg) {
    const t = $('#sp-toast'); t.textContent = msg; t.classList.add('on');
    clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('on'), 1800);
  }

  function copy(text) {
    const done = () => toast('Copied');
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(done, () => fallback());
    else fallback();
    function fallback() {
      const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); done(); } catch (e) { alert('Copy failed - select the text and copy it manually.'); }
      ta.remove();
    }
  }

  function leaders() {
    const set = new Set();
    Object.values(data().people).forEach(p => { if (p.leader) set.add(p.name); });
    setsList().forEach(s => { if (s.leader) set.add(s.leader); });
    return Array.from(set).sort();
  }

  function chip(level, msg) { return `<span class="chip ${level}">${esc(msg)}</span>`; }

  /* ── set helpers ── */
  function blankSet(date, svcId) {
    return {
      id: SP.slotId(date, svcId), date, svcId, leader: '', theme: '', chartsLink: '',
      items: [], band: [], tech: '', serviceNotes: '', soundNotes: '', cues: '', greeting: '', signoff: '',
      responseTBC: false, checklist: {}, times: {}
    };
  }
  function curSet() { return data().sets[S.setId] || S.draft; }
  function openSet(id) {
    const [date, svcId] = id.split('_');
    S.setId = id;
    S.draft = data().sets[id] ? null : blankSet(date, svcId);
    go('build');
  }
  let saveT = null;
  function saveSet(set, now) {
    if (!data().sets[set.id]) { data().sets[set.id] = set; S.draft = null; }
    clearTimeout(saveT);
    if (now) return store.put('sets', set);
    saveT = setTimeout(() => store.put('sets', set), 600);
  }
  function prevSet(set) {
    return setsList().filter(s => s.date < set.date && s.svcId === set.svcId && (s.items || []).length).pop();
  }
  function setStatus(set) {
    if (!set || !(set.items || []).length) return { cls: '', txt: 'No set yet' };
    if (set.posted) {
      const ch = SP.changes(set, ctx());
      return ch.length ? { cls: 'warn', txt: 'Changed since posted' } : { cls: 'ok', txt: 'Posted' };
    }
    return { cls: 'gold', txt: 'Draft' };
  }
  function missingRoles(set) {
    const req = settings().roles.required || [];
    const roles = (set && set.band || []).filter(b => b.name).map(b => b.role.toLowerCase());
    return req.filter(r => !roles.some(x => x.split(/[\/,&+ ]+/).indexOf(r.toLowerCase()) >= 0 || x.indexOf(r.toLowerCase()) >= 0));
  }

  /* ── status pill ── */
  function renderStatus() {
    const el = $('#sp-status'); if (!el) return;
    const s = store.status;
    const map = {
      local: ['warn', 'Saved on this device only'], loading: ['', 'Loading...'], saving: ['', 'Saving...'],
      saved: ['ok', 'Saved and shared'], offline: ['err', 'Offline - showing last copy'], error: ['err', 'Not saved: ' + (store.statusMsg || '')],
      passcode: ['err', 'Passcode needed']
    };
    const m = map[s] || ['', s];
    el.className = 'sp-status ' + m[0]; el.textContent = m[1];
  }
  store.onStatus(renderStatus);

  /* ── routing ── */
  const VIEWS = [
    ['dash', 'Dashboard'], ['build', 'Set builder'], ['sets', 'All sets'], ['songs', 'Songs'],
    ['sched', 'Schedule'], ['import', 'Import'], ['settings', 'Settings']
  ];
  function go(v) { S.view = v; lsSet('sp:view', v); render(); window.scrollTo(0, 0); }

  function render() {
    $('#sp-tabs').innerHTML = VIEWS.map(([k, l]) => `<button class="sp-tab ${S.view === k ? 'on' : ''}" data-act="go" data-v="${k}">${l}</button>`).join('');
    const fn = { dash: vDash, build: vBuild, sets: vSets, songs: vSongs, sched: vSched, import: vImport, settings: vSettings }[S.view] || vDash;
    $('#sp-view').innerHTML = fn();
    if (S.view === 'build') refreshOutputs();
  }

  /* ════════ DASHBOARD ════════ */
  function weekSlots(offsetWeeks) {
    const mon = D.add(D.weekStart(today()), offsetWeeks * 7);
    return SP.slots(settings(), mon, D.add(mon, 6));
  }

  function vDash() {
    const t = today();
    let html = '';
    // Due and overdue checklist items in the next 2 weeks (and anything overdue)
    const slots = SP.slots(settings(), D.add(t, -14), D.add(t, 14));
    const due = [];
    slots.forEach(sl => {
      const set = data().sets[sl.id] || blankSet(sl.date, sl.svcId);
      if (sl.date < t) return;
      SP.checklistFor(settings(), set, t).forEach(c => {
        if (!c.done && (c.state === 'overdue' || c.state === 'today' || D.diff(t, c.due) <= 2)) due.push({ c, sl });
      });
    });
    if (due.length) {
      html += `<div class="sp-card" style="margin-bottom:14px"><h3>Due now <span class="sp-small">reminders show here</span></h3>` +
        due.map(({ c, sl }) => checkRow(sl.id, c, true)).join('') + `</div>`;
    }
    // Rotation decisions
    const decide = songsList().filter(s => { const r = SP.rotationStatus(s, setsList(), t); return r && r.needsDecision; });
    if (decide.length) {
      html += `<div class="sp-banner">New song rotation finished: <b>${decide.map(s => esc(s.title)).join(', ')}</b>. Decide what happens next on the <a href="#" data-act="go" data-v="songs" style="color:var(--gold)">Songs</a> page.</div>`;
    }
    html += `<div class="sp-grid two">` + weekCard('This week', weekSlots(0)) + weekCard('Next week', weekSlots(1)) + `</div>`;
    // Leader gaps
    const gaps = SP.slots(settings(), t, D.add(t, 56)).filter(sl => !(data().sets[sl.id] || {}).leader);
    html += `<div class="sp-card" style="margin-top:14px"><h3>Leader gaps <span class="sp-small">next 8 weeks</span></h3>` +
      (gaps.length ? `<div class="chips">${gaps.map(g => `<span class="chip warn">${esc(D.short(g.date))} - ${esc(g.name)}</span>`).join('')}</div>
        <div style="margin-top:10px"><button class="sp-btn sm" data-act="go" data-v="sched">Plan leaders</button></div>`
        : `<p class="sp-muted">Every service has a leader.</p>`) + `</div>`;
    if (!songsList().length) {
      html += `<div class="sp-banner" style="margin-top:14px">No songs yet. Go to <b>Import</b> to load past sets from WhatsApp, or <b>Settings</b> to load this week's sample set.</div>`;
    }
    return html;
  }

  function checkRow(slotId, c, showSet) {
    const sl = slotId.split('_');
    return `<label class="sp-check ${c.state}">
      <input type="checkbox" class="sp-cb" data-act="tick" data-slot="${slotId}" data-step="${c.id}" ${c.done ? 'checked' : ''}>
      <span class="lbl">${esc(c.label)}${showSet ? ` <span class="sp-small">- ${esc(D.short(sl[0]))}</span>` : ''}</span>
      <span class="due">${c.done ? 'Done' : c.state === 'overdue' ? 'Overdue (' + D.short(c.due) + ')' : c.state === 'today' ? 'Due today' : 'Due ' + D.short(c.due)}</span>
    </label>`;
  }

  function weekCard(title, slots) {
    if (!slots.length) return `<div class="sp-card sp-week"><h3>${title}</h3><p class="sp-muted">No services.</p></div>`;
    return slots.map(sl => {
      const set = data().sets[sl.id];
      const st = setStatus(set);
      const s = set || blankSet(sl.date, sl.svcId);
      const cl = SP.checklistFor(settings(), s, today());
      const doneN = cl.filter(c => c.done).length;
      const newDue = SP.newSongPrompts(s, ctx(), setsList());
      const miss = missingRoles(set);
      const songs = (s.items || []).map(i => (data().songs[i.songId] || {}).title || i.title).filter(Boolean);
      return `<div class="sp-card sp-week">
        <h3>${title} <small>${esc(D.pretty(sl.date))}</small></h3>
        <dl class="sp-kv">
          <dt>Service</dt><dd>${esc(sl.name)}${sl.time ? ' - ' + esc(D.time12(sl.time)) : ''}${s.theme ? ' - ' + esc(s.theme) : ''}</dd>
          <dt>Leader</dt><dd>${s.leader ? esc(s.leader) : '<span class="chip warn">Nobody yet</span>'}</dd>
          <dt>Set</dt><dd><span class="chip ${st.cls}">${st.txt}</span>${songs.length ? `<div class="sp-tl-songs">${songs.map(esc).join(' / ')}</div>` : ''}</dd>
          <dt>New songs</dt><dd>${newDue.length ? newDue.map(n => chip('gold', n.song.title + ' due')).join(' ') : '<span class="sp-small">None due</span>'}</dd>
          <dt>Checklist</dt><dd>${doneN} of ${cl.length} done</dd>
          <dt>Rota</dt><dd>${!set || !(set.band || []).length ? '<span class="chip warn">No rota yet</span>' : miss.length ? chip('warn', 'Missing: ' + miss.join(', ')) : chip('ok', 'Filled')}</dd>
        </dl>
        ${cl.map(c => checkRow(sl.id, c)).join('')}
        <div class="sp-row" style="margin-top:12px"><button class="sp-btn gold" data-act="open" data-id="${sl.id}">Open set builder</button></div>
      </div>`;
    }).join('');
  }

  /* ════════ SET BUILDER ════════ */
  function slotOptions(cur) {
    const t = today();
    const sl = SP.slots(settings(), D.add(t, -28), D.add(t, 70));
    const ids = new Set(sl.map(s => s.id));
    setsList().forEach(s => { if (!ids.has(s.id)) sl.push({ id: s.id, date: s.date, name: SP.serviceName(settings(), s.svcId) }); });
    if (cur && !sl.some(s => s.id === cur.id)) sl.push({ id: cur.id, date: cur.date, name: SP.serviceName(settings(), cur.svcId) });
    sl.sort((a, b) => a.date < b.date ? 1 : -1);
    return sl.map(s => `<option value="${s.id}" ${cur && cur.id === s.id ? 'selected' : ''}>${esc(D.pretty(s.date))} - ${esc(s.name)}${data().sets[s.id] && (data().sets[s.id].items || []).length ? ' ✓' : ''}</option>`).join('');
  }

  function defaultSlotId() {
    const up = SP.slots(settings(), today(), D.add(today(), 13));
    return up.length ? up[0].id : SP.slotId(D.sundayOnOrAfter(today()), 'sun-am');
  }

  function vBuild() {
    if (!curSet()) {
      const id = defaultSlotId();
      S.setId = id; S.draft = data().sets[id] ? null : blankSet(id.split('_')[0], id.split('_')[1]);
    }
    const set = curSet();
    const c = ctx();
    const all = setsList();
    const prompts = SP.newSongPrompts(set, c, all);
    const tm = SP.timesFor(settings(), set);
    const miss = missingRoles(set);
    const changes = set.posted ? SP.changes(set, c) : [];
    const lead = leaders();

    let n = 0;
    const songsHtml = (set.items || []).map((it, idx) => {
      const song = data().songs[it.songId] || {};
      const warns = SP.songWarnings(it, set, c, all);
      const num = it.section === 'response' ? 'R' : ++n;
      return `<div class="sp-song ${it.section === 'response' ? 'resp' : ''}">
        <div class="sp-song-top">
          <div class="sp-num">${num}</div>
          <div style="flex:1;min-width:0">
            <div class="sp-song-title">${esc(song.title || it.title || '?')}</div>
            <div class="sp-song-sub">${esc([song.authors, song.ccli ? 'CCLI ' + song.ccli : 'No CCLI', song.bpm ? song.bpm + ' BPM' : '', song.time].filter(Boolean).join(' · '))}</div>
          </div>
          <div class="sp-move">
            <button class="sp-btn icon sm" data-act="mv" data-i="${idx}" data-d="-1" aria-label="Move up">↑</button>
            <button class="sp-btn icon sm" data-act="mv" data-i="${idx}" data-d="1" aria-label="Move down">↓</button>
            <button class="sp-btn icon sm danger" data-act="rm" data-i="${idx}" aria-label="Remove">✕</button>
          </div>
        </div>
        <div class="sp-song-ctl">
          <input class="sp-in sm" data-in="item" data-i="${idx}" data-k="key" value="${esc(it.key)}" placeholder="${esc(song.key || 'Key')}" aria-label="Key this week">
          <input class="sp-in grow" data-in="item" data-i="${idx}" data-k="msg" value="${esc(it.msg)}" placeholder="In message (e.g. Bridge only)">
          <input class="sp-in grow" data-in="item" data-i="${idx}" data-k="notes" value="${esc(it.notes)}" placeholder="Click sheet note (e.g. GROOVE)">
          <select class="sp-sel" style="width:auto" data-in="item" data-i="${idx}" data-k="section">
            <option value="main" ${it.section !== 'response' ? 'selected' : ''}>Main set</option>
            <option value="response" ${it.section === 'response' ? 'selected' : ''}>Response</option>
          </select>
          <label class="sp-small sp-row" style="gap:4px"><input type="checkbox" class="sp-cb" data-in="item" data-i="${idx}" data-k="isNew" ${it.isNew ? 'checked' : ''}>NEW</label>
          <label class="sp-small sp-row" style="gap:4px"><input type="checkbox" class="sp-cb" data-in="item" data-i="${idx}" data-k="maybe" ${it.maybe ? 'checked' : ''}>Maybe</label>
        </div>
        ${warns.length ? `<div class="chips">${warns.map(w => chip(w.level, w.msg)).join('')}</div>` : ''}
      </div>`;
    }).join('');

    return `
    <div class="sp-card" style="margin-bottom:14px">
      <div class="sp-row">
        <div class="grow" style="flex:2 1 260px"><label class="sp-lbl">Service</label>
          <select class="sp-sel" data-act-change="pickslot">${slotOptions(set)}</select></div>
        <div class="grow"><label class="sp-lbl">Other date</label>
          <input class="sp-in" type="date" data-act-change="pickdate" value=""></div>
      </div>
    </div>

    ${prompts.map(p => `<div class="sp-banner">New song due this week: <b>${esc(p.song.title)}</b>${p.state === 'monthly' ? ' (monthly follow-up)' : ''}. <button class="sp-btn sm gold" data-act="addsong" data-id="${p.song.id}" data-new="1">Add it</button></div>`).join('')}
    ${changes.length ? `<div class="sp-banner warn"><b>Changed since it was posted (${esc(new Date(set.posted.at).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))}):</b><br>${changes.map(esc).join('<br>').replace(/\n/g, '<br>')}<br><button class="sp-btn sm" style="margin-top:8px" data-act="otab" data-t="fu">Write a correction</button></div>` : ''}

    <div class="sp-grid build">
      <div>
        <div class="sp-card" style="margin-bottom:14px">
          <div class="sp-fields">
            <div class="sp-field"><label>Worship leader</label>
              <input class="sp-in" list="sp-leaders" data-in="set" data-k="leader" value="${esc(set.leader)}" placeholder="Name">
              <datalist id="sp-leaders">${lead.map(l => `<option value="${esc(l)}">`).join('')}</datalist></div>
            <div class="sp-field"><label>Theme (optional)</label><input class="sp-in" data-in="set" data-k="theme" value="${esc(set.theme)}" placeholder="e.g. Advent 2 - Peace"></div>
            <div class="sp-field" style="grid-column:1/-1"><label>WorshipTools Charts link</label>
              <div class="sp-row"><input class="sp-in grow" data-in="set" data-k="chartsLink" value="${esc(set.chartsLink)}" placeholder="https://charts.worshiptools.com/.../list/.../music">
              ${set.chartsLink ? `<a class="sp-btn sm" href="${esc(set.chartsLink)}" target="_blank" rel="noopener">Open</a>` : ''}</div></div>
          </div>
        </div>

        <div class="sp-card" style="margin-bottom:14px">
          <h3>Songs <span class="sp-row">
            <button class="sp-btn sm" data-act="dupe">Duplicate last week</button>
            <button class="sp-btn sm" data-act="clicksheet">Click sheet</button></span></h3>
          ${songsHtml || '<p class="sp-muted" style="margin-bottom:10px">No songs yet. Search the library below, or duplicate last week.</p>'}
          <div class="sp-search" style="margin-top:10px">
            <input class="sp-in" id="sp-songq" data-in="songq" placeholder="Add a song: search title, author or CCLI" autocomplete="off">
            <div class="sp-results" id="sp-results" hidden></div>
          </div>
          <label class="sp-row sp-small" style="margin-top:10px"><input type="checkbox" class="sp-cb" data-in="set" data-k="responseTBC" ${set.responseTBC ? 'checked' : ''}> Response TBC</label>
        </div>

        <div class="sp-card" style="margin-bottom:14px">
          <h3>Band and rota <span class="sp-small">from ChurchSuite</span></h3>
          ${miss.length && (set.band || []).length ? `<div class="sp-banner warn">Missing: ${esc(miss.join(', '))}</div>` : ''}
          ${(set.band || []).map((b, i) => `<div class="sp-row" style="margin-bottom:6px">
            <input class="sp-in grow" data-in="band" data-i="${i}" data-k="role" value="${esc(b.role)}" placeholder="Role">
            <input class="sp-in grow" data-in="band" data-i="${i}" data-k="name" value="${esc(b.name)}" placeholder="Name">
            <input class="sp-in" style="width:130px" data-in="band" data-i="${i}" data-k="extra" value="${esc(b.extra)}" placeholder="Extra">
            <button class="sp-btn icon sm danger" data-act="bandrm" data-i="${i}" aria-label="Remove">✕</button></div>`).join('')}
          <div class="sp-row"><button class="sp-btn sm" data-act="bandadd">Add person</button></div>
          <details style="margin-top:12px"><summary class="sp-small" style="cursor:pointer">Paste the rota from ChurchSuite</summary>
            <textarea class="sp-ta" id="sp-rotapaste" placeholder="Paste Role and Name rows here (tab-separated)" style="margin-top:8px"></textarea>
            <div class="sp-row" style="margin-top:6px"><button class="sp-btn sm gold" data-act="rotause">Use this rota</button>
            <span class="sp-small">Replaces the band list above.</span></div></details>
        </div>

        <div class="sp-card" style="margin-bottom:14px">
          <h3>Notes</h3>
          <div class="sp-fields">
            <div class="sp-field"><label>Greeting</label><input class="sp-in" data-in="set" data-k="greeting" value="${esc(set.greeting)}" placeholder="e.g. Morning!"></div>
            <div class="sp-field"><label>Sign-off</label><input class="sp-in" data-in="set" data-k="signoff" value="${esc(set.signoff)}" placeholder="e.g. Thanks everyone!"></div>
            <div class="sp-field" style="grid-column:1/-1"><label>Tech (IEMs, click, monitors, amps)</label><input class="sp-in" data-in="set" data-k="tech" value="${esc(set.tech)}" placeholder="All IEMs + Click"></div>
            <div class="sp-field" style="grid-column:1/-1"><label>Service notes</label><textarea class="sp-ta" data-in="set" data-k="serviceNotes" placeholder="e.g. We're doing communion">${esc(set.serviceNotes)}</textarea></div>
            <div class="sp-field" style="grid-column:1/-1"><label>For sound and media</label><textarea class="sp-ta" data-in="set" data-k="soundNotes" placeholder="Who sings lead where, how a new song is introduced...">${esc(set.soundNotes)}</textarea></div>
            <div class="sp-field" style="grid-column:1/-1"><label>Video and lighting cues</label><input class="sp-in" data-in="set" data-k="cues" value="${esc(set.cues)}"></div>
          </div>
        </div>

        <div class="sp-card" style="margin-bottom:14px">
          <h3>Times <span class="sp-small">${tm.overridden ? 'changed for this week' : 'defaults'}</span></h3>
          <div class="sp-fields">
            <div class="sp-field"><label>Rehearsal date</label><input class="sp-in" type="date" data-in="times" data-k="rehearsalDate" value="${esc(tm.rehearsalDate)}"></div>
            <div class="sp-field"><label>Rehearsal time</label><input class="sp-in" type="time" data-in="times" data-k="rehearsalTime" value="${esc(tm.rehearsalTime)}"></div>
            <div class="sp-field"><label>Band call</label><input class="sp-in" type="time" data-in="times" data-k="call" value="${esc(tm.call)}"></div>
            <div class="sp-field"><label>Soundcheck</label><input class="sp-in" type="time" data-in="times" data-k="soundcheck" value="${esc(tm.soundcheck)}"></div>
          </div>
          <div class="sp-row" style="margin-top:10px">
            <label class="sp-row sp-small"><input type="checkbox" class="sp-cb" data-in="times" data-k="noRehearsal" ${(set.times || {}).noRehearsal ? 'checked' : ''}> No rehearsal this week</label>
            ${tm.overridden ? '<button class="sp-btn sm" data-act="timesreset">Back to defaults</button>' : ''}
          </div>
        </div>

        <div class="sp-card">
          <h3>Checklist</h3>
          ${SP.checklistFor(settings(), set, today()).map(c => checkRow(set.id, c)).join('')}
        </div>
      </div>

      <div class="sp-sticky">
        <div class="sp-card">
          <h3>Drafts <span class="sp-small">nothing is sent from here</span></h3>
          <div class="sp-otabs">
            ${[['wa', 'WhatsApp'], ['email', 'Email'], ['fu', 'Follow-ups']].map(([k, l]) => `<button class="sp-otab ${S.outTab === k ? 'on' : ''}" data-act="otab" data-t="${k}">${l}</button>`).join('')}
          </div>
          <div id="sp-out"></div>
        </div>
      </div>
    </div>`;
  }

  function refreshOutputs() {
    const set = curSet(); const el = $('#sp-out'); if (!el || !set) return;
    const m = SP.buildMessages(set, ctx());
    const emails = settings().emails.band || '';
    const checks = validateSetForMessage(set);
    const warn = checks.length ? `<div class="sp-banner err">${checks.map(esc).join('<br>')}</div>` : '';
    if (S.outTab === 'wa') {
      el.innerHTML = warn + `<p class="sp-small" style="margin-bottom:6px">Band, sound and media in one message. Edit freely before copying.</p>
        <textarea class="sp-ta mono" id="o-wa">${esc(m.whatsapp)}</textarea>
        <div class="sp-row" style="margin-top:8px">
          <button class="sp-btn gold" data-act="copy" data-src="o-wa">Copy</button>
          <button class="sp-btn wa" data-act="wa" data-src="o-wa">Open in WhatsApp</button>
          <button class="sp-btn" data-act="posted">${set.posted ? 'Mark as posted again' : 'Mark as posted'}</button>
        </div>
        <p class="sp-small" style="margin-top:8px">WhatsApp opens with the text filled in. You choose the group and press send.</p>`;
    } else if (S.outTab === 'email') {
      el.innerHTML = warn + `<div class="sp-field" style="margin-bottom:8px"><label>To (saved band list)</label>
          <input class="sp-in" id="o-to" data-in="emails" value="${esc(emails)}" placeholder="name@example.com, name2@example.com"></div>
        <div class="sp-field" style="margin-bottom:8px"><label>Subject</label><input class="sp-in" id="o-sub" value="${esc(m.emailSubject)}"></div>
        <textarea class="sp-ta mono" id="o-email">${esc(m.emailBody)}</textarea>
        <div class="sp-row" style="margin-top:8px">
          <button class="sp-btn gold" data-act="copy" data-src="o-email">Copy</button>
          <button class="sp-btn" data-act="gmail">Open in Gmail</button>
        </div>
        <p class="sp-small" style="margin-top:8px">Gmail opens a draft. You check it and press send.</p>`;
    } else {
      el.innerHTML = `
        <h4>Running order tweak</h4><textarea class="sp-ta mono" style="min-height:150px" id="o-tw">${esc(m.tweak)}</textarea>
        <div class="sp-row" style="margin-top:6px"><button class="sp-btn sm gold" data-act="copy" data-src="o-tw">Copy</button><button class="sp-btn sm wa" data-act="wa" data-src="o-tw">WhatsApp</button></div>
        <h4>Response song confirmed</h4><textarea class="sp-ta mono" style="min-height:60px" id="o-rs">${esc(m.response)}</textarea>
        <div class="sp-row" style="margin-top:6px"><button class="sp-btn sm gold" data-act="copy" data-src="o-rs">Copy</button><button class="sp-btn sm wa" data-act="wa" data-src="o-rs">WhatsApp</button></div>
        <h4>Correction</h4>${set.posted ? '' : '<p class="sp-small">Mark the set as posted first, then changes show up here.</p>'}
        <textarea class="sp-ta mono" style="min-height:110px" id="o-co">${esc(m.correction)}</textarea>
        <div class="sp-row" style="margin-top:6px"><button class="sp-btn sm gold" data-act="copy" data-src="o-co">Copy</button><button class="sp-btn sm wa" data-act="wa" data-src="o-co">WhatsApp</button></div>`;
    }
    $$('textarea.mono', el).forEach(ta => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight + 4, 720) + 'px'; });
  }

  function validateSetForMessage(set) {
    const out = [];
    (set.items || []).forEach(i => {
      const s = data().songs[i.songId];
      if (!s) out.push('"' + (i.title || '?') + '" is not in the song library');
      else if (s.ccli === SP.LICENCE) out.push(s.title + ': 1132828 is our church licence, not a song number');
    });
    return out;
  }

  function songSearch(q) {
    const box = $('#sp-results'); if (!box) return;
    q = q.trim();
    if (!q) { box.hidden = true; return; }
    const nq = SP.norm(q);
    const res = songsList().filter(s => (SP.norm(s.title) + ' ' + (s.ccli || '') + ' ' + SP.norm(s.authors || '')).indexOf(nq) >= 0).slice(0, 12);
    const set = curSet();
    box.innerHTML = res.map(s => {
      const st = SP.songStats(s.id, setsList().filter(x => x.id !== set.id), set.date);
      return `<div class="sp-res" data-act="addsong" data-id="${s.id}"><b>${esc(s.title)}</b>
        <small>${esc([s.authors, s.ccli ? 'CCLI ' + s.ccli : 'No CCLI', s.key ? 'Key ' + s.key : '', st.last ? 'Last ' + D.short(st.last) : 'Never played', st.c4 ? st.c4 + ' of last 4 wks' : ''].filter(Boolean).join(' · '))}</small></div>`;
    }).join('') + `<div class="sp-res" data-act="newsong" data-title="${esc(q)}"><b>+ Add "${esc(q)}" to the library</b><small>Enter key, BPM, CCLI and authors once</small></div>`;
    box.hidden = false;
  }

  function addSongToSet(id, markNew) {
    const set = curSet(); const song = data().songs[id];
    if (!song) return;
    if ((set.items || []).some(i => i.songId === id)) { toast('Already in the set'); return; }
    const rs = SP.rotationStatus(song, setsList(), set.date);
    set.items.push({ songId: id, key: song.key || '', msg: '', notes: '', section: 'main', isNew: !!markNew || !!(rs && (rs.state === 'due') && D.diff(song.rotation.start, set.date) < 28) });
    saveSet(set); render();
    setTimeout(() => { const q = $('#sp-songq'); if (q) q.focus(); }, 0);
  }

  /* ── click sheet ── */
  function openClickSheet() {
    const set = curSet(); const light = lsGet('sp:cslight') === '1';
    const rows = (set.items || []).map((i, idx) => ({ i, s: data().songs[i.songId] || {}, idx }));
    let n = 0;
    const el = document.createElement('div');
    el.className = 'cs' + (light ? ' light' : ''); el.id = 'sp-cs';
    el.innerHTML = `<div class="cs-bar">
        <button class="sp-btn" data-act="cstheme">${light ? 'Dark view' : 'Light / print view'}</button>
        <button class="sp-btn" data-act="csprint">Print</button>
        <button class="sp-btn gold" data-act="csclose">Close</button></div>
      <h2>${esc(SP.serviceName(settings(), set.svcId))} - ${esc(D.pretty(set.date))}</h2>
      <div class="cs-sub">${esc([set.theme, set.leader].filter(Boolean).join(' - '))}</div>
      <table><thead><tr><th>#</th><th>Song</th><th>Key</th><th>BPM</th><th>Time</th><th>Notes</th></tr></thead><tbody>
      ${rows.map(({ i, s }) => `<tr class="${i.section === 'response' ? 'cs-resp' : ''}">
        <td class="n">${i.section === 'response' ? 'R' : ++n}</td>
        <td>${esc(s.title || i.title)}${i.isNew ? ' <small>(NEW)</small>' : ''}</td>
        <td class="k">${esc(i.key || s.key || '')}</td><td class="b">${esc(s.bpm || '?')}</td><td class="t">${esc(s.time || '')}</td>
        <td class="cs-notes">${esc([i.msg, i.notes].filter(Boolean).join('. '))}</td></tr>`).join('')}
      ${set.responseTBC && !rows.some(r => r.i.section === 'response') ? '<tr class="cs-resp"><td class="n">R</td><td colspan="5">Response TBC</td></tr>' : ''}
      </tbody></table>
      <div class="cs-foot">${esc(SP.timesLine(settings(), set))}${set.tech ? '<br>' + esc(set.tech) : ''}</div>`;
    document.body.appendChild(el);
  }

  /* ════════ ALL SETS (timeline) ════════ */
  function vSets() {
    const f = S.filters, t = today();
    const lead = leaders();
    const svcs = settings().services.recurring.concat(settings().services.oneOffs || []);
    // existing sets plus empty upcoming slots (next 8 weeks)
    const rows = setsList().map(s => ({ id: s.id, date: s.date, svcId: s.svcId, set: s }));
    SP.slots(settings(), t, D.add(t, 56)).forEach(sl => { if (!data().sets[sl.id]) rows.push({ id: sl.id, date: sl.date, svcId: sl.svcId, set: null }); });
    let list = rows.filter(r => (!f.leader || (r.set && r.set.leader === f.leader)) && (!f.svc || r.svcId === f.svc) &&
      (f.range === 'all' || (f.range === 'upcoming' ? r.date >= t : r.date < t)));
    list.sort((a, b) => a.date < b.date ? 1 : -1);
    let html = `<div class="sp-card" style="margin-bottom:6px"><div class="sp-row">
      <select class="sp-sel grow" data-in="filter" data-k="leader"><option value="">All leaders</option>${lead.map(l => `<option ${f.leader === l ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>
      <select class="sp-sel grow" data-in="filter" data-k="svc"><option value="">All services</option>${svcs.map(s => `<option value="${s.id}" ${f.svc === s.id ? 'selected' : ''}>${esc(s.name)}${s.date ? ' (' + D.short(s.date) + ')' : ''}</option>`).join('')}</select>
      <select class="sp-sel grow" data-in="filter" data-k="range">${[['all', 'Past and upcoming'], ['upcoming', 'Upcoming'], ['past', 'Past']].map(([k, l]) => `<option value="${k}" ${f.range === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
    </div></div>`;
    let month = '';
    const thisSun = D.sundayOnOrAfter(t);
    list.forEach(r => {
      const m = D.monthName(r.date);
      if (m !== month) { html += `<div class="sp-month">${esc(m)}</div>`; month = m; }
      const s = r.set, st = setStatus(s);
      const dd = new Date(D.parse(r.date));
      const songs = s ? (s.items || []).map(i => { const so = data().songs[i.songId] || {}; return esc(so.title || i.title) + (i.key ? ' <b>' + esc(i.key) + '</b>' : '') + (i.section === 'response' ? ' (R)' : ''); }).join(' / ') : '';
      const newDue = r.date >= t ? SP.newSongPrompts(s || blankSet(r.date, r.svcId), ctx(), setsList()) : [];
      html += `<div class="sp-tl ${r.date < t ? 'past' : ''} ${r.date === thisSun ? 'today' : ''}" data-act="open" data-id="${r.id}">
        <div class="sp-tl-date">${dd.getUTCDate()}<small>${D.DAYS[dd.getUTCDay()].slice(0, 3)}</small></div>
        <div style="min-width:0"><b>${esc(SP.serviceName(settings(), r.svcId))}</b> - ${s && s.leader ? esc(s.leader) : '<span class="chip warn">No leader</span>'}${s && s.theme ? ' <span class="sp-small">' + esc(s.theme) + '</span>' : ''}
          ${songs ? `<div class="sp-tl-songs">${songs}</div>` : ''}
          ${newDue.length ? `<div class="chips">${newDue.map(n => chip('gold', 'New due: ' + n.song.title)).join('')}</div>` : ''}</div>
        <div><span class="chip ${st.cls}">${st.txt}</span></div></div>`;
    });
    if (!list.length) html += '<p class="sp-muted" style="margin-top:16px">No sets match.</p>';
    return html;
  }

  /* ════════ SONGS ════════ */
  function vSongs() {
    const t = today(), all = setsList();
    const q = SP.norm(S.libQ);
    const list = songsList().filter(s => !q || (SP.norm(s.title) + ' ' + (s.ccli || '') + ' ' + SP.norm(s.authors || '')).indexOf(q) >= 0);
    const rot = songsList().filter(s => s.rotation && !s.rotation.archived);
    const arch = songsList().filter(s => s.introduced || (s.rotation && s.rotation.archived)).filter(s => !(s.rotation && !s.rotation.archived));

    let html = `<div class="sp-card" style="margin-bottom:14px"><h3>New songs <span class="sp-small">rotation default 3 on, 1 off</span></h3>`;
    if (!rot.length) html += '<p class="sp-muted">No songs in rotation. Edit a song and tick "New song" to start one.</p>';
    rot.forEach(s => {
      const r = SP.rotationStatus(s, all, t);
      const thisSun = D.sundayOnOrAfter(t);
      const ro = s.rotation;
      html += `<div style="padding:12px 0;border-bottom:1px solid var(--border)">
        <div class="sp-row"><b class="grow">${esc(s.title)}</b>
          <span class="chip ${r.state === 'due' ? 'gold' : r.state === 'ended' ? 'warn' : ''}">${({ due: 'Due this week', rest: 'Resting this week', before: 'Starts ' + D.short(ro.start), ended: 'Rotation finished', graduated: 'Graduated', monthly: 'Monthly follow-up', skipped: 'Skipped week' })[r.state] || r.state}</span>
          <button class="sp-btn sm" data-act="editsong" data-id="${s.id}">Edit</button></div>
        <div class="sp-small">From ${esc(D.short(ro.start))}: ${ro.on} on, ${ro.off} off, ${ro.cycles} cycle${ro.cycles > 1 ? 's' : ''}. Ends ${esc(D.short(r.end))}.</div>
        <div class="sp-strip">${r.weeks.map(w => `<div class="sp-wk ${w.state} ${w.played ? 'played' : ''} ${w.missed ? 'missed' : ''} ${w.playedOnRest ? 'bad' : ''} ${w.date === thisSun ? 'now' : ''}"><b>${w.state === 'due' ? (w.played ? 'Played' : w.missed ? 'Missed' : 'Due') : w.state === 'rest' ? (w.playedOnRest ? 'Played' : 'Rest') : 'Shifted'}</b>${esc(D.short(w.date).slice(4))}</div>`).join('')}</div>
        ${r.missed.length ? `<div class="sp-row"><span class="sp-small">Missed ${r.missed.map(w => D.short(w.date)).join(', ')}.</span> <button class="sp-btn sm" data-act="shift" data-id="${s.id}" data-d="${r.missed[r.missed.length - 1].date}">Shift the plan back a week</button></div>` : ''}
        ${r.needsDecision ? `<div class="sp-banner" style="margin-top:8px">Rotation finished. What happens next?
          <div class="sp-row" style="margin-top:8px">
            <button class="sp-btn sm gold" data-act="after" data-id="${s.id}" data-v="normal">Normal rotation</button>
            <button class="sp-btn sm" data-act="after" data-id="${s.id}" data-v="monthly">At least monthly for 3 months</button>
            <button class="sp-btn sm" data-act="after" data-id="${s.id}" data-v="again">Run another cycle</button></div></div>` : ''}
        ${ro.after ? `<div class="sp-row" style="margin-top:6px"><span class="sp-small">Next: ${ro.after === 'monthly' ? 'at least monthly until ' + D.short(ro.afterUntil) : 'normal rotation'}.</span> <button class="sp-btn sm" data-act="archive" data-id="${s.id}">Move to archive</button></div>` : ''}
      </div>`;
    });
    html += `</div>`;

    html += `<div class="sp-card" style="margin-bottom:14px"><h3>Song library <span class="sp-row">
        <button class="sp-btn sm" data-act="newsong" data-title="">Add song</button>
        <label class="sp-btn sm" style="cursor:pointer">SongSelect .txt<input type="file" accept=".txt" data-act-change="ssimport" hidden></label>
        <button class="sp-btn sm" data-act="songbank">Sync from Song Bank</button></span></h3>
      <input class="sp-in" data-in="libq" value="${esc(S.libQ)}" placeholder="Search ${songsList().length} songs" style="margin-bottom:10px">
      <div class="sp-table-wrap"><table class="sp-table"><thead><tr>
        <th>Song</th><th>CCLI</th><th>Key</th><th>BPM</th><th class="hide-sm">Time</th><th>Last played</th><th>4 / 8 / 12 wks</th><th class="hide-sm">Led by</th><th class="hide-sm">Keys used</th></tr></thead><tbody>
      ${list.map(s => {
        const st = SP.songStats(s.id, all);
        const same = songsList().filter(x => x.id !== s.id && SP.norm(x.title) === SP.norm(s.title));
        return `<tr class="click" data-act="editsong" data-id="${s.id}">
          <td><b>${esc(s.title)}</b>${s.rotation && !s.rotation.archived ? ' ' + chip('gold', 'New') : ''}${same.length ? ' ' + chip('info', 'Same title x' + (same.length + 1)) : ''}<div class="sp-small">${esc(s.authors || '')}</div></td>
          <td>${s.ccli ? esc(s.ccli) : '<span class="chip warn">none</span>'}</td><td>${esc(s.key || '')}</td><td>${esc(s.bpm || '')}</td><td class="hide-sm">${esc(s.time || '')}</td>
          <td>${st.last ? esc(D.short(st.last)) : '<span class="sp-small">Never</span>'}</td>
          <td>${st.c4} / ${st.c8} / ${st.c12}</td>
          <td class="hide-sm sp-small">${esc(SP.topKeys(st.leaders).slice(0, 3).join(', '))}</td>
          <td class="hide-sm">${esc(SP.topKeys(st.keys).join(', '))}</td></tr>`;
      }).join('')}
      </tbody></table></div>
      ${!list.length ? '<p class="sp-muted" style="margin-top:10px">No songs yet.</p>' : ''}
    </div>`;

    html += `<div class="sp-card"><h3>New song archive</h3>${arch.length ? `<table class="sp-table"><thead><tr><th>Song</th><th>Introduced</th><th>After rotation</th></tr></thead><tbody>
      ${arch.map(s => `<tr class="click" data-act="editsong" data-id="${s.id}"><td>${esc(s.title)}</td><td>${s.introduced ? esc(D.pretty(s.introduced)) : (s.rotation ? esc(D.pretty(s.rotation.start)) : '')}</td><td>${esc((s.rotation && s.rotation.after) || '')}</td></tr>`).join('')}
      </tbody></table>` : '<p class="sp-muted">Past new songs will be listed here with the date each was introduced.</p>'}</div>`;
    return html;
  }

  function songModal(id, title) {
    const s = id ? Object.assign({}, data().songs[id]) : { title: title || '', authors: '', ccli: '', key: '', bpm: '', time: '4/4', notes: '', presenterNote: '' };
    S.editSong = { origId: id || null };
    const ro = s.rotation && !s.rotation.archived ? s.rotation : null;
    const st = id ? SP.songStats(id, setsList()) : null;
    modal(`<h3>${id ? 'Edit song' : 'Add song'}</h3>
      <div class="sp-fields">
        <div class="sp-field" style="grid-column:1/-1"><label>Title</label><input class="sp-in" id="m-title" value="${esc(s.title)}"></div>
        <div class="sp-field" style="grid-column:1/-1"><label>Songwriters</label><input class="sp-in" id="m-authors" value="${esc(s.authors)}"></div>
        <div class="sp-field"><label>CCLI song number</label><input class="sp-in" id="m-ccli" inputmode="numeric" value="${esc(s.ccli)}" placeholder="blank if not on SongSelect"></div>
        <div class="sp-field"><label>Usual key</label><input class="sp-in" id="m-key" value="${esc(s.key)}"></div>
        <div class="sp-field"><label>BPM</label><input class="sp-in" id="m-bpm" inputmode="numeric" value="${esc(s.bpm)}"></div>
        <div class="sp-field"><label>Time signature</label><input class="sp-in" id="m-time" value="${esc(s.time)}" placeholder="4/4"></div>
        <div class="sp-field" style="grid-column:1/-1"><label>Presenter note (shown in the message)</label><input class="sp-in" id="m-pres" value="${esc(s.presenterNote)}" placeholder="e.g. Phil added to Presenter"></div>
        <div class="sp-field" style="grid-column:1/-1"><label>Notes</label><textarea class="sp-ta" id="m-notes">${esc(s.notes)}</textarea></div>
      </div>
      <div id="m-issues" class="chips"></div>
      <h4 style="font-size:11px;letter-spacing:2px;text-transform:uppercase;color:var(--gold);margin:16px 0 8px">New song rotation</h4>
      <label class="sp-row sp-small"><input type="checkbox" class="sp-cb" id="m-new" ${ro ? 'checked' : ''}> This is a new song</label>
      <div class="sp-fields" style="margin-top:8px">
        <div class="sp-field"><label>Start (Sunday)</label><input class="sp-in" type="date" id="m-start" value="${esc(ro ? ro.start : D.sundayOnOrAfter(today()))}"></div>
        <div class="sp-field"><label>Weeks on</label><input class="sp-in" type="number" min="1" id="m-on" value="${ro ? ro.on : 3}"></div>
        <div class="sp-field"><label>Weeks off</label><input class="sp-in" type="number" min="0" id="m-off" value="${ro ? ro.off : 1}"></div>
        <div class="sp-field"><label>Cycles</label><input class="sp-in" type="number" min="1" id="m-cycles" value="${ro ? ro.cycles : 2}"></div>
      </div>
      ${s.chordpro ? `<h4 style="font-size:11px;letter-spacing:2px;text-transform:uppercase;color:var(--gold);margin:16px 0 8px">Custom chart (public domain)</h4>
        <textarea class="sp-ta mono" id="m-cp" style="min-height:160px">${esc(s.chordpro)}</textarea>
        <button class="sp-btn sm" data-act="copy" data-src="m-cp" style="margin-top:6px">Copy ChordPro</button>` : ''}
      ${st && st.plays.length ? `<p class="sp-small" style="margin-top:14px">Played ${st.plays.length} times. Last ${esc(D.pretty(st.last))}. Keys: ${esc(SP.topKeys(st.keys).join(', ') || '-')}. Leaders: ${esc(SP.topKeys(st.leaders).join(', '))}.</p>` : ''}
      ${s.ccli ? `<p class="sp-small" style="margin-top:8px"><a href="https://songselect.ccli.com/songs/${esc(s.ccli)}" target="_blank" rel="noopener" style="color:var(--gold)">Open on SongSelect</a></p>` : ''}
      <div class="sp-modal-foot">
        ${id ? '<button class="sp-btn danger ghost" data-act="delsong" style="margin-right:auto">Delete</button>' : ''}
        <button class="sp-btn" data-act="modalclose">Cancel</button>
        <button class="sp-btn gold" data-act="savesong">Save song</button></div>`);
    const chk = () => {
      const t = $('#m-title').value, c = $('#m-ccli').value.trim();
      const others = Object.assign({}, data().songs); if (id) delete others[id];
      const iss = SP.checkSong(t, c, others).filter(x => !/Not in the library/.test(x.msg));
      if (c && others['c' + c]) iss.unshift({ level: 'error', msg: 'CCLI ' + c + ' is already in the library as "' + others['c' + c].title + '"' });
      $('#m-issues').innerHTML = iss.map(x => chip(x.level, x.msg)).join('');
      return iss;
    };
    $('#m-title').addEventListener('input', chk); $('#m-ccli').addEventListener('input', chk); chk();
  }

  function saveSongFromModal() {
    const origId = S.editSong.origId;
    const old = origId ? data().songs[origId] : {};
    const ccli = $('#m-ccli').value.replace(/\D/g, '');
    const title = $('#m-title').value.trim();
    if (!title) { alert('Please add a title.'); return; }
    if (ccli === SP.LICENCE) { alert('1132828 is our church CCLI licence number, not a song number.'); return; }
    const id = SP.songId(ccli, title);
    if (id !== origId && data().songs[id]) { alert('That song is already in the library.'); return; }
    const song = Object.assign({}, old, {
      id, title, authors: $('#m-authors').value.trim(), ccli, key: $('#m-key').value.trim(), bpm: $('#m-bpm').value.trim(),
      time: $('#m-time').value.trim(), presenterNote: $('#m-pres').value.trim(), notes: $('#m-notes').value.trim()
    });
    if ($('#m-cp')) song.chordpro = $('#m-cp').value;
    if ($('#m-new').checked) {
      const prev = old.rotation && !old.rotation.archived ? old.rotation : {};
      song.rotation = Object.assign({}, prev, { start: D.sundayOnOrAfter($('#m-start').value || today()), on: +$('#m-on').value || 3, off: +$('#m-off').value || 0, cycles: +$('#m-cycles').value || 1, skips: prev.skips || [] });
      song.introduced = song.introduced || song.rotation.start;
    } else if (old.rotation && !old.rotation.archived) {
      song.rotation = Object.assign({}, old.rotation, { archived: true });
    }
    const writes = [['songs', song]];
    if (origId && origId !== id) {
      // CCLI changed: point every set at the new id
      setsList().forEach(s => {
        let ch = false;
        (s.items || []).forEach(i => { if (i.songId === origId) { i.songId = id; ch = true; } });
        if (ch) writes.push(['sets', s]);
      });
      writes.push(['songs', origId, null]);
    }
    store.putMany(writes);
    closeModal(); toast('Song saved');
    if (S.view === 'build' && !origId && S.pendingAdd) { S.pendingAdd = false; addSongToSet(id); } else render();
  }

  /* ════════ SCHEDULE ════════ */
  function vSched() {
    const t = today();
    const from = S.schedFrom || D.fmt(Date.UTC(+t.slice(0, 4), +t.slice(5, 7) - 1, 1));
    const to = D.add(D.fmt(Date.UTC(+from.slice(0, 4), +from.slice(5, 7) - 1 + 3, 1)), -1);
    const slots = SP.slots(settings(), from, to);
    const lead = leaders();
    const sv = settings().services, tm = settings().times, cl = settings().checklist;
    let month = '';
    let grid = '';
    slots.forEach(sl => {
      const m = D.monthName(sl.date);
      if (m !== month) { grid += `<tr><td colspan="4" class="sp-month" style="border:0;padding-top:16px">${esc(m)}</td></tr>`; month = m; }
      const set = data().sets[sl.id];
      const st = setStatus(set);
      const leader = set ? set.leader : '';
      grid += `<tr class="${leader ? '' : 'gap'}"><td style="white-space:nowrap"><b>${esc(D.short(sl.date))}</b></td><td>${esc(sl.name)}</td>
        <td><input class="sp-in" list="sp-leaders2" data-in="assign" data-id="${sl.id}" value="${esc(leader)}" placeholder="Needs a leader"></td>
        <td><span class="chip ${st.cls}" data-act="open" data-id="${sl.id}" style="cursor:pointer">${st.txt}</span></td></tr>`;
    });
    const dayOpts = (v) => D.DAYS.map((d, i) => `<option value="${i}" ${+v === i ? 'selected' : ''}>${d}</option>`).join('');
    const people = Object.values(data().people).sort((a, b) => a.name.localeCompare(b.name));

    return `<div class="sp-grid two">
      <div class="sp-card" style="grid-column:1/-1">
        <h3>Leader schedule <span class="sp-row">
          <button class="sp-btn sm" data-act="schedmv" data-d="-3">← Earlier</button>
          <button class="sp-btn sm" data-act="schedmv" data-d="3">Later →</button></span></h3>
        <datalist id="sp-leaders2">${lead.map(l => `<option value="${esc(l)}">`).join('')}</datalist>
        <div class="sp-table-wrap"><table class="sp-table"><tbody>${grid}</tbody></table></div>
      </div>

      <div class="sp-card">
        <h3>Services</h3>
        <h4>Every week</h4>
        ${sv.recurring.map((r, i) => `<div class="sp-row" style="margin-bottom:6px">
          <input class="sp-in grow" data-in="svc" data-i="${i}" data-k="name" value="${esc(r.name)}">
          <select class="sp-sel" style="width:auto" data-in="svc" data-i="${i}" data-k="weekday">${dayOpts(r.weekday)}</select>
          <input class="sp-in md" type="time" data-in="svc" data-i="${i}" data-k="time" value="${esc(r.time)}"></div>`).join('')}
        <h4>One-offs (Carols, Christmas Eve...)</h4>
        ${(sv.oneOffs || []).map((o, i) => `<div class="sp-row" style="margin-bottom:6px"><span class="grow">${esc(D.pretty(o.date))} - ${esc(o.name)} ${o.time ? esc(D.time12(o.time)) : ''}</span>
          <button class="sp-btn sm danger" data-act="oneoffrm" data-i="${i}">Remove</button></div>`).join('') || '<p class="sp-small">None yet.</p>'}
        <div class="sp-row" style="margin-top:8px">
          <input class="sp-in" style="width:150px" type="date" id="oo-date"><input class="sp-in grow" id="oo-name" placeholder="e.g. Carols by Candlelight">
          <input class="sp-in md" type="time" id="oo-time"><button class="sp-btn sm gold" data-act="oneoffadd">Add</button></div>
      </div>

      <div class="sp-card">
        <h3>Rehearsal and call times <span class="sp-small">defaults</span></h3>
        ${sv.recurring.map(r => { const d = tm.bySvc[r.id] || {}; return `<h4>${esc(r.name)}</h4><div class="sp-fields">
          <div class="sp-field"><label>Rehearsal day</label><select class="sp-sel" data-in="times-def" data-id="${r.id}" data-k="rehearsalDay"><option value="">No rehearsal</option>${dayOpts(d.rehearsalDay)}</select></div>
          <div class="sp-field"><label>Rehearsal time</label><input class="sp-in" type="time" data-in="times-def" data-id="${r.id}" data-k="rehearsalTime" value="${esc(d.rehearsalTime)}"></div>
          <div class="sp-field"><label>Band call</label><input class="sp-in" type="time" data-in="times-def" data-id="${r.id}" data-k="call" value="${esc(d.call)}"></div>
          <div class="sp-field"><label>Soundcheck</label><input class="sp-in" type="time" data-in="times-def" data-id="${r.id}" data-k="soundcheck" value="${esc(d.soundcheck)}"></div></div>`; }).join('')}
        <p class="sp-small" style="margin-top:10px">Change a single week from the set builder.</p>
      </div>

      <div class="sp-card">
        <h3>Weekly checklist</h3>
        ${cl.steps.map((s, i) => `<div class="sp-row" style="margin-bottom:6px">
          <input class="sp-in grow" data-in="step" data-i="${i}" data-k="label" value="${esc(s.label)}">
          <select class="sp-sel" style="width:auto" data-in="step" data-i="${i}" data-k="daysBefore">${[6, 5, 4, 3, 2, 1, 0].map(n => `<option value="${n}" ${+s.daysBefore === n ? 'selected' : ''}>by ${D.DAYS[(7 - n) % 7]}${n === 0 ? ' (same day)' : ''}</option>`).join('')}</select>
          <button class="sp-btn icon sm danger" data-act="steprm" data-i="${i}">✕</button></div>`).join('')}
        <div class="sp-row"><button class="sp-btn sm" data-act="stepadd">Add step</button></div>
        <p class="sp-small" style="margin-top:8px">Days are shown for a Sunday service. Other services use the same number of days before.</p>
      </div>

      <div class="sp-card">
        <h3>Rota</h3>
        <p class="sp-muted">ChurchSuite stays the source of truth for the rota. Paste it into each set from the set builder.</p>
        <div class="sp-field" style="margin-top:10px"><label>Roles every set needs</label>
          <input class="sp-in" data-in="roles" value="${esc((settings().roles.required || []).join(', '))}"></div>
        <h4>People</h4>
        ${people.length ? `<div class="sp-table-wrap"><table class="sp-table"><tbody>${people.map(p => `<tr><td><b>${esc(p.name)}</b></td><td class="sp-small">${esc(SP.topKeys(p.roles || {}).join(', '))}</td>
          <td><label class="sp-row sp-small"><input type="checkbox" class="sp-cb" data-in="leaderflag" data-id="${esc(p.id)}" ${p.leader ? 'checked' : ''}> Leader</label></td></tr>`).join('')}</tbody></table></div>`
          : '<p class="sp-small">Filled in by the WhatsApp import.</p>'}
      </div>
    </div>`;
  }

  /* ════════ IMPORT ════════ */
  function vImport() {
    const r = S.importRes;
    let html = `<div class="sp-card" style="margin-bottom:14px"><h3>Import past sets from WhatsApp</h3>
      <p class="sp-muted">In WhatsApp: open the group, tap its name, Export chat, Without media. Then choose the .txt file or paste the text. Nothing is saved until you review it.</p>
      <div class="sp-row" style="margin:10px 0"><label class="sp-btn" style="cursor:pointer">Choose .txt file<input type="file" accept=".txt,text/plain" data-act-change="chatfile" hidden></label></div>
      <textarea class="sp-ta" id="imp-text" style="min-height:140px" placeholder="[05/12/2026, 12:09:34] Name: message..."></textarea>
      <div class="sp-row" style="margin-top:8px"><button class="sp-btn gold" data-act="parsechat">Read the chat</button></div></div>`;
    if (!r) return html;
    recomputeImport();
    const inc = r.sets.filter(s => s.include);
    const errors = inc.reduce((n, s) => n + s.items.filter(i => i.issues.some(x => x.level === 'error')).length, 0);
    html += `<div class="sp-banner">${r.messages} messages read. Found <b>${r.sets.length}</b> sets. Check each one, fix anything wrong, then save.</div>`;
    if (r.conflicts.length) {
      html += `<div class="sp-card" style="margin-bottom:14px;border-color:rgba(240,154,154,.45)"><h3>CCLI numbers to resolve</h3>
        <p class="sp-muted" style="margin-bottom:8px">The same song was posted with different numbers. Choose the right one.</p>
        ${r.conflicts.map((c, ci) => `<div style="margin-bottom:10px"><b>${esc(c.title)}</b><div class="sp-row" style="margin-top:4px">
          ${Object.keys(c.numbers).map(n => `<label class="sp-row sp-small" style="gap:6px;margin-right:12px"><input type="radio" name="cf${ci}" data-act="cfpick" data-t="${esc(c.title)}" data-n="${n}"> ${n} <span class="sp-small">(${c.numbers[n].map(D.short).join(', ')})</span>
          <a href="https://songselect.ccli.com/songs/${n}" target="_blank" rel="noopener" style="color:var(--gold)">check</a></label>`).join('')}</div></div>`).join('')}</div>`;
    }
    r.sets.forEach((s, si) => {
      const exists = data().sets[SP.slotId(s.date, s.svcId)];
      html += `<div class="sp-card" style="margin-bottom:12px;${s.include ? '' : 'opacity:.55'}">
        <h3><label class="sp-row"><input type="checkbox" class="sp-cb" data-in="imp" data-s="${si}" data-k="include" ${s.include ? 'checked' : ''}> ${esc(D.pretty(s.date))}</label>
          <span class="sp-small">posted ${esc(D.short(s.postedOn))} ${esc(s.postedAt.slice(0, 5))}</span></h3>
        ${exists ? '<div class="sp-banner warn">There is already a set for this date. Saving replaces it.</div>' : ''}
        <div class="sp-fields" style="margin-bottom:10px">
          <div class="sp-field"><label>Service date</label><input class="sp-in" type="date" data-in="imp" data-s="${si}" data-k="date" value="${s.date}"></div>
          <div class="sp-field"><label>Leader</label><input class="sp-in" data-in="imp" data-s="${si}" data-k="leader" value="${esc(s.leader)}"></div>
        </div>
        <div class="sp-table-wrap"><table class="sp-table"><thead><tr><th>Song</th><th>Key</th><th>CCLI</th><th>Part</th><th>New</th><th>Note</th></tr></thead><tbody>
        ${s.items.map((i, ii) => `<tr><td><input class="sp-in" data-in="impi" data-s="${si}" data-i="${ii}" data-k="title" value="${esc(i.title)}">
            ${i.issues.length ? `<div class="chips">${i.issues.map(x => chip(x.level, x.msg)).join('')}${i.fix ? ` <button class="sp-btn sm" data-act="impfix" data-s="${si}" data-i="${ii}">Use ${esc(i.fix)}</button>` : ''}</div>` : ''}</td>
          <td><input class="sp-in sm" data-in="impi" data-s="${si}" data-i="${ii}" data-k="key" value="${esc(i.key)}"></td>
          <td><input class="sp-in" style="width:105px" data-in="impi" data-s="${si}" data-i="${ii}" data-k="ccli" value="${esc(i.ccli)}"></td>
          <td><select class="sp-sel" style="width:auto" data-in="impi" data-s="${si}" data-i="${ii}" data-k="section"><option value="main" ${i.section !== 'response' ? 'selected' : ''}>Main</option><option value="response" ${i.section === 'response' ? 'selected' : ''}>Response</option></select></td>
          <td><input type="checkbox" class="sp-cb" data-in="impi" data-s="${si}" data-i="${ii}" data-k="isNew" ${i.isNew ? 'checked' : ''}></td>
          <td><input class="sp-in" style="min-width:120px" data-in="impi" data-s="${si}" data-i="${ii}" data-k="msg" value="${esc(i.msg || i.note || '')}"></td></tr>`).join('')}
        </tbody></table></div>
        ${s.responseTBC ? '<p class="sp-small" style="margin-top:6px">Response: TBC</p>' : ''}
        <div class="sp-grid two" style="margin-top:10px">
          <div class="sp-field"><label>Band (one per line: Role - Name)</label><textarea class="sp-ta" data-in="impband" data-s="${si}">${esc(s.band.map(b => b.role + ' - ' + b.name + (b.extra ? ' ' + b.extra : '')).join('\n'))}</textarea></div>
          <div>
            <div class="sp-field"><label>Tech</label><input class="sp-in" data-in="imp" data-s="${si}" data-k="tech" value="${esc(s.tech)}"></div>
            <div class="sp-field" style="margin-top:6px"><label>Service notes</label><input class="sp-in" data-in="imp" data-s="${si}" data-k="serviceNotes" value="${esc(s.serviceNotes)}"></div>
          </div>
        </div>
        <div class="sp-field" style="margin-top:6px"><label>Notes for sound and media</label><textarea class="sp-ta" data-in="imp" data-s="${si}" data-k="soundNotes">${esc(s.soundNotes)}</textarea></div>
        ${s.log.length ? `<p class="sp-small" style="margin-top:8px">Follow-ups applied: ${esc(s.log.join('; '))}</p>` : ''}
        <details style="margin-top:8px"><summary class="sp-small" style="cursor:pointer">Original post${s.context.length ? ' and other chat that week' : ''}</summary>
          <pre class="sp-small" style="white-space:pre-wrap;margin-top:6px;font-family:inherit">${esc(s.raw)}${s.context.length ? '\n\n--- other chat ---\n' + esc(s.context.join('\n')) : ''}</pre></details>
      </div>`;
    });
    // new songs detected
    const nw = importNewSongs();
    if (nw.length) {
      html += `<div class="sp-card" style="margin-bottom:14px"><h3>New songs spotted</h3>
        ${nw.map(n => `<label class="sp-check"><input type="checkbox" class="sp-cb" data-in="impnew" data-k="${esc(n.key)}" ${r.newRot[n.key] !== false ? 'checked' : ''}>
          <span class="lbl"><b>${esc(n.title)}</b> introduced ${esc(D.pretty(n.date))} by ${esc(n.leader)}</span><span class="due">Start 3 on / 1 off rotation</span></label>`).join('')}
        <p class="sp-small" style="margin-top:6px">Unticked songs go straight to the new song archive.</p></div>`;
    }
    // songs the team knows
    const known = {};
    inc.forEach(s => s.items.forEach(i => { const k = SP.norm(i.title); known[k] = known[k] || { title: i.title, n: 0, leaders: new Set() }; known[k].n++; known[k].leaders.add(s.leader); }));
    const kl = Object.values(known).sort((a, b) => b.n - a.n);
    html += `<div class="sp-card" style="margin-bottom:14px"><h3>Songs in these posts <span class="sp-small">${kl.length}</span></h3>
      <div class="chips">${kl.map(k => chip(k.n > 1 ? 'ok' : '', k.title + ' x' + k.n)).join('')}</div></div>`;
    html += `<div class="sp-card"><div class="sp-row">
      <button class="sp-btn gold" data-act="impsave" ${errors || r.conflicts.length ? 'disabled' : ''}>Save ${inc.length} sets</button>
      <button class="sp-btn" data-act="impcancel">Discard</button>
      ${errors || r.conflicts.length ? `<span class="sp-small" style="color:#f09a9a">Fix the ${errors + r.conflicts.length} red item${errors + r.conflicts.length > 1 ? 's' : ''} first (or untick that set).</span>` : '<span class="sp-small">Also adds songs and people to the library.</span>'}
    </div></div>`;
    return html;
  }

  function recomputeImport() {
    const r = S.importRes; if (!r) return;
    const inc = r.sets.filter(s => s.include);
    const byTitle = {};
    inc.forEach(s => s.items.forEach(i => {
      const c = (i.ccli || '').replace(/\D/g, '');
      if (c && c !== SP.LICENCE) { const t = SP.norm(i.title); byTitle[t] = byTitle[t] || {}; (byTitle[t][c] = byTitle[t][c] || []).push(s.date); }
    }));
    r.conflicts = Object.keys(byTitle).filter(t => Object.keys(byTitle[t]).length > 1).map(t => ({ title: t, numbers: byTitle[t] }));
    r.sets.forEach(s => s.items.forEach(i => {
      i.issues = SP.checkSong(i.title, i.ccli, data().songs).filter(x => !/Not in the library/.test(x.msg));
      i.fix = '';
      const lib = songsList().filter(x => SP.norm(x.title) === SP.norm(i.title) && x.ccli);
      if (lib.length === 1 && lib[0].ccli !== i.ccli) i.fix = lib[0].ccli;
      if (r.conflicts.some(c => c.title === SP.norm(i.title))) i.issues.push({ level: 'error', msg: 'Posted with different CCLI numbers - choose above' });
    }));
  }

  function importNewSongs() {
    const r = S.importRes, seen = {};
    r.sets.filter(s => s.include).sort((a, b) => a.date < b.date ? -1 : 1).forEach(s => s.items.forEach(i => {
      if (!i.isNew) return;
      const key = i.ccli ? 'c' + i.ccli : SP.norm(i.title);
      if (!seen[key]) seen[key] = { key, title: i.title, date: s.date, leader: s.leader };
    }));
    return Object.values(seen);
  }

  function saveImport() {
    const r = S.importRes, t = today();
    const songs = Object.assign({}, data().songs), changed = {};
    const people = Object.assign({}, data().people), pChanged = {};
    const writes = [];
    const caps = s => (s.match(/[A-Z]/g) || []).length;
    const findSong = (title, ccli) => {
      if (ccli && songs['c' + ccli]) return songs['c' + ccli];
      if (!ccli) return Object.values(songs).filter(s => SP.norm(s.title) === SP.norm(title))[0];
      return null;
    };
    const newRot = r.newRot || {};
    const nw = importNewSongs();
    r.sets.filter(s => s.include).forEach(s => {
      const items = s.items.map(i => {
        const ccli = (i.ccli || '').replace(/\D/g, '');
        let song = findSong(i.title, ccli);
        if (!song) {
          song = { id: SP.songId(ccli, i.title), title: i.title, authors: '', ccli, key: '', bpm: '', time: '', notes: '', presenterNote: /presenter/i.test(i.note || '') ? i.note : '' };
          songs[song.id] = song; changed[song.id] = 1;
        } else if (changed[song.id] && caps(i.title) > caps(song.title)) { song.title = i.title; }
        if (!song.key && i.key) { song.key = i.key; changed[song.id] = 1; }
        return { songId: song.id, key: i.key || '', msg: i.note && /presenter/i.test(i.note) ? '' : (i.msg || ''), notes: '', section: i.section || 'main', isNew: !!i.isNew, maybe: !!i.maybe };
      });
      const band = s.band.filter(b => b.name || b.role);
      const set = Object.assign(blankSet(s.date, s.svcId), {
        leader: s.leader, items, band, tech: s.tech, serviceNotes: s.serviceNotes, soundNotes: s.soundNotes,
        greeting: s.greeting, signoff: s.signoff, responseTBC: s.responseTBC, source: 'whatsapp'
      });
      set.posted = SP.snapshot(set); set.posted.at = s.postedOn + 'T' + s.postedAt;
      if (s.date < t) settings().checklist.steps.forEach(st => { set.checklist[st.id] = true; });
      writes.push(['sets', set]);
      // people
      const addP = (name, role, leader) => {
        if (!name) return;
        const id = SP.slug(name); const p = people[id] || { id, name, roles: {}, leader: false };
        if (role) role.split(/\s*\/\s*/).forEach(x => { x = x.trim(); if (x) p.roles[x] = (p.roles[x] || 0) + 1; });
        if (leader) p.leader = true;
        people[id] = p; pChanged[id] = 1;
      };
      addP(s.leader, '', true);
      band.forEach(b => addP(b.name, b.role, false));
    });
    nw.forEach(n => {
      const song = n.key.charAt(0) === 'c' && songs[n.key] ? songs[n.key] : Object.values(songs).filter(x => SP.norm(x.title) === n.key)[0];
      if (!song) return;
      song.introduced = song.introduced || n.date;
      if (newRot[n.key] !== false && !song.rotation) song.rotation = { start: n.date, on: 3, off: 1, cycles: 2, skips: [] };
      else if (!song.rotation) song.rotation = { start: n.date, on: 3, off: 1, cycles: 2, skips: [], archived: true, after: 'not tracked' };
      changed[song.id] = 1;
    });
    Object.keys(changed).forEach(id => writes.unshift(['songs', songs[id]]));
    Object.keys(pChanged).forEach(id => writes.push(['people', people[id]]));
    store.putMany(writes);
    S.importRes = null;
    toast('Imported');
    go('sets');
  }

  /* ════════ SETTINGS ════════ */
  function vSettings() {
    const lead = leaders();
    const L = S.tplLeader;
    const tp = settings().templates;
    const own = L ? ((tp.byLeader || {})[L] || {}) : (tp.def || {});
    const eff = L ? SP.templateFor(settings(), L) : Object.assign({}, SP.DEFAULT_TEMPLATE, tp.def || {});
    const f = k => own[k] !== undefined && own[k] !== '' ? own[k] : eff[k];
    const shared = store.mode === 'shared';
    return `<div class="sp-grid two">
      <div class="sp-card" style="grid-column:1/-1">
        <h3>Message templates</h3>
        <div class="sp-row" style="margin-bottom:12px"><label class="sp-lbl">Leader</label>
          <select class="sp-sel" style="width:auto" data-in="tplleader"><option value="">Default (Tim's latest post)</option>${lead.map(l => `<option ${L === l ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>
          ${L && (tp.byLeader || {})[L] ? '<button class="sp-btn sm" data-act="tplreset">Use the default instead</button>' : ''}
          <button class="sp-btn sm" data-act="tplstarter">Add starter templates for Josh, Charis and Pete</button></div>
        <div class="sp-fields">
          <div class="sp-field"><label>Song lines</label><select class="sp-sel" data-in="tpl" data-k="songLine">
            ${[['title-key-ccli', 'Title - Key - CCLI'], ['title-ccli', 'Title - CCLI (Key)'], ['title-paren-ccli', 'Title - Key (CCLI)']].map(([k, l]) => `<option value="${k}" ${f('songLine') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
          <div class="sp-field"><label>Band lines</label><select class="sp-sel" data-in="tpl" data-k="bandLine">
            ${[['role-name', 'Role - Name'], ['name-role', 'Name - Role']].map(([k, l]) => `<option value="${k}" ${f('bandLine') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
          <div class="sp-field"><label>Numbered songs</label><select class="sp-sel" data-in="tpl" data-k="numbered"><option value="">No</option><option value="1" ${f('numbered') ? 'selected' : ''}>Yes</option></select></div>
        </div>
        <p class="sp-small" style="margin:12px 0 4px">Placeholders: {date} {service} {leader} {theme} {greeting} {songs} {response} {band} {rota} {tech} {service_notes} {production} {charts_link} {call_time} {times_block} {click_sheet} {signoff} {response_songs} {changes}. A line that is only an empty placeholder is left out.</p>
        <div class="sp-grid two">
          <div class="sp-field"><label>WhatsApp message</label><textarea class="sp-ta mono" data-in="tpl" data-k="whatsapp">${esc(f('whatsapp'))}</textarea></div>
          <div><div class="sp-field"><label>Email subject</label><input class="sp-in" data-in="tpl" data-k="emailSubject" value="${esc(f('emailSubject'))}"></div>
            <div class="sp-field" style="margin-top:8px"><label>Email body</label><textarea class="sp-ta mono" style="min-height:220px" data-in="tpl" data-k="emailBody">${esc(f('emailBody'))}</textarea></div></div>
          <div class="sp-field"><label>Running order tweak</label><textarea class="sp-ta mono" style="min-height:90px" data-in="tpl" data-k="tweak">${esc(f('tweak'))}</textarea></div>
          <div class="sp-field"><label>Response confirmed</label><textarea class="sp-ta mono" style="min-height:90px" data-in="tpl" data-k="response">${esc(f('response'))}</textarea></div>
          <div class="sp-field"><label>Correction</label><textarea class="sp-ta mono" style="min-height:90px" data-in="tpl" data-k="correction">${esc(f('correction'))}</textarea></div>
        </div>
      </div>

      <div class="sp-card">
        <h3>Storage</h3>
        <p class="sp-muted">${shared ? 'Shared: everyone with the team passcode sees the same sets.' : 'Right now everything is saved in this browser only. Other leaders will not see it until shared storage is switched on.'}</p>
        <div class="sp-field" style="margin-top:10px"><label>Your name (shown on changes)</label><input class="sp-in" data-in="me" value="${esc(store.me())}"></div>
        ${shared ? `<div class="sp-field" style="margin-top:8px"><label>Team passcode</label><input class="sp-in" type="password" id="pass-in" value="${esc(store.pass())}"></div>
          <button class="sp-btn sm" style="margin-top:8px" data-act="passsave">Save passcode and reload</button>` : ''}
        <div class="sp-row" style="margin-top:12px">
          <button class="sp-btn sm" data-act="export">Download a backup</button>
          <button class="sp-btn sm" data-act="sample">Load this week's sample set</button></div>
      </div>

      <div class="sp-card">
        <h3>Reminders</h3>
        <p class="sp-muted">On now: due and overdue checklist items show at the top of the Dashboard. Nothing is sent to anyone.</p>
        <p class="sp-muted" style="margin-top:8px">Optional, not switched on: a morning email to you only, listing what is due. It needs the shared Google Sheet set up first and your go-ahead.</p>
      </div>
    </div>`;
  }

  /* ── modal ── */
  function modal(html) {
    closeModal();
    const bg = document.createElement('div'); bg.className = 'sp-modal-bg'; bg.id = 'sp-modal';
    bg.innerHTML = `<div class="sp-modal">${html}</div>`;
    bg.addEventListener('click', e => { if (e.target === bg) closeModal(); });
    document.body.appendChild(bg);
  }
  function closeModal() { const m = $('#sp-modal'); if (m) m.remove(); }

  /* ── Song Bank sync (titles, CCLI, key, BPM only) ── */
  const SONG_BANK = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vQnrYlj8Sk1pBs5_D4ByZz7leBs_aM_40zE_g-Ih3eAYWqklRo3eVc9XuziiRCGGg/pub?gid=444275959&single=true&output=csv';
  function parseCSV(text) {
    const rows = []; let row = [], cur = '', q = false;
    text = text.replace(/\r/g, '');
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
      else if (c === '"') q = true; else if (c === ',') { row.push(cur.trim()); cur = ''; }
      else if (c === '\n') { row.push(cur.trim()); rows.push(row); row = []; cur = ''; } else cur += c;
    }
    row.push(cur.trim()); rows.push(row); return rows;
  }
  function syncSongBank() {
    toast('Reading the Song Bank...');
    fetch(SONG_BANK).then(r => r.text()).then(text => {
      const rows = parseCSV(text); const writes = []; let added = 0, filled = 0;
      rows.forEach(r => {
        const ccli = (r[2] || '').replace(/\D/g, '');
        const title = (r[0] || '').trim();
        if (!ccli || !title || ccli === SP.LICENCE) return;
        const id = 'c' + ccli; const ex = data().songs[id];
        const bpm = (r[4] || '').replace(/[^\d.]/g, ''), key = (r[5] || '').trim();
        if (!ex) { writes.push(['songs', { id, title, authors: '', ccli, key: /^[A-G]/.test(key) ? key : '', bpm, time: '', notes: '', presenterNote: '' }]); added++; }
        else {
          const s = Object.assign({}, ex); let ch = false;
          if (!s.bpm && bpm) { s.bpm = bpm; ch = true; }
          if (!s.key && /^[A-G]/.test(key)) { s.key = key; ch = true; }
          if (ch) { writes.push(['songs', s]); filled++; }
        }
      });
      store.putMany(writes); toast(added + ' added, ' + filled + ' updated'); render();
    }).catch(() => alert('Could not read the Song Bank sheet.'));
  }

  function loadSample() {
    const writes = SP.SAMPLE_SONGS.map(s => {
      const ex = data().songs[s.id];
      return ['songs', Object.assign({}, ex || {}, s, ex && ex.rotation ? { rotation: ex.rotation } : {}, ex && ex.introduced ? { introduced: ex.introduced } : {})];
    });
    const set = JSON.parse(JSON.stringify(SP.SAMPLE_SET));
    const ex = data().sets[set.id];
    if (ex && ex.posted) set.posted = ex.posted;
    if (ex && ex.checklist) set.checklist = ex.checklist;
    writes.push(['sets', set]);
    store.putMany(writes);
    S.setId = set.id; S.draft = null;
    toast('Sample set loaded'); go('build');
  }

  /* ════════ EVENTS ════════ */
  const ACT = {
    go: a => go(a.dataset.v),
    open: a => openSet(a.dataset.id),
    tick: a => {
      const id = a.dataset.slot; const [date, svc] = id.split('_');
      const set = data().sets[id] || (S.draft && S.draft.id === id ? S.draft : blankSet(date, svc));
      set.checklist = set.checklist || {}; set.checklist[a.dataset.step] = a.checked;
      saveSet(set, true); setTimeout(render, 50);
    },
    mv: a => {
      const set = curSet(), i = +a.dataset.i, j = i + +a.dataset.d;
      if (j < 0 || j >= set.items.length) return;
      const t = set.items[i]; set.items[i] = set.items[j]; set.items[j] = t; saveSet(set); render();
    },
    rm: a => { const set = curSet(); set.items.splice(+a.dataset.i, 1); saveSet(set); render(); },
    addsong: a => addSongToSet(a.dataset.id, a.dataset.new === '1'),
    newsong: a => { S.pendingAdd = S.view === 'build'; songModal(null, a.dataset.title); },
    editsong: a => songModal(a.dataset.id),
    savesong: () => saveSongFromModal(),
    delsong: () => {
      const id = S.editSong.origId;
      const used = setsList().filter(s => (s.items || []).some(i => i.songId === id)).length;
      if (used) { alert('This song is in ' + used + ' saved set(s), so it cannot be deleted.'); return; }
      if (confirm('Delete this song from the library?')) { store.del('songs', id); closeModal(); render(); }
    },
    modalclose: closeModal,
    dupe: () => {
      const set = curSet(), p = prevSet(set);
      if (!p) { toast('No earlier set to copy'); return; }
      if ((set.items || []).length && !confirm('Replace this set with ' + D.short(p.date) + '\'s songs and band?')) return;
      set.items = JSON.parse(JSON.stringify(p.items)).map(i => Object.assign(i, { isNew: false }));
      set.band = JSON.parse(JSON.stringify(p.band || []));
      set.tech = p.tech || ''; if (!set.leader) set.leader = p.leader;
      saveSet(set); render(); toast('Copied from ' + D.short(p.date));
    },
    clicksheet: openClickSheet,
    cstheme: () => { lsSet('sp:cslight', lsGet('sp:cslight') === '1' ? '0' : '1'); $('#sp-cs').remove(); openClickSheet(); },
    csprint: () => { if (!$('#sp-cs').classList.contains('light')) { lsSet('sp:cslight', '1'); $('#sp-cs').remove(); openClickSheet(); } setTimeout(() => window.print(), 50); },
    csclose: () => $('#sp-cs').remove(),
    bandadd: () => { const set = curSet(); set.band = set.band || []; set.band.push({ role: '', name: '', extra: '' }); saveSet(set); render(); },
    bandrm: a => { const set = curSet(); set.band.splice(+a.dataset.i, 1); saveSet(set); render(); },
    rotause: () => {
      const txt = $('#sp-rotapaste').value; const b = SP.parseRota(txt);
      if (!b.length) { toast('Nothing found in the paste'); return; }
      const set = curSet(); set.band = b; saveSet(set); render(); toast(b.length + ' people added');
    },
    timesreset: () => { const set = curSet(); set.times = {}; saveSet(set); render(); },
    otab: a => { S.outTab = a.dataset.t; if (S.view !== 'build') go('build'); else { $$('.sp-otab').forEach(x => x.classList.toggle('on', x.dataset.t === S.outTab)); refreshOutputs(); $('#sp-out').scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } },
    copy: a => copy($('#' + a.dataset.src).value),
    wa: a => window.open(SP.waUrl($('#' + a.dataset.src).value), '_blank', 'noopener'),
    gmail: () => window.open(SP.gmailUrl($('#o-to').value, $('#o-sub').value, $('#o-email').value), '_blank', 'noopener'),
    posted: () => {
      const set = curSet(); set.posted = SP.snapshot(set);
      set.checklist = set.checklist || {}; set.checklist.band = true; set.checklist.set = true;
      saveSet(set, true); render(); toast('Marked as posted. Later changes will be highlighted.');
    },
    shift: a => {
      const s = Object.assign({}, data().songs[a.dataset.id]); s.rotation = Object.assign({}, s.rotation);
      s.rotation.skips = (s.rotation.skips || []).concat([a.dataset.d]);
      store.put('songs', s); render(); toast('Plan moved back a week');
    },
    after: a => {
      const s = Object.assign({}, data().songs[a.dataset.id]); const r = Object.assign({}, s.rotation);
      const end = SP.rotationStatus(s, setsList()).end;
      if (a.dataset.v === 'again') { r.cycles = (+r.cycles || 1) + 1; }
      else { r.after = a.dataset.v; r.afterFrom = end; if (a.dataset.v === 'monthly') r.afterUntil = D.add(end, 91); }
      s.rotation = r; store.put('songs', s); render();
    },
    archive: a => { const s = Object.assign({}, data().songs[a.dataset.id]); s.rotation = Object.assign({}, s.rotation, { archived: true }); store.put('songs', s); render(); },
    songbank: syncSongBank,
    schedmv: a => {
      const t = today(); const cur = S.schedFrom || D.fmt(Date.UTC(+t.slice(0, 4), +t.slice(5, 7) - 1, 1));
      S.schedFrom = D.fmt(Date.UTC(+cur.slice(0, 4), +cur.slice(5, 7) - 1 + +a.dataset.d, 1)); render();
    },
    oneoffadd: () => {
      const date = $('#oo-date').value, name = $('#oo-name').value.trim(), time = $('#oo-time').value;
      if (!date || !name) { toast('Add a date and a name'); return; }
      const sv = settings().services; sv.oneOffs = sv.oneOffs || [];
      sv.oneOffs.push({ id: 'x' + SP.uid(), date, name, time }); store.put('settings', sv); render();
    },
    oneoffrm: a => { const sv = settings().services; sv.oneOffs.splice(+a.dataset.i, 1); store.put('settings', sv); render(); },
    stepadd: () => { const c = settings().checklist; c.steps.push({ id: 's' + SP.uid(), label: 'New step', daysBefore: 2 }); store.put('settings', c); render(); },
    steprm: a => { const c = settings().checklist; c.steps.splice(+a.dataset.i, 1); store.put('settings', c); render(); },
    parsechat: () => {
      const txt = $('#imp-text').value;
      if (!txt.trim()) { toast('Paste the chat first'); return; }
      S.importRes = SP.importChat(txt, data()); S.importRes.newRot = {};
      const t = today();
      importNewSongs().forEach(n => { if (D.diff(n.date, t) > 84) S.importRes.newRot[n.key] = false; });
      render();
    },
    cfpick: a => {
      const r = S.importRes;
      r.sets.forEach(s => s.items.forEach(i => { if (SP.norm(i.title) === a.dataset.t) i.ccli = a.dataset.n; }));
      render();
    },
    impfix: a => { const i = S.importRes.sets[+a.dataset.s].items[+a.dataset.i]; i.ccli = i.fix; render(); },
    impsave: saveImport,
    impcancel: () => { S.importRes = null; render(); },
    tplreset: () => { const tp = settings().templates; delete tp.byLeader[S.tplLeader]; store.put('settings', tp); render(); },
    tplstarter: () => {
      const tp = settings().templates; tp.byLeader = tp.byLeader || {};
      Object.keys(SP.STARTER_TEMPLATES).forEach(k => { if (!tp.byLeader[k]) tp.byLeader[k] = Object.assign({}, SP.STARTER_TEMPLATES[k]); });
      store.put('settings', tp); render(); toast('Starter templates added');
    },
    passsave: () => { store.setPass($('#pass-in').value.trim()); location.reload(); },
    export: () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([store.exportAll()], { type: 'application/json' }));
      a.download = 'set-prep-backup-' + today() + '.json'; a.click();
    },
    sample: loadSample
  };

  const CHANGE = {
    pickslot: el => { openSet(el.value); },
    pickdate: el => {
      if (!el.value) return;
      const sl = SP.slots(settings(), el.value, el.value);
      openSet(sl.length ? sl[0].id : SP.slotId(el.value, settings().services.recurring[0].id));
    },
    chatfile: el => { const f = el.files[0]; if (!f) return; f.text().then(t => { $('#imp-text').value = t; ACT.parsechat(); }); },
    ssimport: el => {
      const f = el.files[0]; if (!f) return;
      f.text().then(t => {
        const r = SP.parseSongSelect(t); // lyrics are not kept
        if (!r.title) { alert('Could not read that file.'); return; }
        const id = r.ccli ? 'c' + r.ccli : null;
        if (id && data().songs[id]) {
          const s = Object.assign({}, data().songs[id]); if (!s.authors) s.authors = r.authors; store.put('songs', s);
          songModal(id);
        } else {
          songModal(null, r.title);
          $('#m-authors').value = r.authors; $('#m-ccli').value = r.ccli; $('#m-ccli').dispatchEvent(new Event('input'));
        }
      });
    }
  };

  function onInput(el, isChange) {
    const k = el.dataset.k;
    const val = el.type === 'checkbox' ? el.checked : el.value;
    const set = curSet();
    switch (el.dataset.in) {
      case 'set':
        set[k] = val; saveSet(set);
        if (el.type === 'checkbox') render(); else refreshOutputs();
        break;
      case 'item': {
        const it = set.items[+el.dataset.i]; it[k] = val; saveSet(set);
        if (k === 'section' || el.type === 'checkbox') render(); else refreshOutputs();
        break;
      }
      case 'band': set.band[+el.dataset.i][k] = val; saveSet(set); refreshOutputs(); break;
      case 'times': {
        set.times = set.times || {};
        set.times[k] = val; saveSet(set); if (el.type === 'checkbox') render(); else refreshOutputs();
        break;
      }
      case 'songq': if (!isChange) songSearch(el.value); break;
      case 'libq': if (isChange) { S.libQ = el.value; render(); } break;
      case 'filter': S.filters[k] = val; render(); break;
      case 'emails': { const e = settings().emails; e.band = val; debounce('emails', () => store.put('settings', e)); break; }
      case 'assign': if (isChange) {
        const id = el.dataset.id, [date, svc] = id.split('_');
        const s = data().sets[id] || blankSet(date, svc); s.leader = val.trim(); saveSet(s, true); render();
      } break;
      case 'svc': { const sv = settings().services; const r = sv.recurring[+el.dataset.i]; r[k] = k === 'weekday' ? +val : val; debounce('svc', () => store.put('settings', sv)); break; }
      case 'times-def': { const tm = settings().times; tm.bySvc[el.dataset.id] = tm.bySvc[el.dataset.id] || {}; tm.bySvc[el.dataset.id][k] = k === 'rehearsalDay' ? (val === '' ? '' : +val) : val; debounce('tm', () => store.put('settings', tm)); break; }
      case 'step': { const c = settings().checklist; c.steps[+el.dataset.i][k] = k === 'daysBefore' ? +val : val; debounce('cl', () => store.put('settings', c)); break; }
      case 'roles': { const r = settings().roles; r.required = val.split(',').map(x => x.trim()).filter(Boolean); debounce('roles', () => store.put('settings', r)); break; }
      case 'leaderflag': { const p = Object.assign({}, data().people[el.dataset.id], { leader: val }); store.put('people', p); break; }
      case 'imp': { const s = S.importRes.sets[+el.dataset.s]; s[k] = val; if (k === 'include' || k === 'date') render(); break; }
      case 'impi': { const i = S.importRes.sets[+el.dataset.s].items[+el.dataset.i]; i[k] = val; if (isChange && (k === 'ccli' || k === 'title' || k === 'isNew' || k === 'section')) render(); break; }
      case 'impband': { S.importRes.sets[+el.dataset.s].band = val.split('\n').map(l => SP.parseBandLine(l) || (l.trim() ? { role: '', name: l.trim(), extra: '' } : null)).filter(Boolean); break; }
      case 'impnew': S.importRes.newRot[k] = val; break;
      case 'tplleader': S.tplLeader = val; render(); break;
      case 'tpl': {
        const tp = settings().templates; let tgt;
        if (S.tplLeader) { tp.byLeader = tp.byLeader || {}; tgt = tp.byLeader[S.tplLeader] = tp.byLeader[S.tplLeader] || {}; }
        else tgt = tp.def = tp.def || {};
        tgt[k] = k === 'numbered' ? !!val : val;
        debounce('tpl', () => store.put('settings', tp));
        break;
      }
      case 'me': store.setMe(val.trim()); break;
    }
  }

  const deb = {};
  function debounce(k, fn) { clearTimeout(deb[k]); deb[k] = setTimeout(fn, 500); }

  document.addEventListener('click', e => {
    const a = e.target.closest('[data-act]');
    if (!a) {
      const box = $('#sp-results'); if (box && !e.target.closest('.sp-search')) box.hidden = true;
      return;
    }
    if (a.tagName === 'INPUT' && a.type === 'file') return;
    const fn = ACT[a.dataset.act];
    if (!fn) return;
    if (a.tagName === 'A') e.preventDefault();
    fn(a, e);
  });
  document.addEventListener('input', e => { const el = e.target; if (el.dataset && el.dataset.in) onInput(el, false); });
  document.addEventListener('change', e => {
    const el = e.target;
    if (el.dataset && el.dataset.actChange) { CHANGE[el.dataset.actChange](el); return; }
    if (el.dataset && el.dataset.in && el.type !== 'checkbox') onInput(el, true);
  });
  document.addEventListener('keydown', e => {
    if (e.target.id === 'sp-songq' && e.key === 'Enter') {
      const first = $('#sp-results .sp-res'); if (first) { e.preventDefault(); first.click(); }
    }
    if (e.key === 'Escape') { closeModal(); const cs = $('#sp-cs'); if (cs) cs.remove(); }
  });

  /* ── start ── */
  function passGate() {
    modal(`<h3>Team passcode</h3><p class="sp-muted" style="margin-bottom:10px">Set Prep is for worship leaders. Enter the team passcode.</p>
      <input class="sp-in" type="password" id="pass-in" autofocus>
      <div class="sp-modal-foot"><button class="sp-btn gold" data-act="passsave">Continue</button></div>`);
  }

  function start() {
    renderStatus();
    if (store.mode === 'shared' && !store.pass()) { passGate(); return; }
    store.load().then(render, err => {
      render();
      if (store.status === 'passcode') passGate();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && store.mode === 'shared' && !$('#sp-modal') && S.view !== 'import') {
        store.load().then(() => { if (!document.activeElement || !document.activeElement.dataset || !document.activeElement.dataset.in) render(); });
      }
    });
  }
  SP.app = { render, go, state: S };
  start();
})();
