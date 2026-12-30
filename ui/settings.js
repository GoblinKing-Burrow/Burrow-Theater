export const settingsSections = [{ id: 'profile', label: 'Operator profile' }, { id: 'roles', label: 'Roles', layout: 'form-inventory' }];

const styles = `
.theater-portrait-row{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));align-items:start;gap:12px 24px}.theater-portrait-row>.theater-avatar-editor{flex-wrap:wrap}.theater-portrait-row .theater-avatar-controls{flex:1 1 140px;overflow-wrap:anywhere}.theater-portrait-row .theater-avatar-controls>div{flex-wrap:wrap}@media(max-width:620px){.theater-portrait-row{grid-template-columns:minmax(0,1fr)}}
.theater-reference-editor{flex-wrap:wrap}.theater-reference-editor .theater-avatar-controls>div{flex-wrap:wrap}.theater-reference-editor .theater-avatar-controls{flex:1 1 140px;overflow-wrap:anywhere}.theater-reference-editor button{white-space:nowrap}
.theater-avatar-editor{display:flex;align-items:center;gap:12px;min-width:0}.theater-avatar-preview{display:grid;place-items:center;width:72px;height:72px;flex:0 0 72px;overflow:hidden;border:1px solid var(--line);border-radius:10px;background:var(--surface-input);font-size:28px;font-weight:800}.theater-avatar-preview img{width:100%;height:100%;object-fit:cover}.theater-avatar-controls{display:grid;gap:6px;min-width:0}.theater-avatar-controls>div{display:flex;gap:8px}.theater-avatar-controls p:empty{display:none}

.theater-role-settings,.theater-profile-settings{display:grid;gap:14px}.theater-role-settings h2,.theater-role-feedback{overflow-wrap:anywhere}.theater-role-settings *,.theater-profile-settings *{box-sizing:border-box}.theater-role-settings textarea,.theater-profile-settings textarea{width:100%;min-height:320px;padding:10px;border:1px solid var(--line);border-radius:6px;resize:vertical;background:var(--surface-input);color:var(--text);font:inherit;line-height:1.5}.theater-role-settings textarea:focus,.theater-role-settings input:focus,.theater-profile-settings textarea:focus,.theater-profile-settings input:focus{border-color:var(--accent);outline:0;box-shadow:0 0 0 3px var(--accent-subtle)}.theater-role-settings input:not([type=checkbox]),.theater-profile-settings input:not([type=checkbox]){width:100%;min-height:34px;padding:0 9px;border:1px solid var(--line);border-radius:6px;background:var(--surface-input);color:var(--text);font:inherit}.theater-role-form,.theater-profile-form{display:grid;gap:10px}.theater-forge-setting{display:flex;align-items:flex-start;gap:10px;padding:11px 12px;border:1px solid var(--line);border-radius:7px;background:var(--panel)}.theater-forge-setting input{flex:0 0 auto;margin-top:3px;accent-color:var(--accent)}.theater-forge-setting span{display:grid;gap:2px}.theater-forge-setting strong{color:var(--text-strong)}.theater-forge-setting small{color:var(--muted)}.theater-role-actions{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:14px;padding-top:14px;border-top:1px solid var(--line-soft)}.theater-role-actions>div{display:flex;flex-wrap:wrap;gap:7px}.theater-role-feedback{margin:0;color:var(--muted);font-size:12px}.theater-role-feedback.error{color:var(--danger)}.theater-role-card.active{border-color:var(--accent-border);background:var(--accent-subtle)}@media(max-width:620px){.theater-role-settings textarea,.theater-profile-settings textarea{min-height:250px}.theater-role-actions{align-items:stretch;flex-direction:column}.theater-role-actions>div{display:grid;grid-template-columns:1fr 1fr}.theater-role-actions button{width:100%}}
`;
function el(tag, attrs = {}, ...children) { const node = document.createElement(tag); for (const [name, value] of Object.entries(attrs)) { if (name === 'className') node.className = value; else if (name === 'text') node.textContent = value; else if (name === 'htmlFor') node.htmlFor = value; else node.setAttribute(name, value); } node.append(...children); return node; }
function button(label, className = '') { return el('button', { type: 'button', className, text: label }); }
export async function optimizeAvatar(file) {
  if (!file.type.startsWith('image/')) throw new Error('Choose or paste an image file.');
  if (file.size > 50000000) throw new Error('Avatar image exceeds 50 MB.');
  const source = await new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file), image = new Image();
    image.onload = () => { URL.revokeObjectURL(url); resolve(image); };
    image.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read the avatar image.')); };
    image.src = url;
  });
  const scale = Math.min(1, 512 / Math.max(source.naturalWidth, source.naturalHeight));
  const canvas = document.createElement('canvas');
  let width = Math.max(1, Math.round(source.naturalWidth * scale)), height = Math.max(1, Math.round(source.naturalHeight * scale));
  for (let attempt = 0; attempt < 6; attempt++) {
    canvas.width = width; canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not process the avatar image.');
    context.drawImage(source, 0, 0, width, height);
    for (const quality of [0.86, 0.72, 0.58]) {
      const avatar = canvas.toDataURL('image/webp', quality);
      if (avatar.length <= 512000) return avatar;
    }
    width = Math.max(1, Math.round(width * 0.75)); height = Math.max(1, Math.round(height * 0.75));
  }
  throw new Error('Could not optimize the avatar image enough to save it.');
}
// Clipboard reads are optional (not available on ordinary HTTP). Always offer
// a focused native-paste target, and ignore reads after selection or teardown.
function imagePaste({ root, label, locked, pick, status, accepts, changed }) {
  let alive = true, revision = 0, reading = false;
  const paste = button('Paste', 'secondary');
  const target = el('input', { type: 'text', 'aria-label': `Paste ${label}`, placeholder: 'Press Ctrl+V or ⌘V here', autocomplete: 'off' });
  target.hidden = true;
  const stale = ticket => !alive || ticket !== revision || locked();
  function fallback() { target.hidden = false; target.focus(); }
  function invalidate() { revision++; reading = false; }
  function select(file) { invalidate(); target.value = ''; target.hidden = true; pick(file); }
  root.onpaste = event => {
    if (!alive || locked()) return;
    const data = event.clipboardData;
    const file = [...(data?.files || [])].find(item => item.type.startsWith('image/'))
      || [...(data?.items || [])].find(item => item.type.startsWith('image/'))?.getAsFile();
    if (file) { event.preventDefault(); select(file); }
    else if (event.target === target) { event.preventDefault(); target.value = ''; status.textContent = 'No image found on the clipboard.'; }
  };
  paste.onclick = async () => {
    if (!alive || locked()) return;
    const ticket = ++revision;
    if (!globalThis.navigator?.clipboard?.read) { fallback(); return; }
    reading = true; changed();
    try {
      const items = await navigator.clipboard.read();
      if (stale(ticket)) return;
      for (const item of items) {
        const type = item.types.find(accepts);
        if (!type) continue;
        const blob = await item.getType(type);
        if (stale(ticket)) return;
        select(new File([blob], `pasted-${label.replaceAll(' ', '-')}.${type.split('/')[1]}`, { type }));
        return;
      }
      status.textContent = 'No supported image found on the clipboard.';
      fallback();
    } catch {
      if (stale(ticket)) return;
      status.textContent = 'Clipboard access unavailable. Paste an image below instead.';
      fallback();
    } finally {
      if (ticket === revision) { reading = false; changed(); }
    }
  };
  return { paste, target, invalidate, reading: () => reading, refresh() { paste.disabled = locked(); target.disabled = locked(); }, dispose() { alive = false; invalidate(); } };
}
function avatarEditor(value, name, disabled, changed = () => {}) {
  let avatar = value || '', processing = false, revision = 0;
  const root = el('div', { className: 'theater-avatar-editor', tabindex: '0', 'aria-label': 'Avatar' });
  const preview = el('div', { className: 'theater-avatar-preview', 'aria-label': 'Avatar preview' });
  const input = el('input', { type: 'file', accept: 'image/*', 'aria-label': 'Choose avatar image' }); input.hidden = true; input.disabled = disabled;
  const choose = button('Change', 'secondary'), remove = button('Remove', 'secondary');
  const status = el('p', { className: 'theater-role-feedback', role: 'status', 'aria-live': 'polite' });
  const clipboard = imagePaste({ root, label: 'avatar image', locked: () => disabled || processing, pick, status, changed, accepts: type => type.startsWith('image/') });
  function refresh() {
    clipboard.refresh();
    preview.replaceChildren();
    if (avatar.startsWith('data:image/')) preview.append(el('img', { src: avatar, alt: '' }));
    else preview.textContent = avatar || name.trim().slice(0, 1).toUpperCase() || '?';
    choose.disabled = disabled || processing; remove.disabled = disabled || processing || !avatar;
  }
  async function pick(file) {
    if (!file || disabled || processing) return;
    clipboard.invalidate();
    const ticket = ++revision; processing = true; status.textContent = 'Processing image…'; refresh(); changed();
    try { const next = await optimizeAvatar(file); if (ticket === revision) { avatar = next; status.textContent = ''; } }
    catch (error) { if (ticket === revision) status.textContent = error.message; }
    finally { if (ticket === revision) { processing = false; refresh(); changed(); } }
  }
  choose.onclick = () => input.click();
  remove.onclick = () => { clipboard.invalidate(); revision++; avatar = ''; status.textContent = ''; refresh(); changed(); };
  input.onchange = () => { void pick(input.files?.[0]); input.value = ''; };
  root.append(preview, el('div', { className: 'theater-avatar-controls' }, el('span', { text: 'Avatar' }), el('div', {}, choose, clipboard.paste, remove), input, clipboard.target, status)); refresh();
  return { root, value: () => avatar, ready: () => !processing && !clipboard.reading(), dispose() { clipboard.dispose(); revision++; } };
}
function referenceEditor({ api, fetchContent, path, roleId, changed }) {
  const controller = new AbortController();
  // undefined = unchanged, null = remove, otherwise original upload bytes.
  let pending, reading = false, locked = false, alive = true, revision = 0;
  let image = null, url = '', loading = false, retryAction;
  const root = el('div', { className: 'theater-avatar-editor theater-reference-editor', tabindex: '0', 'aria-label': 'Reference photo' });
  const preview = el('div', { className: 'theater-avatar-preview' });
  const input = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', 'aria-label': 'Choose reference photo' }); input.hidden = true;
  const choose = button('Upload', 'secondary'), remove = button('Remove', 'secondary'), retry = button('Retry', 'secondary');
  const status = el('p', { className: 'theater-role-feedback', role: 'status', 'aria-live': 'polite' });
  const accepts = type => ['image/png','image/jpeg','image/webp'].includes(type);
  const disabled = () => !alive || locked || loading || reading;
  const clipboard = imagePaste({ root, label: 'reference photo', locked: disabled, pick, status, accepts, changed });
  function refresh() {
    clipboard.refresh();
    const present = pending === undefined ? image : pending;
    input.disabled = choose.disabled = disabled(); remove.disabled = disabled() || !present;
    retry.hidden = !retryAction || pending !== undefined; retry.disabled = disabled();
    choose.textContent = present ? 'Replace' : 'Upload';
  }
  function display() {
    preview.replaceChildren();
    const src = pending === undefined ? url : pending?.content;
    if (src) preview.append(el('img', { src, alt: pending ? 'Unsaved reference photo' : 'Saved reference photo' }));
    status.textContent = pending === null ? 'Removal pending.' : pending ? 'Unsaved photo.' : image ? 'Paste here to replace.' : 'Paste here or upload a photo.';
    refresh();
  }
  function release() { if (url) URL.revokeObjectURL(url); url = ''; }
  async function show() {
    if (!image) return;
    if (!fetchContent) throw new Error('Reference preview unavailable. Reload Burrow and retry.');
    const response = await fetchContent(image.contentUrl, { signal: controller.signal });
    if (!response.ok) throw new Error('Could not load reference preview.');
    const blob = await response.blob();
    if (alive) url = URL.createObjectURL(blob);
  }
  async function load(action) {
    loading = true; retryAction = null; status.textContent = 'Loading…'; refresh();
    try { await action(); if (alive) display(); }
    catch (error) { if (alive) { status.textContent = message(error); retryAction = image ? show : action; } }
    finally { if (alive) { loading = false; refresh(); } }
  }
  async function request(method, body) {
    const result = await api(path, { method, signal: controller.signal, ...(body ? { body: JSON.stringify(body) } : {}) });
    if (!alive) return;
    if (result?.ok !== true || !Object.hasOwn(result, 'referenceImage') || (roleId && result.roleId !== roleId)) throw new Error('Invalid reference photo response.');
    const next = result.referenceImage;
    if ((method === 'PUT' && !next) || (method === 'DELETE' && next !== null) ||
      (next !== null && (!next || typeof next.id !== 'string' || typeof next.contentUrl !== 'string' || !accepts(next.mimeType)))) throw new Error('Invalid reference photo response.');
    image = next;
  }
  function pick(file) {
    if (!file || disabled()) return;
    clipboard.invalidate();
    if (!accepts(file.type) || file.size > 20 * 1024 * 1024) { status.textContent = 'Choose a PNG, JPEG, or WebP up to 20 MiB.'; changed(); return; }
    const ticket = ++revision;
    reading = true; status.textContent = 'Reading photo…'; refresh(); changed();
    const fail = () => {
      if (ticket !== revision) return;
      reading = false; status.textContent = 'Could not read photo.'; refresh(); changed();
    };
    try {
      const reader = new FileReader();
      reader.onload = () => {
        if (ticket !== revision) return;
        pending = { fileName: file.name || 'reference-photo', content: reader.result };
        reading = false; display(); changed();
      };
      reader.onerror = reader.onabort = fail;
      reader.readAsDataURL(file);
    } catch { fail(); }
  }
  choose.onclick = () => input.click();
  remove.onclick = () => {
    if (disabled()) return;
    clipboard.invalidate(); pending = image ? null : undefined; display(); changed();
  };
  retry.onclick = () => { if (!disabled() && retryAction && pending === undefined) void load(retryAction); };
  input.onchange = () => { pick(input.files?.[0]); input.value = ''; };
  root.append(preview, el('div', { className: 'theater-avatar-controls' }, el('strong', { text: 'Reference photo' }), el('div', {}, choose, clipboard.paste, remove, retry), input, clipboard.target, status));
  if (path) void load(async () => { await request('GET'); if (alive) await show(); }); else display();
  return {
    root, dirty: () => reading || clipboard.reading() || pending !== undefined, ready: () => !reading && !clipboard.reading(),
    discard() {
      clipboard.invalidate(); revision++; reading = false; pending = undefined;
      if (!loading) display();
    },
    lock(value) { locked = value; if (value) clipboard.invalidate(); refresh(); },
    async save(id) {
      if (id) { roleId = id; path = `/roles/${encodeURIComponent(id)}/reference-image`; }
      if (pending === undefined) return;
      await request(pending ? 'PUT' : 'DELETE', pending);
      if (!alive) return;
      pending = undefined; release(); display();
      // A failed preview is not a failed write. Retry only the content fetch.
      void load(show);
    },
    dispose() { clipboard.dispose(); alive = false; revision++; controller.abort(); release(); preview.replaceChildren(); },
  };
}

function draftActions(discard, feedback, failed) {
  const reset = button('Discard', 'secondary'); reset.onclick = discard;
  const save = el('button', { type: 'submit', className: 'primary', text: 'Save changes' });
  const notice = el('p', { className: `theater-role-feedback${failed ? ' error' : ''}`, role: failed ? 'alert' : 'status', 'aria-live': 'polite', text: feedback });
  return {
    reset, save, notice,
    refresh(dirty, busy) {
      save.disabled = reset.disabled = !dirty || busy;
      if (!failed && !busy) {
        notice.className = 'theater-role-feedback'; notice.setAttribute('role', 'status');
        notice.textContent = dirty ? 'Unsaved changes' : feedback;
      }
    },
    invalid(text) {
      notice.textContent = text; notice.className = 'theater-role-feedback error'; notice.setAttribute('role', 'alert');
      return false;
    },
  };
}

function message(error) { const code = error instanceof Error ? error.message : ''; const known = { name_invalid: 'Enter a non-blank role name.', operator_name_invalid: 'Enter a non-blank preferred name.', role_in_use: 'This role still has conversations. Delete those conversations before deleting the role.', role_not_found: 'That role no longer exists.' }; return known[code] || (code ? code.replaceAll('_', ' ') : 'The role could not be saved.'); }
function mountProfileSettings({ sharedActions, primary, overflow, api, fetchContent, setDraft }) {
  let reference, avatarControl, actions;
  const controller = new AbortController(); let mounted = true; let profile = { name: '', profile: '', avatar: '' }; let busy = false; let loading = true; let feedback = ''; let failed = false;
  let baseline = { ...profile }, readDraft = () => ({ ...profile }), saveEditor = async () => false;
  const equal = (a, b) => a.name === b.name && a.profile === b.profile && (a.avatar || '') === (b.avatar || '');
  const valid = value => value && typeof value.name === 'string' && !!value.name.trim() && typeof value.profile === 'string' && (value.avatar === undefined || typeof value.avatar === 'string');
  const dirty = () => !equal(readDraft(), baseline) || !avatarControl.ready() || reference.dirty();
  function discard() {
    if (!mounted || busy || loading) return;
    reference.discard();
    profile = { ...baseline }; feedback = ''; failed = false; render();
  }
  function publishDraft() {
    if (!mounted) return;
    const state = { dirty: dirty(), busy: busy || loading || !avatarControl.ready() || !reference.ready() };
    actions.refresh(state.dirty, state.busy);
    setDraft?.({ ...state, save: () => saveEditor(), discard });
  }
  const style = el('style', { text: styles }); const panel = el('section', { className: 'setting-section theater-profile-settings', 'aria-labelledby': 'theater-profile-heading' }); primary.replace([style, panel]); if (overflow) overflow.replace([]);
  const request = (path, init = {}) => api(path, { ...init, signal: init.signal || controller.signal, headers: { ...(init.body ? { 'content-type': 'application/json' } : {}), ...(init.headers || {}) } });
  function render() { if (!mounted) return; avatarControl?.dispose();
    reference ??= referenceEditor({ api: request, fetchContent, path: loading ? null : '/operator-profile/reference-image', changed: publishDraft });
    reference.lock(busy || loading);
    actions = draftActions(discard, feedback, failed);
    const name = el('input', { id: 'theater-operator-name', name: 'name', type: 'text', required: '', autocomplete: 'nickname' }); name.value = profile.name; name.disabled = busy || loading; const context = el('textarea', { id: 'theater-operator-profile', name: 'profile', rows: '14', placeholder: '# About me\n\nContext Theater roles should know about me during fictional conversations.' }); context.value = profile.profile; context.disabled = busy || loading; const avatar = avatarControl = avatarEditor(profile.avatar, profile.name, busy || loading, publishDraft); const form = el('form', { className: 'theater-profile-form' }, el('div', { className: 'theater-portrait-row' }, avatar.root, reference.root), el('label', { className: 'field', htmlFor: name.id }, document.createTextNode('Preferred name'), name, el('small', { className: 'settings-help', text: 'Used for your attribution and in role prompts inside Theater only.' })), el('label', { className: 'field', htmlFor: context.id }, document.createTextNode('Profile and context'), context, el('small', { className: 'settings-help', text: 'Optional Markdown about your character, preferences, relationships, or scene context. This is separate from your normal Burrow identity and agent profiles.' })), el('div', { className: 'theater-role-actions' }, actions.notice, el('div', {}, ...(sharedActions === true ? [] : [actions.reset, actions.save])))); readDraft = () => ({ name: name.value, profile: context.value, avatar: avatar.value() });
    name.oninput = context.oninput = publishDraft;
    saveEditor = async () => {
      if (!mounted || busy || loading || !reference.ready() || !avatar.ready() || !form.reportValidity()) return false;
      if (!valid(readDraft())) return actions.invalid('Enter a non-blank preferred name.');
      if (!dirty()) return true;
      const submitted = readDraft(); profile = submitted; busy = true; failed = false; feedback = 'Saving profile…'; render();
      let saved = false, fieldsSaved = false;
      try {
        if (!equal(submitted, baseline)) {
          const result = await request('/operator-profile', { method: 'PUT', body: JSON.stringify({ ...submitted, name: submitted.name.trim(), profile: submitted.profile.trim() }) });
          if (!mounted) return false;
          if (!valid(result?.operatorProfile)) throw new Error('invalid_operator_profile_response');
          baseline = { ...result.operatorProfile }; fieldsSaved = true;
        }
        await reference.save();
        if (!mounted) return false;
        feedback = 'Theater operator profile saved.'; saved = true;
      } catch (error) { if (mounted) { feedback = (fieldsSaved ? 'Profile fields saved. Reference photo not saved: ' : '') + message(error); failed = true; } }
      finally {
        busy = false;
        if (mounted) {
          const latest = readDraft();
          profile = fieldsSaved && equal(latest, submitted) ? { ...baseline } : latest;
          render();
        }
      }
      return mounted && saved && !dirty();
    };
    form.onsubmit = event => { event.preventDefault(); if (sharedActions !== true) void saveEditor(); }; panel.replaceChildren(el('h2', { id: 'theater-profile-heading', text: 'Theater operator profile' }), el('p', { className: 'settings-description', text: 'Choose how Theater roles know and address you. This profile belongs only to Theater and does not change your normal Burrow identity.' }), form); publishDraft(); }
  async function load() { render(); try { const result = await request('/bootstrap'); if (!mounted) return; if (!valid(result?.operatorProfile)) throw new Error('invalid_bootstrap_response'); profile = { ...result.operatorProfile }; baseline = { ...profile }; } catch (error) { if (!controller.signal.aborted) { feedback = message(error); failed = true; } } finally { loading = false; reference?.dispose(); reference = null; render(); } }
  void load(); return () => { mounted = false; reference?.dispose(); avatarControl?.dispose(); controller.abort(); if (typeof setDraft === 'function') setDraft(null); panel.remove(); style.remove(); };
}

export function mountSettings({ sharedActions, navigate, section, primary, overflow, api, fetchContent, setDraft }) {
  let reference, avatarControl, actions;
  if (section === 'profile') return mountProfileSettings({ sharedActions, primary, overflow, api, fetchContent, setDraft });
  if (section !== 'roles') return;
  const controller = new AbortController(); let mounted = true; let roles = []; let selectedId = ''; let loading = true; let busy = false; let feedback = ''; let failed = false; let roleDraft = null; let forgeImages = { available: false, reason: 'Forge images are unavailable.' };
  const style = el('style', { text: styles }); const panel = el('section', { className: 'setting-section theater-role-settings', 'aria-labelledby': 'theater-roles-heading' }); const inventory = el('section', { className: 'settings-overflow-content memory-saved', 'aria-labelledby': 'theater-saved-roles-heading' });
  primary.replace([style, panel]); if (overflow) overflow.replace(inventory);
  const request = (path, init = {}) => api(path, { ...init, signal: init.signal || controller.signal, headers: { ...(init.body ? { 'content-type': 'application/json' } : {}), ...(init.headers || {}) } });
  let fieldsDirty, hasUnsavedRoleChanges;
  let captureRoleDraft = () => false;
  const selected = () => roles.find((item) => item.id === selectedId) || null;
  const blank = () => { selectedId = ''; roleDraft = null; feedback = ''; failed = false; render(true); };
  let readDraft = () => null, saveEditor = async () => false;
  function discard() {
    if (!mounted || busy || loading) return;
    reference.discard();
    roleDraft = null; feedback = ''; failed = false; render();
  }
  function publishDraft() {
    if (!mounted) return;
    const state = { dirty: hasUnsavedRoleChanges(), busy: busy || loading || !avatarControl.ready() || !reference.ready() };
    actions.refresh(state.dirty, state.busy);
    setDraft?.({ ...state, save: () => saveEditor(), discard });
  }
  async function save(draft) {
    roleDraft = draft; const current = selected(); busy = true; feedback = 'Saving role…'; failed = false; render();
    let saved = false, fieldsSaved = false;
    try {
      if (fieldsDirty()) {
        const payload = { ...draft, name: draft.name.trim(), soul: draft.soul.trim() };
        const result = await request(current ? `/roles/${current.id}` : '/roles', { method: current ? 'PUT' : 'POST', body: JSON.stringify(payload) });
        if (!mounted) return false;
        const role = result?.role;
        if (!role || typeof role.id !== 'string' || !role.id || (current && role.id !== current.id)
          || typeof role.name !== 'string' || !role.name.trim() || typeof role.soul !== 'string' || !role.soul.trim()
          || (role.avatar !== undefined && typeof role.avatar !== 'string')
          || (role.allowForgeImages !== undefined && typeof role.allowForgeImages !== 'boolean')) throw new Error('invalid_role_response');
        roles = current ? roles.map((item) => item.id === current.id ? role : item) : [...roles, role];
        selectedId = role.id; fieldsSaved = true;
      }
      await reference.save(selectedId);
      if (!mounted) return false;
      feedback = `${selected().name} saved.`; saved = true;
    } catch (error) { if (mounted) { feedback = (fieldsSaved ? 'Role fields saved. Reference photo not saved: ' : '') + message(error); failed = true; } }
    finally {
      busy = false;
      if (mounted) {
        const latest = readDraft();
        roleDraft = fieldsSaved && JSON.stringify(latest) === JSON.stringify(draft) ? null : latest;
        render();
      }
    }
    return mounted && saved && !hasUnsavedRoleChanges();
  }
  async function remove(role) {
    if (!confirm(`Delete “${role.name}”? This cannot be undone.`)) return;
    if (!captureRoleDraft()) return;
    busy = true; feedback = 'Deleting role…'; failed = false; render();
    try { await request(`/roles/${role.id}`, { method: 'DELETE' }); roles = roles.filter((item) => item.id !== role.id); if (selectedId === role.id) { selectedId = ''; roleDraft = null; reference?.dispose(); reference = null; } feedback = `${role.name} deleted.`; }
    catch (error) { feedback = message(error); failed = true; }
    finally { busy = false; render(); }
  }
  function renderInventory(create) {
    if (!overflow) return;
    const list = el('div', { className: 'memory-connection-list' });
    if (loading) list.append(el('p', { className: 'settings-empty', text: 'Loading roles…' }));
    else if (!roles.length) list.append(el('p', { className: 'settings-empty', text: 'No SOUL roles yet.' }));
    else for (const role of roles) {
      const choose = button('', 'memory-connection-select'); choose.setAttribute('aria-pressed', role.id === selectedId ? 'true' : 'false'); choose.disabled = busy; choose.append(el('strong', { text: role.name })); choose.onclick = () => { if (selectedId === role.id) return; const select = () => { if (!mounted || busy) return; selectedId = role.id; roleDraft = null; feedback = ''; failed = false; render(true); };
        if (navigate) return navigate(select);
        if (!hasUnsavedRoleChanges() || confirm('Discard unsaved role changes and select another role?')) select(); };
      const removeButton = button('Delete', 'danger'); removeButton.setAttribute('aria-label', `Delete ${role.name}`); removeButton.disabled = busy; removeButton.onclick = () => remove(role);
      list.append(el('article', { className: `memory-connection theater-role-card${role.id === selectedId ? ' active' : ''}` }, choose, removeButton));
    }
    inventory.replaceChildren(el('div', { className: 'setting-actions' }, create),
      el('section', { className: 'setting-section' },
        el('h2', { id: 'theater-saved-roles-heading', text: 'Saved roles' }), list));
  }
  function render(moveFocus = false) {
    if (!mounted) return;
    if (moveFocus) { reference?.dispose(); reference = null; }
    avatarControl?.dispose();
    const current = selected();
    reference ??= referenceEditor({ api: request, fetchContent, changed: publishDraft, path: current ? `/roles/${encodeURIComponent(current.id)}/reference-image` : null, roleId: current?.id });
    reference.lock(busy || loading);
    actions = draftActions(discard, feedback, failed);
    const name = el('input', { id: 'theater-role-name', name: 'name', type: 'text', required: '', autocomplete: 'off' }); name.value = roleDraft?.name ?? current?.name ?? ''; name.disabled = busy || loading;
    const soul = el('textarea', { id: 'theater-role-soul', name: 'soul', required: '', rows: '16', placeholder: '# SOUL\n\nWho this role is, how they speak, what they value, and the boundaries of the fiction.' }); soul.value = roleDraft?.soul ?? current?.soul ?? ''; soul.disabled = busy || loading;
    const forgeInput = el('input', { id: 'theater-role-forge-images', name: 'allowForgeImages', type: 'checkbox', 'aria-describedby': 'theater-role-forge-help' }); forgeInput.checked = (roleDraft ?? current)?.allowForgeImages === true; forgeInput.disabled = busy || forgeImages.available !== true; const forgeHelp = forgeImages.available === true ? 'Let this role optionally illustrate its own Theater replies.' : forgeImages.reason || 'Forge images are unavailable.';
    const avatar = avatarControl = avatarEditor((roleDraft ?? current)?.avatar, name.value, busy || loading, publishDraft);
    hasUnsavedRoleChanges = () => fieldsDirty() || reference.dirty();
    fieldsDirty = () => {
      const baseline = current || { name: '', soul: '', allowForgeImages: false, avatar: '' };
      return name.value !== baseline.name || soul.value !== baseline.soul
        || forgeInput.checked !== (baseline.allowForgeImages === true)
        || avatar.value() !== (baseline.avatar || '') || !avatar.ready();
    };
    const create = button('New role', 'secondary'); create.disabled = busy || loading; create.onclick = () => {
      if (navigate) return navigate(() => { if (mounted && !busy) blank(); });
      if (hasUnsavedRoleChanges() && !confirm('Discard unsaved role changes and start a new role?')) return;
      blank();
    };
    const form = el('form', { className: 'theater-role-form' }, el('div', { className: 'theater-portrait-row' }, avatar.root, reference.root), el('label', { className: 'field', htmlFor: name.id }, document.createTextNode('Role name'), name), el('label', { className: 'field', htmlFor: soul.id }, document.createTextNode('SOUL'), soul, el('small', { className: 'settings-help', text: 'Use the same SOUL-style Markdown you use for a Burrow agent. Theater adds only the fictional boundary; it does not add tools or operational context.' })), el('label', { className: 'theater-forge-setting', htmlFor: forgeInput.id, title: forgeHelp }, forgeInput, el('span', {}, el('strong', { text: 'Allow Forge images' }), el('small', { id: 'theater-role-forge-help', text: forgeHelp }))), el('div', { className: 'theater-role-actions' }, actions.notice, el('div', {}, ...(overflow ? [] : [create]), ...(sharedActions === true ? [] : [actions.reset, actions.save]))));
    captureRoleDraft = () => {
      if (!avatar.ready() || !reference.ready()) {
        return actions.invalid('Wait for the avatar image or reference photo to finish processing before deleting a role.');
      }
      roleDraft = { name: name.value, soul: soul.value, allowForgeImages: forgeInput.checked, avatar: avatar.value() };
      return true;
    };
    readDraft = () => ({ name: name.value, soul: soul.value, allowForgeImages: forgeInput.checked, avatar: avatar.value() });
    name.oninput = soul.oninput = forgeInput.onchange = publishDraft;
    saveEditor = async () => {
      if (!mounted || busy || loading || !reference.ready() || !avatar.ready() || !form.reportValidity()) return false;
      if (!name.value.trim() || !soul.value.trim()) return actions.invalid('Enter a non-blank role name and SOUL.');
      return hasUnsavedRoleChanges() ? save(readDraft()) : true;
    };
    form.onsubmit = event => { event.preventDefault(); if (sharedActions !== true) void saveEditor(); };
    const heading = el('h2', { id: 'theater-roles-heading', tabindex: '-1', text: current ? `Edit ${current.name}` : 'New role' });
    panel.replaceChildren(heading, el('p', { className: 'settings-description', text: 'A Theater role is a name and a SOUL. Conversations use this identity without Burrow tools, workspace context, or operational instructions.' }), form);
    renderInventory(create);
    publishDraft();
    if (moveFocus) heading.focus();
  }
  async function load() {
    render();
    try { const result = await request('/bootstrap'); if (!result || !Array.isArray(result.roles)) throw new Error('invalid_bootstrap_response'); roles = result.roles; forgeImages = result.forgeImages || forgeImages; selectedId = roles[0]?.id || ''; }
    catch (error) { if (!controller.signal.aborted) { feedback = message(error); failed = true; } }
    finally { loading = false; reference?.dispose(); reference = null; render(); }
  }
  void load();
  return () => { mounted = false; reference?.dispose(); avatarControl?.dispose(); controller.abort(); if (typeof setDraft === 'function') setDraft(null); panel.remove(); style.remove(); inventory.remove(); };
}
