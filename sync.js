// Live sharing between two logins using Firebase. Each entry is its own document.
const cfg = window.FIREBASE_CONFIG, V = 'https://www.gstatic.com/firebasejs/13.5.0/firebase-';
const LOCAL = ['mode', 'accent', 'bg']; // appearance stays per device
let status = 'Not set up: fill in config.js', user = null;
const pill = document.body.appendChild(document.createElement('div'));
pill.style.cssText = 'position:fixed;top:6px;right:8px;font-size:12px;padding:3px 10px;border-radius:99px;background:var(--card);border:1px solid var(--line);z-index:6';
const say = m => { status = m; pill.textContent = m; redraw(); };
const redraw = () => { if (!document.activeElement?.closest('#main input,#main select')) draw(); };

window.syncPanel = () => !cfg?.apiKey ? `<p><small>${status}</small></p>` : user
  ? `<p><small>${status}. Signed in as ${esc(user.email)}</small></p><button class="btn ghost" id="so">Sign out</button>`
  : `<p><small>${status}</small></p><label>Email<input type="email" id="se" style="text-transform:none"></label><label>Password<input type="password" id="sp" style="text-transform:none"></label><button class="btn" id="si">Sign in</button>`;

async function init() {
  const [A, U, F] = await Promise.all(['app', 'auth', 'firestore'].map(n => import(V + n + '.js')));
  const app = A.initializeApp(cfg), auth = U.getAuth(app);
  const db = F.initializeFirestore(app, { localCache: F.persistentLocalCache() });
  let stops = [], ready = false, last = {};

  const stable = v => JSON.stringify(v, (k, o) => o && typeof o === 'object' && !Array.isArray(o)
    ? Object.fromEntries(Object.keys(o).sort().map(i => [i, o[i]])) : o);
  const fail = e => say(e.code === 'permission-denied' ? 'Access refused: check the rules' : 'Could not sync');

  function flat() {
    const m = {};
    for (const f in D.set) if (!LOCAL.includes(f)) m['set|' + f] = D.set[f];
    for (const k in D.saved) for (const w in D.saved[k]) m['saved|' + k + '|' + w] = D.saved[k][w];
    for (const k in M) D[k].forEach((x, i) => { x.n ??= Date.now() * 1000 + i; m[k + '|' + x.id] = x; });
    return m;
  }
  function apply(key, v) {
    const [a, b, c] = key.split('|');
    if (a === 'set') D.set[b] = v ?? '';
    else if (a === 'saved') (D.saved[b] ??= {})[c] = v ?? '';
    else if (M[a]) {
      const i = D[a].findIndex(x => x.id === b);
      if (v === undefined) { if (i >= 0) D[a].splice(i, 1); }
      else if (i < 0) D[a].push({ ...v });
      else { for (const f in D[a][i]) delete D[a][i][f]; Object.assign(D[a][i], v); } // keep the same object for open forms
    }
    if (v === undefined) delete last[key]; else last[key] = stable(v);
  }
  const refresh = () => {
    for (const k in M) D[k].sort((x, y) => (x.n || 0) - (y.n || 0));
    try { localStorage.setItem(KEY, JSON.stringify(D)); } catch (e) {}
    theme(); applyMajlis(); redraw();
  };
  const sendFile = (k, v) => (v ? F.setDoc(F.doc(db, 'files', k), { d: v }) : F.deleteDoc(F.doc(db, 'files', k))).catch(fail);

  window.onSave = () => {
    if (!ready) return;
    const cur = flat();
    for (const key in cur) {
      const s = stable(cur[key]);
      if (s !== last[key]) { last[key] = s; F.setDoc(F.doc(db, 'wedding', key), { v: JSON.parse(s) }).catch(fail); }
    }
    for (const key in last) if (!(key in cur)) { delete last[key]; F.deleteDoc(F.doc(db, 'wedding', key)).catch(fail); }
  };
  window.onFile = (k, v) => { if (ready) sendFile(k, v); };

  function stop() { stops.forEach(s => s()); stops = []; ready = false; last = {}; }
  function start() {
    const joinedKey = 'wedding-joined-' + cfg.projectId;
    let first = true;
    say('Connecting');
    stops.push(F.onSnapshot(F.collection(db, 'wedding'), { includeMetadataChanges: true }, snap => {
      const joined = localStorage.getItem(joinedKey);
      if (first) {
        // wait for the server, unless this device joined before and has a cached copy
        if (snap.metadata.fromCache && !(joined && snap.size)) return say('Waiting for internet');
        first = false;
        if (snap.empty) {
          if (!confirm('No shared plan yet. Upload the plan on this device for both of you?')) { U.signOut(auth); return; }
          ready = true; onSave();
          for (const k in FILES) sendFile(k, FILES[k]);
        } else {
          if (!joined && !confirm('Join the shared plan? It replaces the plan on this device.')) { U.signOut(auth); return; }
          for (const k in M) D[k] = [];
          D.saved = {};
          snap.forEach(d => apply(d.id, d.data().v));
          ready = true; refresh();
        }
        localStorage.setItem(joinedKey, '1');
        watchFiles();
      } else {
        const changes = snap.docChanges();
        changes.forEach(c => apply(c.doc.id, c.type === 'removed' ? undefined : c.doc.data().v));
        if (changes.length) refresh();
      }
      const s = snap.metadata.hasPendingWrites ? 'Saving' : snap.metadata.fromCache ? 'Offline' : 'Synced';
      if (s !== status) say(s);
    }, fail));
  }
  function watchFiles() {
    stops.push(F.onSnapshot(F.collection(db, 'files'), snap => {
      snap.docChanges().forEach(c => {
        const k = c.doc.id, v = c.doc.data().d;
        try {
          if (c.type === 'removed') { delete FILES[k]; store().delete(k); }
          else if (okFile(v)) { FILES[k] = v; store().put(v, k); }
        } catch (e) {}
      });
      redraw();
    }, fail));
  }

  document.addEventListener('click', e => {
    if (e.target.id === 'si') U.signInWithEmailAndPassword(auth, $('#se').value.trim(), $('#sp').value).catch(() => toast('Sign in failed. Check email and password.'));
    if (e.target.id === 'so') U.signOut(auth);
  });
  U.onAuthStateChanged(auth, u => { stop(); user = u; if (u) start(); else say('Not signed in'); });
}
if (cfg?.apiKey) init().catch(() => say('Sharing could not load'));
