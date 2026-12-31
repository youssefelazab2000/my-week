(function () {
  const C = window.Core, $ = s => document.querySelector(s);
  const TYPES = { home: 'Home visit', clinic: 'Clinic', lecture: 'Lecture or course', personal: 'Exercise or outing' };
  const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };

  const items = read('items', {});
  const dirty = new Set(read('dirty', []));        // edits not yet sent to the cloud
  let week = C.weekOf(C.iso(new Date())), undo = null, toastTimer;

  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
  const clock = t => { const [h, m] = t.split(':').map(Number); return [`${h % 12 || 12}:${String(m).padStart(2,'0')}`, h < 12 ? 'am' : 'pm']; };
  const span = (a, b) => `${clock(a).join(' ')} to ${clock(b).join(' ')}`;
  const fmt = (d, o) => C.parse(d).toLocaleDateString('en-GB', o);
  const dayName = d => fmt(d, { weekday: 'long' });
  const short = d => fmt(d, { weekday: 'short', day: 'numeric', month: 'short' });

  function persist() {
    const ok = write('items', items) && write('dirty', [...dirty]);
    if (!ok) toast('Could not save on this device');
  }
  function save(records, message) {
    const before = records.map(r => [r.id, items[r.id] && { ...items[r.id] }]);
    const now = Date.now();
    for (const r of records) {
      items[r.id] = { ...r, updatedAt: Math.max(now, (items[r.id]?.updatedAt || 0) + 1) };
      dirty.add(r.id);
    }
    persist(); render(); window.Sync?.push();
    if (message) {
      undo = () => save(before.map(([id, old]) => old || { ...items[id], deleted: true }));
      toast(message, true);
    }
  }
  // Records arriving from another device.
  function merge(records) {
    let changed = false;
    for (const r of records) if (C.valid(r) && C.newer(r, items[r.id])) { items[r.id] = r; dirty.delete(r.id); changed = true; }
    if (changed) { persist(); render(); }
  }

  function toast(text, canUndo) {
    const t = $('#toast');
    t.innerHTML = `<span>${esc(text)}</span>${canUndo ? '<button>Undo</button>' : ''}`;
    t.hidden = false;
    if (canUndo) t.querySelector('button').onclick = () => { t.hidden = true; undo(); };
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.hidden = true, 5000);
  }

  let shown = [];
  function render() {
    const today = C.iso(new Date()), thisWeek = C.weekOf(today), end = C.addDays(week, 6);
    $('#title').textContent = week === thisWeek ? 'This week' : week === C.addDays(thisWeek, 7) ? 'Next week'
      : week === C.addDays(thisWeek, -7) ? 'Last week' : 'Week of ' + fmt(week, { day: 'numeric', month: 'short' });
    $('#range').textContent = `${fmt(week, { day: 'numeric', month: 'short' })} – ${fmt(end, { day: 'numeric', month: 'short' })}`;
    shown = C.occurrences(items, week);
    if (!Object.values(items).some(x => !x.deleted)) {
      $('#week').innerHTML = '<h2>Nothing here yet</h2><p class="empty">Tap + to add your first fixed appointment, or import a file from the ⋯ menu.</p>';
      return;
    }
    $('#week').innerHTML = C.DAYS.map((_, i) => {
      const date = C.addDays(week, i), list = shown.filter(o => o.date === date);
      const head = `<h2 data-date="${date}">${dayName(date)}${date === today ? '<em>today</em>' : ''}${list.length ? '' : '<small>nothing fixed</small>'}</h2>`;
      if (!list.length) return head;
      return head + '<div class="card">' + list.map(o => {
        const [s, ap] = clock(o.start), [e, ep] = clock(o.end);
        const off = o.status === 'cancelled' || o.status === 'away';
        const note = o.status === 'cancelled' ? 'cancelled this week' : o.status === 'away' ? `moved to ${short(o.to)}`
          : o.status === 'moved' ? (o.from === o.date ? `time changed from ${clock(o.fromStart).join(' ')}` : `moved from ${C.weekOf(o.from) === week ? dayName(o.from) : short(o.from)}`)
          : o.once ? 'just this once' : '';
        return `<button class="row ${off ? 'off' : ''} ${o.status === 'cancelled' ? 'cancelled' : ''}" data-key="${esc(o.key)}">
          <div class="time">${s}<b>${ap}</b><span>${e} ${ep}</span></div><i class="dot ${esc(o.type)}"></i>
          <div><span class="name">${esc(o.title)}</span>${note ? `<span class="note">${note}</span>` : ''}</div></button>`;
      }).join('') + '</div>';
    }).join('');
  }

  const sheet = $('#sheet');
  function open(html, actions = {}) {
    sheet.innerHTML = html + '<button class="btn quiet" data-a="close">Close</button>';
    sheet.onclick = e => {
      if (e.target === sheet && e.clientY < sheet.getBoundingClientRect().top) return sheet.close();
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (a === 'close') sheet.close(); else if (a) actions[a]();
    };
    if (!sheet.open) sheet.showModal();
  }
  const head = o => `<h3>${esc(o.title)}</h3><p class="sub">${dayName(o.date)} ${fmt(o.date, { day: 'numeric', month: 'short' })}, ${span(o.start, o.end)}</p>`;

  function details(o) {
    if (o.once) {
      const rec = items[o.once], off = o.status === 'cancelled';
      return open(head(o) + (off ? '<button class="btn" data-a="restore">Restore</button>'
          : '<button class="btn" data-a="move">Move or edit</button><button class="btn" data-a="cancel">Cancel</button>')
        + '<button class="btn quiet" data-a="del">Delete (added by mistake)</button>', {
        move: () => form({ mode: 'once', o }),
        cancel: () => { sheet.close(); save([{ ...rec, status: 'cancelled' }], 'Cancelled'); },
        restore: () => { sheet.close(); save([{ ...rec, status: null }], 'Restored'); },
        del: () => { sheet.close(); save([{ ...rec, deleted: true }], 'Deleted'); }
      });
    }
    const change = items[`${o.series}@${o.week}`], changed = change && !change.deleted;
    const off = o.status === 'cancelled';
    open(head(o)
      + (off ? '' : '<button class="btn" data-a="move">Move, this week only</button><button class="btn" data-a="cancel">Cancel, this week only</button>')
      + (changed ? '<button class="btn" data-a="restore">Back to the usual time</button>' : '')
      + '<button class="btn quiet" data-a="every">Change every week</button>'
      + '<button class="btn quiet" data-a="del">Delete from this week on</button>', {
      del: () => { sheet.close(); save(C.stopSeries(items, o.series, o.week), 'Deleted from this week on'); },
      move: () => form({ mode: 'move', o }),
      cancel: () => { sheet.close(); save([{ id: `${o.series}@${o.week}`, kind: 'change', series: o.series, week: o.week, status: 'cancelled' }], 'Cancelled this week'); },
      restore: () => { sheet.close(); save([{ ...change, deleted: true }], 'Back to the usual time'); },
      every: () => form({ mode: 'every', o })
    });
  }

  // mode: new | once | move | every
  function form({ mode, o }) {
    const today = C.iso(new Date());
    const s = mode === 'every' ? items[o.series] : null;
    const v = s ? { ...s, date: C.addDays(o.week, s.day) }
      : o || { title: '', type: 'home', date: week === C.weekOf(today) ? today : week, start: '12:00', end: '13:00' };
    const titles = { new: 'Add', once: 'Move or edit', move: `Move ${esc(v.title)}, this week only`, every: `Change ${esc(v.title)} every week` };
    const full = mode !== 'move';
    open(`<h3>${titles[mode]}</h3>`
      + (mode === 'every' ? `<p class="sub">Applies from the week of ${short(o.week)}. Earlier weeks stay as they were.</p>` : '')
      + `<form id="f">`
      + (full ? `<label>Name or initials<input name="title" required maxlength="40" autocomplete="off" placeholder="e.g. N. R." value="${esc(v.title)}"></label>
          <label>Type<select name="type">${Object.entries(TYPES).map(([k, n]) => `<option value="${k}" ${k === v.type ? 'selected' : ''}>${n}</option>`).join('')}</select></label>` : '')
      + (mode === 'new' ? `<label>Repeats<select name="repeat"><option value="weekly">Every week</option><option value="once">Just this once</option></select></label>` : '')
      + (mode === 'every'
          ? `<label>Day<select name="day">${C.DAYS.map((d, i) => `<option value="${i}" ${i === v.day ? 'selected' : ''}>${d}</option>`).join('')}</select></label>`
          : `<label>Date<input type="date" name="date" required value="${v.date}"></label>`)
      + `<div class="two"><label>Starts<input type="time" name="start" required value="${v.start}"></label>
          <label>Ends<input type="time" name="end" required value="${v.end}"></label></div>
        <p class="warn" id="warn"></p><button class="btn primary">Save</button></form>`
      + (mode === 'every' ? '<button class="btn quiet" data-a="stop">Stop repeating from this week</button>' : ''), {
      stop: () => { sheet.close(); save(C.stopSeries(items, o.series, o.week), 'Removed from this week on'); }
    });
    const f = $('#f'), val = n => f.elements[n]?.value;
    const target = () => mode === 'every' ? C.addDays(o.week, Number(val('day'))) : val('date');
    // Keep the same length when the start time moves.
    const mins = t => t.split(':').reduce((h, m) => h * 60 + +m, 0);
    let length = mins(v.end) - mins(v.start);
    f.elements.start.onchange = () => {
      if (!val('start')) return;
      const e = Math.min(mins(val('start')) + length, 1439);
      f.elements.end.value = `${String(Math.floor(e / 60)).padStart(2,'0')}:${String(e % 60).padStart(2,'0')}`;
    };
    f.elements.end.onchange = () => { length = mins(val('end')) - mins(val('start')); };
    f.oninput = f.onchange = () => {
      if (!target() || !val('start') || !val('end')) return;
      const ignore = mode === 'every' ? `${o.series}@${o.week}` : o?.key;
      const hits = C.overlaps(items, target(), val('start'), val('end'), ignore);
      $('#warn').textContent = hits.length ? 'Overlaps with ' + hits.map(h => `${h.title} (${span(h.start, h.end)})`).join(', ') : '';
    };
    f.oninput();
    f.onsubmit = ev => {
      ev.preventDefault();
      const start = val('start'), end = val('end'), date = target();
      if (end <= start) { $('#warn').textContent = 'The end time must be after the start time.'; return; }
      const title = full ? val('title').trim() : v.title;
      if (!title) { $('#warn').textContent = 'Add a name or initials.'; return; }
      const type = full ? val('type') : v.type;
      sheet.close();
      if (mode === 'every') return save(C.changeSeries(items, o.series, o.week, { title, type, day: Number(val('day')), start, end }), 'Changed from this week on');
      if (mode === 'move') {
        week = C.weekOf(date);
        return save([{ id: `${o.series}@${o.week}`, kind: 'change', series: o.series, week: o.week, status: 'moved', date, start, end }], 'Moved');
      }
      week = C.weekOf(date);
      if (mode === 'once') return save([{ ...items[o.once], title, type, date, start, end }], 'Saved');
      const id = C.uid();
      save([val('repeat') === 'weekly' ? { id, kind: 'series', title, type, day: C.dayIndex(date), start, end, from: C.weekOf(date), until: null }
        : { id, kind: 'once', title, type, date, start, end }], 'Added');
    };
  }

  // Theme: follows the phone until you choose.
  const media = matchMedia('(prefers-color-scheme: dark)');
  function applyTheme() {
    const t = read('theme', 'auto'), dark = t === 'dark' || (t === 'auto' && media.matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    $('meta[name="theme-color"]').content = dark ? '#121519' : '#f7f6f3';
  }
  media.addEventListener('change', applyTheme); applyTheme();

  function exportFile() {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify({ app: 'my-week', items: Object.values(items) }, null, 1)], { type: 'application/json' }));
    a.download = `my-week-backup-${C.iso(new Date())}.json`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  function importFile() {
    const input = document.createElement('input'); input.type = 'file'; input.accept = '.json,application/json';
    input.onchange = async () => {
      try {
        const data = JSON.parse(await input.files[0].text());
        const good = data.items.filter(C.valid);
        if (data.app !== 'my-week' || !good.length) throw 0;
        const fresh = good.filter(r => C.newer(r, items[r.id]));
        for (const r of fresh) { items[r.id] = r; dirty.add(r.id); }
        persist(); render(); window.Sync?.push(); sheet.close(); toast(`Imported ${fresh.length} changes`);
      } catch { toast('That file is not a schedule backup'); }
    };
    input.click();
  }
  function settings() {
    const t = read('theme', 'auto'), sync = window.Sync?.status() || { text: 'Sync is off', button: null };
    const pick = v => () => { write('theme', v); applyTheme(); settings(); };
    open(`<h3>Settings</h3><p class="sub">Appearance</p>
      <div class="seg">${['auto','light','dark'].map(v => `<button class="btn" data-a="${v}" aria-pressed="${t === v}">${v[0].toUpperCase() + v.slice(1)}</button>`).join('')}</div>
      <div class="legend">${Object.entries(TYPES).map(([k, n]) => `<span><i class="dot ${k}"></i>${n}</span>`).join('')}</div>
      <p class="sub" style="margin-top:18px">${esc(sync.text)}</p>
      ${sync.button ? `<button class="btn" data-a="sync">${sync.button}</button>` : ''}
      <button class="btn" data-a="export">Save a backup file</button><button class="btn" data-a="import">Import a file</button>`,
      { auto: pick('auto'), light: pick('light'), dark: pick('dark'), sync: () => window.Sync.toggle(), export: exportFile, import: importFile });
  }

  $('#week').onclick = e => {
    const key = e.target.closest('.row')?.dataset.key;
    if (key) details(shown.find(o => o.key === key));
  };
  $('#prev').onclick = () => { week = C.addDays(week, -7); render(); };
  $('#next').onclick = () => { week = C.addDays(week, 7); render(); };
  const goToday = () => {
    week = C.weekOf(C.iso(new Date())); render();
    const h = $(`h2[data-date="${C.iso(new Date())}"]`);
    if (h && C.dayIndex(C.iso(new Date())) > 1) h.scrollIntoView(); else scrollTo(0, 0);
  };
  $('#title').onclick = goToday;
  $('#add').onclick = () => form({ mode: 'new' });
  $('#menu').onclick = settings;
  $('#theme').onclick = () => { write('theme', document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'); applyTheme(); };
  addEventListener('storage', e => { if (e.key === 'items') merge(Object.values(read('items', {}))); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { render(); window.Sync?.push(); } });

  window.App = { items, dirty, merge, persist, settingsIfOpen: () => sheet.open && sheet.querySelector('h3')?.textContent === 'Settings' && settings() };
  goToday();
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js');
  navigator.storage?.persist?.();
})();
