import { supabase, qs, fmtDate, fmtTs, priorityClass, statusClass, stageOptions, stageLabel, isConfigured, showToast, showError, hideError, getCurrentUser } from './helpers.js';

let currentUser = null;
let currentProfile = null;
let membership = null;
let team = null;
let tasks = [];
let notes = [];
let stageFilter = 'all';

function setActivePanel(panel) {
  document.querySelectorAll('.panel').forEach(el => el.classList.remove('active'));
  document.querySelectorAll('.nav-link').forEach(el => el.classList.remove('active'));
  qs(`panel-${panel}`).classList.add('active');
  document.querySelector(`.nav-link[data-panel="${panel}"]`)?.classList.add('active');
}

async function loadData() {
  const membershipRes = await supabase.from('team_members').select('*, teams:team_id(*)').eq('user_id', currentUser.id).eq('status', 'active').maybeSingle();
  if (membershipRes.error) throw membershipRes.error;
  if (!membershipRes.data) throw new Error('No active team membership found for this junior account');
  membership = membershipRes.data;
  team = membership.teams;
  const [tasksRes, notesRes] = await Promise.all([
    supabase.from('tasks').select('*').eq('team_id', team.id).eq('assignee_id', currentUser.id).order('created_at', { ascending: false }),
    supabase.from('task_notes').select('*').order('created_at', { ascending: true })
  ]);
  if (tasksRes.error) throw tasksRes.error;
  if (notesRes.error) throw notesRes.error;
  tasks = tasksRes.data || [];
  const ids = new Set(tasks.map(task => task.id));
  notes = (notesRes.data || []).filter(note => ids.has(note.task_id));
}

function renderOverview() {
  const inboxCount = tasks.filter(task => task.accept_status === 'pending').length;
  const active = tasks.filter(task => task.accept_status === 'accepted' && task.stage !== 'done').length;
  const review = tasks.filter(task => task.accept_status === 'accepted' && task.stage === 'review').length;
  const done = tasks.filter(task => task.stage === 'done').length;
  qs('overview-stats').innerHTML = `
    <div class="card stat-card"><span>Inbox</span><strong>${inboxCount}</strong></div>
    <div class="card stat-card"><span>Active</span><strong>${active}</strong></div>
    <div class="card stat-card"><span>Review</span><strong>${review}</strong></div>
    <div class="card stat-card"><span>Done</span><strong>${done}</strong></div>
  `;
  qs('team-name').textContent = team.name;
  qs('team-subtitle').textContent = `Joined as ${currentProfile.full_name}`;
}

function renderInbox() {
  const pending = tasks.filter(task => task.accept_status === 'pending');
  qs('inbox-list').innerHTML = pending.length ? pending.map(task => `
    <div class="card task-card">
      <div class="task-head">
        <div class="task-title">${task.title}</div>
        <span class="badge ${priorityClass(task.priority)}">${task.priority}</span>
      </div>
      ${task.description ? `<p class="muted" style="margin-top:8px">${task.description}</p>` : ''}
      <div class="meta-row">
        <span class="chip">Due: ${fmtDate(task.due_date)}</span>
        <span class="chip">Category: ${task.category}</span>
      </div>
      <div class="row-actions">
        <button class="primary-btn" data-accept="${task.id}" type="button">Accept</button>
        <input id="reject-${task.id}" placeholder="Decline reason" />
        <button class="ghost-btn" data-reject="${task.id}" type="button">Decline</button>
      </div>
    </div>
  `).join('') : '<div class="card task-card">No pending tasks.</div>';

  document.querySelectorAll('[data-accept]').forEach(button => button.addEventListener('click', () => respondTask(button.dataset.accept, 'accept')));
  document.querySelectorAll('[data-reject]').forEach(button => button.addEventListener('click', () => respondTask(button.dataset.reject, 'reject')));
}

function taskNotes(taskId) {
  return notes.filter(note => note.task_id === taskId);
}

function renderTasks() {
  let list = tasks.filter(task => task.accept_status === 'accepted');
  if (stageFilter !== 'all') list = list.filter(task => task.stage === stageFilter);
  qs('junior-task-list').innerHTML = list.length ? list.map(task => `
    <div class="card task-card">
      <div class="task-head">
        <div class="task-title">${task.title}</div>
        <span class="badge ${priorityClass(task.priority)}">${task.priority}</span>
        <span class="badge ${statusClass(task.accept_status)}">${task.accept_status}</span>
      </div>
      ${task.description ? `<p class="muted" style="margin-top:8px">${task.description}</p>` : ''}
      <div class="meta-row">
        <span class="chip">Stage: ${stageLabel(task.stage)}</span>
        <span class="chip">Due: ${fmtDate(task.due_date)}</span>
        <span class="chip">Category: ${task.category}</span>
      </div>
      <div class="stage-buttons">
        ${stageOptions.map(stage => `<button class="${task.stage === stage ? 'on' : ''}" data-stage-task="${task.id}" data-stage-value="${stage}" type="button">${stageLabel(stage)}</button>`).join('')}
      </div>
      <div class="note-list">
        <div class="row-actions">
          <input id="note-${task.id}" placeholder="Share progress update..." />
          <button class="ghost-btn" data-note-task="${task.id}" type="button">Save Note</button>
        </div>
        ${taskNotes(task.id).length ? taskNotes(task.id).map(note => `<div class="note-item"><small>${fmtTs(note.created_at)}</small>${note.note}</div>`).join('') : '<p class="muted">No notes yet.</p>'}
      </div>
    </div>
  `).join('') : '<div class="card task-card">No accepted tasks yet.</div>';

  document.querySelectorAll('[data-stage-task]').forEach(button => button.addEventListener('click', () => updateStage(button.dataset.stageTask, button.dataset.stageValue)));
  document.querySelectorAll('[data-note-task]').forEach(button => button.addEventListener('click', () => addNote(button.dataset.noteTask)));
}

async function respondTask(taskId, action) {
  const patch = action === 'accept'
    ? { accept_status: 'accepted', stage: 'todo', reject_reason: null }
    : { accept_status: 'rejected', reject_reason: qs(`reject-${taskId}`).value.trim() };
  if (action === 'reject' && !patch.reject_reason) return showToast('Enter decline reason');
  const { error } = await supabase.from('tasks').update(patch).eq('id', taskId);
  if (error) return showToast(error.message);
  await refresh();
  showToast(action === 'accept' ? 'Task accepted' : 'Task declined');
}

async function updateStage(taskId, stage) {
  const { error } = await supabase.from('tasks').update({ stage }).eq('id', taskId);
  if (error) return showToast(error.message);
  await refresh();
}

async function addNote(taskId) {
  const note = qs(`note-${taskId}`).value.trim();
  if (!note) return;
  const { error } = await supabase.from('task_notes').insert({ task_id: taskId, author_id: currentUser.id, note });
  if (error) return showToast(error.message);
  await refresh();
  showToast('Note saved');
}

async function refresh() {
  await loadData();
  renderOverview();
  renderInbox();
  renderTasks();
}

async function startFromSession() {
  currentUser = await getCurrentUser();
  if (!currentUser) {
    qs('loading').classList.add('hidden');
    qs('auth-shell').classList.remove('hidden');
    return;
  }
  const profileRes = await supabase.from('profiles').select('*').eq('id', currentUser.id).single();
  if (profileRes.error) throw profileRes.error;
  currentProfile = profileRes.data;
  if (currentProfile.role !== 'junior') {
    location.replace('./index.html');
    return;
  }
  await refresh();
  qs('junior-name-pill').textContent = currentProfile.full_name;
  qs('loading').classList.add('hidden');
  qs('auth-shell').classList.add('hidden');
  qs('app-shell').classList.remove('hidden');
  setActivePanel('overview');
}

async function handleLogin(event) {
  event.preventDefault();
  hideError('login-error');
  try {
    const email = qs('login-email').value.trim().toLowerCase();
    const password = qs('login-password').value;
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    await startFromSession();
  } catch (error) {
    showError('login-error', error.message);
  }
}

function bindEvents() {
  qs('login-form').addEventListener('submit', handleLogin);
  qs('logout-btn').addEventListener('click', async () => { await supabase.auth.signOut(); location.reload(); });
  document.querySelectorAll('.nav-link').forEach(button => button.addEventListener('click', () => setActivePanel(button.dataset.panel)));
  document.querySelectorAll('[data-task-filter]').forEach(button => button.addEventListener('click', () => {
    document.querySelectorAll('[data-task-filter]').forEach(item => item.classList.remove('on'));
    button.classList.add('on');
    stageFilter = button.dataset.taskFilter;
    renderTasks();
  }));
}

async function init() {
  bindEvents();
  if (!isConfigured()) {
    qs('loading').classList.add('hidden');
    qs('auth-shell').classList.remove('hidden');
    qs('config-warning').classList.remove('hidden');
    return;
  }
  try {
    const { data } = await supabase.auth.getSession();
    if (data.session) await startFromSession();
    else {
      qs('loading').classList.add('hidden');
      qs('auth-shell').classList.remove('hidden');
    }
  } catch (error) {
    qs('loading').classList.add('hidden');
    qs('auth-shell').classList.remove('hidden');
    showError('login-error', error.message);
  }
}

init();
