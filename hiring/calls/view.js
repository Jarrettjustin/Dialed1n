const shapes = {
  phone: '<path d="M7.1 3H4.8A1.8 1.8 0 0 0 3 5c.9 8.3 7.7 15.1 16 16a1.8 1.8 0 0 0 2-1.8v-2.3a1.4 1.4 0 0 0-1.1-1.4l-3-.7a1.5 1.5 0 0 0-1.4.4l-1.2 1.2a14 14 0 0 1-6.7-6.7l1.2-1.2a1.5 1.5 0 0 0 .4-1.4l-.7-3A1.4 1.4 0 0 0 7.1 3Z"/>',
  back: '<path d="m14 5-7 7 7 7"/>', search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
  wifi: '<path d="M2 8a16 16 0 0 1 20 0M5.5 11.5a10 10 0 0 1 13 0M9 15a5 5 0 0 1 6 0"/><circle cx="12" cy="19" r="1"/>',
  mic: '<rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 11a7 7 0 0 0 14 0m-7 7v4m-4 0h8"/>'
};
export function icon(name) {
  return '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' + shapes[name] + '</svg>';
}
const brand = '<div class="dc-brand"><img src="/assets/dial-icon.png" alt=""><span>Dialed1n</span></div>';
function dialog(kind, title) {
  const el = document.createElement('dialog');
  el.className = 'dc-dialog dc-' + kind; el.setAttribute('data-dm-keep',''); el.setAttribute('aria-label', title);
  document.body.append(el);
  return el;
}
export function openPicker({ uid, watchRoster, openAssistant }) {
  const existing = document.querySelector('.dc-picker');
  if (existing?.open) return;
  const host = window.parent === window ? window : window.parent;
  const el = dialog('picker', 'Call a new hire');
  el.innerHTML = '<div class="dc-pickbody"><button class="dc-back" aria-label="Back to DirectMe">' + icon('back') + '</button>' + brand +
    '<h2>Call</h2><div class="dc-tabs"><b>Manual</b>' + (openAssistant ? '<button type="button" class="dc-ai-on">AI</button>' : '<button disabled>AI receptionist <small>Coming soon</small></button>') + '</div>' +
    '<section class="dc-box"><h3><span class="dc-step">1</span> Select employee</h3><label class="dc-search">' + icon('search') +
    '<input type="search" aria-label="Search employees" placeholder="Type an employee name"></label><div class="dc-list" role="group" aria-label="Employees"></div></section>' +
    '<div class="dc-box dc-summary"><i>' + icon('phone') + '</i><div><strong></strong><small>Internet / Wi-Fi audio call</small></div></div>' +
    '<p class="dc-error" role="status" hidden></p><button class="dc-primary" disabled>Call</button></div>';
  const find = sel => el.querySelector(sel), list = find('.dc-list'), input = find('input');
  const action = find('.dc-primary'), message = find('.dc-error');
  let people = [], selected = '', loading = true, failed = false, unsubscribe = () => {};
  function render() {
    const query = input.value.trim().toLocaleLowerCase();
    const matches = people.filter(p => p.name.toLocaleLowerCase().includes(query));
    const person = people.find(p => p.id === selected);
    list.replaceChildren(); let group = '';
    matches.forEach(p => {
      const letter = p.name[0].toLocaleUpperCase();
      if (group !== letter) {
        const header = document.createElement('small'); header.className = 'dc-letter'; header.textContent = letter;
        list.append(header); group = letter;
      }
      const row = document.createElement('button'); row.className = 'dc-row';
      row.setAttribute('aria-pressed', String(p.id === selected));
      row.innerHTML = '<i></i><strong></strong><small></small><span aria-hidden="true">›</span>';
      row.querySelector('strong').textContent = p.name; row.querySelector('small').textContent = p.last;
      row.onclick = () => { selected = p.id; message.hidden = true; render(); list.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true }); };
      list.append(row);
    });
    if (!matches.length) list.textContent = loading ? 'Loading your team…' : failed ? 'Couldn’t load your team. Reopen Call to retry.' : query ? 'No employees match your search.' : 'No active new hires on your team yet.';
    find('.dc-summary strong').textContent = person ? 'Selected employee: ' + person.name : 'Choose a new hire';
    action.disabled = !person;
  }
  input.oninput = render;
  el.addEventListener('close', () => { unsubscribe(); el.remove(); }, { once: true });
  find('.dc-back').onclick = () => el.close();
  /* v46: the AI tab opens the voice assistant ("call Amanda", "text the 22 group…"). */
  const aiTab = find('.dc-ai-on');
  if (aiTab) aiTab.onclick = () => { el.close(); openAssistant(); };
  action.onclick = () => {
    const person = people.find(p => p.id === selected), desk = host.d1CallDesk;
    if (!person) return;
    if (!desk || desk.uid !== uid) { message.hidden = false; message.textContent = 'Your Hiring session is reconnecting. Reopen Call in a moment.'; return; }
    desk.start(person);
  };
  el.showModal(); render();
  unsubscribe = watchRoster(rows => {
    loading = false; failed = false;
    people = rows.filter(p => p.id !== uid && p.status !== 'disabled' && ['agent','employee'].includes(p.role))
      .map(p => ({ id:p.id, name:String(p.name || p.displayName || [p.firstName,p.lastName].filter(Boolean).join(' ') || p.email || 'Employee'), last:String(p.phone || '').replace(/\D/g,'').slice(-4) }))
      .sort((a,b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    render();
  }, () => { people=[]; loading=false; failed=true; render(); });
}
export function callWindow(name) {
  const el = dialog('overlay', 'DirectMe audio call');
  el.innerHTML = '<div class="dc-callcard">' + brand + '<div class="dc-subbrand">DirectMe</div>' +
    '<div class="dc-avatar"></div><h2></h2><div class="dc-status" role="status">' + icon('wifi') +
    '<span></span></div><p class="dc-detail" hidden></p><div class="dc-actions"></div>' +
    '<button class="dc-enable" hidden>Enable call audio</button><audio autoplay playsinline></audio></div>';
  el.querySelector('.dc-avatar').textContent = name.trim().split(/\s+/).slice(0,2).map(w=>w[0]).join('').toLocaleUpperCase();
  el.querySelector('h2').textContent = name;
  const actions = el.querySelector('.dc-actions'), detail = el.querySelector('.dc-detail');
  el.addEventListener('cancel', e => e.preventDefault()); el.showModal();
  const enable = el.querySelector('.dc-enable'), audio = el.querySelector('audio');
  async function play() { try { await audio.play(); enable.hidden = true; } catch { enable.hidden = false; } }
  enable.onclick = play;
  return {
    status(text, note = '') { el.querySelector('.dc-status span').textContent = text; detail.textContent = note; detail.hidden = !note; },
    buttons(items) {
      actions.replaceChildren();
      items.forEach(([label, style, symbol, click]) => {
        const button = document.createElement('button'); button.className = 'dc-action dc-' + style;
        button.innerHTML = '<i>' + (symbol ? icon(symbol) : '✓') + '</i><span></span>';
        button.querySelector('span').textContent = label; button.onclick = click; actions.append(button);
      });
    },
    remote(stream) { audio.srcObject = stream; play(); },
    stopAudio() { audio.pause(); audio.srcObject = null; enable.hidden = true; },
    close() { el.close(); el.remove(); }
  };
}
