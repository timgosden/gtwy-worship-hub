/* Set Prep - core logic (dates, stats, rotation, validation, messages).
   No DOM access here so it can be tested outside the browser. */
(function (SP) {
  'use strict';

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  SP.pad = pad;

  /* ── DATES (all as 'YYYY-MM-DD' strings, maths done in UTC) ── */
  var D = SP.date = {};
  var DAY = 864e5;
  var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  D.DAYS = DAYS; D.MONTHS = MONTHS;

  D.parse = function (s) { var p = s.split('-'); return Date.UTC(+p[0], +p[1] - 1, +p[2]); };
  D.fmt = function (ms) { var d = new Date(ms); return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()); };
  D.add = function (s, n) { return D.fmt(D.parse(s) + n * DAY); };
  D.dow = function (s) { return new Date(D.parse(s)).getUTCDay(); };
  D.diff = function (a, b) { return Math.round((D.parse(b) - D.parse(a)) / DAY); };
  D.today = function () {
    if (SP.todayOverride) return SP.todayOverride;
    var n = new Date();
    return n.getFullYear() + '-' + pad(n.getMonth() + 1) + '-' + pad(n.getDate());
  };
  // Sunday on or after a date
  D.sundayOnOrAfter = function (s) { return D.add(s, (7 - D.dow(s)) % 7); };
  // Sunday strictly after a date (a post on a Sunday is for the following week)
  D.sundayAfter = function (s) { var d = D.dow(s); return D.add(s, d === 0 ? 7 : 7 - d); };
  D.weekStart = function (s) { var d = D.dow(s); return D.add(s, d === 0 ? -6 : 1 - d); }; // Monday
  D.pretty = function (s) {
    var d = new Date(D.parse(s));
    return DAYS[d.getUTCDay()].slice(0, 3) + ' ' + d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()].slice(0, 3) + ' ' + d.getUTCFullYear();
  };
  D.short = function (s) {
    var d = new Date(D.parse(s));
    return DAYS[d.getUTCDay()].slice(0, 3) + ' ' + d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()].slice(0, 3);
  };
  D.long = function (s) {
    var d = new Date(D.parse(s));
    return DAYS[d.getUTCDay()] + ' ' + d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()];
  };
  D.monthName = function (s) { var d = new Date(D.parse(s)); return MONTHS[d.getUTCMonth()] + ' ' + d.getUTCFullYear(); };
  D.time12 = function (t) {
    if (!t) return '';
    var p = t.split(':'), h = +p[0], m = p[1] || '00';
    var ap = h >= 12 ? 'pm' : 'am'; h = h % 12 || 12;
    return h + (m === '00' ? '' : ':' + m) + ap;
  };

  /* ── TEXT HELPERS ── */
  SP.norm = function (s) {
    return (s || '').toLowerCase()
      .replace(/\(tag\)/g, ' tag ')
      .replace(/[’'`]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .replace(/\s+/g, ' ').trim();
  };
  SP.slug = function (s) { return SP.norm(s).replace(/ /g, '-'); };
  SP.uid = function () { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); };
  SP.songId = function (ccli, title) { return ccli ? 'c' + ccli : 'x-' + SP.slug(title); };
  SP.LICENCE = '1132828';

  /* ── DEFAULT SETTINGS ── */
  SP.defaults = function () {
    return {
      services: {
        id: 'services',
        recurring: [{ id: 'sun-am', name: 'Sunday Morning', weekday: 0, time: '10:30', site: 'Central' }],
        oneOffs: [], // {id, date, name, time}
        noService: ['2026-12-27'] // Sundays with no morning service
      },
      times: {
        id: 'times',
        bySvc: {
          'sun-am': { rehearsalDay: 4, rehearsalTime: '19:30', call: '08:45', soundcheck: '09:15' }
        },
        oneOff: { rehearsalDaysBefore: 3, rehearsalTime: '19:30', callBefore: 105 }
      },
      checklist: {
        id: 'checklist',
        steps: [
          { id: 'set', label: 'Set chosen', daysBefore: 5 },
          { id: 'charts', label: 'Charts built in Charts', daysBefore: 4 },
          { id: 'band', label: 'Band email and WhatsApp out', daysBefore: 4 },
          { id: 'prod', label: 'Production brief', daysBefore: 3 },
          { id: 'presenter', label: 'Tag or custom songs added to Presenter', daysBefore: 2 }
        ]
      },
      roles: { id: 'roles', required: ['WL', 'Keys', 'Bass', 'Drums'] },
      emails: { id: 'emails', band: '' },
      templates: { id: 'templates', byLeader: {} },
      reminders: { id: 'reminders', mode: 'dashboard' }
    };
  };

  SP.DEFAULT_TEMPLATE = {
    songLine: 'title-key-ccli',   // title-key-ccli | title-ccli | title-paren-ccli
    numbered: false,
    bandLine: 'role-name',        // role-name | name-role
    whatsapp: 'Songs:\n{songs}\n{response}\n\nBand:\n{band}\n\n{tech}\n\n{production}\n\n{charts_link}',
    emailSubject: 'Set, band and times for {date}',
    emailBody: 'Hi all,\n\nHere is everything for {date}.{theme_line}\n\nSONGS\n{click_sheet}\n{response}\n\nBAND\n{band}\n\n{tech}\n\n{charts_link}\n\n{production}\n\nThanks,\n{leader}',
    tweak: 'Just a tweak to the running order after our practice:\n\n{songs}\n{response}',
    response: 'Response song will be {response_songs}',
    correction: 'Correction for {date}:\n{changes}'
  };

  SP.templateFor = function (settings, leader) {
    var tp = settings.templates || {};
    var t = (tp.byLeader && tp.byLeader[leader]) || {};
    var d = tp.def || {};
    var out = {};
    Object.keys(SP.DEFAULT_TEMPLATE).forEach(function (k) {
      out[k] = t[k] !== undefined && t[k] !== '' ? t[k] : d[k] !== undefined && d[k] !== '' ? d[k] : SP.DEFAULT_TEMPLATE[k];
    });
    return out;
  };

  /* ── SERVICE SLOTS ── */
  SP.slotId = function (date, svcId) { return date + '_' + svcId; };

  // All service slots between two dates (inclusive)
  SP.slots = function (settings, from, to) {
    var out = [];
    var svc = settings.services;
    svc.recurring.forEach(function (r) {
      var d = D.add(from, (7 + r.weekday - D.dow(from)) % 7);
      while (d <= to) {
        if ((svc.noService || []).indexOf(d) < 0) out.push({ id: SP.slotId(d, r.id), date: d, svcId: r.id, name: r.name, time: r.time, recurring: true });
        d = D.add(d, 7);
      }
    });
    (svc.oneOffs || []).forEach(function (o) {
      if (o.date >= from && o.date <= to) out.push({ id: SP.slotId(o.date, o.id), date: o.date, svcId: o.id, name: o.name, time: o.time, recurring: false });
    });
    out.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : (a.time || '') < (b.time || '') ? -1 : 1; });
    return out;
  };

  SP.serviceName = function (settings, svcId) {
    var s = settings.services;
    var r = s.recurring.filter(function (x) { return x.id === svcId; })[0] ||
            (s.oneOffs || []).filter(function (x) { return x.id === svcId; })[0];
    return r ? r.name : svcId;
  };

  SP.serviceTime = function (settings, svcId) {
    var s = settings.services;
    var r = s.recurring.filter(function (x) { return x.id === svcId; })[0] ||
            (s.oneOffs || []).filter(function (x) { return x.id === svcId; })[0];
    return r ? r.time : '';
  };

  // Rehearsal and call times for a set, with per-week overrides
  SP.timesFor = function (settings, set) {
    var t = settings.times || {};
    var def = (t.bySvc && t.bySvc[set.svcId]) || null;
    var out = { rehearsalDate: '', rehearsalTime: '', call: '', soundcheck: '' };
    if (def) {
      var back = (7 + D.dow(set.date) - def.rehearsalDay) % 7 || 7;
      out.rehearsalDate = def.rehearsalDay === '' || def.rehearsalDay === null || def.rehearsalDay === undefined ? '' : D.add(set.date, -back);
      out.rehearsalTime = def.rehearsalTime || '';
      out.call = def.call || '';
      out.soundcheck = def.soundcheck || '';
    } else if (t.oneOff) {
      out.rehearsalDate = D.add(set.date, -(t.oneOff.rehearsalDaysBefore || 3));
      out.rehearsalTime = t.oneOff.rehearsalTime || '';
    }
    var o = set.times || {};
    if (o.noRehearsal) { out.rehearsalDate = ''; out.rehearsalTime = ''; }
    if (o.rehearsalDate) out.rehearsalDate = o.rehearsalDate;
    if (o.rehearsalTime) out.rehearsalTime = o.rehearsalTime;
    if (o.call) out.call = o.call;
    if (o.soundcheck) out.soundcheck = o.soundcheck;
    out.overridden = !!(o.rehearsalDate || o.rehearsalTime || o.call || o.soundcheck || o.noRehearsal);
    return out;
  };

  SP.timesLine = function (settings, set) {
    var t = SP.timesFor(settings, set), parts = [];
    if (t.rehearsalDate && t.rehearsalTime) parts.push('Rehearsal ' + D.short(t.rehearsalDate) + ' ' + D.time12(t.rehearsalTime));
    if (t.call) parts.push('Sunday call ' + D.time12(t.call));
    if (t.call && D.dow(set.date) !== 0) parts[parts.length - 1] = 'Call ' + D.time12(t.call);
    return parts.join('. ') + (parts.length ? '.' : '');
  };

  /* ── CHECKLIST ── */
  SP.checklistFor = function (settings, set, today) {
    today = today || D.today();
    var done = (set && set.checklist) || {};
    return settings.checklist.steps.map(function (s) {
      var due = D.add(set.date, -s.daysBefore);
      var isDone = !!done[s.id];
      return {
        id: s.id, label: s.label, due: due, done: isDone,
        state: isDone ? 'done' : due < today ? 'overdue' : due === today ? 'today' : 'upcoming'
      };
    });
  };

  /* ── HISTORY AND STATS ── */
  SP.setSongs = function (set) { return (set.items || []).filter(function (i) { return i.songId; }); };

  // Plays strictly before `before` (defaults to today, inclusive of today)
  SP.songStats = function (songId, sets, before) {
    before = before || D.add(D.today(), 1);
    var plays = [];
    sets.forEach(function (s) {
      if (!s.date || s.date >= before || s.skipStats) return;
      SP.setSongs(s).forEach(function (i) {
        if (i.songId === songId) plays.push({ date: s.date, leader: s.leader || '', key: i.key || '', setId: s.id });
      });
    });
    plays.sort(function (a, b) { return a.date < b.date ? 1 : -1; });
    var st = { plays: plays, last: plays[0] ? plays[0].date : '', c4: 0, c8: 0, c12: 0, leaders: {}, keys: {} };
    var weeksSeen = { 4: {}, 8: {}, 12: {} };
    plays.forEach(function (p) {
      var ago = D.diff(p.date, before);
      [4, 8, 12].forEach(function (w) { if (ago <= w * 7) weeksSeen[w][D.weekStart(p.date)] = 1; });
      if (p.leader) st.leaders[p.leader] = (st.leaders[p.leader] || 0) + 1;
      if (p.key) st.keys[p.key] = (st.keys[p.key] || 0) + 1;
    });
    st.c4 = Object.keys(weeksSeen[4]).length;
    st.c8 = Object.keys(weeksSeen[8]).length;
    st.c12 = Object.keys(weeksSeen[12]).length;
    return st;
  };

  SP.topKeys = function (obj) {
    return Object.keys(obj).sort(function (a, b) { return obj[b] - obj[a]; });
  };

  /* ── NEW SONG ROTATION ──
     song.rotation = { start, on, off, cycles, skips: [dates], after, afterUntil, archived }
     Weeks are Sundays from `start`. A skipped week pushes the rest of the plan back a week. */
  SP.rotationPlan = function (rot) {
    if (!rot || !rot.start) return [];
    var on = +rot.on || 0, off = +rot.off || 0, cycles = +rot.cycles || 1;
    var total = (on + off) * cycles;
    if (off && cycles) total -= off; // no trailing rest week after the last cycle
    var skips = rot.skips || [];
    var weeks = [], d = D.sundayOnOrAfter(rot.start), i = 0, guard = 0;
    while (i < total && guard++ < 200) {
      if (skips.indexOf(d) >= 0) { weeks.push({ date: d, state: 'skipped' }); d = D.add(d, 7); continue; }
      var pos = i % (on + off);
      weeks.push({ date: d, state: pos < on ? 'due' : 'rest' });
      i++; d = D.add(d, 7);
    }
    return weeks;
  };

  // State of a new song for the week containing `date`, plus played/missed info
  SP.rotationStatus = function (song, sets, date, today) {
    today = today || D.today();
    var rot = song.rotation;
    if (!rot || !rot.start || rot.archived) return null;
    var sunday = D.dow(date) === 0 ? date : D.sundayOnOrAfter(date);
    var plan = SP.rotationPlan(rot);
    var playedOn = {};
    sets.forEach(function (s) {
      if (SP.setSongs(s).some(function (i) { return i.songId === song.id; })) playedOn[D.sundayOnOrAfter(s.date)] = true;
    });
    var weeks = plan.map(function (w) {
      var x = { date: w.date, state: w.state, played: !!playedOn[w.date] };
      if (w.state === 'due' && !x.played && w.date < today) x.missed = true;
      if (w.state === 'rest' && x.played) x.playedOnRest = true;
      return x;
    });
    var end = plan.length ? plan[plan.length - 1].date : rot.start;
    var cur = weeks.filter(function (w) { return w.date === sunday; })[0];
    var state;
    if (sunday < D.sundayOnOrAfter(rot.start)) state = 'before';
    else if (cur) state = cur.state;
    else if (rot.after === 'monthly' && sunday <= (rot.afterUntil || end)) state = 'monthly';
    else if (rot.after) state = 'graduated';
    else state = 'ended'; // rotation finished, waiting for a decision
    var missed = weeks.filter(function (w) { return w.missed; });
    return { state: state, weeks: weeks, end: end, missed: missed, needsDecision: state === 'ended' || (!rot.after && end < today) };
  };

  /* ── CCLI VALIDATION ── */
  SP.checkSong = function (title, ccli, songs) {
    var issues = [];
    ccli = (ccli || '').replace(/\D/g, '');
    var list = Object.keys(songs).map(function (k) { return songs[k]; });
    var nt = SP.norm(title);
    if (ccli === SP.LICENCE) {
      issues.push({ level: 'error', msg: '1132828 is our church CCLI licence number, not a song number' });
      ccli = '';
    }
    var byCcli = ccli ? list.filter(function (s) { return s.ccli === ccli; })[0] : null;
    var byTitle = list.filter(function (s) { return nt && SP.norm(s.title) === nt; });
    if (byCcli && nt && SP.norm(byCcli.title) !== nt && !titleClose(byCcli.title, title)) {
      issues.push({ level: 'warn', msg: 'CCLI ' + ccli + ' is "' + byCcli.title + '" in the library' });
    }
    if (!byCcli && byTitle.length) {
      var nums = byTitle.map(function (s) { return s.ccli || 'no CCLI'; });
      if (ccli) issues.push({ level: 'error', msg: 'Library has "' + byTitle[0].title + '" as ' + nums.join(' or ') + ', not ' + ccli });
      else if (byTitle.some(function (s) { return s.ccli; })) issues.push({ level: 'warn', msg: 'No CCLI given. Library has ' + nums.join(' or ') });
    }
    if (!byCcli && !byTitle.length) {
      issues.push({ level: 'warn', msg: 'Not in the library yet - may need adding to Presenter' });
    }
    if (byTitle.length > 1) issues.push({ level: 'info', msg: 'More than one song is called "' + title + '" - check the CCLI number' });
    return issues;
  };

  function titleClose(a, b) {
    var x = SP.norm(a), y = SP.norm(b);
    return x.indexOf(y) >= 0 || y.indexOf(x) >= 0;
  }
  SP.titleClose = titleClose;

  /* ── MESSAGES ── */
  SP.fill = function (tpl, vars) {
    var lines = tpl.split('\n'), out = [];
    lines.forEach(function (line) {
      var hadPh = /\{[a-z_]+\}/.test(line);
      var rest = line.replace(/\{[a-z_]+\}/g, '').trim();
      var filled = line.replace(/\{([a-z_]+)\}/g, function (m, k) { return vars[k] !== undefined ? vars[k] : m; });
      if (hadPh && !rest && !filled.trim()) return; // placeholder-only line that came out empty
      out.push(filled);
    });
    return out.join('\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  };

  // "A" -> "A Major", "F#m" -> "F# Minor"; anything wordier is left as typed
  function keyName(k) {
    var m = /^([A-G][#b]?)(m|min|minor)?$/i.exec(k.trim());
    if (!m) return k;
    return m[1].charAt(0).toUpperCase() + m[1].slice(1) + (m[2] ? ' Minor' : ' Major');
  }
  function songLine(item, song, tpl, n) {
    if (item.space) return 'Space' + (item.msg ? ' - ' + item.msg : '');
    var title = (song && song.title) || item.title || '?';
    var key = item.key || (song && song.key) || '';
    var ccli = (song && song.ccli) || item.ccli || '';
    var s;
    if (tpl.songLine === 'title-ccli') s = title + (ccli ? ' - ' + ccli : '') + (key ? ' (' + key + ')' : '');
    else if (tpl.songLine === 'title-paren-ccli') s = title + (key ? ' - ' + key : '') + (ccli ? ' (' + ccli + ')' : '');
    else s = title + (ccli ? ' - ' + ccli : '') + (song && song.bpm ? ' - ' + song.bpm + 'BPM' : '') + (key ? ' - ' + keyName(key) : '');
    if (item.isNew) s += ' - NEW';
    if (item.msg) s += ' - ' + item.msg;
    if (item.notes) s += ' - ' + item.notes;
    if (song && song.presenterNote) s += ' (' + song.presenterNote + ')';
    if (item.maybe) s = 'Maybe: ' + s;
    if (tpl.numbered) s = n + '. ' + s;
    return s;
  }

  SP.bandLines = function (band, tpl) {
    return (band || []).filter(function (b) { return b.name || b.role; }).map(function (b) {
      var name = b.name || 'TBC';
      var s = !b.role ? name : tpl.bandLine === 'name-role' ? name + ' - ' + b.role : b.role + ' - ' + name;
      return s + (b.extra ? ' ' + b.extra : '');
    }).join('\n');
  };

  SP.messageVars = function (set, data) {
    var settings = data.settings, songs = data.songs;
    var tpl = SP.templateFor(settings, set.leader);
    var main = [], resp = [];
    (set.items || []).forEach(function (i) { (i.section === 'response' ? resp : main).push(i); });
    var n = 0;
    var songsTxt = main.map(function (i) { return songLine(i, songs[i.songId], tpl, i.space ? n : ++n); }).join('\n');
    var respLines = resp.map(function (i) { return songLine(i, songs[i.songId], tpl, i.space ? n : ++n); });
    var response = '';
    if (respLines.length) response = '\nResponse:\n' + respLines.join('\n');
    else if (set.responseTBC) response = '\nResponse TBC';
    var band = SP.bandLines(set.band, tpl);

    // Production / sound and media block (same message, per Tim)
    var prod = [];
    var needPresenter = (set.items || []).filter(function (i) {
      if (i.space) return false;
      var s = songs[i.songId];
      return !s || (!s.ccli && !s.presenterNote) || (s && s.notInPresenter);
    }).map(function (i) { var s = songs[i.songId]; return (s && s.title) || i.title; });
    if (needPresenter.length) prod.push('May need adding to Presenter: ' + needPresenter.join(', '));
    if (set.soundNotes) prod.push(set.soundNotes.trim());
    var production = prod.length ? 'For sound and media:\n' + prod.join('\n') : '';

    var times = SP.timesFor(settings, set);
    var tb = [];
    if (times.rehearsalDate && times.rehearsalTime) tb.push('Rehearsal: ' + D.long(times.rehearsalDate) + ', ' + D.time12(times.rehearsalTime));
    if (times.call) tb.push('Band call: ' + D.time12(times.call) + ' on ' + D.long(set.date));
    if (times.soundcheck) tb.push('Soundcheck: ' + D.time12(times.soundcheck));
    var svcTime = SP.serviceTime(settings, set.svcId);
    if (svcTime) tb.push('Service: ' + D.time12(svcTime));

    var click = main.map(function (i, idx) {
      var s = songs[i.songId] || {};
      var bits = [(idx + 1) + '. ' + (s.title || i.title || '?')];
      var k = i.key || s.key; if (k) bits.push(k);
      if (s.bpm) bits.push(s.bpm + ' BPM');
      if (s.time) bits.push(s.time);
      if (s.ccli) bits.push('CCLI ' + s.ccli);
      var notes = [i.msg, i.notes].filter(Boolean).join('. ');
      return bits.join(' - ') + (notes ? ' (' + notes + ')' : '');
    }).join('\n');

    return {
      date: D.long(set.date),
      date_short: D.short(set.date),
      service: SP.serviceName(settings, set.svcId),
      leader: set.leader || '',
      theme: set.theme || '',
      theme_line: set.theme ? '\nTheme: ' + set.theme : '',
      greeting: set.greeting || '',
      songs: songsTxt,
      response: response,
      response_songs: resp.map(function (i) { var s = songs[i.songId]; return ((s && s.title) || i.title) + ((s && s.ccli) ? ' (' + s.ccli + ')' : ''); }).join(' and ') || 'TBC',
      band: band,
      rota: band,
      tech: set.tech || '',
      service_notes: set.serviceNotes || '',
      production: production,
      charts_link: '',
      call_time: SP.timesLine(settings, set),
      times_block: tb.join('\n'),
      click_sheet: click,
      signoff: set.signoff || '',
      signoff_or_thanks: set.signoff || 'Thanks everyone!',
      changes: SP.changes(set, data).join('\n') || 'No changes since it was posted.'
    };
  };

  SP.buildMessages = function (set, data) {
    var tpl = SP.templateFor(data.settings, set.leader);
    var v = SP.messageVars(set, data);
    return {
      whatsapp: SP.fill(tpl.whatsapp, v),
      emailSubject: SP.fill(tpl.emailSubject, v),
      emailBody: SP.fill(tpl.emailBody, v),
      tweak: SP.fill(tpl.tweak, v),
      response: SP.fill(tpl.response, v),
      correction: SP.fill(tpl.correction, v)
    };
  };

  SP.waUrl = function (text) { return 'https://wa.me/?text=' + encodeURIComponent(text); };
  SP.gmailUrl = function (to, subject, body) {
    return 'https://mail.google.com/mail/?view=cm&fs=1' +
      (to ? '&to=' + encodeURIComponent(to) : '') +
      '&su=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
  };

  /* ── CHANGES SINCE POSTED ── */
  SP.snapshot = function (set) {
    return {
      at: new Date().toISOString(),
      items: (set.items || []).map(function (i) { return { songId: i.songId, title: i.title || '', key: i.key || '', section: i.section || 'main', msg: i.msg || '' }; }),
      band: (set.band || []).map(function (b) { return { role: b.role, name: b.name }; }),
      responseTBC: !!set.responseTBC
    };
  };

  SP.changes = function (set, data) {
    var snap = set.posted;
    if (!snap) return [];
    var songs = data.songs, out = [];
    function nm(i) { var s = songs[i.songId]; return (s && s.title) || i.title || '?'; }
    var before = snap.items, after = (set.items || []).map(function (i) { return { songId: i.songId, title: i.title, key: i.key || '', section: i.section || 'main', msg: i.msg || '' }; });
    var bIds = before.map(function (i) { return i.songId; }), aIds = after.map(function (i) { return i.songId; });
    after.forEach(function (i) { if (bIds.indexOf(i.songId) < 0) out.push('Added: ' + nm(i) + (i.key ? ' - ' + i.key : '') + (i.section === 'response' ? ' (response)' : '')); });
    before.forEach(function (i) { if (aIds.indexOf(i.songId) < 0) out.push('Removed: ' + nm(i)); });
    after.forEach(function (i) {
      var b = before.filter(function (x) { return x.songId === i.songId; })[0];
      if (!b) return;
      if (b.key !== i.key) out.push('Key change: ' + nm(i) + ' now in ' + (i.key || '?') + ' (was ' + (b.key || '?') + ')');
      if ((b.section === 'response') !== (i.section === 'response')) out.push(nm(i) + ' moved to ' + (i.section === 'response' ? 'response' : 'main set'));
      if (b.msg !== i.msg) out.push(nm(i) + ': ' + (i.msg || 'full song'));
    });
    var common = aIds.filter(function (id) { return bIds.indexOf(id) >= 0; });
    var commonBefore = bIds.filter(function (id) { return aIds.indexOf(id) >= 0; });
    if (common.join() !== commonBefore.join()) out.push('New order:\n' + after.map(function (i, n) { return (n + 1) + '. ' + nm(i); }).join('\n'));
    if (snap.responseTBC && !set.responseTBC && after.some(function (i) { return i.section === 'response'; })) {
      // covered by "Added" lines
    }
    var bb = snap.band.map(function (b) { return b.role + ' - ' + b.name; }), ab = (set.band || []).map(function (b) { return b.role + ' - ' + b.name; });
    ab.forEach(function (x) { if (bb.indexOf(x) < 0) out.push('Band: ' + x); });
    bb.forEach(function (x) { if (ab.indexOf(x) < 0) out.push('No longer: ' + x); });
    return out;
  };

  /* ── WARNINGS WHILE BUILDING ── */
  SP.songWarnings = function (item, set, data, allSets) {
    var w = [];
    if (item.space) return w;
    var song = data.songs[item.songId];
    if (!song) { w.push({ level: 'warn', msg: 'Not in the library' }); return w; }
    var others = allSets.filter(function (s) { return s.id !== set.id; });
    var st = SP.songStats(song.id, others, set.date);
    if (st.c4 >= 3) w.push({ level: 'warn', msg: 'Played ' + st.c4 + ' of the last 4 weeks' });
    else if (st.c4 === 2) w.push({ level: 'info', msg: 'Played 2 of the last 4 weeks' });
    if (st.last && D.diff(st.last, set.date) > 84) {
      w.push({ level: 'info', msg: 'Not played since ' + D.MONTHS[new Date(D.parse(st.last)).getUTCMonth()] + (st.last.slice(0, 4) !== set.date.slice(0, 4) ? ' ' + st.last.slice(0, 4) : '') });
    }
    if (!st.last && !song.rotation) w.push({ level: 'info', msg: 'No plays recorded yet' });
    var rs = SP.rotationStatus(song, others, set.date);
    if (rs && rs.state === 'rest') w.push({ level: 'warn', msg: 'New song is resting this week' });
    if (rs && rs.state === 'due') w.push({ level: 'ok', msg: 'New song due this week' });
    if (!song.ccli && !song.presenterNote) w.push({ level: 'warn', msg: 'No CCLI number - not on SongSelect? Check Presenter' });
    var others2 = data.songsList.filter(function (s) { return s.id !== song.id && SP.norm(s.title) === SP.norm(song.title); });
    if (others2.length) w.push({ level: 'info', msg: 'Same title as CCLI ' + others2.map(function (s) { return s.ccli || '(custom)'; }).join(', ') + ' - this one is ' + (song.ccli || 'custom') });
    return w;
  };

  /* Set shape: plain facts about length, flow and new songs. Never instructions. */
  var FIFTHS = ['C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#', 'G#', 'D#', 'A#', 'F'];
  var FLAT = { Db: 'C#', Eb: 'D#', Gb: 'F#', Ab: 'G#', Bb: 'A#', Cb: 'B', Fb: 'E' };
  function keyPos(k) { // position on the circle of fifths, minor keys moved to their relative major
    var m = /^([A-G][#b]?)\s*(m|min|minor)?\b/i.exec((k || '').trim());
    if (!m) return null;
    var root = m[1].charAt(0).toUpperCase() + m[1].slice(1);
    root = FLAT[root] || root;
    var i = FIFTHS.indexOf(root); if (i < 0) return null;
    return m[2] ? (i + 3) % 12 : i;
  }
  SP.setShape = function (set, data) {
    var items = set.items || [];
    var main = items.filter(function (i) { return i.section !== 'response'; });
    var songsOnly = main.filter(function (i) { return !i.space; });
    var spaces = main.filter(function (i) { return i.space; }).length;
    var mins = 0;
    main.forEach(function (i) {
      var s = data.songs[i.songId] || {};
      mins += i.space ? 3 : (+s.mins || 5);
    });
    var notes = [];
    var news = songsOnly.filter(function (i) { return i.isNew; }).length;
    if (news > 1) notes.push(news + ' new songs this week.');
    for (var x = 1; x < songsOnly.length; x++) {
      var a = songsOnly[x - 1], b = songsOnly[x];
      var sa = data.songs[a.songId] || {}, sb = data.songs[b.songId] || {};
      var ba = +sa.bpm, bb = +sb.bpm;
      if (ba && bb && Math.abs(ba - bb) >= 30) notes.push('Tempo ' + ba + ' to ' + bb + ' BPM between ' + sa.title + ' and ' + sb.title + '.');
      var ka = a.key || sa.key, kb = b.key || sb.key;
      var pa = keyPos(ka), pb = keyPos(kb);
      if (pa !== null && pb !== null) {
        var d = Math.abs(pa - pb); d = Math.min(d, 12 - d);
        if (d >= 3) notes.push('Key move ' + ka + ' to ' + kb + ' between ' + sa.title + ' and ' + sb.title + '.');
      }
      if (x >= 2) {
        var c0 = songsOnly[x - 2], s0 = data.songs[c0.songId] || {};
        var k0 = c0.key || s0.key;
        if (k0 && ka && kb && k0 === ka && ka === kb) notes.push('Three songs in a row in ' + kb + '.');
      }
    }
    var resp = items.filter(function (i) { return i.section === 'response' && !i.space; }).length;
    return { songs: songsOnly.length, spaces: spaces, mins: mins, resp: resp ? resp + ' song' + (resp > 1 ? 's' : '') : '', notes: notes };
  };

  // New songs due (or ended) for a given set date
  SP.newSongPrompts = function (set, data, allSets) {
    var others = allSets.filter(function (s) { return s.id !== set.id; });
    var ids = (set.items || []).map(function (i) { return i.songId; });
    var out = [];
    data.songsList.forEach(function (s) {
      var rs = SP.rotationStatus(s, others, set.date);
      if (!rs) return;
      if ((rs.state === 'due' || rs.state === 'monthly') && ids.indexOf(s.id) < 0) {
        if (rs.state === 'monthly') {
          var st = SP.songStats(s.id, others, set.date);
          if (st.last && D.diff(st.last, set.date) < 28) return;
        }
        out.push({ song: s, state: rs.state });
      }
    });
    return out;
  };

})(typeof window !== 'undefined' ? (window.SP = window.SP || {}) : (globalThis.SP = globalThis.SP || {}));
