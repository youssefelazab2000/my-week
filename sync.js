// Optional sync through your own Firebase project. Does nothing until config.js is filled in.
(function () {
  const cfg = window.FIREBASE_CONFIG;
  if (!cfg || !cfg.apiKey) return;
  const V = 'https://www.gstatic.com/firebasejs/13.5.1/';
  let fb, user = null, stop, state = 'Connecting…', loading, pushing = false, again = false;
  const refresh = () => App.settingsIfOpen();
  const say = t => { state = t; refresh(); };

  async function load() {
    if (fb) return;
    loading ||= (async () => {
      const [a, au, fs] = await Promise.all(['firebase-app.js','firebase-auth.js','firebase-firestore.js'].map(f => import(V + f)));
      const app = a.initializeApp(cfg);
      fb = { ...au, ...fs, auth: au.getAuth(app), db: fs.getFirestore(app) };
      fb.onAuthStateChanged(fb.auth, u => {
        user = u; stop?.(); stop = null;
        if (!u) return say('Sign in to sync between your devices');
        say('Syncing…');
        stop = fb.onSnapshot(fb.collection(fb.db, 'users', u.uid, 'items'),
          snap => { App.merge(snap.docs.map(d => d.data())); say(`Synced as ${u.email}`); push(); },
          () => say('Sync was refused. Check the database rules.'));
      });
    })().catch(e => { loading = null; say('Offline. Changes will sync later.'); throw e; });
    await loading;
  }

  async function push() {
    if (pushing) { again = true; return; }
    if (!user || !navigator.onLine) return;
    pushing = true;
    try {
      for (const id of [...App.dirty]) {
        const mine = App.items[id];
        if (!mine) { App.dirty.delete(id); continue; }
        const ref = fb.doc(fb.db, 'users', user.uid, 'items', id);
        let theirs = null;
        await fb.runTransaction(fb.db, async tx => {
          const snap = await tx.get(ref);
          theirs = snap.exists() ? snap.data() : null;
          if (!theirs || (mine.updatedAt || 0) > (theirs.updatedAt || 0)) { tx.set(ref, mine); theirs = null; }
        });
        if (App.items[id] === mine) App.dirty.delete(id);
        if (theirs) App.merge([theirs]);
      }
      App.persist();
    } catch (e) { say('Could not sync yet. Changes are saved on this device.'); }
    pushing = false;
    if (again) { again = false; push(); }
  }

  window.Sync = {
    push,
    status: () => ({ text: state, button: !fb ? null : user ? 'Sign out of sync' : 'Sign in with Google' }),
    toggle: () => user ? fb.signOut(fb.auth)
      : fb.signInWithPopup(fb.auth, new fb.GoogleAuthProvider()).catch(e => say('Sign-in did not finish (' + e.code + ')'))
  };
  addEventListener('online', () => load().then(push).catch(() => {}));
  load().catch(() => {});
})();
