/* CampusHub frontend, connected to the backend API (MongoDB) */
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];

// Backend ka address: backend se serve hone par '/api', file se kholne par localhost
const API =  'https://campushub-backend-nqjb.onrender.com/api' ;

async function api(path, method = 'GET', body) {
  let res;
  try {
    res = await fetch(API + path, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (localStorage.getItem('ch_token') || '') },
      body: body ? JSON.stringify(body) : undefined
    });
  } catch { throw new Error('Cannot reach the server. Is the backend running?'); }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !/^\/(login|register)/.test(path)) { logout(); throw new Error('Session expired. Please log in again.'); }
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}
// Har button action ko error se bachane ke liye
const safe = fn => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message); } };

let user = null, tasks = [], notes = [], subjects = [], tt = [];
let query = '', taskFilter = 'all', editingNote = null, mode = 'login';
const match = (...f) => f.join(' ').toLowerCase().includes(query);

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.id); toast.id = setTimeout(() => t.classList.remove('show'), 2600);
}
function notify(msg) {
  toast(msg);
  if ('Notification' in window && Notification.permission === 'granted') new Notification('CampusHub', { body: msg });
}

/* ===== Login / Register ===== */
$('#lToggle').addEventListener('click', () => {
  mode = mode === 'login' ? 'register' : 'login';
  $('#nameWrap').hidden = mode === 'login';
  $('#lSubmit').textContent = mode === 'login' ? 'Log in' : 'Create account';
  $('#lToggle').textContent = mode === 'login' ? 'New here? Create an account' : 'Already have an account? Log in';
  $('#lError').textContent = '';
});
$('#loginForm').addEventListener('submit', async e => {
  e.preventDefault();
  const name = $('#lName').value.trim(), email = $('#lEmail').value.trim(), password = $('#lPass').value, err = $('#lError');
  if (mode === 'register' && name.length < 2) return err.textContent = 'Enter your name (at least 2 letters).';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return err.textContent = 'Enter a valid email like name@college.edu.';
  if (password.length < 6) return err.textContent = 'Password must be at least 6 characters.';
  err.textContent = ''; $('#lSubmit').disabled = true;
  try {
    const r = await api(mode === 'login' ? '/login' : '/register', 'POST', mode === 'login' ? { email, password } : { name, email, password });
    localStorage.setItem('ch_token', r.token);
    user = r.user; await start();
  } catch (x) { err.textContent = x.message; }
  $('#lSubmit').disabled = false;
});
function logout() {
  localStorage.removeItem('ch_token'); user = null; tasks = notes = subjects = tt = [];
  $('#app').hidden = true; $('#login').hidden = false; $('#adminNav').hidden = true;
}
$('#logoutBtn').addEventListener('click', logout);

async function start() {
  [tasks, notes, subjects, tt] = await Promise.all([api('/tasks'), api('/notes'), api('/subjects'), api('/timetable')]);
  $('#login').hidden = true; $('#app').hidden = false;
  renderAll(); show(location.hash.slice(1) || 'dashboard');
}

/* ===== Navigation, search, dark mode ===== */
function show(page) {
  if (!$('#' + page) || (page === 'admin' && user?.role !== 'admin')) page = 'dashboard';
  $$('.page').forEach(p => p.hidden = p.id !== page);
  $$('#navLinks button').forEach(b => b.classList.toggle('active', b.dataset.page === page));
  $('#navLinks').classList.remove('open');
  history.replaceState(null, '', '#' + page);
  if (page === 'admin') loadAdmin().catch(e => toast(e.message));
}
$$('#navLinks button').forEach(b => b.addEventListener('click', () => show(b.dataset.page)));
$('#menuBtn').addEventListener('click', () => $('#navLinks').classList.toggle('open'));
$('#search').addEventListener('input', e => { query = e.target.value.trim().toLowerCase(); renderTasks(); renderNotes(); renderTT(); });

function setTheme(t) {
  document.documentElement.dataset.theme = t;
  $('#themeBtn').textContent = t === 'dark' ? '☀️' : '🌙';
  try { localStorage.setItem('ch_theme', t); } catch {}
}
$('#themeBtn').addEventListener('click', () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'));
setTheme(localStorage.getItem('ch_theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));

/* ===== Tasks ===== */
$('#taskForm').addEventListener('submit', safe(async e => {
  e.preventDefault();
  const text = $('#taskInput').value.trim(); if (!text) return;
  tasks.unshift(await api('/tasks', 'POST', { text, due: $('#taskDate').value }));
  e.target.reset(); renderTasks(); renderDash(); notify('Task added');
}));
$$('.chip').forEach(c => c.addEventListener('click', () => {
  taskFilter = c.dataset.f; $$('.chip').forEach(x => x.classList.toggle('on', x === c)); renderTasks();
}));
$('#taskList').addEventListener('click', safe(async e => {
  const id = e.target.closest('li')?.dataset.id; if (!id) return;
  if (e.target.matches('input[type=checkbox]')) {
    const t = tasks.find(t => t.id === id);
    Object.assign(t, await api('/tasks/' + id, 'PUT', { done: e.target.checked }));
    renderTasks(); renderDash(); if (t.done) toast('Task completed');
  }
  if (e.target.matches('.x')) {
    await api('/tasks/' + id, 'DELETE'); tasks = tasks.filter(t => t.id !== id);
    renderTasks(); renderDash(); toast('Task deleted');
  }
}));
function renderTasks() {
  const list = tasks.filter(t => (taskFilter === 'all' || (taskFilter === 'done') === t.done) && match(t.text));
  $('#taskList').innerHTML = list.length ? '' : '<p class="empty">No tasks here. Add one above.</p>';
  list.forEach(t => {
    const li = document.createElement('li'); li.dataset.id = t.id; li.className = t.done ? 'done' : '';
    li.innerHTML = '<input type="checkbox" aria-label="Done"><span class="t"></span><small></small><button class="x">Delete</button>';
    li.querySelector('input').checked = t.done;
    li.querySelector('.t').textContent = t.text;
    li.querySelector('small').textContent = t.due ? 'Due ' + t.due : '';
    $('#taskList').append(li);
  });
}

/* ===== Notes ===== */
$('#noteForm').addEventListener('submit', safe(async e => {
  e.preventDefault();
  const title = $('#noteTitle').value.trim(), body = $('#noteBody').value.trim(); if (!title) return;
  if (editingNote) {
    const n = notes.find(n => n.id === editingNote);
    Object.assign(n, await api('/notes/' + editingNote, 'PUT', { title, body })); toast('Note updated');
  } else { notes.unshift(await api('/notes', 'POST', { title, body })); toast('Note saved'); }
  resetNoteForm(); renderNotes(); renderDash();
}));
function resetNoteForm() {
  editingNote = null; $('#noteForm').reset(); $('#noteSave').textContent = 'Save note'; $('#noteCancel').hidden = true;
}
$('#noteCancel').addEventListener('click', resetNoteForm);
$('#noteList').addEventListener('click', safe(async e => {
  const id = e.target.closest('.card')?.dataset.id; if (!id) return;
  if (e.target.dataset.a === 'del') {
    await api('/notes/' + id, 'DELETE'); notes = notes.filter(n => n.id !== id); renderNotes(); renderDash(); toast('Note deleted');
  }
  if (e.target.dataset.a === 'edit') {
    const n = notes.find(n => n.id === id); editingNote = id;
    $('#noteTitle').value = n.title; $('#noteBody').value = n.body;
    $('#noteSave').textContent = 'Update note'; $('#noteCancel').hidden = false; $('#noteTitle').focus();
  }
}));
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

/* ===== Attendance ===== */
$('#subForm').addEventListener('submit', safe(async e => {
  e.preventDefault();
  const name = $('#subName').value.trim(); if (!name) return;
  subjects.unshift(await api('/subjects', 'POST', { name })); e.target.reset(); renderAtt(); renderDash();
}));
$('#attList').addEventListener('click', safe(async e => {
  const i = e.target.closest('.card')?.dataset.i, a = e.target.dataset.a; if (i == null || !a) return;
  const s = subjects[i];
  if (a === 'd') { await api('/subjects/' + s.id, 'DELETE'); subjects.splice(i, 1); }
  else {
    Object.assign(s, await api('/subjects/' + s.id, 'PUT', { p: s.p + (a === 'p' ? 1 : 0), t: s.t + 1 }));
    if (a === 'a' && s.p / s.t < .75) notify(s.name + ' attendance is below 75%');
  }
  renderAtt(); renderDash();
}));
const pct = s => s.t ? Math.round(s.p / s.t * 100) : 0;
function renderAtt() {
  $('#attList').innerHTML = subjects.length ? '' : '<p class="empty">Add your first subject above.</p>';
  subjects.forEach((s, i) => {
    const low = s.t > 0 && pct(s) < 75;
    const d = document.createElement('div'); d.className = 'card'; d.dataset.i = i;
    d.innerHTML = `<h3></h3><div class="pct ${low ? 'low' : ''}">${pct(s)}%</div>
      <div class="bar ${low ? 'low' : ''}"><i style="width:${pct(s)}%"></i></div>
      <small class="muted">${s.p} of ${s.t} classes attended</small>
      <div class="row"><button class="btn" data-a="p">Present</button><button class="btn ghost" data-a="a">Absent</button><button class="x" data-a="d">Remove</button></div>`;
    d.querySelector('h3').textContent = s.name; $('#attList').append(d);
  });
}

/* ===== Timetable ===== */
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
$('#ttForm').addEventListener('submit', safe(async e => {
  e.preventDefault();
  tt.push(await api('/timetable', 'POST', { day: $('#ttDay').value, time: $('#ttTime').value, sub: $('#ttSub').value.trim() }));
  e.target.reset(); renderTT(); renderDash(); toast('Class added');
}));
$('#ttList').addEventListener('click', safe(async e => {
  if (!e.target.matches('.x')) return;
  const id = e.target.dataset.id; await api('/timetable/' + id, 'DELETE');
  tt = tt.filter(c => c.id !== id); renderTT(); renderDash();
}));
function renderTT() {
  $('#ttList').innerHTML = '';
  DAYS.forEach(day => {
    const items = tt.filter(c => c.day === day && match(c.sub, day)).sort((a, b) => a.time.localeCompare(b.time));
    const d = document.createElement('div'); d.className = 'card';
    d.innerHTML = '<h3>' + day + '</h3>' + (items.length ? '' : '<small class="muted">No classes</small>');
    items.forEach(c => {
      const r = document.createElement('div'); r.className = 'row';
      r.innerHTML = '<span style="flex:1"></span><button class="x">Remove</button>';
      r.firstChild.textContent = c.time + '  ' + c.sub; r.lastChild.dataset.id = c.id; d.append(r);
    });
    $('#ttList').append(d);
  });
}

/* ===== Calculator ===== */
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

/* ===== Profile ===== */
$('#profileForm').addEventListener('submit', safe(async e => {
  e.preventDefault();
  user = await api('/me', 'PUT', { name: $('#pName').value.trim() || user.name, email: $('#pEmail').value.trim() || user.email,
    course: $('#pCourse').value.trim(), year: $('#pYear').value });
  renderDash(); toast('Profile saved');
}));
$('#notifyBtn').addEventListener('click', async () => {
  if (!('Notification' in window)) return toast('Alerts not supported in this browser');
  const p = await Notification.requestPermission();
  toast(p === 'granted' ? 'Browser alerts enabled' : 'Alerts blocked in browser settings');
});

/* ===== Dashboard ===== */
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
  $('#adminNav').hidden = user.role !== 'admin';
  $('#pCourse').value = user.course || ''; $('#pYear').value = user.year || '1st';
}
function renderAll() { renderDash(); renderTasks(); renderNotes(); renderAtt(); renderTT(); }

/* ===== ADMIN PANEL ===== */
let adminUsers = [], adminQuery = '';
const STATS = [['users', 'Users'], ['newUsers', 'New this week'], ['admins', 'Admins'], ['tasks', 'Tasks'],
  ['doneTasks', 'Tasks done'], ['notes', 'Notes'], ['subjects', 'Subjects'], ['classes', 'Classes']];

async function loadAdmin() {
  const [s, u] = await Promise.all([api('/admin/stats'), api('/admin/users')]);
  adminUsers = u; $('#adminStats').innerHTML = '';
  STATS.forEach(([k, label]) => {
    const d = document.createElement('div'); d.className = 'stat';
    d.innerHTML = '<span></span><small></small>';
    d.firstChild.textContent = s[k]; d.lastChild.textContent = label; $('#adminStats').append(d);
  });
  renderAdminUsers();
}
function renderAdminUsers() {
  $('#adminRows').innerHTML = '';
  adminUsers.filter(u => (u.name + ' ' + u.email).toLowerCase().includes(adminQuery)).forEach(u => {
    const tr = document.createElement('tr'); tr.dataset.id = u.id;
    const cells = [u.name, u.email, '', u.tasks, u.notes, new Date(u.createdAt).toLocaleDateString(), ''];
    cells.forEach(c => { const td = document.createElement('td'); td.textContent = c; tr.append(td); });
    const badge = document.createElement('span'); badge.className = 'badge ' + u.role; badge.textContent = u.role;
    tr.children[2].append(badge);
    if (u.id === user.id) tr.children[6].textContent = 'You';
    else tr.children[6].innerHTML = '<button class="btn ghost" data-a="role"></button><button class="btn ghost" data-a="del">Delete</button>';
    const rb = tr.querySelector('[data-a=role]'); if (rb) rb.textContent = u.role === 'admin' ? 'Remove admin' : 'Make admin';
    $('#adminRows').append(tr);
  });
}
$('#adminSearch').addEventListener('input', e => { adminQuery = e.target.value.trim().toLowerCase(); renderAdminUsers(); });
$('#adminRows').addEventListener('click', safe(async e => {
  const a = e.target.dataset.a, id = e.target.closest('tr')?.dataset.id; if (!a || !id) return;
  const u = adminUsers.find(x => x.id === id);
  if (a === 'role') {
    const role = u.role === 'admin' ? 'user' : 'admin';
    if (!confirm('Change ' + u.name + ' to ' + role + '?')) return;
    await api('/admin/users/' + id, 'PUT', { role });
  }
  if (a === 'del') {
    if (!confirm('Delete ' + u.name + ' and all their data? This cannot be undone.')) return;
    await api('/admin/users/' + id, 'DELETE');
  }
  await loadAdmin(); toast('Done');
}));

/* ===== Start: token ho to seedha andar ===== */
(async () => {
  if (!localStorage.getItem('ch_token')) return;
  try { user = await api('/me'); await start(); } catch { logout(); }
})();