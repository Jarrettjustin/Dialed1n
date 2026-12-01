import { randomUUID } from 'node:crypto';

export class CallError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
function requireThat(condition, status, message) {
  if (!condition) throw new CallError(status, message);
}
const staff = p => ['employer', 'manager', 'admin'].includes(p?.role);
const employee = p => ['agent', 'employee'].includes(p?.role);
const active = p => !!p?.teamId && p.status !== 'disabled';
const label = p => String(p.name || p.displayName || [p.firstName, p.lastName].filter(Boolean).join(' ') || p.email || 'Team member').slice(0, 160);
const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
const pending = c => ['preparing', 'ringing', 'connected'].includes(c?.state);
const live = (c, now) => pending(c) && expiry(c) > now;
function expiry(c) {
  return c.state === 'connected' ? Math.min(c.callerSeen, c.calleeSeen) + 105000 : c.until;
}
function audioSdp(s) {
  return typeof s === 'string' && s.length < 96000 && /^v=0\r?\n/.test(s)
    && /^m=audio /m.test(s) && !/^m=(?!audio )/m.test(s);
}
function view(c, uid, device, now) {
  const outgoing = uid === c.caller;
  const owned = (outgoing ? c.callerDevice : c.calleeDevice) === device;
  return { id: c.id, state: c.state, outgoing, owned,
    name: outgoing ? c.calleeName : c.callerName,
    remaining: Math.max(0, expiry(c) - now),
    ...(c.state === 'ringing' && !outgoing ? { offer: c.offer } : {}),
    ...(c.state === 'connected' && outgoing && owned ? { answer: c.answer } : {})
  };
}

// The private slots are bounded to two per call (one per user). The only data
// placed in a readable roster profile is an opaque change notification.
export async function performCall(db, uid, b, clock = Date.now) {
  requireThat(b && uuid(b.device), 400, 'Reload the page and try again.');
  const users = db.collection('users'), slots = db.collection('hiringManualCallSlots');
  const mine = users.doc(uid), slot = slots.doc(uid);
  return db.runTransaction(async tx => {
    const now = clock();
    const me = (await tx.get(mine)).data();
    requireThat(active(me) && (staff(me) || employee(me)), 403, 'An active Hiring team account is required.');
    const old = (await tx.get(slot)).data();
    if (b.op === 'prepare') {
      requireThat(staff(me), 403, 'Only a manager can call a new hire.');
      requireThat(uuid(b.id) && typeof b.target === 'string' && b.target.length <= 128 && b.target && !b.target.includes('/') && b.target !== uid, 400, 'Select an employee to call.');
      const target = (await tx.get(users.doc(b.target))).data();
      requireThat(active(target) && employee(target) && target.teamId === me.teamId, 403, 'This employee is unavailable on your team.');
      if (old?.id === b.id && old.callerDevice === b.device && old.callee === b.target && live(old, now)) return view(old, uid, b.device, now);
      const other = (await tx.get(slots.doc(b.target))).data();
      requireThat(!live(old, now), 409, 'You already have a call in progress.');
      requireThat(!live(other, now), 409, 'This employee is on another call.');
      const call = { id: b.id, state: 'preparing', team: me.teamId, caller: uid, callee: b.target,
        callerName: label(me), calleeName: label(target), callerDevice: b.device, calleeDevice: '',
        until: now + 40000, callerSeen: now, calleeSeen: now };
      tx.set(slot, call); tx.set(slots.doc(b.target), call);
      return view(call, uid, b.device, now);
    }
    if (b.op !== 'state') requireThat(uuid(b.id) && old?.id === b.id, 409, 'This call has already ended.');
    if (!old || old.team !== me.teamId) return null;
    const outgoing = uid === old.caller;
    const otherUid = outgoing ? old.callee : old.caller;
    const partner = (await tx.get(users.doc(otherUid))).data();
    if (!active(partner) || partner.teamId !== old.team || !staff(outgoing ? me : partner) || !employee(outgoing ? partner : me)) {
      if (b.op === 'state') return null;
      throw new CallError(403, 'This call is no longer available.');
    }
    if (!pending(old)) {
      if (b.op === 'state' || b.op === 'end') return view(old, uid, b.device, now);
      throw new CallError(409, 'This call has already ended.');
    }
    const peerSlot = slots.doc(otherUid);
    const peer = (await tx.get(peerSlot)).data();
    if (peer?.id !== old.id) {
      if (b.op === 'state') return null;
      throw new CallError(409, 'This call has already ended.');
    }
    const c = { ...old };
    const owned = (outgoing ? c.callerDevice : c.calleeDevice) === b.device;
    function save(wake) {
      tx.set(slot, c); tx.set(peerSlot, c);
      if (wake) {
        const mark = { d1CallWake: randomUUID() };
        tx.update(mine, mark); tx.update(users.doc(otherUid), mark);
      }
    }
    function finish(state) {
      c.state = state;
      delete c.offer; delete c.answer;
      save(true);
    }
    if (!live(c, now)) {
      finish(c.state === 'ringing' ? 'missed' : 'ended');
      return view(c, uid, b.device, now);
    }
    switch (b.op) {
      case 'state':
        if (c.state === 'connected' && owned) {
          const key = outgoing ? 'callerSeen' : 'calleeSeen';
          if (now - c[key] >= 15000) { c[key] = now; save(false); }
        }
        break;
      case 'ice':
        requireThat((owned && outgoing && c.state === 'preparing') || (!outgoing && c.state === 'ringing'), 409, 'This call is no longer available.');
        break;
      case 'ring':
        requireThat(outgoing && owned && c.state === 'preparing' && audioSdp(b.sdp), 409, 'Unable to start this audio call.');
        c.state = 'ringing'; c.offer = b.sdp; c.until = now + 55000;
        save(true); break;
      case 'answer':
        requireThat(!outgoing && c.state === 'ringing' && audioSdp(b.sdp), 409, 'This call was answered elsewhere or has ended.');
        c.calleeDevice = b.device; c.answer = b.sdp; delete c.offer;
        c.state = 'connected'; c.callerSeen = c.calleeSeen = now;
        save(true); break;
      case 'end':
        requireThat(owned || (!outgoing && c.state === 'ringing'), 409, 'This call is open on another device.');
        finish(!outgoing && c.state === 'ringing' && b.reason === 'declined' ? 'declined' : b.reason === 'failed' ? 'failed' : 'ended');
        break;
      default: throw new CallError(400, 'Unknown call action.');
    }
    return view(c, uid, b.device, now);
  });
}

export async function iceServers(env, fetcher = fetch) {
  const sid = env.TWILIO_ACCOUNT_SID, secret = env.TWILIO_AUTH_TOKEN;
  if (!sid && !secret) return [{ urls: 'stun:stun.l.google.com:19302' }];
  requireThat(/^AC[\da-f]{32}$/i.test(sid || '') && secret, 503, 'The Wi-Fi call relay needs its Twilio credentials checked.');
  const response = await fetcher('https://api.twilio.com/2010-04-01/Accounts/' + sid + '/Tokens.json', {
    method: 'POST', headers: { Authorization: 'Basic ' + Buffer.from(sid + ':' + secret).toString('base64'),
      'Content-Type': 'application/x-www-form-urlencoded' }, body: 'Ttl=14400', signal: AbortSignal.timeout(7000)
  });
  requireThat(response.ok, 503, 'The Wi-Fi call relay is unavailable. Check the Twilio settings and retry.');
  const data = await response.json();
  const servers = (data.ice_servers || []).map(({ urls, url, username, credential }) => ({
    urls: urls || url, ...(username && { username, credential })
  })).filter(s => /^turns?:|^stuns?:/.test(s.urls));
  requireThat(servers.some(s => /^turns?:/.test(s.urls)), 503, 'The Wi-Fi call relay did not return a TURN server.');
  return servers;
}
