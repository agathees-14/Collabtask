import { supabase, qs, today, fmtDate, fmtTs, priorityClass, statusClass, stageLabel, isConfigured, showToast, showError, hideError, ensureProfile, getCurrentUser, randomToken } from './helpers.js';

let currentUser = null;
let currentProfile = null;
let team = null;
let teamMembers = [];
let tasks = [];
let notes = [];
let invites = [];
let taskFilter = 'all';

const navLinks = () => Array.from(document.querySelectorAll('.nav-link'));
const taskFilters = () => Array.from(document.querySelectorAll('[data-task-filter]'));

function setActivePanel(panel) {
  document.querySelectorAll('.panel').forEach(el => el.classList.remove('active'));
  document.querySelectorAll('.nav-link').forEach(el => el.classList.remove('active'));
  qs(`panel-${panel}`).classList.add('active');
  document.querySelector(`.nav-link[data-panel="${panel}"]`)?.classList.add('active');
}

function memberName(id) {
  return teamMembers.find(m => m.user_id === id)?.profiles?.full_name || 'Unknown';
}

async function bootstrapSeniorTeam(user, profile, teamName = null) {
  const current = await supabase.from('teams').select('*').eq('owner_id', user.id).maybeSingle();
  if (current.error) throw current.error;
  let teamRow = current.data;
  if (!teamRow) {
    const created = await supabase.from('teams').insert({ owner_id: user.id, name: teamName || `${profile.full_name.split(' ')[0]}'s Team` }).select().single();
    if (created.error) throw created.error;
    teamRow = created.data;
  }

  const membership = await supabase.from('team_members').select('id').eq('team_id', teamRow.id).eq('user_id', user.id).maybeSingle();
  if (membership.error) throw membership.error;
  if (!membership.data) {
    const inserted = await supabase.from('team_members').insert({ team_id: teamRow.id, user_id: user.id, role: 'senior', status: 'active' });
    if (inserted.error) throw inserted.error;
  }

  return teamRow;
}

async function loadData() {
  const [teamRes, membersRes, invitesRes, tasksRes, notesRes] = await Promise.all([
    supabase.from('teams').select('*').eq('owner_id', currentUser.id).maybeSingle(),
    supabase.from('team_members').select('*, profiles:user_id(full_name,email,role)').eq('team_id', team.id).order('joined_at'),
    supabase.from('invites').select('*').eq('team_id', team.id).order('created_at', { ascending: false }),
    supabase.from('tasks').select('*').eq('team_id', team.id).order('created_at', { ascending: false }),
    supabase.from('task_notes').select('*').order('created_at', { ascending: true })
  ]);
  if (teamRes.error) throw teamRes.error;
  if (!teamRes.data) throw new Error('No senior team found for this account');
  if (membersRes.error) throw membersRes.error;
  if (invitesRes.error) throw invitesRes.error;
  if (tasksRes.error) throw tasksRes.error;
  if (notesRes.error) throw notesRes.error;
  team = teamRes.data;
  teamMembers = membersRes.data || [];
  invites = invitesRes.data || [];
  tasks = tasksRes.data || [];
  const taskIds = new Set(tasks.map(t => t.id));
  notes = (notesRes.data || []).filter(note => taskIds.has(note.task_id));
}

function renderOverview() {
  const juniors = teamMembers.filter(member => member.role === 'junior' && member.status === 'active');
  const accepted = tasks.filter(task => task.accept_status === 'accepted').length;
  const pending = tasks.filter(task => task.accept_status === 'pending').length;
  const done = tasks.filter(task => task.stage === 'done').length;
  qs('overview-stats').innerHTML = `
    <div class="card stat-card"><span>Juniors</span><strong>${juniors.length}</strong></div>
    <div class="card stat-card"><span>Pending Acceptance</span><strong>${pending}</strong></div>
    <div class="card stat-card"><span>Accepted</span><strong>${accepted}</strong></div>
    <div class="card stat-card"><span>Completed</span><strong>${done}</strong></div>
  `;
  qs('team-name').textContent = team.name;
  qs('team-subtitle').textContent = `${juniors.length} active juniors in the team`;
}

function renderInvitePanel() {
  qs('invite-list').innerHTML = invites.length ? invites.map(invite => `
    <div class="card task-card">
      <div class="task-head">
        <div class="task-title">${invite.email}</div>
        <span class="badge ${statusClass(invite.status)}">${invite.status}</span>
      </div>
      <div class="meta-row">
        <span class="chip">Created ${fmtTs(invite.created_at)}</span>
        ${invite.accepted_at ? `<span class="chip">Accepted ${fmtTs(invite.accepted_at)}</span>` : ''}
      </div>
      <div class="notice">Invite link: ${location.origin}/invite.html?token=${invite.token}</div>
    </div>
  `).join('') : '<div class="card task-card">No invites yet.</div>';
}

function renderAssignForm() {
  const juniors = teamMembers.filter(member => member.role === 'junior' && member.status === 'active');
  qs('assign-member').innerHTML = juniors.length ? juniors.map(member => `<option value="${member.user_id}">${member.profiles.full_name} (${member.profiles.email})</option>`).join('') : '<option value="">No juniors joined yet</option>';
}

function renderTasks() {
  let list = tasks;
  if (taskFilter === 'done') list = list.filter(task => task.stage === 'done');
  else if (taskFilter !== 'all') list = list.filter(task => task.accept_status === taskFilter);
  qs('senior-task-list').innerHTML = list.length ? list.map(task => {
    const taskNotes = notes.filter(note => note.task_id === task.id);
    return `
      <div class="card task-card">
        <div class="task-head">
          <div class="task-title">${task.title}</div>
          <span class="badge ${priorityClass(task.priority)}">${task.priority}</span>
          <span class="badge ${statusClass(task.accept_status)}">${task.accept_status}</span>
        </div>
        ${task.description ? `<p class="muted" style="margin-top:8px">${task.description}</p>` : ''}
        <div class="meta-row">
          <span class="chip">Junior: ${memberName(task.assignee_id)}</span>
          <span class="chip">Stage: ${stageLabel(task.stage)}</span>
          <span class="chip">Due: ${fmtDate(task.due_date)}</span>
          <span class="chip">Category: ${task.category}</span>
        </div>
        ${task.reject_reason ? `<div class="notice error">Decline reason: ${task.reject_reason}</div>` : ''}
        <div class="note-list">
          <p class="eyebrow">Junior Notes</p>
          ${taskNotes.length ? taskNotes.map(note => `<div class="note-item"><small>${memberName(note.author_id)} - ${fmtTs(note.created_at)}</small>${note.note}</div>`).join('') : '<p class="muted">No notes yet.</p>'}
        </div>
      </div>
    `;
  }).join('') : '<div class="card task-card">No tasks yet.</div>';
}

function renderTeamMembers() {
  const juniors = teamMembers.filter(member => member.role === 'junior');
  qs('team-member-list').innerHTML = juniors.length ? juniors.map(member => {
    const juniorTasks = tasks.filter(task => task.assignee_id === member.user_id && task.accept_status === 'accepted');
    const complete = juniorTasks.filter(task => task.stage === 'done').length;
    return `
      <div class="card member-card">
        <p class="eyebrow">Junior</p>
        <h4>${member.profiles.full_name}</h4>
        <p class="muted">${member.profiles.email}</p>
        <div class="meta-row">
          <span class="chip">Status: ${member.status}</span>
          <span class="chip">Active Tasks: ${juniorTasks.length}</span>
          <span class="chip">Done: ${complete}</span>
        </div>
      </div>
    `;
  }).join('') : '<div class="card member-card">No junior members yet.</div>';
}

async function refresh() {
  await loadData();
  renderOverview();
  renderInvitePanel();
  renderAssignForm();
  renderTasks();
  renderTeamMembers();
}

async function handleRegister(event) {
  event.preventDefault();
  hideError('register-error');
  try {
    const full_name = qs('register-name').value.trim();
    const email = qs('register-email').value.trim().toLowerCase();
    const password = qs('register-password').value;
    const team_name = qs('register-team').value.trim();
    const { data, error } = await supabase.auth.signUp({ email, password, options: { data: { full_name, role: 'senior' } } });
    if (error) throw error;
    if (!data.user) throw new Error('Could not create senior user');
    currentUser = data.user;
    currentProfile = await ensureProfile(currentUser, { full_name, role: 'senior' });
    team = await bootstrapSeniorTeam(currentUser, currentProfile, team_name);
    await refresh();
    enterApp();
  } catch (error) {
    showError('register-error', error.message);
  }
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

function enterApp() {
  qs('loading').classList.add('hidden');
  qs('auth-shell').classList.add('hidden');
  qs('app-shell').classList.remove('hidden');
  qs('senior-name-pill').textContent = currentProfile.full_name;
  setActivePanel('overview');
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
  if (currentProfile.role !== 'senior') {
    location.replace('./junior.html');
    return;
  }
  team = await bootstrapSeniorTeam(currentUser, currentProfile);
  await refresh();
  enterApp();
}

async function createInvite() {
  const email = qs('invite-email').value.trim().toLowerCase();
  if (!email) return showToast('Enter junior email');
  const token = randomToken();
  const { error } = await supabase.from('invites').insert({
    team_id: team.id,
    email,
    token,
    invited_by: currentUser.id,
    status: 'pending'
  });
  if (error) return showToast(error.message);
  const link = `${location.origin}/invite.html?token=${token}`;
  qs('invite-result').classList.remove('hidden');
  qs('invite-link').value = link;
  qs('mailto-link').href = `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(`Invite to join ${team.name}`)}&body=${encodeURIComponent(`Join the team using this link:\n\n${link}`)}`;
  qs('invite-email').value = '';
  await refresh();
  showToast('Invite created');
}

async function assignTask() {
  const assignee_id = qs('assign-member').value;
  const title = qs('assign-title').value.trim();
  if (!assignee_id || !title) return showToast('Choose a junior and enter task title');
  const { error } = await supabase.from('tasks').insert({
    team_id: team.id,
    title,
    description: qs('assign-desc').value.trim() || null,
    category: qs('assign-category').value,
    priority: qs('assign-priority').value,
    due_date: qs('assign-due').value || null,
    assigned_by: currentUser.id,
    assignee_id
  });
  if (error) return showToast(error.message);
  qs('assign-title').value = '';
  qs('assign-desc').value = '';
  await refresh();
  showToast('Task assigned');
}

function bindEvents() {
  qs('tab-login').addEventListener('click', () => {
    qs('tab-login').classList.add('on');
    qs('tab-register').classList.remove('on');
    qs('login-form').classList.remove('hidden');
    qs('register-form').classList.add('hidden');
  });
  qs('tab-register').addEventListener('click', () => {
    qs('tab-register').classList.add('on');
    qs('tab-login').classList.remove('on');
    qs('register-form').classList.remove('hidden');
    qs('login-form').classList.add('hidden');
  });
  qs('register-form').addEventListener('submit', handleRegister);
  qs('login-form').addEventListener('submit', handleLogin);
  qs('logout-btn').addEventListener('click', async () => { await supabase.auth.signOut(); location.reload(); });
  navLinks().forEach(button => button.addEventListener('click', () => setActivePanel(button.dataset.panel)));
  taskFilters().forEach(button => button.addEventListener('click', () => {
    taskFilters().forEach(item => item.classList.remove('on'));
    button.classList.add('on');
    taskFilter = button.dataset.taskFilter;
    renderTasks();
  }));
  qs('create-invite-btn').addEventListener('click', createInvite);
  qs('copy-invite-btn').addEventListener('click', async () => {
    await navigator.clipboard.writeText(qs('invite-link').value);
    showToast('Invite link copied');
  });
  qs('assign-task-btn').addEventListener('click', assignTask);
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
