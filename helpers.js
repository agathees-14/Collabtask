import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

export const qs = id => document.getElementById(id);
export const today = () => new Date().toISOString().slice(0, 10);
export const fmtDate = value => value ? new Date(`${value}T00:00:00`).toLocaleDateString([], { month: 'short', day: 'numeric' }) : 'No due date';
export const fmtTs = value => new Date(value).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
export const priorityClass = value => `priority-${value || 'medium'}`;
export const statusClass = value => `state-${value || 'pending'}`;
export const stageOptions = ['todo', 'in-progress', 'review', 'done'];
export const stageLabel = value => ({ todo: 'To Do', 'in-progress': 'In Progress', review: 'Review', done: 'Done' }[value] || value);
export const isConfigured = () => !!SUPABASE_URL && !!SUPABASE_ANON_KEY;

export function showToast(message) {
  const el = qs('toast');
  if (!el) return;
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

export function showError(id, message) {
  const el = qs(id);
  if (!el) return;
  el.textContent = message;
  el.classList.remove('hidden');
}

export function hideError(id) {
  const el = qs(id);
  if (!el) return;
  el.textContent = '';
  el.classList.add('hidden');
}

export async function ensureProfile(user, payload) {
  const current = await supabase.from('profiles').select('*').eq('id', user.id).maybeSingle();
  if (current.error) throw current.error;
  if (current.data) return current.data;
  const created = await supabase.from('profiles').insert({
    id: user.id,
    full_name: payload.full_name,
    email: user.email,
    role: payload.role
  }).select().single();
  if (created.error) throw created.error;
  return created.data;
}

export async function getCurrentUser() {
  const { data, error } = await supabase.auth.getUser();
  if (error) throw error;
  return data.user;
}

export function randomToken() {
  return `${crypto.randomUUID()}${crypto.randomUUID()}`.replace(/-/g, '');
}
