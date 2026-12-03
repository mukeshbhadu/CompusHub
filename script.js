/* ===== Helpers ===== */
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];

// STEP 8: LocalStorage (data refresh ke baad bhi bacha rahega)
const store = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem('ch_' + k)); return v ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('ch_' + k, JSON.stringify(v)); } catch {} }
};

let user     = store.get('user', null);
let tasks    = store.get('tasks', []);
let notes    = store.get('notes', []);
let subjects = store.get('subjects', [{ name: 'Mathematics', p: 0, t: 0 }, { name: 'Physics', p: 0, t: 0 }]);
let tt       = store.get('tt', []);
let query = '', taskFilter = 'all', editingNote = null;

const uid = () => Date.now() + Math.random().toString(16).slice(2);
const match = (...f) => f.join(' ').toLowerCase().includes(query);

/* STEP 17: Notifications (toast + browser alert) */
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.id); toast.id = setTimeout(() => t.classList.remove('show'), 2200);
}
function notify(msg) {
  toast(msg);
  if ('Notification' in window && Notification.permission === 'granted') new Notification('CampusHub', { body: msg });
}

/* ===== STEP 9: Login with form validation ===== */
$('#loginForm').addEventListener('submit', e => {
  e.preventDefault();
  const name = $('#lName').value.trim(), email = $('#lEmail').value.trim(), pass = $('#lPass').value;
  const err = $('#lError');
  if (name.length < 2) return err.textContent = 'Enter your name (at least 2 letters).';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return err.textContent = 'Enter a valid email like name@college.edu.';
  if (pass.length < 6) return err.textContent = 'Password must be at least 6 characters.';
  err.textContent = '';
  user = { name, email, course: '', year: '1st' };
  store.set('user', user);
  start();
});
$('#logoutBtn').addEventListener('click', () => {
  localStorage.removeItem('ch_user'); user = null;
  $('#app').hidden = true; $('#login').hidden = false;
});

function start() {
  $('#login').hidden = true; $('#app').hidden = false;
  renderAll(); show(location.hash.slice(1) || 'dashboard');
}

/* ===== STEP 3: Navigation (pages show/hide) ===== */
function show(page) {
  if (!$('#' + page)) page = 'dashboard';
  $$('.page').forEach(p => p.hidden = p.id !== page);
  $$('#navLinks button').forEach(b => b.classList.toggle('active', b.dataset.page === page));
  $('#navLinks').classList.remove('open');
  history.replaceState(null, '', '#' + page);
}
$$('#navLinks button').forEach(b => b.addEventListener('click', () => show(b.dataset.page)));
$('#menuBtn').addEventListener('click', () => $('#navLinks').classList.toggle('open'));

/* ===== STEP 15: Search ===== */
$('#search').addEventListener('input', e => {
  query = e.target.value.trim().toLowerCase();
  renderTasks(); renderNotes(); renderTT();
});

/* ===== STEP 16: Dark mode ===== */
function setTheme(t) {
  document.documentElement.dataset.theme = t;
  $('#themeBtn').textContent = t === 'dark' ? '☀️' : '🌙';
  store.set('theme', t);
}
$('#themeBtn').addEventListener('click', () =>
  setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'));
setTheme(store.get('theme', matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));

/* ===== STEP 6-7: Tasks (array, functions, DOM events) ===== */
$('#taskForm').addEventListener('submit', e => {
  e.preventDefault();
  const text = $('#taskInput').value.trim();
  if (!text) return;
  tasks.unshift({ id: uid(), text, due: $('#taskDate').value, done: false });
  e.target.reset(); saveTasks(); notify('Task added');
});
$$('.chip').forEach(c => c.addEventListener('click', () => {
  taskFilter = c.dataset.f;
  $$('.chip').forEach(x => x.classList.toggle('on', x === c));
  renderTasks();
}));
$('#taskList').addEventListener('click', e => {
  const id = e.target.closest('li')?.dataset.id; if (!id) return;
  if (e.target.matches('input[type=checkbox]')) {
    const t = tasks.find(t => t.id === id); t.done = e.target.checked;
    saveTasks(); if (t.done) toast('Task completed');
  }
  if (e.target.matches('.x')) { tasks = tasks.filter(t => t.id !== id); saveTasks(); toast('Task deleted'); }
});
function saveTasks() { store.set('tasks', tasks); renderTasks(); renderDash(); }
function renderTasks() {
  const list = tasks.filter(t =>
    (taskFilter === 'all' || (taskFilter === 'done') === t.done) && match(t.text));
  $('#taskList').innerHTML = list.length ? '' : '<p class="empty">No tasks here. Add one above.</p>';
  list.forEach(t => {
    const li = document.createElement('li');
    li.dataset.id = t.id; li.className = t.done ? 'done' : '';
    li.innerHTML = '<input type="checkbox" aria-label="Done"><span class="t"></span><small></small><button class="x">Delete</button>';
    li.querySelector('input').checked = t.done;
    li.querySelector('.t').textContent = t.text;
    li.querySelector('small').textContent = t.due ? 'Due ' + t.due : '';
    $('#taskList').append(li);
  });
}

/* ===== STEP 12: Notes (Create, Read, Update, Delete) ===== */
$('#noteForm').addEventListener('submit', e => {
  e.preventDefault();
  const title = $('#noteTitle').value.trim(), body = $('#noteBody').value.trim();
  if (!title) return;
  if (editingNote) {
    Object.assign(notes.find(n => n.id === editingNote), { title, body }); toast('Note updated');
  } else { notes.unshift({ id: uid(), title, body }); toast('Note saved'); }
  resetNoteForm(); store.set('notes', notes); renderNotes(); renderDash();
});
function resetNoteForm() {
  editingNote = null; $('#noteForm').reset();
  $('#noteSave').textContent = 'Save note'; $('#noteCancel').hidden = true;
}
$('#noteCancel').addEventListener('click', resetNoteForm);
$('#noteList').addEventListener('click', e => {
  const id = e.target.closest('.card')?.dataset.id; if (!id) return;
  if (e.target.dataset.a === 'del') { notes = notes.filter(n => n.id !== id); store.set('notes', notes); renderNotes(); renderDash(); toast('Note deleted'); }
  if (e.target.dataset.a === 'edit') {
    const n = notes.find(n => n.id === id); editingNote = id;
    $('#noteTitle').value = n.title; $('#noteBody').value = n.body;
    $('#noteSave').textContent = 'Update note'; $('#noteCancel').hidden = false;
    $('#noteTitle').focus();
  }
});
function renderNotes() {
  const list = notes.filter(n => match(n.title, n.body));
  $('#noteList').innerHTML = list.length ? '' : '<p class="empty">No notes yet. Write your first one above.</p>';
  list.forEach(n => {
    const d = document.createElement('div'); d.className = 'card'; d.dataset.id = n.id;
    d.innerHTML = '<h3></h3><p></p><div class="row"><button class="btn ghost" data-a="edit">Edit</button><button class="btn ghost" data-a="del">Delete</button></div>';
    d.querySelector('h3').textContent = n.title; d.querySelector('p').textContent = n.body;
    $('#noteList').append(d);
  });
}

/* ===== STEP 13: Attendance (calculations) ===== */
$('#subForm').addEventListener('submit', e => {
  e.preventDefault();
  const name = $('#subName').value.trim(); if (!name) return;
  subjects.push({ name, p: 0, t: 0 }); e.target.reset(); saveSubjects();
});
$('#attList').addEventListener('click', e => {
  const i = e.target.closest('.card')?.dataset.i; const a = e.target.dataset.a; if (i == null || !a) return;
  const s = subjects[i];
  if (a === 'p') { s.p++; s.t++; } else if (a === 'a') { s.t++; } else subjects.splice(i, 1);
  saveSubjects();
  if (a === 'a' && s.t && s.p / s.t < .75) notify(s.name + ' attendance is below 75%');
});
const pct = s => s.t ? Math.round(s.p / s.t * 100) : 0;
function saveSubjects() { store.set('subjects', subjects); renderAtt(); renderDash(); }
function renderAtt() {
  $('#attList').innerHTML = '';
  subjects.forEach((s, i) => {
    const low = s.t > 0 && pct(s) < 75;
    const d = document.createElement('div'); d.className = 'card'; d.dataset.i = i;
    d.innerHTML = `<h3></h3><div class="pct ${low ? 'low' : ''}">${pct(s)}%</div>
      <div class="bar ${low ? 'low' : ''}"><i style="width:${pct(s)}%"></i></div>
      <small class="muted">${s.p} of ${s.t} classes attended</small>
      <div class="row"><button class="btn" data-a="p">Present</button><button class="btn ghost" data-a="a">Absent</button><button class="x" data-a="d">Remove</button></div>`;
    d.querySelector('h3').textContent = s.name;
    $('#attList').append(d);
  });
}

/* ===== STEP 14: Timetable ===== */
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
$('#ttForm').addEventListener('submit', e => {
  e.preventDefault();
  tt.push({ id: uid(), day: $('#ttDay').value, time: $('#ttTime').value, sub: $('#ttSub').value.trim() });
  e.target.reset(); store.set('tt', tt); renderTT(); renderDash(); toast('Class added');
});
$('#ttList').addEventListener('click', e => {
  if (!e.target.matches('.x')) return;
  tt = tt.filter(c => c.id !== e.target.dataset.id); store.set('tt', tt); renderTT(); renderDash();
});
function renderTT() {
  $('#ttList').innerHTML = '';
  DAYS.forEach(day => {
    const items = tt.filter(c => c.day === day && match(c.sub, day)).sort((a, b) => a.time.localeCompare(b.time));
    const d = document.createElement('div'); d.className = 'card';
    d.innerHTML = '<h3>' + day + '</h3>' + (items.length ? '' : '<small class="muted">No classes</small>');
    items.forEach(c => {
      const r = document.createElement('div'); r.className = 'row';
      r.innerHTML = '<span style="flex:1"></span><button class="x">Remove</button>';
      r.firstChild.textContent = c.time + '  ' + c.sub; r.lastChild.dataset.id = c.id;
      d.append(r);
    });
    $('#ttList').append(d);
  });
}

/* ===== STEP 5: Calculator (JS logic) ===== */
const keys = ['C','⌫','%','/','7','8','9','*','4','5','6','-','1','2','3','+','0','.','(','='];
let expr = '';
keys.forEach(k => {
  const b = document.createElement('button'); b.textContent = k;
  if ('/*-+%'.includes(k)) b.className = 'op'; if (k === '=') b.className = 'eq';
  b.addEventListener('click', () => press(k)); $('#calcKeys').append(b);
});
function press(k) {
  if (k === 'C') expr = '';
  else if (k === '⌫') expr = expr.slice(0, -1);
  else if (k === '=') {
    try {
      if (!/^[0-9+\-*/.%() ]+$/.test(expr)) throw 0;
      const r = Function('"use strict";return (' + expr.replace(/(\d+(\.\d+)?)%/g, '($1/100)') + ')')();
      expr = Number.isFinite(r) ? String(+r.toFixed(8)) : '';
      if (!expr) toast('Cannot divide by zero');
    } catch { expr = ''; toast('Invalid expression'); }
  } else expr += k;
  $('#calcScreen').value = expr || '0';
}

/* ===== STEP 10: Profile (object edit) ===== */
$('#profileForm').addEventListener('submit', e => {
  e.preventDefault();
  Object.assign(user, { name: $('#pName').value.trim() || user.name, email: $('#pEmail').value.trim() || user.email,
    course: $('#pCourse').value.trim(), year: $('#pYear').value });
  store.set('user', user); renderDash(); toast('Profile saved');
});
$('#notifyBtn').addEventListener('click', async () => {
  if (!('Notification' in window)) return toast('Alerts not supported in this browser');
  const p = await Notification.requestPermission();
  toast(p === 'granted' ? 'Browser alerts enabled' : 'Alerts blocked in browser settings');
});

/* ===== STEP 11: Dashboard (dynamic data) ===== */
function renderDash() {
  const h = new Date().getHours();
  $('#greet').textContent = (h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening') + ', ' + user.name.split(' ')[0];
  $('#today').textContent = new Date().toDateString() + (user.course ? ' · ' + user.course + ', ' + user.year + ' year' : '');
  $('#sTasks').textContent = tasks.filter(t => !t.done).length;
  $('#sNotes').textContent = notes.length;
  const P = subjects.reduce((a, s) => a + s.p, 0), T = subjects.reduce((a, s) => a + s.t, 0);
  $('#sAtt').textContent = (T ? Math.round(P / T * 100) : 0) + '%';
  const day = DAYS[new Date().getDay() - 1], now = new Date().toTimeString().slice(0, 5);
  const next = tt.filter(c => c.day === day && c.time >= now).sort((a, b) => a.time.localeCompare(b.time))[0];
  $('#sNext').textContent = next ? next.time + ' ' + next.sub : 'None left today';
  $('#pName').value = user.name; $('#pEmail').value = user.email;
  $('#pCourse').value = user.course || ''; $('#pYear').value = user.year || '1st';
}

function renderAll() { renderDash(); renderTasks(); renderNotes(); renderAtt(); renderTT(); }

/* ===== Start ===== */
if (user) start();