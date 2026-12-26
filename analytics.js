// Optional usage reporting. The payload never contains recording contents or names.
const fpAnalytics = (() => {
  'use strict';
  const endpoint = 'https://analytics.lex-kravitz.workers.dev/';
  const choiceKey = 'fpviz-analytics-choice-v1', visitorKey = 'fpviz-analytics-visitor-v1';
  let visitor = null, session = null, visited = false, generation = 0, optedOut = false;
  const seen = {import: new Set(), analysis: new Set()};
  const read = key => localStorage.getItem(key);
  const write = (key,value) => { try { localStorage.setItem(key,value); return true; } catch { return false; } };
  const remove = key => { try { localStorage.removeItem(key); } catch {} };
  const privacySignal = () => navigator.globalPrivacyControl === true || navigator.doNotTrack === '1' || window.doNotTrack === '1';
  const hosted = () => location.origin === 'https://kravitzlab.github.io' && location.pathname.startsWith('/FPViz/');
  const enabled = () => {
    try { return !optedOut && hosted() && !privacySignal() && read(choiceKey) !== 'no'; }
    catch { return false; }
  };
  function ids() {
    if (!visitor) {
      visitor = read(visitorKey);
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(visitor || '')) {
        visitor = crypto.randomUUID();
        if (!write(visitorKey,visitor)) { visitor = null; return false; }
      }
    }
    if (!session) session = crypto.randomUUID();
    return true;
  }
  function send(event,recordings=0,recording_hours=0) {
    if (!enabled()) return;
    try {
      if (!ids()) return;
      const version = document.getElementById('appVersion').textContent.match(/\d+\.\d+\.\d+/)?.[0];
      if (!version) return;
      const payload = {app:'FPViz',version,event,event_id:crypto.randomUUID(),visitor_id:visitor,session_id:session,
        recordings,recording_hours,session_type:null};
      const epoch = generation;
      setTimeout(() => {
        if (epoch !== generation || !enabled()) return;
        try { fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify(payload),credentials:'omit',referrerPolicy:'no-referrer',keepalive:true}).catch(()=>{}); } catch {}
      },0);
    } catch {}
  }
  function visit() {
    if (!enabled() || visited) return;
    visited = true;
    send('visit');
  }
  // Local file metadata is used only to avoid counting the same file repeatedly
  // during a page session, including when opening a batch row for inspection.
  function record(event,photo,info) {
    if (!enabled() || photo?.demo || !photo?.file || !info || !Object.hasOwn(seen,event)) return;
    try {
      const file = photo.file;
      const key = JSON.stringify([photo.path, file.name, file.size, file.lastModified]);
      if (seen[event].has(key)) return;
      seen[event].add(key);
      visit();
      const seconds = Number.isFinite(info.n) && Number.isFinite(info.rate) && info.rate > 0
        ? Math.max(0,info.n / info.rate) : 0;
      send(event,1,Math.round(seconds / 36) / 100);
    } catch {}
  }
  function refresh() {
    const cb = document.getElementById('analyticsConsent'), status = document.getElementById('analyticsStatus');
    cb.checked = enabled();
    cb.disabled = !hosted() || privacySignal();
    status.textContent = privacySignal() ? 'Off: your browser requests privacy.' : !hosted()
      ? 'Off: reporting runs only on the hosted FPViz site.' : cb.checked ? 'On · optional' : 'Off';
  }
  function init() {
    const cb = document.getElementById('analyticsConsent');
    document.getElementById('openUsage').onclick = () => {
      refresh();
      document.getElementById('usageDialog').showModal();
    };
    if (privacySignal()) remove(visitorKey);
    cb.onchange = () => {
      if (cb.checked && !privacySignal() && hosted()) {
        if (write(choiceKey,'yes')) { optedOut = false; visit(); }
      } else {
        optedOut = true; write(choiceKey,'no'); remove(visitorKey);
        generation++; visitor = session = null; visited = false;
        seen.import.clear(); seen.analysis.clear();
      }
      refresh();
    };
    refresh();
    visit();
  }
  init();
  return {record};
})();
