const $ = id => document.getElementById(id);
const KEY = 'mi-rutina-v1';
const DAY_NAMES = ['domingo','lunes','martes','miércoles','jueves','viernes','sábado'];
const DAY_LETTERS = ['D','L','M','X','J','V','S'];
const ICS_DAYS = ['SU','MO','TU','WE','TH','FR','SA'];
const ORDER = [1,2,3,4,5,6,0];
const pad = n => String(n).padStart(2, '0');
const dayKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && Array.isArray(s.tasks)) return s;
  } catch {}
  return { tasks: [{ id: newId(), name: 'Tender la cama', time: '06:02', days: [0,1,2,3,4,5,6] }], done: {}, complete: {} };
}
const state = load();
// Antes la lista iba por hora: se conserva ese orden una vez y desde ahí manda el usuario.
if (!state.manualOrder) {
  state.tasks.sort((a, b) => (a.time || '99').localeCompare(b.time || '99'));
  state.manualOrder = true;
}
// Secciones: la primera vez se crean las dos rutinas, sin tocar las tareas que ya había.
if (!Array.isArray(state.sections)) {
  const old = localStorage.getItem(KEY) !== null;
  state.sections = [
    { id: newId(), name: 'Rutina de la mañana', time: '' },
    { id: newId(), name: 'Rutina de la noche', time: '' }
  ];
  state.exported = {};
  if (old) for (const a of alarms()) state.exported[a.id] = signature(a);
  else state.tasks[0].section = state.sections[0].id;
}
if (!state.timers) state.timers = {};
let editingSec = null, picked = new Set();
let editing = null, days = [], editMode = false;

const tasksFor = d => state.tasks.filter(t => t.days.includes(d.getDay()));
const doneOn = d => state.done[dayKey(d)] || [];

function save() {
  const now = new Date(), list = tasksFor(now), done = doneOn(now);
  if (list.length && list.every(t => done.includes(t.id))) state.complete[dayKey(now)] = true;
  else delete state.complete[dayKey(now)];
  localStorage.setItem(KEY, JSON.stringify(state));
  render();
}

function streak() {
  const d = new Date();
  let n = 0;
  if (!state.complete[dayKey(d)]) d.setDate(d.getDate() - 1);
  for (let i = 0; i < 3650; i++, d.setDate(d.getDate() - 1)) {
    if (state.complete[dayKey(d)]) n++;
    else if (tasksFor(d).length) break;   // los días sin tareas no cortan la racha
  }
  return n;
}

// Coloca las tareas visibles en el orden dado sin mover las de otros días.
function setOrder(ids) {
  const byId = new Map(state.tasks.map(t => [t.id, t]));
  const next = ids.filter(id => byId.has(id)).map(id => byId.get(id));
  const moving = new Set(next);
  state.tasks = state.tasks.map(t => moving.has(t) ? next.shift() : t);
  save();
}
const shownIds = () => [...$('list').children].map(li => li.dataset.id).filter(Boolean);
const sectionOf = t => state.sections.find(s => s.id === t.section) || null;

// Cada tarea queda en la sección cuyo título tiene encima.
function commitOrder() {
  let sec = '';
  for (const li of $('list').children) {
    if (li.dataset.sec) sec = li.dataset.sec;
    else state.tasks.find(t => t.id === li.dataset.id).section = sec;
  }
  setOrder(shownIds());
}

function dragHandle(li, t) {
  const h = document.createElement('button');
  h.className = 'handle';
  h.setAttribute('aria-label', `Mover ${t.name}. Arrastra o usa las flechas`);
  h.innerHTML = '<svg viewBox="0 0 24 24"><path d="M5 8h14M5 12h14M5 16h14"/></svg>';
  let startY = null;
  const pageY = e => e.clientY + scrollY;
  h.onpointerdown = e => {
    if (e.button) return;
    startY = pageY(e);
    h.setPointerCapture(e.pointerId);
    li.classList.add('dragging');
  };
  h.onpointermove = e => {
    if (startY === null) return;
    if (e.clientY < 70) scrollBy(0, -10);
    else if (e.clientY > innerHeight - 130) scrollBy(0, 10);
    const ul = li.parentNode;
    let dy = pageY(e) - startY;
    for (let n; (n = li.nextElementSibling) && dy > (n.offsetHeight + 10) / 2;) {
      const before = li.offsetTop; ul.insertBefore(n, li); startY += li.offsetTop - before; dy = pageY(e) - startY;
    }
    for (let p; (p = li.previousElementSibling) && -dy > (p.offsetHeight + 10) / 2;) {
      const before = li.offsetTop; ul.insertBefore(p, li.nextElementSibling); startY += li.offsetTop - before; dy = pageY(e) - startY;
    }
    li.style.transform = `translateY(${dy}px)`;
  };
  h.onpointerup = () => { if (startY !== null) { startY = null; commitOrder(); } };
  h.onpointercancel = () => { startY = null; render(); };
  h.onkeydown = e => {
    const step = { ArrowUp: -1, ArrowDown: 1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const other = step < 0 ? li.previousElementSibling : li.nextElementSibling;
    if (!other) return;
    li.parentNode.insertBefore(li, step < 0 ? other : other.nextElementSibling);
    commitOrder();
    $('list').querySelector(`[data-id="${t.id}"] .handle`).focus();
  };
  return h;
}

const ICONS = {
  check: '<path d="M5 13l5 5L19 7"/>',
  edit: '<path d="M5 19l1-4L16 5l3 3L9 18z"/>'
};

// Cronómetro por sección y día: empieza con «Empezar» o con la primera tarea marcada,
// y se detiene al marcar la última.
const timerOf = (sec, k = dayKey(new Date())) => (state.timers[k] || {})[sec.id];
function startTimer(sec) {
  const k = dayKey(new Date());
  (state.timers[k] ||= {})[sec.id] = { start: Date.now() };
}
function fmt(ms) {
  const s = Math.max(0, Math.round(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}
function words(ms) {
  const s = Math.round(ms / 1000), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, r = s % 60;
  const part = (n, one, many) => n ? `${n} ${n === 1 ? one : many}` : '';
  return [part(h, 'hora', 'horas'), part(m, 'minuto', 'minutos'), h ? '' : part(r, 'segundo', 'segundos')]
    .filter(Boolean).join(' y ') || '0 segundos';
}
// Duraciones de días anteriores ya terminadas, de la más reciente a la más antigua.
function history(sec) {
  const today = dayKey(new Date());
  return Object.keys(state.timers).filter(k => k < today).sort().reverse()
    .map(k => state.timers[k][sec.id]).filter(x => x && x.end).map(x => x.end - x.start);
}
function average(sec) {
  const h = history(sec).slice(0, 7);
  return h.length ? h.reduce((a, b) => a + b, 0) / h.length : 0;
}

function toggle(t) {
  const k = dayKey(new Date()), cur = state.done[k] || [];
  state.done[k] = cur.includes(t.id) ? cur.filter(x => x !== t.id) : [...cur, t.id];
  const sec = sectionOf(t);
  let finished = null;
  if (sec) {
    if (!timerOf(sec)) startTimer(sec);
    const tm = timerOf(sec), mine = tasksFor(new Date()).filter(x => x.section === sec.id);
    if (mine.every(x => state.done[k].includes(x.id))) {
      if (!tm.end) { tm.end = Date.now(); finished = sec; }
    } else delete tm.end;
  }
  save();
  if (finished) showFinished(finished);
}

function showFinished(sec) {
  const tm = timerOf(sec), took = tm.end - tm.start, avg = average(sec);
  $('finTitle').textContent = `¡${sec.name} terminada!`;
  $('finTime').textContent = fmt(took);
  $('finText').textContent = `Duró ${words(took)}.`;
  let cmp = '';
  if (avg) {
    const diff = took - avg;
    cmp = Math.abs(diff) < 30000 ? 'Casi igual que tu promedio.'
      : `${words(Math.abs(diff))} ${diff < 0 ? 'menos' : 'más'} que tu promedio de ${fmt(avg)}.`;
  }
  $('finCompare').textContent = cmp;
  $('finished').showModal();
}

// Fuera del modo Editar, tocar cualquier parte de la fila solo completa la tarea.
function row(t, done, today, canMove) {
  const li = document.createElement('li');
  li.className = 'task' + (done ? ' done' : '') + (editMode ? ' editing' : '');
  li.dataset.id = t.id;
  const active = editMode || today;
  const o = document.createElement(active ? 'button' : 'div');
  o.className = 'open';
  if (active) {
    const i = document.createElement('i');
    i.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[editMode ? 'edit' : 'check']}</svg>`;
    o.append(i);
  }
  if (editMode) {
    o.setAttribute('aria-label', 'Editar ' + t.name);
    o.onclick = () => openEditor(t);
  } else if (today) {
    o.setAttribute('role', 'checkbox');
    o.setAttribute('aria-checked', done);
    o.onclick = () => {
      toggle(t);
      $('list').querySelector(`[data-id="${t.id}"] .open`)?.focus({ preventScroll: true });
    };
  }
  const b = document.createElement('b'), s = document.createElement('span');
  b.textContent = t.name;
  s.textContent = today ? t.time : ORDER.filter(d => t.days.includes(d)).map(d => DAY_LETTERS[d]).join(' ');
  o.append(b, s);
  li.append(o);
  if (canMove) li.append(dragHandle(li, t));
  return li;
}

function header(sec, list, done) {
  const li = document.createElement('li');
  li.className = 'sec';
  li.dataset.sec = sec.id;
  const h = document.createElement('h2'), info = document.createElement('span');
  info.textContent = [sec.time, list.length ? `${list.filter(t => done.includes(t.id)).length} de ${list.length}` : ''].filter(Boolean).join(', ');
  if (editMode) {
    const b = document.createElement('button');
    b.className = 'secEdit';
    b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS.edit}</svg>`;
    b.append(sec.name);
    b.setAttribute('aria-label', 'Editar sección ' + sec.name);
    b.onclick = () => openSection(sec);
    h.append(b);
    info.textContent = sec.time || 'Sin recordatorio';
    li.append(h, info);
    return li;
  }
  h.textContent = sec.name;
  const tm = timerOf(sec), avg = average(sec);
  if (avg) info.textContent += `${info.textContent ? ', ' : ''}prom. ${fmt(avg)}`;
  const box = document.createElement('div');
  box.className = 'secHead';
  box.append(h, info);
  li.append(box);
  if (!list.length) return li;
  if (tm && tm.end) {
    const p = document.createElement('span');
    p.className = 'pill done';
    p.textContent = '✓ ' + fmt(tm.end - tm.start);
    p.setAttribute('aria-label', 'Duró ' + words(tm.end - tm.start));
    li.append(p);
  } else {
    const b = document.createElement('button');
    b.className = 'pill' + (tm ? ' running' : '');
    if (tm) {
      b.dataset.start = tm.start;
      b.textContent = fmt(Date.now() - tm.start);
      b.setAttribute('aria-label', 'Cronómetro en marcha. Toca para reiniciarlo');
      b.onclick = () => {
        if (!confirm(`¿Reiniciar el cronómetro de «${sec.name}»?`)) return;
        delete state.timers[dayKey(new Date())][sec.id];
        save();
      };
    } else {
      b.textContent = 'Empezar';
      b.onclick = () => { startTimer(sec); save(); };
    }
    li.append(b);
  }
  return li;
}

function emptyRow(sec) {
  const li = document.createElement('li'), b = document.createElement('button');
  li.className = 'hint';
  b.textContent = 'Agregar tareas a esta sección';
  b.onclick = () => state.tasks.length ? openSection(sec) : openEditor(null, sec.id);
  li.append(b);
  return li;
}

function renderList(list, done) {
  const rows = ts => ts.map(t => row(t, done.includes(t.id), true, editMode));
  const out = rows(list.filter(t => !sectionOf(t)));
  for (const sec of state.sections) {
    const mine = list.filter(t => t.section === sec.id);
    const unused = !state.tasks.some(t => t.section === sec.id);
    if (!mine.length && !unused && !editMode) continue;   // hoy no le toca ninguna tarea
    out.push(header(sec, mine, done), ...rows(mine));
    if (unused && !editMode) out.push(emptyRow(sec));
  }
  $('list').replaceChildren(...out);
}

function render() {
  const now = new Date(), list = tasksFor(now), done = doneOn(now);
  const n = list.filter(t => done.includes(t.id)).length, left = list.length - n;
  $('date').textContent = now.toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' });
  $('status').textContent = !list.length ? 'Hoy no hay tareas' : !left ? 'Todo listo por hoy'
    : left === 1 ? 'Te queda 1 tarea' : `Te quedan ${left} tareas`;
  $('tools').hidden = !editMode;
  $('edit').textContent = editMode ? 'Listo' : 'Editar';
  $('edit').setAttribute('aria-pressed', editMode);
  const p = list.length ? n / list.length : 0;
  $('sun').style.transform = `translateY(${-18 - p * 74}px)`;
  const r = streak();
  $('streak').textContent = r ? `Racha: ${r} ${r === 1 ? 'día completo' : 'días completos'}` : 'Completa todo hoy para empezar una racha.';
  renderList(list, done);
  renderCalendarBar();
  $('empty').hidden = list.length > 0;
  const rest = state.tasks.filter(t => !list.includes(t));
  $('otherBox').hidden = !rest.length;
  $('other').replaceChildren(...rest.map(t => row(t, false, false)));
}

function drawDays() {
  $('days').replaceChildren(...ORDER.map(d => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = DAY_LETTERS[d];
    b.setAttribute('aria-label', DAY_NAMES[d]);
    b.setAttribute('aria-pressed', days.includes(d));
    b.onclick = () => {
      days = days.includes(d) ? days.filter(x => x !== d) : [...days, d];
      b.setAttribute('aria-pressed', days.includes(d));
    };
    return b;
  }));
}

function openEditor(t, secId = '') {
  editing = t || null;
  $('edTitle').textContent = t ? 'Editar tarea' : 'Nueva tarea';
  $('name').value = t ? t.name : '';
  $('time').value = t ? t.time : '';
  $('section').replaceChildren(new Option('Sin sección', ''), ...state.sections.map(s => new Option(s.name, s.id)));
  $('section').value = t ? (sectionOf(t)?.id || '') : secId;
  days = t ? [...t.days] : [0,1,2,3,4,5,6];
  $('error').textContent = '';
  $('del').hidden = !t;
  drawDays();
  $('editor').showModal();
}

// Editar y mover solo se puede en este modo, para no hacerlo sin querer al completar o deslizar.
$('edit').onclick = () => { editMode = !editMode; render(); };
$('add').onclick = () => openEditor();
$('form').onsubmit = e => {
  e.preventDefault();
  const name = $('name').value.trim();
  if (!name) { $('error').textContent = 'Escribe el nombre de la tarea.'; $('name').focus(); return; }
  if (!days.length) { $('error').textContent = 'Elige al menos un día.'; return; }
  const data = { name, time: $('time').value, section: $('section').value, days: [...days] };
  if (editing) Object.assign(editing, data);
  else state.tasks.push({ id: newId(), ...data });
  $('editor').close();
  save();
};
$('del').onclick = () => {
  if (!confirm(`¿Eliminar «${editing.name}»?${calendarNote(editing.id)}`)) return;
  state.tasks = state.tasks.filter(t => t !== editing);
  $('editor').close();
  save();
};
function openSection(sec) {
  editingSec = sec || null;
  $('secTitle').textContent = sec ? 'Editar sección' : 'Nueva sección';
  $('secName').value = sec ? sec.name : '';
  $('secTime').value = sec ? sec.time : '';
  $('secError').textContent = '';
  $('secDel').hidden = !sec;
  const i = state.sections.indexOf(sec);
  $('secMove').hidden = !sec || state.sections.length < 2;
  $('secUp').disabled = i <= 0;
  $('secDown').disabled = i === state.sections.length - 1;
  picked = new Set(sec ? state.tasks.filter(t => t.section === sec.id).map(t => t.id) : []);
  $('secTasksBox').hidden = !state.tasks.length;
  $('secTasks').replaceChildren(...state.tasks.map(t => {
    const b = document.createElement('button'), n = document.createElement('b'), o = document.createElement('span');
    b.type = 'button';
    n.textContent = t.name;
    const from = sectionOf(t);
    o.textContent = from && from !== sec ? from.name : '';
    b.append(n, o);
    b.setAttribute('aria-pressed', picked.has(t.id));
    b.onclick = () => {
      picked.has(t.id) ? picked.delete(t.id) : picked.add(t.id);
      b.setAttribute('aria-pressed', picked.has(t.id));
    };
    return b;
  }));
  $('secEditor').showModal();
}
$('addSection').onclick = () => openSection();
$('secForm').onsubmit = e => {
  e.preventDefault();
  const name = $('secName').value.trim();
  if (!name) { $('secError').textContent = 'Escribe el nombre de la sección.'; $('secName').focus(); return; }
  let sec = editingSec;
  if (!sec) state.sections.push(sec = { id: newId() });
  Object.assign(sec, { name, time: $('secTime').value });
  for (const t of state.tasks) {
    if (picked.has(t.id)) t.section = sec.id;
    else if (t.section === sec.id) t.section = '';
  }
  $('secEditor').close();
  save();
};
const moveSection = step => {
  const a = state.sections, i = a.indexOf(editingSec);
  [a[i], a[i + step]] = [a[i + step], a[i]];
  $('secEditor').close();
  save();
};
$('secUp').onclick = () => moveSection(-1);
$('secDown').onclick = () => moveSection(1);
$('secDel').onclick = () => {
  if (!confirm(`¿Eliminar la sección «${editingSec.name}»? Sus tareas se conservan.${calendarNote('s-' + editingSec.id)}`)) return;
  state.tasks.forEach(t => { if (t.section === editingSec.id) t.section = ''; });
  state.sections = state.sections.filter(s => s !== editingSec);
  $('secEditor').close();
  save();
};
$('notify').onclick = () => { $('icsMsg').textContent = ''; $('help').showModal(); };
document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => b.closest('dialog').close());

// Todo lo que debe sonar: secciones con hora (los días de sus tareas) y tareas con aviso propio.
function alarms() {
  const secs = state.sections.filter(s => s.time).map(s => ({
    id: 's-' + s.id, name: s.name, time: s.time,
    days: ORDER.filter(d => state.tasks.some(t => t.section === s.id && t.days.includes(d)))
  })).filter(s => s.days.length);
  return [...secs, ...state.tasks.filter(t => t.time)];
}
function signature(a) { return [a.name, a.time, [...a.days].sort().join('')].join('|'); }
const pendingAlarms = () => alarms().filter(a => state.exported[a.id] !== signature(a));
const calendarNote = id => state.exported[id] ? ' Si ya la pasaste al Calendario, borra allí su evento.' : '';

function renderCalendarBar() {
  const p = pendingAlarms();
  $('calBar').hidden = !p.length;
  $('calText').textContent = (p.length === 1 ? `Falta programar el aviso de «${p[0].name}».` : `Falta programar ${p.length} avisos.`)
    + (p.some(a => state.exported[a.id]) ? ' Borra antes el evento anterior en Calendario.' : '');
}

// Calendario: un evento semanal por aviso, con alerta a la hora exacta (hora local del iPhone).
function buildICS(tasks, now = new Date()) {
  const esc = s => s.replace(/[\;,]/g, '\\$&');
  const fold = l => Array.from(l).reduce((a, c, i) => a + (i && i % 35 === 0 ? '\r\n ' : '') + c, '');
  const stamp = now.toISOString().replace(/[-:]|\.\d+/g, '');
  const out = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Mi rutina//ES', 'CALSCALE:GREGORIAN'];
  for (const t of tasks) {
    const d = new Date(now);
    while (!t.days.includes(d.getDay())) d.setDate(d.getDate() + 1);
    out.push('BEGIN:VEVENT', `UID:${t.id}@mi-rutina`, `DTSTAMP:${stamp}`,
      `DTSTART:${dayKey(d).replace(/-/g, '')}T${t.time.replace(':', '')}00`, 'DURATION:PT5M',
      `RRULE:FREQ=WEEKLY;BYDAY=${t.days.map(x => ICS_DAYS[x]).join(',')}`,
      `SUMMARY:${esc(t.name)}`, 'TRANSP:TRANSPARENT',
      'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(t.name)}`, 'TRIGGER:PT0M', 'END:VALARM', 'END:VEVENT');
  }
  out.push('END:VCALENDAR');
  return out.map(fold).join('\r\n') + '\r\n';
}

async function exportAlarms(list) {
  const file = new File([buildICS(list)], 'mi-rutina.ics', { type: 'text/calendar' });
  const mark = () => { for (const a of list) state.exported[a.id] = signature(a); save(); };
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); mark(); return true; }
    catch (e) { if (e.name === 'AbortError') return false; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  mark();
  return true;
}
$('calGo').onclick = () => exportAlarms(pendingAlarms());
$('ics').onclick = async () => {
  const pending = pendingAlarms(), list = pending.length ? pending : alarms();
  if (!list.length) { $('icsMsg').textContent = 'Primero ponle hora a una sección que tenga tareas, o a una tarea.'; return; }
  if (await exportAlarms(list)) $('icsMsg').textContent = 'En el archivo que se abre, toca «Añadir todo».';
};

document.addEventListener('touchstart', () => {}, { passive: true }); // iOS: activa :active al tocar
document.addEventListener('visibilitychange', () => { if (document.hidden) editMode = false; render(); });
let shown = dayKey(new Date());
setInterval(() => {
  for (const b of document.querySelectorAll('.pill[data-start]')) b.textContent = fmt(Date.now() - b.dataset.start);
}, 1000);
setInterval(() => { const k = dayKey(new Date()); if (k !== shown) { shown = k; render(); } }, 30000);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
save();
