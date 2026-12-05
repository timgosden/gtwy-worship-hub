/* Set Prep - parsers: WhatsApp chat export, ChurchSuite rota paste, SongSelect .txt */
(function (SP) {
  'use strict';
  var D = SP.date;

  var ROLE_WORDS = ['wl', 'co-wl', 'co wl', 'worship lead', 'worship leader', 'leader', 'vox', 'vocal', 'vocals', 'voice', 'bv', 'bvs',
    'supporting vox', 'acoustic', 'guitar', 'gtr', 'electric', 'eg', 'ag', 'keys', 'keyboard', 'piano', 'bass', 'drums', 'drum',
    'percussion', 'perc', 'kick pad', 'kick', 'violin', 'synth', 'box', 'cajon', 'cello', 'sax', 'trumpet', 'flute', 'mds', 'md'];
  var ROLE_RE = new RegExp('(^|[^a-z])(' + ROLE_WORDS.map(function (w) { return w.replace(/[-\s]/g, '[-\\s]?'); }).join('|') + ')(?=$|[^a-z])', 'i');
  var KEY_RE = /^[A-G][#b♭♯]?m?$/;
  var CCLI_RE = /\b(\d{5,8})\b/;

  function roleScore(s) {
    var n = 0, t = ' ' + s.toLowerCase().replace(/[\/,&+]/g, ' ') + ' ';
    ROLE_WORDS.forEach(function (w) { if (t.indexOf(' ' + w + ' ') >= 0) n++; });
    return n;
  }
  SP.roleScore = roleScore;

  function clean(s) {
    return (s || '')
      .replace(/[‎‏‪-‮⁦-⁩⁠﻿]/g, '')
      .replace(/[   ]/g, ' ')
      .replace(/\r/g, '');
  }

  /* ── WhatsApp chat ── */
  var IOS_RE = /^\[(\d{1,2})\/(\d{1,2})\/(\d{2,4}),?\s+(\d{1,2}:\d{2}(?::\d{2})?)\]\s+([^:]+?):\s?([\s\S]*)$/;
  var ANDROID_RE = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4}),?\s+(\d{1,2}:\d{2})\s+-\s+([^:]+?):\s?([\s\S]*)$/;

  SP.parseChat = function (text) {
    var msgs = [], cur = null;
    clean(text).split('\n').forEach(function (raw) {
      var line = raw.replace(/^\s*~\s*/, '');
      var m = IOS_RE.exec(line) || ANDROID_RE.exec(line);
      if (m) {
        var y = m[3].length === 2 ? '20' + m[3] : m[3];
        cur = { date: y + '-' + SP.pad(+m[2]) + '-' + SP.pad(+m[1]), time: m[4], name: m[5].replace(/^~\s*/, '').trim(), text: m[6] };
        msgs.push(cur);
      } else if (cur) {
        cur.text += '\n' + raw;
      }
    });
    return msgs;
  };

  function stripNum(l) {
    return l.replace(/^\s*(\d{1,2}\s*[.)]\s*|[•*]\s+|-\s+)/, '').trim();
  }

  // Parse one song line. Returns null if it does not look like a song.
  function parseSongLine(line, inSongs) {
    var l = stripNum(line);
    if (!l) return null;
    var ccliM = CCLI_RE.exec(l);
    var item = { title: '', key: '', ccli: '', isNew: false, msg: '', maybe: false, note: '' };
    if (ccliM) { item.ccli = ccliM[1]; l = l.replace(/\(?\s*\b\d{5,8}\b\s*\)?/, ' '); }
    if (/\*?\s*\(?\bnew( song)?\b\)?!?/i.test(l)) {
      item.isNew = true;
      l = l.replace(/\*?\s*\(?\bnew( song)?\b\)?!?/i, ' ');
    }
    if (/^maybe\b[.…:\s]*/i.test(l)) { item.maybe = true; l = l.replace(/^maybe\b[.…:\s]*/i, ''); }
    var segs = l.split(/\s+[-–—]+\s*|\s*[-–—]+\s+|\s*[-–—]+(?=\s*[A-Z])/).map(function (s) { return s.trim(); }).filter(Boolean);
    if (!segs.length) return null;
    item.title = segs.shift();
    var hadKey = false;
    segs.forEach(function (s) {
      var pm = /\(([^)]*)\)\s*$/.exec(s);
      var core = pm ? s.slice(0, pm.index).trim() : s;
      if (pm && !/^tag$/i.test(pm[1])) item.note = pm[1].trim();
      if (KEY_RE.test(core)) { item.key = core.replace('♯', '#').replace('♭', 'b'); hadKey = true; }
      else if (core) item.msg = item.msg ? item.msg + ' - ' + core : core;
    });
    // "Title (A)" style key in brackets
    var tk = /\s*\(([A-G][#b]?m?)\)\s*$/.exec(item.title);
    if (tk) { item.key = tk[1]; item.title = item.title.slice(0, tk.index); hadKey = true; }
    item.title = item.title.replace(/[*:]+$/, '').replace(/\s+/g, ' ').trim();
    if (!item.title || item.title.length < 2) return null;
    if (!item.ccli && !(inSongs && hadKey)) return null;
    if (!item.ccli && roleScore(l) && !hadKey) return null;
    return item;
  }
  SP.parseSongLine = parseSongLine;

  function parseBandLine(line) {
    var l = stripNum(line);
    if (CCLI_RE.test(l)) return null;
    var m = /^(.+?)\s*[-–—:]\s*(.+)$/.exec(l);
    if (!m) return null;
    var a = m[1].trim(), b = m[2].trim(), extra = '';
    var em = /\s*(\([^)]*\))\s*$/.exec(b);
    if (em) { extra = em[1]; b = b.slice(0, em.index).trim(); }
    var sa = roleScore(a), sb = roleScore(b);
    if (!sa && !sb) return null;
    var role = sa > sb ? a : b, name = sa > sb ? b : a;
    if (name.split(/\s+/).length > 4) return null;
    return { name: name.replace(/\s*\/\s*/g, '/'), role: role.replace(/\s*\/\s*/g, '/').replace(/\s+$/, ''), extra: extra };
  }
  SP.parseBandLine = parseBandLine;

  // Turn one message into a structured set (or null)
  SP.parsePost = function (text) {
    var lines = clean(text).split('\n');
    var out = { greeting: '', items: [], band: [], tech: [], serviceNotes: [], notes: [], signoff: '', responseTBC: false, newToUs: [] };
    var section = '', inResponse = false, sawSong = false;
    lines.forEach(function (raw) {
      var l = raw.trim();
      if (!l) return;
      if (/^[\p{Extended_Pictographic}\s👍🙏]+$/u.test(l)) return;
      var low = l.toLowerCase();
      if (/^[—–-]{2,}\s*$/.test(l)) { inResponse = true; section = 'songs'; return; }
      var rm = /^response( songs?)?\s*[-–—:]*\s*(.*)$/i.exec(l);
      if (rm) {
        inResponse = true; section = 'songs';
        var rest = rm[2].replace(/!+$/, '').replace(/^(will be|is|now|=)\s*/i, '').trim();
        if (/^tbc/i.test(rest)) { out.responseTBC = true; return; }
        if (rest) { var rs = parseSongLine(rest, true); if (rs) { rs.section = 'response'; out.items.push(rs); sawSong = true; } }
        return;
      }
      if (/^tbc!?$/i.test(l) && inResponse) { out.responseTBC = true; return; }
      if (/^(songs?|set ?list|songs for sunday|the list for sunday)\b[^a-z]*$/i.test(l) || /^songs? for sunday\s*[-:]?$/i.test(l)) { section = 'songs'; inResponse = false; return; }
      if (/^(band|team)\s*[:\-]?\s*$/i.test(l)) { section = 'band'; return; }
      if (/\b(iems?|click|wedges?|stage monitors?|amps?)\b/i.test(l) && !CCLI_RE.test(l) && l.length < 120) { out.tech.push(l); return; }
      var song = parseSongLine(l, section === 'songs');
      if (song && section !== 'band') {
        song.section = inResponse ? 'response' : 'main';
        out.items.push(song); sawSong = true; return;
      }
      var b = parseBandLine(l);
      if (b) { out.band.push(b); return; }
      if (/^(thanks|thank you|cheers|thanks all|thanks everyone)\b/i.test(l) && l.length < 40) { out.signoff = l; return; }
      if (/communion|reflection|baptism|dedication|all[- ]age|advent|carols?\b/i.test(l)) { out.serviceNotes.push(l); return; }
      if (!sawSong && !out.band.length && l.length < 80 && !out.greeting) { out.greeting = l; return; }
      if (/new to us/i.test(l)) out.newToUs.push(l);
      out.notes.push(l);
    });
    return out;
  };

  function isSetPost(p) {
    var withCcli = p.items.filter(function (i) { return i.ccli; }).length;
    return p.items.length >= 3 || (p.items.length >= 2 && p.band.length >= 2) || (withCcli >= 2 && p.band.length >= 1);
  }

  /* Build reviewable sets from a chat. Never saves anything. */
  SP.importChat = function (text, data) {
    var msgs = SP.parseChat(text);
    var sets = [], bySvcLeader = {};
    var svcId = 'sun-am';
    msgs.forEach(function (m) {
      var p = SP.parsePost(m.text);
      var sunday = D.sundayAfter(m.date);
      var key = sunday + '|' + m.name;
      var existing = bySvcLeader[key];
      if (isSetPost(p)) {
        if (existing) {
          // A second full post in the same week from the same leader: treat as a revised set
          existing.revisions.push({ date: m.date, time: m.time, text: m.text });
          existing.items = p.items;
          if (p.band.length) existing.band = p.band;
          if (p.tech.length) existing.tech = p.tech.join('\n');
          existing.log.push('Revised set posted ' + D.short(m.date) + ' ' + m.time.slice(0, 5));
          return;
        }
        var s = {
          tmpId: SP.uid(), date: sunday, svcId: svcId, leader: m.name,
          postedOn: m.date, postedAt: m.time, raw: m.text,
          greeting: p.greeting, items: p.items, band: p.band,
          tech: p.tech.join('\n'), serviceNotes: p.serviceNotes.join('\n'),
          soundNotes: p.notes.join('\n'), signoff: p.signoff, responseTBC: p.responseTBC && !p.items.some(function (i) { return i.section === 'response'; }),
          newToUs: p.newToUs, revisions: [], log: [], context: [], include: true
        };
        // "X - it's not a new song generally but is new to us"
        p.newToUs.forEach(function (n) {
          s.items.forEach(function (i) { if (SP.norm(n).indexOf(SP.norm(i.title)) === 0) i.isNew = true; });
        });
        sets.push(s); bySvcLeader[key] = s;
        return;
      }
      // Not a full set: a follow-up from the same leader that week is an edit
      if (existing) {
        var txt = clean(m.text).trim();
        var songsIn = p.items;
        if (/response/i.test(txt) && songsIn.length) {
          songsIn.forEach(function (i) { i.section = 'response'; existing.items.push(i); });
          existing.responseTBC = false;
          existing.log.push('Response confirmed ' + D.short(m.date) + ': ' + songsIn.map(function (i) { return i.title; }).join(', '));
        } else if (/tweak|running order|order change|swap/i.test(txt) && songsIn.length >= 2) {
          var order = songsIn.map(function (i) { return SP.norm(i.title); });
          existing.items.sort(function (a, b) {
            var x = order.indexOf(SP.norm(a.title)), y = order.indexOf(SP.norm(b.title));
            return (x < 0 ? 99 : x) - (y < 0 ? 99 : y);
          });
          existing.log.push('Running order changed ' + D.short(m.date));
        } else if (/correct|sorry|should be|wrong|typo/i.test(txt) && CCLI_RE.test(txt)) {
          // "Sorry, No One Like You should be 7226836": match a song title mentioned in the line
          var fixed = [];
          clean(txt).split('\n').forEach(function (line) {
            var num = CCLI_RE.exec(line); if (!num) return;
            var nl = SP.norm(line);
            existing.items.forEach(function (i) {
              if (SP.norm(i.title) && nl.indexOf(SP.norm(i.title)) >= 0 && i.ccli !== num[1]) { fixed.push(i.title + ' ' + i.ccli + ' to ' + num[1]); i.ccli = num[1]; }
            });
          });
          existing.log.push(fixed.length ? 'CCLI corrected ' + D.short(m.date) + ': ' + fixed.join(', ') : 'Correction posted ' + D.short(m.date) + ' (check it)');
        } else if (txt.length > 40) {
          existing.soundNotes = (existing.soundNotes ? existing.soundNotes + '\n\n' : '') + txt;
          existing.log.push('Extra notes added ' + D.short(m.date));
        }
        return;
      }
      // Other chat that week: keep as read-only context for the review screen
      var any = sets.filter(function (s) { return s.date === sunday; })[0];
      if (any) any.context.push(m.name + ': ' + clean(m.text).trim().slice(0, 200));
    });

    // Validation and CCLI conflicts across posts
    var byTitle = {};
    sets.forEach(function (s) {
      s.items.forEach(function (i) {
        i.issues = SP.checkSong(i.title, i.ccli, data.songs).filter(function (x) { return !/Not in the library/.test(x.msg); });
        var nt = SP.norm(i.title);
        if (i.ccli && i.ccli !== SP.LICENCE) {
          byTitle[nt] = byTitle[nt] || {};
          byTitle[nt][i.ccli] = byTitle[nt][i.ccli] || [];
          byTitle[nt][i.ccli].push(s.date);
        }
      });
    });
    var conflicts = [];
    Object.keys(byTitle).forEach(function (t) {
      var nums = Object.keys(byTitle[t]);
      if (nums.length > 1) conflicts.push({ title: t, numbers: byTitle[t] });
    });
    sets.forEach(function (s) {
      s.items.forEach(function (i) {
        var c = conflicts.filter(function (c) { return c.title === SP.norm(i.title); })[0];
        if (c) i.issues.push({ level: 'error', msg: 'Posted with different CCLI numbers: ' + Object.keys(c.numbers).join(' and ') + ' - please choose' });
      });
    });
    return { sets: sets, conflicts: conflicts, messages: msgs.length };
  };

  /* ── ChurchSuite rota paste (tab-separated Role / Name) ── */
  var ROLE_SHORT = [
    [/^worship lead(er)?$/i, 'WL'], [/^co[- ]?worship lead(er)?$/i, 'Co-WL'], [/^vocals?$/i, 'Vox'],
    [/^backing vocals?$/i, 'Supporting Vox'], [/^keyboards?$/i, 'Keys'], [/^bass guitar$/i, 'Bass'],
    [/^drummer$/i, 'Drums'], [/^acoustic guitar$/i, 'Acoustic'], [/^electric guitar$/i, 'Guitar']
  ];
  SP.shortRole = function (r) {
    for (var i = 0; i < ROLE_SHORT.length; i++) if (ROLE_SHORT[i][0].test(r.trim())) return ROLE_SHORT[i][1];
    return r.trim();
  };

  SP.parseRota = function (text, shorten) {
    var out = [];
    clean(text).split('\n').forEach(function (line) {
      if (!line.trim()) return;
      var cols = line.indexOf('\t') >= 0 ? line.split('\t') : line.split(/\s+[-–—]\s+|\s*:\s+|\s{2,}/);
      cols = cols.map(function (c) { return c.trim(); }).filter(Boolean);
      if (!cols.length) return;
      if (/^role$/i.test(cols[0]) || /^(name|person)$/i.test(cols[1] || '')) return;
      var role, names;
      if (cols.length === 1) { role = cols[0]; names = ['']; }
      else {
        var r0 = roleScore(cols[0]), r1 = roleScore(cols.slice(1).join(' '));
        if (r1 > r0) { role = cols.slice(1).join(' / '); names = [cols[0]]; }
        else { role = cols[0]; names = cols.slice(1).join(', ').split(/\s*,\s*|\s+&\s+|\s+and\s+/); }
      }
      names.forEach(function (n) { out.push({ role: shorten === false ? role : SP.shortRole(role), name: n.trim(), extra: '' }); });
    });
    return out;
  };

  /* ── ChurchSuite rota export (.csv): Date, Time, Service Note, Note, Team, Members ── */
  SP.parseCSV = function (text) {
    var rows = [], row = [], cur = '', q = false;
    text = text.replace(/\r/g, '');
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (q) { if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
      else if (c === '"') q = true; else if (c === ',') { row.push(cur.trim()); cur = ''; }
      else if (c === '\n') { row.push(cur.trim()); rows.push(row); row = []; cur = ''; } else cur += c;
    }
    row.push(cur.trim()); rows.push(row); return rows;
  };

  var CS_ROLES = [
    [/worship leader/i, 'WL'], [/supporting vocalist/i, 'Supporting Vox'], [/vocalist/i, 'Vox'],
    [/guitarist/i, 'Guitar'], [/keyboard/i, 'Keys'], [/bass/i, 'Bass'], [/drummer/i, 'Drums']
  ];
  function csRole(r) {
    for (var i = 0; i < CS_ROLES.length; i++) if (CS_ROLES[i][0].test(r)) return CS_ROLES[i][1];
    return r.trim();
  }
  var MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

  // "Tim Gosden (Guitarist, Worship Leader)Phil Heald (Drummer)!! Rick Yallop (Drummer)Tom Williams..."
  SP.parseMembers = function (txt) {
    if (!txt) return [];
    var parts = txt.replace(/\)/g, ')|').replace(/([a-z]{3,})([A-Z])/g, '$1|$2').split('|');
    var out = [];
    parts.forEach(function (p) {
      p = p.trim(); if (!p) return;
      var unavailable = /^--/.test(p);
      p = p.replace(/^(!!|\*\*|--)\s*/, '');
      var m = /^(.*?)\s*(?:\(([^)]*)\))?$/.exec(p);
      var name = m[1].trim(); if (!name) return;
      var roles = (m[2] || '').split(/\s*,\s*/).filter(Boolean).map(csRole);
      roles.sort(function (a, b) { return (b === 'WL') - (a === 'WL'); });
      out.push({ full: name, roles: roles, unavailable: unavailable });
    });
    return out;
  };

  // Short names the way the team writes them: first name, plus surname initial if the first name is shared
  SP.shortNames = function (fullNames) {
    var byFirst = {};
    fullNames.forEach(function (n) { var f = n.split(' ')[0]; byFirst[f] = byFirst[f] || {}; byFirst[f][n] = 1; });
    var out = {};
    fullNames.forEach(function (n) {
      var w = n.split(' '), f = w[0];
      out[n] = Object.keys(byFirst[f]).length > 1 && w[1] ? f + ' ' + w[w.length - 1].charAt(0) : f;
    });
    return out;
  };

  SP.parseChurchSuite = function (text) {
    var rows = SP.parseCSV(text);
    var head = rows.shift().map(function (h) { return h.toLowerCase(); });
    var ci = function (n) { return head.indexOf(n); };
    var iD = ci('date'), iT = ci('time'), iN = ci('note'), iS = ci('service note'), iM = ci('members');
    if (iD < 0 || iM < 0) throw new Error('This does not look like a ChurchSuite rota export');
    var services = [], all = {};
    rows.forEach(function (r) {
      var dm = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/.exec(r[iD] || '');
      if (!dm) return;
      var date = dm[3] + '-' + SP.pad(MON[dm[2].toLowerCase()]) + '-' + SP.pad(+dm[1]);
      var members = SP.parseMembers(r[iM]);
      members.forEach(function (m) { all[m.full] = 1; });
      var tm = /^(\d{1,2}):(\d{2})\s*(am|pm)$/i.exec(r[iT] || '');
      var h = tm ? (+tm[1] % 12) + (/pm/i.test(tm[3]) ? 12 : 0) : 0;
      services.push({ date: date, time: tm ? SP.pad(h) + ':' + tm[2] : '', note: [r[iS], r[iN]].filter(Boolean).join(' - ').trim(), members: members });
    });
    var short = SP.shortNames(Object.keys(all));
    services.forEach(function (s) {
      s.leaders = s.members.filter(function (m) { return m.roles.indexOf('WL') >= 0; }).map(function (m) { return m.full; });
      s.band = s.members.filter(function (m) { return !m.unavailable; }).map(function (m) {
        return { role: m.roles.join('/'), name: short[m.full], full: m.full, extra: '' };
      });
      // Usual order: leaders, vocals, guitar, keys, bass, drums, then anyone else
      var ORDER = ['WL', 'Supporting Vox', 'Vox', 'Guitar', 'Keys', 'Bass', 'Drums'];
      var rank = function (b) {
        var r = b.role.split('/').map(function (x) { var i = ORDER.indexOf(x); return i < 0 ? 99 : i; });
        return r.length ? Math.min.apply(null, r) : 99;
      };
      s.band = s.band.map(function (b, i) { return [rank(b), i, b]; })
        .sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; }).map(function (x) { return x[2]; });
    });
    return services;
  };

  /* ── SongSelect .txt: keep title, authors and CCLI number only (lyrics are discarded) ── */
  SP.parseSongSelect = function (text) {
    var lines = clean(text).split('\n').map(function (l) { return l.trim(); });
    var title = '';
    for (var i = 0; i < lines.length; i++) if (lines[i]) { title = lines[i]; break; }
    var ccli = '', authors = '';
    for (var j = 0; j < lines.length; j++) {
      var m = /^CCLI Song\s*#\s*(\d+)/i.exec(lines[j]);
      if (m) {
        ccli = m[1];
        for (var k = j - 1; k >= 0; k--) if (lines[k]) { authors = lines[k]; break; }
        break;
      }
    }
    return { title: title, authors: authors.replace(/\s*\|\s*/g, ', '), ccli: ccli };
  };

})(typeof window !== 'undefined' ? (window.SP = window.SP || {}) : (globalThis.SP = globalThis.SP || {}));
