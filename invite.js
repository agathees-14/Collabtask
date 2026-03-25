import { supabase, qs, isConfigured, showToast, showError, hideError, ensureProfile, getCurrentUser } from './helpers.js';

const token = new URLSearchParams(location.search).get('token') || '';

async function acceptInvite(event) {
  event.preventDefault();
  hideError('invite-error');
  try {
    if (!token) throw new Error('Invite token missing');
    const full_name = qs('invite-name').value.trim();
    const email = qs('invite-email').value.trim().toLowerCase();
    const password = qs('invite-password').value;
    if (!full_name || !email || !password) throw new Error('Please fill all fields');

    const inviteLookup = await supabase.from('invites').select('*').eq('token', token).eq('email', email).eq('status', 'pending').maybeSingle();
    if (inviteLookup.error) throw inviteLookup.error;
    if (!inviteLookup.data) throw new Error('Invite is invalid, expired, or already used');

    const { data, error } = await supabase.auth.signUp({ email, password, options: { data: { full_name, role: 'junior' }, emailRedirectTo: `${location.origin}/junior.html` } });
    if (error) throw error;
    if (!data.user) throw new Error('Could not create junior user');

    const user = data.user;
    await ensureProfile(user, { full_name, role: 'junior' });

    const invite = inviteLookup.data;

    const memberRes = await supabase.from('team_members').select('id').eq('team_id', invite.team_id).eq('user_id', user.id).maybeSingle();
    if (memberRes.error) throw memberRes.error;
    if (!memberRes.data) {
      const inserted = await supabase.from('team_members').insert({ team_id: invite.team_id, user_id: user.id, role: 'junior', status: 'active' });
      if (inserted.error) throw inserted.error;
    }

    const updated = await supabase.from('invites').update({ status: 'accepted', accepted_by: user.id, accepted_at: new Date().toISOString() }).eq('id', invite.id);
    if (updated.error) throw updated.error;

    showToast('Invite accepted');
    setTimeout(() => { location.href = './junior.html'; }, 900);
  } catch (error) {
    showError('invite-error', error.message);
  }
}

async function init() {
  qs('invite-token').value = token;
  if (!isConfigured()) {
    qs('loading').classList.add('hidden');
    qs('invite-shell').classList.remove('hidden');
    qs('config-warning').classList.remove('hidden');
    return;
  }
  if (!token) {
    qs('loading').classList.add('hidden');
    qs('invite-shell').classList.remove('hidden');
    showError('invite-error', 'Invite token missing from the URL');
    return;
  }
  try {
    const inviteLookup = await supabase.from('invites').select('*').eq('token', token).maybeSingle();
    if (inviteLookup.error) throw inviteLookup.error;
    if (!inviteLookup.data) {
      qs('loading').classList.add('hidden');
      qs('invite-shell').classList.remove('hidden');
      showError('invite-error', 'Invite link is invalid or no longer exists');
      return;
    }
    qs('invite-copy').textContent = `Join ${inviteLookup.data.email} to the invited team.`;
    qs('invite-email').value = inviteLookup.data.email || '';
    const { data } = await supabase.auth.getSession();
    if (data.session) {
      const user = await getCurrentUser();
      if (user) qs('invite-email').value = user.email || '';
    }
  } catch (_) {
  }
  qs('loading').classList.add('hidden');
  qs('invite-shell').classList.remove('hidden');
  qs('invite-form').addEventListener('submit', acceptInvite);
}

init();
