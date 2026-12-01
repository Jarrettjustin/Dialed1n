/* Minimal in-memory Firestore (Admin SDK shape) for the v46 usage and
   assistant tests: doc/collection/subcollection, set (merge), get, where,
   select, getAll, batch, and the FieldValue sentinels we use. */
const SENT = Symbol('sentinel');
export const FieldValue = {
  increment: n => ({ [SENT]: 'inc', n }),
  serverTimestamp: () => ({ [SENT]: 'ts' }),
  arrayUnion: (...v) => ({ [SENT]: 'union', v }),
  delete: () => ({ [SENT]: 'del' })
};
const isObj = v => v && typeof v === 'object' && !Array.isArray(v) && !v[SENT];

function apply(target, src, merge) {
  const out = merge ? { ...(target || {}) } : {};
  for (const [k, v] of Object.entries(src)) {
    if (v && v[SENT] === 'inc') out[k] = (typeof out[k] === 'number' ? out[k] : 0) + v.n;
    else if (v && v[SENT] === 'ts') out[k] = { seconds: Math.floor(Date.now() / 1000), nanoseconds: 0 };
    else if (v && v[SENT] === 'union') out[k] = [...new Set([...(Array.isArray(out[k]) ? out[k] : []), ...v.v])];
    else if (v && v[SENT] === 'del') delete out[k];
    else if (isObj(v) && merge) out[k] = apply(out[k], v, true);
    else if (isObj(v)) out[k] = apply({}, v, false);
    else out[k] = v;
  }
  return out;
}

let autoId = 0;
export function fakeDb(seed = {}) {
  const data = new Map(Object.entries(seed).map(([k, v]) => [k, structuredClone(v)]));
  const snap = (path, d) => ({ id: path.split('/').pop(), exists: d !== undefined, data: () => (d === undefined ? undefined : structuredClone(d)), ref: docRef(path) });
  function docRef(path) {
    return {
      id: path.split('/').pop(), path,
      get: async () => snap(path, data.get(path)),
      set: async (v, o) => { data.set(path, apply(data.get(path), v, !!(o && o.merge))); },
      collection: name => colRef(path + '/' + name)
    };
  }
  function query(path, filters, fields) {
    return {
      where: (f, op, v) => query(path, [...filters, [f, op, v]], fields),
      select: (...f) => query(path, filters, f),
      get: async () => {
        const depth = path.split('/').length + 1;
        const docs = [...data.entries()]
          .filter(([k]) => k.startsWith(path + '/') && k.split('/').length === depth)
          .filter(([, v]) => filters.every(([f, op, val]) => op === '==' && v[f] === val))
          .map(([k, v]) => snap(k, fields ? Object.fromEntries(fields.filter(f => f in v).map(f => [f, v[f]])) : v));
        return { docs, size: docs.length, empty: !docs.length };
      }
    };
  }
  function colRef(path) {
    return Object.assign(query(path, [], null), { doc: id => docRef(path + '/' + (id || ('auto' + (++autoId)))) });
  }
  const db = {
    FieldValue, data,
    collection: name => colRef(name),
    getAll: async (...refs) => refs.map(r => snap(r.path, data.get(r.path))),
    batch() {
      const ops = [];
      return {
        set: (ref, v, o) => { ops.push([ref.path, v, !!(o && o.merge)]); },
        commit: async () => { for (const [p, v, m] of ops) data.set(p, apply(data.get(p), v, m)); }
      };
    }
  };
  return db;
}
export const fakeAuth = tokens => ({ verifyIdToken: async t => { if (!tokens[t]) throw new Error('bad token'); return { uid: tokens[t] }; } });
