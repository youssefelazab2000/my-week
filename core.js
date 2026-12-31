// Pure data rules, no screen code. Week starts on Saturday.
(function (root) {
  const DAYS = ['Saturday','Sunday','Monday','Tuesday','Wednesday','Thursday','Friday'];
  const pad = n => String(n).padStart(2, '0');
  const iso = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
  const parse = s => { const [y,m,d] = s.split('-').map(Number); return new Date(y, m-1, d, 12); };
  const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate()+n); return iso(d); };
  const dayIndex = s => (parse(s).getDay() + 1) % 7;          // Saturday = 0
  const weekOf = s => addDays(s, -dayIndex(s));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const alive = items => Object.values(items).filter(x => !x.deleted);
  const runs = (s, week) => s.from <= week && (!s.until || week <= s.until);

  function occurrences(items, week) {
    const out = [], end = addDays(week, 6), all = alive(items);
    const inWeek = d => d >= week && d <= end;
    for (const s of all.filter(x => x.kind === 'series' && runs(x, week))) {
      const date = addDays(week, s.day), c = items[`${s.id}@${week}`];
      const base = { key: `${s.id}@${week}`, series: s.id, week, type: s.type, title: s.title, date, start: s.start, end: s.end };
      if (!c || c.deleted) out.push(base);
      else if (c.status === 'cancelled') out.push({ ...base, status: 'cancelled' });
      else if (!inWeek(c.date)) out.push({ ...base, status: 'away', to: c.date });
    }
    for (const c of all.filter(x => x.kind === 'change' && x.status === 'moved' && inWeek(x.date))) {
      const s = items[c.series];
      if (!s || s.deleted || !runs(s, c.week)) continue;
      out.push({ key: c.id, series: s.id, week: c.week, type: s.type, title: s.title, date: c.date, start: c.start, end: c.end,
                 status: 'moved', from: addDays(c.week, s.day), fromStart: s.start });
    }
    for (const o of all.filter(x => x.kind === 'once' && inWeek(x.date)))
      out.push({ key: o.id, once: o.id, type: o.type, title: o.title, date: o.date, start: o.start, end: o.end, status: o.status });
    return out.sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
  }

  const overlaps = (items, date, start, end, ignoreKey) =>
    occurrences(items, weekOf(date)).filter(o => o.date === date && o.key !== ignoreKey &&
      o.status !== 'cancelled' && o.status !== 'away' && o.start < end && start < o.end);

  // Each of these returns the list of records that changed.
  // Change every week, from `week` on. Earlier weeks keep what they had.
  function changeSeries(items, id, week, fields) {
    const old = items[id];
    if (week <= old.from) return [{ ...old, ...fields }];
    const next = { ...old, ...fields, id: uid(), from: week };
    const out = [{ ...old, until: addDays(week, -7) }, next];
    for (const c of alive(items).filter(x => x.kind === 'change' && x.series === id && x.week >= week)) {
      out.push({ ...c, deleted: true }, { ...c, id: `${next.id}@${c.week}`, series: next.id });
    }
    return out;
  }
  function stopSeries(items, id, week) {
    const old = items[id];
    return [week <= old.from ? { ...old, deleted: true } : { ...old, until: addDays(week, -7) }];
  }

  // Keep whichever copy of each record was edited last.
  const newer = (a, b) => !b || (a.updatedAt || 0) > (b.updatedAt || 0);

  const time = /^([01]\d|2[0-3]):[0-5]\d$/, date = /^\d{4}-\d\d-\d\d$/;
  const valid = r => r && typeof r.id === 'string' && !r.id.includes('/') && (r.deleted ||
    (r.kind === 'series' && typeof r.title === 'string' && r.day >= 0 && r.day <= 6 && time.test(r.start) && time.test(r.end) && date.test(r.from)) ||
    (r.kind === 'once' && typeof r.title === 'string' && date.test(r.date) && time.test(r.start) && time.test(r.end)) ||
    (r.kind === 'change' && typeof r.series === 'string' && date.test(r.week) &&
      (r.status === 'cancelled' || (r.status === 'moved' && date.test(r.date) && time.test(r.start) && time.test(r.end)))));

  const api = { DAYS, iso, parse, addDays, dayIndex, weekOf, uid, occurrences, overlaps, changeSeries, stopSeries, newer, valid };
  if (typeof module !== 'undefined') module.exports = api; else root.Core = api;
})(this);
