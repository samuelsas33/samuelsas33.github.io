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
const shownIds = () => [...$('list').children].map(li => li.dataset.id);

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
  h.onpointerup = () => { if (startY !== null) { startY = null; setOrder(shownIds()); } };
  h.onpointercancel = () => { startY = null; render(); };
  h.onkeydown = e => {
    const step = { ArrowUp: -1, ArrowDown: 1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const ids = shownIds(), i = ids.indexOf(t.id), j = i + step;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    setOrder(ids);
    $('list').children[j].querySelector('.handle').focus();
  };
  return h;
}

const ICONS = {
  check: '<path d="M5 13l5 5L19 7"/>',
  edit: '<path d="M5 19l1-4L16 5l3 3L9 18z"/>'
};

function toggle(t) {
  const k = dayKey(new Date()), cur = state.done[k] || [];
  state.done[k] = cur.includes(t.id) ? cur.filter(x => x !== t.id) : [...cur, t.id];
  save();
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

function render() {
  const now = new Date(), list = tasksFor(now), done = doneOn(now);
  const n = list.filter(t => done.includes(t.id)).length, left = list.length - n;
  $('date').textContent = now.toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' });
  $('status').textContent = !list.length ? 'Hoy no hay tareas' : !left ? 'Todo listo por hoy'
    : left === 1 ? 'Te queda 1 tarea' : `Te quedan ${left} tareas`;
  if (!state.tasks.length) editMode = false;
  $('edit').hidden = !state.tasks.length;
  $('notify').hidden = !editMode;
  $('edit').textContent = editMode ? 'Listo' : 'Editar';
  $('edit').setAttribute('aria-pressed', editMode);
  const p = list.length ? n / list.length : 0;
  $('sun').style.transform = `translateY(${-18 - p * 74}px)`;
  const r = streak();
  $('streak').textContent = r ? `Racha: ${r} ${r === 1 ? 'día completo' : 'días completos'}` : 'Completa todo hoy para empezar una racha.';
  $('list').replaceChildren(...list.map(t => row(t, done.includes(t.id), true, editMode && list.length > 1)));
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

function openEditor(t) {
  editing = t || null;
  $('edTitle').textContent = t ? 'Editar tarea' : 'Nueva tarea';
  $('name').value = t ? t.name : '';
  $('time').value = t ? t.time : '';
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
  const data = { name, time: $('time').value, days: [...days] };
  if (editing) Object.assign(editing, data);
  else state.tasks.push({ id: newId(), ...data });
  $('editor').close();
  save();
};
$('del').onclick = () => {
  if (!confirm(`¿Eliminar «${editing.name}»?`)) return;
  state.tasks = state.tasks.filter(t => t !== editing);
  $('editor').close();
  save();
};
$('notify').onclick = () => { $('icsMsg').textContent = ''; $('help').showModal(); };
document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => b.closest('dialog').close());

// Calendario: un evento semanal por tarea, con alerta a la hora exacta (hora local del iPhone).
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

$('ics').onclick = async () => {
  const list = state.tasks.filter(t => t.time);
  if (!list.length) { $('icsMsg').textContent = 'Primero ponle hora a alguna tarea.'; return; }
  const file = new File([buildICS(list)], 'mi-rutina.ics', { type: 'text/calendar' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  $('icsMsg').textContent = 'Archivo creado. Ábrelo y toca «Añadir todo».';
};

document.addEventListener('touchstart', () => {}, { passive: true }); // iOS: activa :active al tocar
document.addEventListener('visibilitychange', () => { if (document.hidden) editMode = false; render(); });
let shown = dayKey(new Date());
setInterval(() => { const k = dayKey(new Date()); if (k !== shown) { shown = k; render(); } }, 30000);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
save();
