/* Object Lens — phone camera object identifier with your own object library.
 * Built-in detection: COCO-SSD (80 everyday object types).
 * Your own objects: MobileNet image embeddings + nearest-neighbour matching,
 * taught from photos you take. Everything is stored on the phone (IndexedDB).
 */
{
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

const COCO = ['person','bicycle','car','motorcycle','airplane','bus','train','truck','boat','traffic light','fire hydrant','stop sign','parking meter','bench','bird','cat','dog','horse','sheep','cow','elephant','bear','zebra','giraffe','backpack','umbrella','handbag','tie','suitcase','frisbee','skis','snowboard','sports ball','kite','baseball bat','baseball glove','skateboard','surfboard','tennis racket','bottle','wine glass','cup','fork','knife','spoon','bowl','banana','apple','sandwich','orange','broccoli','carrot','hot dog','pizza','donut','cake','chair','couch','potted plant','bed','dining table','toilet','tv','laptop','mouse','remote','keyboard','cell phone','microwave','oven','toaster','sink','refrigerator','book','clock','vase','scissors','teddy bear','hair drier','toothbrush'];

/* ---------- settings ---------- */
const store = {
  get(k, d) { try { const v = localStorage.getItem('ol.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('ol.' + k, JSON.stringify(v)); } catch {} }
};
const settings = {
  threshold: store.get('threshold', 0.8),
  speak: store.get('speak', false),
  everyday: store.get('everyday', false),   // also label the built-in detector's 80 everyday things
  facing: store.get('facing', 'environment'),
  scan: store.get('scan', true),
  geo: store.get('geo', true),
  nearOnly: store.get('nearOnly', true),
};
const saveSetting = (k, v) => { settings[k] = v; store.set(k, v); };

/* ---------- database (IndexedDB) ---------- */
let dbp;
const db = () => dbp ||= new Promise((res, rej) => {
  const r = indexedDB.open('objectlens', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('objects', { keyPath: 'id' });
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});
const tx = async (mode, fn) => {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction('objects', mode), s = t.objectStore('objects');
    const out = fn(s);
    t.oncomplete = () => res(out && 'result' in out ? out.result : undefined);
    t.onerror = () => rej(t.error);
  });
};
const dbAll = () => tx('readonly', s => s.getAll());
const dbPut = o => tx('readwrite', s => s.put(o));
const dbDel = id => tx('readwrite', s => s.delete(id));

let objects = [];            // in-memory copy of the library
async function reload() {
  try { objects = await dbAll(); } catch (e) { objects = []; toast('Storage unavailable: ' + e.message); }
  objects.sort((a, b) => (b.updated || 0) - (a.updated || 0));
  $('#libCount').textContent = objects.length ? `(${objects.length})` : '';
}

/* ---------- toast ---------- */
let toastT;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, 2200);
}

/* ---------- views ---------- */
let view = 'cam';
function go(v) {
  view = v;
  document.querySelectorAll('.view').forEach(e => e.classList.toggle('active', e.id === v));
  if (v === 'lib') renderList();
  if (v === 'cam') { tracks.clear(); resetMotion(); if (sel?.live) clearSel(); else { identify(); renderPop(); } loop(); }
  else $('#pop').hidden = true;
}
document.querySelectorAll('[data-go]').forEach(b => b.onclick = () => go(b.dataset.go));

/* ---------- location (GPS) & compass ----------
 * Each object remembers where it was when you saved it, taught it photos, or pinned it.
 * Phone GPS is typically good to about 3–10 m outdoors and 5–20 m indoors: enough to tell
 * areas and rooms apart, not two parts mounted next to each other.
 */
let here = null, geoWatch = null, geoErr = '', heading = null, pinBuf = null;
const rad = d => d * Math.PI / 180, deg = r => r * 180 / Math.PI;
function distM(a, b) {
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(h)));
}
function bearingTo(a, b) {
  const y = Math.sin(rad(b.lon - a.lon)) * Math.cos(rad(b.lat));
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lon - a.lon));
  return (deg(Math.atan2(y, x)) + 360) % 360;
}
// a phone standing still may not send new readings, so the last fix stays valid while GPS is being watched
const fresh = () => settings.geo && here && (geoWatch != null && !geoErr || Date.now() - here.t < 60000) ? here : null;
const fixNow = () => { const h = fresh(); return h ? { lat: h.lat, lon: h.lon, acc: Math.round(h.acc * 10) / 10, t: h.t } : null; };
const fmtDist = m => m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`;
const fmtWhen = t => new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const PIN = '<svg class="pin" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22s7-6.4 7-12a7 7 0 1 0-14 0c0 5.6 7 12 7 12z"/><circle cx="12" cy="10" r="2.6"/></svg>';
const ARROW = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l6 16-6-4-6 4z"/></svg>';

// average several readings, trusting accurate ones more
function meanLoc(list) {
  const pts = list.filter(p => p && isFinite(p.lat) && isFinite(p.acc));
  if (!pts.length) return null;
  let w = 0, lat = 0, lon = 0;
  for (const p of pts) { const k = 1 / Math.max(1, p.acc) ** 2; w += k; lat += p.lat * k; lon += p.lon * k; }
  return { lat: lat / w, lon: lon / w, acc: Math.max(3, Math.round(Math.min(...pts.map(p => p.acc)) * 10) / 10), t: Math.max(...pts.map(p => p.t || 0)) };
}
// an object's location comes from where its photos were taken, unless you pinned it by hand
function refreshLoc(o) {
  if (o.loc?.pinned) return;
  const l = meanLoc((o.samples || []).map(s => s.loc));
  if (l) o.loc = l;
}
// objects that could be here: far-away ones are skipped, so an identical part elsewhere can't be confused with this one
function nearHere(o) {
  const h = fresh();
  if (!settings.nearOnly || !h || !o.loc) return true;
  return distM(h, o.loc) <= o.loc.acc + h.acc + 30;
}
function locText(o) {
  if (!o.loc) return '';
  const h = fresh(), d = h && distM(h, o.loc);
  return `Saved location ±${Math.round(o.loc.acc)} m` + (h ? ` · ${d <= Math.max(4, (h.acc + o.loc.acc) * 0.6) ? 'right here' : fmtDist(d) + ' from you'}` : '');
}

function startGeo() {
  if (!settings.geo) return updateGeoChip();
  if (!navigator.geolocation) { geoErr = 'No GPS in this browser'; return updateGeoChip(); }
  if (geoWatch != null) return;
  geoWatch = navigator.geolocation.watchPosition(p => {
    here = { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, t: Date.now() };
    geoErr = ''; updateGeoChip();
    if (pinBuf) pinBuf.push(here);
  }, e => {
    geoErr = e.code === 1 ? 'Location blocked' : 'No GPS signal';
    if (e.code === 1) stopGeo();
    updateGeoChip();
  }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 30000 });
}
function stopGeo() { if (geoWatch != null) navigator.geolocation.clearWatch(geoWatch); geoWatch = null; }
setInterval(updateGeoChip, 2000);
const nearbyList = () => { const h = fresh(); return h ? objects.filter(o => o.loc).map(o => ({ o, d: distM(h, o.loc), b: bearingTo(h, o.loc) })).sort((a, b) => a.d - b.d) : []; };
function updateGeoChip() {
  const c = $('#geoChip'); if (!c) return;
  c.hidden = !settings.geo;
  if (!settings.geo) return;
  const h = fresh(), n = nearbyList().filter(r => r.d <= Math.max(50, (h?.acc || 0) * 3)).length;
  const txt = h ? `±${Math.round(h.acc)} m${n ? ` · ${n} nearby` : ''}` : geoErr || 'Finding GPS…';
  const cls = 'chip geo ' + (!h ? 'bad' : h.acc <= 10 ? 'good' : h.acc <= 25 ? 'fair' : 'bad');
  if (c._t !== txt) { c.innerHTML = PIN + `<span>${esc(txt)}</span>`; c._t = txt; }
  if (c.className !== cls) c.className = cls;
}

// compass: which way the back camera is pointing (degrees clockwise from north)
function cameraHeading(a, b, g) {
  a = rad(a); b = rad(b); g = rad(g);
  const x = -Math.cos(a) * Math.sin(g) - Math.sin(a) * Math.sin(b) * Math.cos(g);
  const y = -Math.sin(a) * Math.sin(g) + Math.cos(a) * Math.sin(b) * Math.cos(g);
  if (Math.hypot(x, y) < 0.35) return (360 - deg(a)) % 360;   // phone lying flat: use the top edge
  return (deg(Math.atan2(x, y)) + 360) % 360;
}
function onOrient(e) {
  let h = null;
  if (typeof e.webkitCompassHeading === 'number') h = e.webkitCompassHeading;           // iPhone
  else if ((e.absolute || e.type === 'deviceorientationabsolute') && e.alpha != null) h = cameraHeading(e.alpha, e.beta || 0, e.gamma || 0);
  if (h == null || isNaN(h)) return;
  if (heading == null) heading = h;
  else { const d = ((h - heading + 540) % 360) - 180; heading = (heading + d * 0.25 + 360) % 360; }
}
let compassOn = false, compassAsked = false;
function startCompass(fromTap) {
  if (!compassOn) {
    compassOn = true;
    addEventListener('deviceorientationabsolute', onOrient);   // Android (only true-north readings are used)
    addEventListener('deviceorientation', onOrient);           // iPhone (webkitCompassHeading)
  }
  // iPhone only sends compass readings after asking, and the question must come from a tap
  if (fromTap && heading == null && !compassAsked && typeof DeviceOrientationEvent !== 'undefined' &&
      typeof DeviceOrientationEvent.requestPermission === 'function') {
    compassAsked = true;
    DeviceOrientationEvent.requestPermission().catch(() => {});
  }
}

/* nearby list & find mode */
let findId = null;
function openNearby() {
  startCompass(true);
  const h = fresh();
  if (!settings.geo) return openSheet('<h3>Nearby</h3><p>Location is turned off. Turn it on in Library → Settings.</p>');
  if (!h) return openSheet(`<h3>Nearby</h3><p>${esc(geoErr || 'Waiting for a GPS fix… Being near a window helps.')}</p>`);
  const list = nearbyList().slice(0, 50);
  openSheet(`<h3>Nearby</h3><p class="muted">Your position ±${Math.round(h.acc)} m. Distances are approximate. Tap one to be guided to it.</p>` +
    (list.length ? `<ul class="near">${list.map(r => `<li><button data-a="f${esc(r.o.id)}">
      <span class="arr" data-b="${r.b.toFixed(1)}">${ARROW}</span>
      <span class="t"><b>${esc(r.o.name)}</b><small>${esc([r.o.num, r.o.type].filter(Boolean).join(' · ') || r.o.desc || '')}</small></span>
      <span class="d">${fmtDist(r.d)}</span></button></li>`).join('')}</ul>`
      : '<p>None of your objects has a location yet. Objects get one when you save them or add photos on the camera with location on.</p>'),
    Object.fromEntries(list.map(r => ['f' + r.o.id, () => startFind(r.o.id)])));
}
function startFind(id) { findId = id; $('#find').hidden = false; if (view !== 'cam') go('cam'); }
function stopFind() { findId = null; $('#find').hidden = true; }
$('#findStop').onclick = stopFind;
$('#geoChip').onclick = openNearby;
// keep the nearby arrows and the find arrow pointing the right way (called every frame)
function updateGeoUI() {
  if (!$('#sheet').hidden) for (const a of document.querySelectorAll('#sheet .arr')) {
    a.style.visibility = heading == null ? 'hidden' : '';
    if (heading != null) a.style.transform = `rotate(${(+a.dataset.b - heading).toFixed(0)}deg)`;
  }
  if (!findId) return;
  const o = objects.find(x => x.id === findId);
  if (!o?.loc) return stopFind();
  const h = fresh(), inView = tracks.get(o.id)?.confirmed;
  let main, sub = '', rot = null;
  if (inView) main = 'In view ✓';
  else if (!h) main = geoErr || 'Waiting for GPS…';
  else {
    const d = distM(h, o.loc), close = d <= Math.max(4, (h.acc + o.loc.acc) * 0.6);
    main = close ? 'You’re there — look around' : `${fmtDist(d)} away`;
    sub = `±${Math.round(h.acc + o.loc.acc)} m` + (heading == null ? ' · no compass' : '');
    if (!close && heading != null) rot = bearingTo(h, o.loc) - heading;
  }
  const html = `<b>${esc(o.name)}${o.num ? ' · ' + esc(o.num) : ''}</b><span>${esc(main)}</span>${sub ? `<small>${esc(sub)}</small>` : ''}`;
  const t = $('#findText'); if (t._h !== html) { t.innerHTML = html; t._h = html; }
  const a = $('#findArrow');
  a.style.visibility = rot == null ? 'hidden' : '';
  if (rot != null) a.style.transform = `rotate(${rot.toFixed(0)}deg)`;
}

/* ---------- camera & geometry ---------- */
const ACC = '#ff6b4a';
const stage = $('#stage'), video = $('#video'), overlay = $('#overlay'), octx = overlay.getContext('2d');
const isMirror = () => settings.facing === 'user';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const pct = s => Math.round(s * 100) + '%';
let stream;
async function startCamera() {
  if (!window.isSecureContext) { setStatus('Camera needs HTTPS (or localhost)'); return; }
  if (!navigator.mediaDevices?.getUserMedia) { setStatus('This browser has no camera access'); return; }
  stream?.getTracks().forEach(t => t.stop());
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: settings.facing }, width: { ideal: 1280 }, height: { ideal: 720 } }
    });
    video.srcObject = stream;
    await video.play().catch(() => {});
    video.style.transform = isMirror() ? 'scaleX(-1)' : '';
  } catch (e) {
    setStatus(e.name === 'NotAllowedError' ? 'Camera permission denied' : 'Camera error: ' + e.message);
  }
}
$('#btnFlip').onclick = () => { unfreeze(); tracks.clear(); resetMotion(); saveSetting('facing', isMirror() ? 'environment' : 'user'); startCamera(); };
const setStatus = s => { const el = $('#status'); if (el.textContent !== s) el.textContent = s; };

// Everything is computed in video-pixel space; these map to/from the screen (object-fit: cover, mirrored selfie view).
function fit() {
  const cw = overlay.clientWidth, ch = overlay.clientHeight, vw = video.videoWidth, vh = video.videoHeight;
  const s = Math.max(cw / vw, ch / vh);
  return { s, ox: (cw - vw * s) / 2, oy: (ch - vh * s) / 2, cw, ch, vw, vh };
}
function toScreen(x, y) { const f = fit(), sx = x * f.s + f.ox; return [isMirror() ? f.cw - sx : sx, y * f.s + f.oy]; }
function rectToScreen(r) { const [a, b] = toScreen(r.x, r.y), [c, d] = toScreen(r.x + r.w, r.y + r.h); return { x: Math.min(a, c), y: b, w: Math.abs(c - a), h: d - b }; }
function fromScreen(sx, sy) { const f = fit(); if (isMirror()) sx = f.cw - sx; return [(sx - f.ox) / f.s, (sy - f.oy) / f.s]; }
function visibleRect() {
  const f = fit(), x = Math.max(0, -f.ox / f.s), y = Math.max(0, -f.oy / f.s);
  return { x, y, w: Math.min(f.vw - x, f.cw / f.s), h: Math.min(f.vh - y, f.ch / f.s) };
}
const pad = (r, k) => ({ x: r.x - r.w * k, y: r.y - r.h * k, w: r.w * (1 + 2 * k), h: r.h * (1 + 2 * k) });
const inside = (r, x, y) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
const bboxOf = p => ({ x: p.bbox[0], y: p.bbox[1], w: p.bbox[2], h: p.bbox[3] });
const around = (x, y) => { const v = visibleRect(), s = Math.min(v.w, v.h) * 0.35; return { x: x - s / 2, y: y - s / 2, w: s, h: s }; };
const iou = (a, b) => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  const i = w > 0 && h > 0 ? w * h : 0; return i / (a.w * a.h + b.w * b.h - i);
};
const lerpBox = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, w: a.w + (b.w - a.w) * t, h: a.h + (b.h - a.h) * t });

// still copy of the current camera frame (used when the picture is paused and for segmentation)
const frame = document.createElement('canvas');
function snapFrame() {
  frame.width = video.videoWidth; frame.height = video.videoHeight;
  frame.getContext('2d').drawImage(video, 0, 0);
  return frame;
}

/* ---------- models ---------- */
let engine = null;   // the AI engine: in a background worker, or on the page as a fallback
// Model files are hosted with the app (models/) so they load fast and reliably.
const MODEL_FILES = [["models/mobilenet/group1-shard1of4.bin", 4194304], ["models/mobilenet/group1-shard2of4.bin", 4194304], ["models/mobilenet/group1-shard3of4.bin", 4194304], ["models/mobilenet/group1-shard4of4.bin", 1373484], ["models/mobilenet/model.json", 86414], ["models/coco/group1-shard1of5", 4194304], ["models/coco/group1-shard2of5", 4194304], ["models/coco/group1-shard3of5", 4194304], ["models/coco/group1-shard4of5", 4194304], ["models/coco/group1-shard5of5", 1257312], ["models/coco/model.json", 527315]];
const mb = n => (n / 1048576).toFixed(1);
async function prefetch(onBytes) {
  // Download every model file once (fills the browser cache) so we can show real progress.
  await Promise.all(MODEL_FILES.map(async ([url]) => {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
    const rd = r.body.getReader();
    for (;;) { const { done, value } = await rd.read(); if (done) break; onBytes(value.length); }
  }));
}
const TFJS = ['https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.22.0/dist/tf.min.js',
  'https://cdn.jsdelivr.net/npm/@tensorflow-models/coco-ssd@2.2.3/dist/coco-ssd.min.js',
  'https://cdn.jsdelivr.net/npm/@tensorflow-models/mobilenet@2.1.1/dist/mobilenet.min.js'];
async function startWorkerEngine() {
  const w = new Worker('worker.js'), pend = new Map();
  let seq = 0;
  const fail = err => { for (const p of pend.values()) p.rej(err); pend.clear(); };
  w.onmessage = e => { const p = pend.get(e.data.id); if (!p) return; pend.delete(e.data.id); e.data.ok ? p.res(e.data.result) : p.rej(new Error(e.data.error)); };
  w.onerror = e => { e.preventDefault?.(); fail(new Error(e.message || 'AI worker failed')); };
  const call = (type, args, transfer = []) => new Promise((res, rej) => { const id = ++seq; pend.set(id, { res, rej }); w.postMessage({ id, type, args }, transfer); });
  try {
    const backend = await Promise.race([call('load', { base: location.href }), sleep(90000).then(() => { throw new Error('timed out'); })]);
    if (!/webgl|webgpu/.test(backend)) throw new Error('no GPU in the worker (' + backend + ')');
    await call('warmUp', {});
    return { mode: 'worker', call, backend };
  } catch (e) { w.terminate(); throw e; }
}
function loadScript(src) {
  return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Could not load ' + src)); document.head.append(s); });
}
async function startPageEngine() {
  for (const s of [...TFJS, 'engine.js']) await loadScript(s);
  await OLEngine.load({ base: location.href });
  await OLEngine.warmUp({});
  return { mode: 'page', call: (type, args) => OLEngine[type](args), backend: tf.getBackend() };
}
// hand an image to the engine (a worker needs its own copy as an ImageBitmap)
const engineSrc = async src => engine.mode === 'worker' ? createImageBitmap(src) : src;
const engineCall = (type, args) => engine.call(type, args, args.src instanceof ImageBitmap ? [args.src] : []);

async function loadModels() {
  const msg = $('#loadMsg'), total = MODEL_FILES.reduce((a, f) => a + f[1], 0);
  let got = 0, last = Date.now();
  $('#loadActs').hidden = true; $('#loader .spin').hidden = false;
  const stall = setInterval(() => { if (Date.now() - last > 25000) $('#loadActs').hidden = false; }, 2000);
  try {
    msg.textContent = 'Downloading AI models… 0%';
    await prefetch(n => {
      got += n; last = Date.now();
      msg.textContent = `Downloading AI models… ${Math.min(99, Math.round(got / total * 100))}% (${mb(got)} of ${mb(total)} MB)`;
    });
    msg.textContent = 'Starting AI…';
    try { engine = await startWorkerEngine(); }
    catch (e) { console.warn('Background AI unavailable, running on the page:', e); engine = await startPageEngine(); }
    stats.engine = engine.mode + '/' + engine.backend;
  } catch (e) {
    console.error(e);
    msg.textContent = 'Could not load the AI models: ' + (e.message || e) + '. Check your connection and tap Retry.';
    $('#loader .spin').hidden = true; $('#loadActs').hidden = false;
    throw e;
  } finally { clearInterval(stall); }
}

// Tap-to-outline: MediaPipe "Magic Touch" interactive segmenter (loaded in the background).
const MP = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3';
let segmenter = null, segLoading = null, segFailed = false;
function loadSegmenter() {
  return segLoading ||= (async () => {
    const { FilesetResolver, InteractiveSegmenterLegacy } = await import(MP + '/vision_bundle.mjs');
    const files = await FilesetResolver.forVisionTasks(MP + '/wasm');
    for (const delegate of ['CPU', 'GPU']) {   // CPU: keeps the GPU free for the live camera AI
      try {
        return segmenter = await InteractiveSegmenterLegacy.createFromOptions(files, {
          baseOptions: { modelAssetPath: 'models/magic_touch.tflite', delegate },
          outputCategoryMask: true, outputConfidenceMasks: false,
        });
      } catch (e) { console.warn('segmenter', delegate, e); }
    }
    throw new Error('no delegate worked');
  })().catch(e => { console.warn('Outline model unavailable:', e); segFailed = true; return null; });
}

/* ---------- recognition ---------- */
function thumbOf(src, r) {
  const t = document.createElement('canvas'); t.width = t.height = 160;
  const c = t.getContext('2d'), s = Math.max(r.w, r.h), cx = r.x + r.w / 2, cy = r.y + r.h / 2;
  c.fillStyle = '#000'; c.fillRect(0, 0, 160, 160);
  c.drawImage(src, cx - s / 2, cy - s / 2, s, s, 0, 0, 160, 160);
  return t.toDataURL('image/jpeg', 0.75);
}
// A teaching photo: a tight and a loose crop, so it matches close-ups and wider views.
async function makeSample(src, r, loc) {
  const [emb, emb2] = await engineCall('embed', { src: await engineSrc(src), regions: [pad(r, 0.1), pad(r, 0.45)] });
  return { id: uid(), emb, emb2, thumb: thumbOf(src, pad(r, 0.1)), ...(loc ? { loc } : {}) };
}
function cosine(a, b) { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; }
// Similarity of an embedding to each of your objects. The best teaching photo counts most, with support
// from the next two (so one odd photo can't decide alone). Close-ups are compared with close-up crops;
// `wide` (for scan squares that include surroundings) also allows each photo's wider crop.
function scoreAll(e, wide = false) {
  const out = [];
  for (const o of objects) {
    if (!o.samples?.length || !nearHere(o)) continue;
    const sims = o.samples.map(s => Math.max(cosine(e, s.emb), wide && s.emb2 ? cosine(e, s.emb2) : -1)).sort((a, b) => b - a);
    const [s1, s2 = s1, s3 = s2] = sims;
    out.push({ o, score: (2 * s1 + s2 + s3) / 4 });
  }
  return out.sort((a, b) => b.score - a.score);
}
function decide(scores, extra = 0) {
  const [b, s] = scores;
  if (!b || b.score < settings.threshold + extra) return null;
  if (s && b.score - s.score < 0.015) return null;    // too close to call between two objects
  return b;
}

/* ---------- segmentation (tap → outline) ---------- */
const small = document.createElement('canvas');
async function segmentAt(src, vx, vy) {
  let s = segmenter;
  if (!s && !segFailed) s = await Promise.race([loadSegmenter(), sleep(150).then(() => null)]);
  if (!s) { if (!segFailed) toast('Precise outlines are still loading…'); return null; }
  const k = Math.min(1, 640 / Math.max(src.width, src.height));
  small.width = Math.round(src.width * k); small.height = Math.round(src.height * k);
  small.getContext('2d').drawImage(src, 0, 0, small.width, small.height);
  let data, w, h;
  try {
    s.segment(small, { keypoint: { x: clamp(vx / src.width, 0, 1), y: clamp(vy / src.height, 0, 1) } }, r => {
      const m = r.categoryMask; if (!m) return;
      w = m.width; h = m.height; data = m.getAsUint8Array().slice();
    });
  } catch (e) { console.warn(e); return null; }
  if (!data) return null;
  const c = component(data, w, h, clamp(Math.round(vx / src.width * w), 0, w - 1), clamp(Math.round(vy / src.height * h), 0, h - 1));
  const area = c.n / (w * h);
  if (area < 0.0015 || area > 0.6) return null;      // nothing sensible under the finger
  const sx = src.width / w, sy = src.height / h;
  return { box: { x: c.x0 * sx, y: c.y0 * sy, w: (c.x1 - c.x0 + 1) * sx, h: (c.y1 - c.y0 + 1) * sy }, canvas: outlineCanvas(c.comp, w, h) };
}
// the connected blob of the mask under the tapped pixel
function component(data, w, h, px, py) {
  const fg = data[py * w + px], comp = new Uint8Array(w * h), st = new Int32Array(w * h);
  let n = 0, sp = 0, x0 = w, y0 = h, x1 = 0, y1 = 0;
  st[sp++] = py * w + px; comp[py * w + px] = 1;
  while (sp) {
    const i = st[--sp], x = i % w, y = (i / w) | 0; n++;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    if (x > 0 && !comp[i - 1] && data[i - 1] === fg) { comp[i - 1] = 1; st[sp++] = i - 1; }
    if (x < w - 1 && !comp[i + 1] && data[i + 1] === fg) { comp[i + 1] = 1; st[sp++] = i + 1; }
    if (y > 0 && !comp[i - w] && data[i - w] === fg) { comp[i - w] = 1; st[sp++] = i - w; }
    if (y < h - 1 && !comp[i + w] && data[i + w] === fg) { comp[i + w] = 1; st[sp++] = i + w; }
  }
  return { comp, n, x0, y0, x1, y1 };
}
// image with a glowing edge around the object and the surroundings dimmed
function outlineCanvas(comp, w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d'), img = ctx.createImageData(w, h), p = img.data, thick = new Uint8Array(w * h);
  const r = Math.max(1, Math.round(Math.max(w, h) / 260));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (!comp[i] || (x > 0 && y > 0 && x < w - 1 && y < h - 1 && comp[i - 1] && comp[i + 1] && comp[i - w] && comp[i + w])) continue;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx >= 0 && yy >= 0 && xx < w && yy < h) thick[yy * w + xx] = 1;
    }
  }
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    if (thick[i]) { p[o] = 255; p[o + 1] = 107; p[o + 2] = 74; p[o + 3] = 255; }
    else if (comp[i]) { p[o] = p[o + 1] = p[o + 2] = 255; p[o + 3] = 34; }
    else p[o + 3] = 125;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

/* ---------- live tracking ----------
 * Two loops run side by side:
 *  - the render loop (every screen frame): measures how the picture moved since the last frame and moves
 *    the labels with it, then redraws. This keeps labels glued to objects while you move the phone.
 *  - the AI loop (as fast as the phone allows): detects objects, re-checks every label still points at its
 *    object (dropping it quickly if not), and searches a few squares of the view for objects not yet found.
 */
const BATCH = 6;                     // regions recognised per AI pass (must match engine.js)
const WORK = 640;                    // AI works on a copy of the frame this big (long side)
let preds = [], tracks = new Map(), grid = [], gridKey = '', gi = 0, tickMs = 0;
const stats = window.olStats = { fps: 0, tickMs: 0 };

// --- camera motion (global shift of the picture between frames) ---
const mo = document.createElement('canvas'), mctx = mo.getContext('2d', { willReadFrequently: true });
const MS = 96, MR = 10;              // tiny frame long side, search radius (in tiny pixels)
// Each frame is compared with a reference frame (not just the previous one), so slow, steady
// movement adds up instead of being lost below one pixel per frame.
let keyG = null, lastG = null, lastD = [0, 0], motion = { x: 0, y: 0 };
function resetMotion() { keyG = lastG = null; lastD = [0, 0]; }
function estimateMotion() {
  const vw = video.videoWidth, vh = video.videoHeight, q = MS / Math.max(vw, vh);
  const MW = Math.round(vw * q), mh = Math.round(vh * q);
  if (mo.width !== MW || mo.height !== mh) { mo.width = MW; mo.height = mh; resetMotion(); }
  mctx.drawImage(video, 0, 0, MW, mh);
  const d = mctx.getImageData(0, 0, MW, mh).data, g = new Uint8Array(MW * mh);
  for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = (d[j] * 77 + d[j + 1] * 150 + d[j + 2] * 29) >> 8;
  if (!keyG || keyG.length !== g.length) { keyG = lastG = g; lastD = [0, 0]; return null; }
  let same = true;
  for (let i = 0; i < g.length; i += 7) if (g[i] !== lastG[i]) { same = false; break; }
  if (same) return null;                             // no new camera frame yet
  lastG = g;
  const N = 2 * MR + 1, sad = new Float64Array(N * N);
  let best = Infinity, bx = 0, by = 0;
  for (let sy = -MR; sy <= MR; sy++) for (let sx = -MR; sx <= MR; sx++) {
    let s = 0;
    for (let y = MR; y < mh - MR; y += 2) {
      const r = y * MW, pr = (y - sy) * MW - sx;
      for (let x = MR; x < MW - MR; x += 2) { const v = g[r + x] - keyG[pr + x]; s += v < 0 ? -v : v; }
    }
    sad[(sy + MR) * N + sx + MR] = s;
    if (s < best) { best = s; bx = sx; by = sy; }
  }
  const sx = vw / MW, sy = vh / mh;
  if (Math.abs(bx) === MR || Math.abs(by) === MR) {  // moved further than we can measure: start over
    keyG = g; lastD = [0, 0]; return [0, 0, true];
  }
  const at = (x, y) => sad[(y + MR) * N + x + MR];
  const sub = (a, b, c) => { const den = a - 2 * b + c; return den > 0 ? clamp((a - c) / (2 * den), -0.5, 0.5) : 0; };
  const D = [bx + sub(at(bx - 1, by), best, at(bx + 1, by)), by + sub(at(bx, by - 1), best, at(bx, by + 1))];
  const out = [(D[0] - lastD[0]) * sx, (D[1] - lastD[1]) * sy, false];
  lastD = D;
  if (Math.abs(bx) >= 3 || Math.abs(by) >= 3) { keyG = g; lastD = [0, 0]; }   // re-anchor before we run out of range
  return out;
}
function shiftAll(dx, dy) {
  motion.x += dx; motion.y += dy;
  for (const t of tracks.values()) { t.box.x += dx; t.box.y += dy; }
  for (const p of preds) { p.bbox[0] += dx; p.bbox[1] += dy; }
}

// --- the search grid over the visible part of the view ---
function buildGrid(v) {
  const m = Math.min(v.w, v.h), out = [];
  const steps = (start, len, side, step) => {
    const a = []; for (let p = 0; p + side <= len + 1; p += step) a.push(start + p);
    const last = start + len - side;
    if (!a.length) a.push(start); else if (last - a[a.length - 1] > step * 0.3) a.push(last);
    return a;
  };
  for (const [f, st] of [[0.8, 0.4], [0.5, 0.25]]) {
    const side = m * f, step = m * st;
    for (const y of steps(v.y, v.h, side, step)) for (const x of steps(v.x, v.w, side, step)) out.push({ x, y, w: side, h: side, grid: true });
  }
  // visit squares in a scattered order so the whole view gets covered quickly
  return out.map((r, i) => [((i * 7919) % 101), r]).sort((a, b) => a[0] - b[0]).map(a => a[1]);
}

const work = document.createElement('canvas'), wctx = work.getContext('2d');
async function tick() {
  const t0 = performance.now();
  const scan = settings.scan && !teach && objects.some(o => o.samples?.length);
  const linked = objects.filter(o => o.link && nearHere(o));
  if (!scan) for (const [id, t] of tracks) if (!t.link) tracks.delete(id);
  if (!settings.everyday && !scan && !linked.length) { preds = []; tracks.clear(); return; }

  // capture a smaller copy of this frame; remember the motion counter so results can be moved to "now"
  const vw = video.videoWidth, vh = video.videoHeight, k = Math.min(1, WORK / Math.max(vw, vh));
  const ww = Math.round(vw * k), wh = Math.round(vh * k);
  if (work.width !== ww || work.height !== wh) { work.width = ww; work.height = wh; }
  wctx.drawImage(video, 0, 0, ww, wh);
  const m0x = motion.x, m0y = motion.y;
  const snap = new Map([...tracks.values()].filter(t => !t.link).map(t => [t.id, t]));
  const sc = r => ({ x: r.x * k, y: r.y * k, w: r.w * k, h: r.h * k });
  let verify = [], gridRegs = [];
  if (scan) {
    const v = visibleRect(), key = [v.x, v.y, v.w, v.h].map(Math.round).join();
    if (key !== gridKey) { gridKey = key; grid = buildGrid(v); gi = 0; }
    // 1) re-check each label where it is now, 2) detector boxes (added by the engine), 3) grid squares
    verify = [...snap.values()].slice(0, 3).map(t => ({ ...sc(t.box), id: t.id, grid: !!t.wide }));
    for (let i = 0; i < BATCH && grid.length; i++) { const j = (gi + i) % grid.length; gridRegs.push({ ...sc(grid[j]), grid: true, gi: j }); }
  }
  const res = await engineCall('tick', { src: await engineSrc(work), verify, grid: gridRegs, embed: scan });
  stats.detectMs = res.detectMs; stats.embedMs = res.embedMs;
  const dx = motion.x - m0x, dy = motion.y - m0y;   // how far the picture moved while the AI was thinking
  const t1 = performance.now();
  preds = res.raw.map(p => ({ ...p, bbox: [p.bbox[0] / k + dx, p.bbox[1] / k + dy, p.bbox[2] / k, p.bbox[3] / k] }));

  // objects you linked to a built-in type follow the detector directly
  for (const o of linked) {
    const p = preds.filter(p => p.class === o.link && p.score >= 0.5).sort((a, b) => b.score - a.score)[0];
    const t = tracks.get(o.id);
    if (p) {
      const box = bboxOf(p);
      if (t) Object.assign(t, { box: t.link ? lerpBox(t.box, box, 0.6) : box, score: p.score, misses: 0, last: t1, link: true, confirmed: true, stale: false });
      else { const nt = { id: o.id, box, score: p.score, misses: 0, hits: 2, last: t1, link: true, confirmed: true }; tracks.set(o.id, nt); announce(nt); }
    } else if (t?.link) tracks.delete(o.id);
  }
  if (!scan) return void (tickMs = stats.tickMs = Math.round(performance.now() - t0));

  const usedGrid = res.regs.filter(r => r.gi != null && !r.pad);
  if (usedGrid.length) gi = (usedGrid[usedGrid.length - 1].gi + 1) % grid.length;
  const verified = new Set(), found = new Map();
  res.regs.forEach((rr, i) => {
    if (rr.pad) return;
    const r = { x: rr.x / k, y: rr.y / k, w: rr.w / k, h: rr.h / k, grid: !!rr.grid };
    const scores = scoreAll(res.embs[i], r.grid);
    if (rr.id) {                       // re-check of an existing label
      const t = tracks.get(rr.id); if (!t || t !== snap.get(rr.id)) return;
      const mine = scores.find(s => s.o.id === t.id)?.score ?? 0;
      if (mine >= settings.threshold - 0.04 && scores[0].score - mine < 0.02) {
        verified.add(t.id); t.misses = 0; t.score = mine; t.last = t1; t.stale = false;
        if (++t.hits >= 2 && !t.confirmed) { t.confirmed = true; announce(t); }
      } else t.misses++;
      return;
    }
    const d = decide(scores, r.grid ? 0.02 : 0);
    if (d && !(found.get(d.o.id)?.score >= d.score)) found.set(d.o.id, { score: d.score, box: { x: r.x + dx, y: r.y + dy, w: r.w, h: r.h }, grid: r.grid });
  });
  for (const [id, f] of found) {
    const t = tracks.get(id);
    if (!t) { tracks.set(id, { id, box: f.box, score: f.score, hits: 1, misses: 0, last: t1, wide: f.grid, confirmed: false }); continue; }
    if (t.link) continue;
    if (!verified.has(id)) {           // lost where it was, but seen somewhere else: move there
      Object.assign(t, { box: f.box, score: f.score, misses: 0, last: t1, wide: f.grid, stale: false });
      if (++t.hits >= 2 && !t.confirmed) { t.confirmed = true; announce(t); }
    } else if (!f.grid && iou(t.box, f.box) > 0.25) {   // a tighter detector box for the same thing
      t.box = lerpBox(t.box, f.box, 0.6); t.wide = false;
    }
  }
  const vis = visibleRect();
  for (const [id, t] of tracks) {
    const off = t.box.x > vis.x + vis.w || t.box.x + t.box.w < vis.x || t.box.y > vis.y + vis.h || t.box.y + t.box.h < vis.y;
    if (!t.link && (t.misses >= 2 || (!t.confirmed && t.misses >= 1) || off || t1 - t.last > 2000)) tracks.delete(id);
  }
  tickMs = stats.tickMs = Math.round(performance.now() - t0);
}
function announce(t) {
  const o = objects.find(o => o.id === t.id);
  if (o && settings.speak && 'speechSynthesis' in window) { speechSynthesis.cancel(); speechSynthesis.speak(new SpeechSynthesisUtterance(o.name)); }
}
const shownTracks = () => [...tracks.values()].filter(t => t.confirmed && !t.stale).map(t => ({ ...t, o: objects.find(o => o.id === t.id) })).filter(t => t.o);

/* ---------- main loops ---------- */
let rendering = false, inferring = false, frames = 0, fpsT = performance.now();
function loop() { renderLoop(); inferLoop(); }
function renderLoop() {
  if (rendering) return;
  rendering = true;
  const step = () => {
    if (view !== 'cam' || document.visibilityState !== 'visible') { rendering = false; return; }
    if (!frozen && video.readyState >= 2 && video.videoWidth) {
      try {
        const m = estimateMotion();
        if (m) {
          shiftAll(m[0], m[1]);
          if (m[2]) {                    // moved too fast to follow: hide labels until re-checked
            for (const t of tracks.values()) if (!t.link) t.stale = true;
            if (sel?.live && !sel.busy) clearSel();
          }
        }
        if (sel?.live && !sel.busy) {    // close the popup once its object has left the screen
          const [x, y] = selPt(sel), v = visibleRect(), mx = v.w * 0.04, my = v.h * 0.04;
          if (x < v.x - mx || x > v.x + v.w + mx || y < v.y - my || y > v.y + v.h + my) clearSel();
        }
      } catch (e) { console.error(e); }
    }
    draw();
    updateGeoUI();
    frames++;
    const now = performance.now();
    if (now - fpsT > 1000) { stats.fps = Math.round(frames * 1000 / (now - fpsT)); frames = 0; fpsT = now; }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
async function inferLoop() {
  if (inferring) return;
  inferring = true;
  while (view === 'cam' && document.visibilityState === 'visible') {
    if (engine && !frozen && video.readyState >= 2 && video.videoWidth) {
      try { await tick(); } catch (e) { console.error(e); }
    }
    await new Promise(r => requestAnimationFrame(r));   // always let a frame be drawn between AI passes
  }
  inferring = false;
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') loop(); });

/* ---------- drawing ---------- */
let flashSel = null;   // brief outline shown after a teaching tap
function draw() {
  const dpr = devicePixelRatio || 1, W = overlay.clientWidth, H = overlay.clientHeight, now = performance.now();
  if (overlay.width !== Math.round(W * dpr) || overlay.height !== Math.round(H * dpr)) { overlay.width = Math.round(W * dpr); overlay.height = Math.round(H * dpr); }
  octx.setTransform(dpr, 0, 0, dpr, 0, 0);
  octx.clearRect(0, 0, W, H);
  if (!video.videoWidth) return renderTags([]);
  const vis = visibleRect(), onScreen = t => t.box.x < vis.x + vis.w && t.box.x + t.box.w > vis.x && t.box.y < vis.y + vis.h && t.box.y + t.box.h > vis.y;
  const live = !sel, list = live ? shownTracks().filter(onScreen) : [];

  const topMin = $('#topbar').offsetHeight + 4 + ($('#teachBar').hidden ? 0 : $('#teachBar').offsetHeight + 8);
  if (live && settings.everyday) {   // built-in detections (not already shown as one of your objects)
    octx.font = '600 13px system-ui,sans-serif';
    for (const p of preds) {
      if (p.score < 0.5 || list.some(t => t.o.link === p.class || iou(t.box, bboxOf(p)) > 0.5)) continue;
      const r = rectToScreen(bboxOf(p));
      brackets(r, 'rgba(255,255,255,.9)');
      const label = `${p.class} ${pct(p.score)}`, tw = octx.measureText(label).width + 12;
      const lx = clamp(r.x, 4, W - tw - 16), ly = clamp(r.y + 6, topMin, H - 26);
      octx.fillStyle = 'rgba(0,0,0,.55)'; octx.beginPath(); octx.roundRect(lx + 6, ly, tw, 22, 6); octx.fill();
      octx.fillStyle = '#fff'; octx.fillText(label, lx + 12, ly + 15);
    }
  }
  const s = sel || (flashSel && flashSel.until > now ? flashSel : null);
  if (s) drawSelection(s, W, H, dpr, now);
  renderTags(list, W, H, topMin);
  if (sel && !sel.busy) popLeader(H);
  setStatus(teach ? 'Teach mode' : frozen ? 'Paused' : list.length ? `${list.length} of your objects in view` :
    settings.everyday && preds.some(p => p.score >= 0.5) ? `${preds.filter(p => p.score >= 0.5).length} things detected` :
    objects.length ? 'Looking for your objects…' : 'Tap an object to add it');
}
function brackets(r, col) {
  const L = Math.min(18, r.w / 3, r.h / 3);
  octx.strokeStyle = col; octx.lineWidth = 3; octx.lineCap = 'round'; octx.beginPath();
  for (const [x, y, dx, dy] of [[r.x, r.y, 1, 1], [r.x + r.w, r.y, -1, 1], [r.x, r.y + r.h, 1, -1], [r.x + r.w, r.y + r.h, -1, -1]]) {
    octx.moveTo(x + dx * L, y); octx.lineTo(x, y); octx.lineTo(x, y + dy * L);
  }
  octx.stroke();
}
function leader(ax, ay, ex, ey) {
  octx.lineCap = 'round';
  octx.strokeStyle = 'rgba(0,0,0,.35)'; octx.lineWidth = 5; octx.beginPath(); octx.moveTo(ax, ay); octx.lineTo(ex, ey); octx.stroke();
  octx.strokeStyle = '#fff'; octx.lineWidth = 2.5; octx.beginPath(); octx.moveTo(ax, ay); octx.lineTo(ex, ey); octx.stroke();
  octx.fillStyle = '#fff'; octx.beginPath(); octx.arc(ax, ay, 8, 0, 7); octx.fill();
  octx.fillStyle = ACC; octx.beginPath(); octx.arc(ax, ay, 5, 0, 7); octx.fill();
}
function drawSelection(s, W, H, dpr, now) {
  const [dx, dy] = selOff(s);
  // the outline is a still shape: once the phone has moved away from where you tapped, fade it out
  // (the dot and popup keep following the object)
  const size = s.region ? Math.max(s.region.w, s.region.h) : 1;
  const alpha = clamp(1 - (Math.hypot(dx, dy) / size - 0.12) / 0.2, 0, 1);
  if (alpha > 0) {
    octx.save(); octx.globalAlpha = alpha;
    if (s.outline) {
      const f = fit(), m = isMirror();
      octx.setTransform(dpr * (m ? -f.s : f.s), 0, 0, dpr * f.s, dpr * (m ? f.cw - f.ox - dx * f.s : f.ox + dx * f.s), dpr * (f.oy + dy * f.s));
      octx.imageSmoothingEnabled = true;
      octx.drawImage(s.outline, 0, 0, f.vw, f.vh);
    } else if (s.region) {
      const r = rectToScreen({ ...s.region, x: s.region.x + dx, y: s.region.y + dy });
      octx.fillStyle = 'rgba(0,0,0,.49)'; octx.beginPath(); octx.rect(0, 0, W, H); octx.roundRect(r.x, r.y, r.w, r.h, 16); octx.fill('evenodd');
      octx.strokeStyle = ACC; octx.lineWidth = 3; octx.beginPath(); octx.roundRect(r.x, r.y, r.w, r.h, 16); octx.stroke();
    }
    octx.restore();
  }
  if (s.busy) {   // pulsing ring while it works
    const [x, y] = toScreen(...selPt(s)), k = (now / 700) % 1;
    octx.strokeStyle = `rgba(255,255,255,${1 - k})`; octx.lineWidth = 3;
    octx.beginPath(); octx.arc(x, y, 12 + 34 * k, 0, 7); octx.stroke();
    octx.fillStyle = ACC; octx.beginPath(); octx.arc(x, y, 6, 0, 7); octx.fill();
  }
}

// floating labels that point at your objects in the live view
const tagEls = new Map();
function renderTags(list, W, H, topMin) {
  for (const [id, el] of tagEls) if (!list.some(t => t.id === id)) { el.remove(); tagEls.delete(id); }
  if (!list.length) return;
  const below = ['#hint', '#camControls'].map($).find(e => !e.hidden);
  const botMax = below ? below.offsetTop - 10 : H - 16;
  const items = list.map(t => ({ t, sb: rectToScreen(t.box) })).sort((a, b) => a.sb.y - b.sb.y), placed = [];
  for (const { t, sb } of items) {
    let el = tagEls.get(t.id);
    if (!el) { el = document.createElement('button'); el.className = 'tagb'; el.dataset.id = t.id; $('#tags').append(el); tagEls.set(t.id, el); }
    const o = t.o, chips = [o.type, ...(o.chars || [])].filter(Boolean).slice(0, 3);
    const html = `<b>${esc(o.name)}</b>${o.num ? `<span class="num">${esc(o.num)}</span>` : ''}<span class="pc">${t.link ? esc(o.link) : pct(t.score)}</span>` +
      (o.desc ? `<small>${esc(o.desc)}</small>` : '') +
      (chips.length ? `<span class="chips">${chips.map(c => `<span>${esc(c)}</span>`).join('')}</span>` : '');
    if (el._h !== html) { el.innerHTML = html; el._h = html; }
    const bw = el.offsetWidth, bh = el.offsetHeight;
    // point at the middle of the object (kept on screen); label sits just above that point, or below if no room
    const vx0 = Math.max(sb.x, 0), vx1 = Math.min(sb.x + sb.w, W), vy0 = Math.max(sb.y, topMin), vy1 = Math.min(sb.y + sb.h, botMax);
    const ax = clamp((vx0 + vx1) / 2, 12, W - 12), ay = clamp((vy0 + vy1) / 2, topMin + 12, botMax - 12);   // middle of the visible part
    let x = clamp(ax - bw / 2, 8, W - bw - 8), y = ay - bh - 30;
    if (y < topMin) y = ay + 30;
    y = clamp(y, topMin, Math.max(topMin, botMax - bh));
    for (const p of placed) if (x < p.x + p.w && x + bw > p.x && y < p.y + p.h + 6 && y + bh + 6 > p.y) y = p.y + p.h + 8;
    placed.push({ x, y, w: bw, h: bh });
    el.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`;
    brackets(sb, ACC);
    leader(ax, ay, clamp(ax, x + 18, x + bw - 18), ay < y ? y : ay > y + bh ? y + bh : y + bh / 2);
  }
}
$('#tags').onclick = e => {
  const id = e.target.closest('.tagb')?.dataset.id, t = id && tracks.get(id);
  if (!t) return;
  const cx = t.box.x + t.box.w / 2, cy = t.box.y + t.box.h / 2;
  teach ? teachTap(cx, cy) : selectAt(cx, cy, t.box);
};

/* ---------- pause & select ---------- */
let frozen = false, sel = null, selToken = 0;
// A live selection follows the camera's movement since the tap (a paused one doesn't need to).
const selOff = s => s && s.live ? [motion.x - s.m0[0], motion.y - s.m0[1]] : [0, 0];
const selPt = s => { const [dx, dy] = selOff(s); return [s.pt[0] + dx, s.pt[1] + dy]; };
function clearSel() { selToken++; sel = null; renderPop(); chrome(); }
function freeze() {
  if (frozen || !video.videoWidth) return;
  snapFrame(); video.pause(); frozen = true; chrome();
}
function unfreeze() {
  selToken++; sel = null; renderPop();
  if (frozen) { frozen = false; resetMotion(); video.play().catch(() => {}); }
  chrome();
}
function chrome() {
  $('#camControls').hidden = frozen || (!!sel && !teach);
  $('#btnResume').hidden = !frozen;
  $('#hint').hidden = !!teach || !!sel;
  $('#hint').textContent = frozen ? 'Tap any object in the picture' : 'Tap any object to identify it';
}
$('#btnResume').onclick = unfreeze;
$('#btnShutter').onclick = () => { if (!video.videoWidth) return toast('Camera not ready yet'); freeze(); };

const predAt = (x, y) => preds.filter(p => p.score >= 0.4 && inside(bboxOf(p), x, y)).sort((a, b) => a.bbox[2] * a.bbox[3] - b.bbox[2] * b.bbox[3])[0];
const trackAt = (x, y) => shownTracks().filter(t => inside(t.box, x, y)).sort((a, b) => a.box.w * a.box.h - b.box.w * b.box.h)[0];

overlay.addEventListener('click', ev => {
  if (!video.videoWidth) return;
  const r = overlay.getBoundingClientRect(), [vx, vy] = fromScreen(ev.clientX - r.left, ev.clientY - r.top);
  teach ? teachTap(vx, vy) : selectAt(vx, vy);
});

async function selectAt(vx, vy, hint) {
  if (!engine) return toast('The AI is still loading');
  const track = trackAt(vx, vy), live = !frozen, m0 = [motion.x, motion.y], loc = fixNow();
  if (live) snapFrame();             // the camera keeps running; work on a still copy of this moment
  const token = ++selToken;
  sel = { pt: [vx, vy], busy: true, live, m0, t: performance.now() }; renderPop(); chrome();
  const seg = await segmentAt(frame, vx, vy);
  if (token !== selToken) return;
  const coco = predAt(vx, vy);
  const region = seg?.box || hint || (coco && bboxOf(coco)) || around(vx, vy);
  const sample = await makeSample(frame, region, loc);
  if (token !== selToken) return;
  sel = { pt: [vx, vy], live, m0, t: sel.t, region, outline: seg?.canvas || null, coco, track: track && { id: track.id, score: track.score }, sample };
  identify(); renderPop();
}
// work out which of your objects the selected thing is
function identify() {
  const s = sel; if (!s || s.busy) return;
  const scores = scoreAll(s.sample.emb);
  let match = decide(scores);
  const tracked = !match && s.track && objects.find(o => o.id === s.track.id);
  if (tracked) match = { o: tracked, score: s.track.score };
  const linked = !match && s.coco && objects.find(o => o.link === s.coco.class);
  if (linked) match = { o: linked, score: s.coco.score, viaLink: true };
  s.match = match;
  s.near = !match && scores[0]?.score >= settings.threshold - 0.1 ? scores[0] : null;
}

/* ---------- popup that points at the selected object ---------- */
const charHtml = c => { const i = c.indexOf(':'); return i > 0 && i < 40 ? `<li><b>${esc(c.slice(0, i))}</b>${esc(c.slice(i + 1))}</li>` : `<li>${esc(c)}</li>`; };
function renderPop() {
  const p = $('#pop');
  if (!sel || view !== 'cam') { p.hidden = true; return; }
  placePop(true);
  p.hidden = false;
  if (sel.busy) { p.innerHTML = '<div class="phd"><div class="spin sm"></div><div><h3>Looking…</h3><small>Outlining and identifying the object</small></div></div>'; return; }
  const head = (img, title, sub) => `<div class="phd"><img src="${img}" alt=""><div><h3>${title}</h3><small>${sub}</small></div>
    <button class="x" data-p="close" aria-label="Close">×</button></div>`;
  const m = sel.match, o = m && objects.find(x => x.id === m.o.id);
  const added = sel.added ? '<button class="pill" disabled>Photo added ✓</button>' : '';
  if (o) {
    const ids = [o.num, o.type].filter(Boolean).map(esc).join(' · ');
    p.innerHTML = head(o.samples?.[0]?.thumb || sel.sample.thumb, esc(o.name),
        (ids ? `<b class="ids">${ids}</b><br>` : '') + (m.viaLink ? `Detected as ${esc(sel.coco.class)} · ${pct(m.score)}` : `Recognised · ${pct(m.score)} match`)) +
      `<div class="pb">${o.desc ? `<p>${esc(o.desc)}</p>` : '<p class="muted">No description yet — tap Edit to add one.</p>'}
        ${o.part || o.chars?.length ? `<h4>Details</h4><ul class="kv">${o.part ? charHtml('Part / model: ' + o.part) : ''}${(o.chars || []).map(charHtml).join('')}</ul>` : ''}
        ${o.loc ? `<p class="muted loc">${PIN}${esc(locText(o))}</p>` : ''}
        ${settings.everyday && sel.coco && !m.viaLink ? `<p class="muted">Built-in detector also sees: ${esc(sel.coco.class)}</p>` : ''}</div>
      <div class="acts"><button class="pill accent" data-p="edit">Edit</button>
        ${added || '<button class="pill" data-p="add">Add this photo</button>'}
        <button class="pill" data-p="notit">Not ${esc(o.name)}?</button></div>`;
  } else {
    const coco = settings.everyday && sel.coco;
    p.innerHTML = head(sel.sample.thumb, coco ? esc(cap(coco.class)) : 'Not one of your objects',
        coco ? `Built-in detection · ${pct(coco.score)} · not in your library` : 'Not in your library yet') +
      `<div class="pb">${sel.near ? `<p>Could it be <b>${esc(sel.near.o.name)}</b>? (${pct(sel.near.score)})</p>` :
        '<p class="muted">Save it to add a description and characteristics. The camera will learn to recognise it.</p>'}</div>
      <div class="acts">${sel.near && !sel.added ? `<button class="pill accent" data-p="yes">Yes, it’s ${esc(sel.near.o.name)}</button>` : ''}
        <button class="pill ${sel.near ? '' : 'accent'}" data-p="new">Save as new object</button>
        ${objects.length && !sel.added ? '<button class="pill" data-p="pick">Add to existing…</button>' : added}</div>`;
  }
}
// keep the card on the opposite side of the screen from the object (switching sides only when clearly needed)
function placePop(force) {
  const p = $('#pop'), [ax, ay] = toScreen(...selPt(sel)), W = overlay.clientWidth, H = overlay.clientHeight;
  let c = p.className;
  if (W >= 640) { if (force || !/left|right/.test(c) || (c === 'left' && ax < W * 0.4) || (c === 'right' && ax > W * 0.6)) c = ax > W / 2 ? 'left' : 'right'; }
  else if (force || !/top|bottom/.test(c) || (c === 'top' && ay < H * 0.4) || (c === 'bottom' && ay > H * 0.6)) c = ay > H / 2 ? 'top' : 'bottom';
  if (p.className !== c) p.className = c;
}
function popLeader(H) {
  const p = $('#pop'); if (p.hidden) return;
  placePop();
  const pr = p.getBoundingClientRect(), sr = overlay.getBoundingClientRect(), [ax, ay] = toScreen(...selPt(sel));
  const top = pr.top - sr.top, bottom = pr.bottom - sr.top, left = pr.left - sr.left, right = pr.right - sr.left;
  if (ay >= top && ay <= bottom && ax >= left && ax <= right) return;
  if (ax > left + 24 && ax < right - 24) leader(ax, ay, ax, ay < top ? top : bottom);
  else leader(ax, ay, ax < left ? left : right, clamp(ay, top + 24, bottom - 24));
}
$('#pop').onclick = async e => {
  const a = e.target.closest('[data-p]')?.dataset.p; if (!a || !sel || sel.busy) return;
  const s = sel, o = s.match && objects.find(x => x.id === s.match.o.id);
  const newPreset = () => ({ name: settings.everyday && s.coco ? cap(s.coco.class) : '', samples: s.added ? [] : [s.sample] });
  if (a === 'close') frozen ? unfreeze() : clearSel();
  else if (a === 'edit') openEditor(o, {}, 'cam');
  else if (a === 'add') { await addSample(o, s.sample); s.added = true; renderPop(); }
  else if (a === 'yes') { await addSample(s.near.o, s.sample); s.added = true; identify(); renderPop(); }
  else if (a === 'new') openEditor(null, newPreset(), 'cam');
  else if (a === 'pick') pickExisting(s.sample, () => { s.added = true; identify(); renderPop(); });
  else if (a === 'notit') openSheet(`<h3>What is it then?</h3>
      <div class="acts"><button class="pill accent" data-a="new">Save as new object</button>
      ${objects.length > 1 && !s.added ? '<button class="pill" data-a="pick">Add to another object…</button>' : ''}</div>`, {
      new: () => openEditor(null, newPreset(), 'cam'),
      pick: () => pickExisting(s.sample, () => { s.added = true; identify(); renderPop(); }),
    });
};

async function addSample(o, shot) {
  o = objects.find(x => x.id === o.id) || o;
  o.samples = [...(o.samples || []), shot]; o.updated = Date.now(); refreshLoc(o);
  await dbPut(o); await reload(); closeSheet(); toast(`Photo added to ${o.name} (${o.samples.length})`);
}
function pickExisting(shot, done) {
  openSheet(`<h3>Add photo to…</h3>
    <ul id="pickList" style="list-style:none;padding:0">${objects.map(o =>
      `<li><button class="pill wide" data-a="o${esc(o.id)}" style="text-align:left">${esc(o.name)}</button></li>`).join('')}</ul>`,
    Object.fromEntries(objects.map(o => ['o' + o.id, async () => { await addSample(o, shot); done?.(); }])));
}

/* ---------- teaching ---------- */
let teach = null, teachBusy = false;   // draft object being taught
$('#btnLibrary').onclick = () => { unfreeze(); go('lib'); };
$('#btnNewHint').onclick = () => openEditor(null, {}, 'cam');
$('#btnTeachDone').onclick = () => endTeach();
function startTeach() {
  unfreeze();
  teach = draft;
  $('#teachName').textContent = draft.name || 'new object';
  $('#teachCount').textContent = draft.samples.length;
  $('#teachBar').hidden = false; $('#btnTeachDone').hidden = false;
  $('#btnLibrary').hidden = true; $('#btnNewHint').hidden = true; $('#btnShutter').hidden = true;
  chrome(); go('cam');
}
function endTeach() {
  teach = null;
  $('#teachBar').hidden = true; $('#btnTeachDone').hidden = true;
  $('#btnLibrary').hidden = false; $('#btnNewHint').hidden = false; $('#btnShutter').hidden = false;
  chrome(); renderEditor(); go('edit');
}
async function teachTap(vx, vy) {
  if (teachBusy) return;
  if (!engine) return toast('The AI is still loading');
  teachBusy = true;
  try {
    snapFrame();
    const m0 = [motion.x, motion.y];
    flashSel = { pt: [vx, vy], busy: true, until: Infinity, live: true, m0 };
    const seg = await segmentAt(frame, vx, vy), coco = predAt(vx, vy);
    const region = seg?.box || (coco && bboxOf(coco)) || around(vx, vy);
    teach.samples.push(await makeSample(frame, region, fixNow()));
    $('#teachCount').textContent = teach.samples.length;
    flashSel = { pt: [vx, vy], region, outline: seg?.canvas, until: performance.now() + 900, live: true, m0 };
    stage.animate?.([{ filter: 'brightness(1.6)' }, { filter: 'none' }], { duration: 200 });
  } catch (e) { console.error(e); flashSel = null; }
  finally { teachBusy = false; }
}

/* ---------- small sheet (choices & confirmations) ---------- */
let sheetActs = {};
function openSheet(html, acts = {}) {
  $('#sheetBody').innerHTML = html; sheetActs = acts; $('#sheet').hidden = false;
}
function closeSheet() { $('#sheet').hidden = true; }
$('#sheetClose').onclick = closeSheet;
$('#sheet').onclick = e => {
  if (e.target.id === 'sheet') return closeSheet();
  const a = e.target.closest('[data-a]')?.dataset.a;
  if (a && sheetActs[a]) { const fn = sheetActs[a]; if (a[0] !== 'o') closeSheet(); fn(); }
};

/* ---------- library ---------- */
$('#search').oninput = renderList;
$('#sort').value = store.get('sort', 'recent');
$('#sort').onchange = e => { store.set('sort', e.target.value); renderList(); };
function renderList() {
  const q = $('#search').value.trim().toLowerCase();
  const h = fresh(), dist = o => h && o.loc ? distM(h, o.loc) : Infinity;
  let list = objects.filter(o => !q || [o.name, o.num, o.type, o.part, o.desc, o.link, ...(o.chars || [])].join(' ').toLowerCase().includes(q));
  if ($('#sort').value === 'near') list = [...list].sort((a, b) => dist(a) - dist(b));
  $('#list').innerHTML = list.map(o => `
    <li data-id="${esc(o.id)}">
      ${o.samples?.[0] ? `<img src="${o.samples[0].thumb}" alt="">` : '<span class="ph">?</span>'}
      <div class="t"><b>${esc(o.name)}${o.num ? ` <span class="num">${esc(o.num)}</span>` : ''}</b>
        <small>${esc([o.type, o.part].filter(Boolean).join(' · ') || o.desc || 'No description')}</small>
        <span class="tag">${o.chars?.length || 0} details · ${o.samples?.length || 0} photos${o.loc ? ' · ' + (isFinite(dist(o)) ? fmtDist(dist(o)) + ' away' : 'location saved') : ''}</span></div>
    </li>`).join('');
  $('#empty').hidden = objects.length > 0;
}
$('#list').onclick = e => { const id = e.target.closest('li')?.dataset.id; if (id) openEditor(objects.find(o => o.id === id)); };
$('#btnAdd').onclick = () => openEditor(null, {});

$('#threshold').value = settings.threshold;
$('#thOut').textContent = Math.round(settings.threshold * 100) + '%';
$('#threshold').oninput = e => { saveSetting('threshold', +e.target.value); $('#thOut').textContent = Math.round(e.target.value * 100) + '%'; };
$('#speak').checked = settings.speak;
$('#speak').onchange = e => saveSetting('speak', e.target.checked);
$('#scan').checked = settings.scan;
$('#scan').onchange = e => saveSetting('scan', e.target.checked);
$('#everyday').checked = settings.everyday;
$('#everyday').onchange = e => saveSetting('everyday', e.target.checked);
$('#geo').checked = settings.geo;
$('#geo').onchange = e => { saveSetting('geo', e.target.checked); e.target.checked ? startGeo() : (stopGeo(), stopFind(), updateGeoChip()); };
$('#nearOnly').checked = settings.nearOnly;
$('#nearOnly').onchange = e => saveSetting('nearOnly', e.target.checked);

$('#btnExport').onclick = () => {
  const data = { app: 'object-lens', version: 1, exported: new Date().toISOString(),
    objects: objects.map(o => ({ ...o, samples: (o.samples || []).map(s => ({ ...s, emb: Array.from(s.emb), emb2: s.emb2 && Array.from(s.emb2) })) })) };
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
  const d = new Date();
  a.download = `object-lens-backup-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.json`;
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};
$('#importFile').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    if (!Array.isArray(data.objects)) throw new Error('Not an Object Lens backup');
    for (const o of data.objects) {
      if (!o.id || !o.name) continue;
      o.samples = (o.samples || []).map(s => ({ ...s, emb: Float32Array.from(s.emb), emb2: s.emb2 ? Float32Array.from(s.emb2) : undefined }));
      o.chars = Array.isArray(o.chars) ? o.chars.map(String) : [];
      await dbPut(o);
    }
    await reload(); renderList(); toast(`Imported ${data.objects.length} objects`);
  } catch (err) { toast('Import failed: ' + err.message); }
  e.target.value = '';
};

/* ---------- editor ---------- */
let draft = null, isNew = false, returnTo = 'lib';
function openEditor(o, preset = {}, from = view === 'cam' ? 'cam' : 'lib') {
  closeSheet();
  isNew = !o; returnTo = from;
  draft = o ? structuredClone(o) : { id: uid(), name: '', desc: '', chars: [], samples: [], link: '', created: Date.now(), ...preset };
  renderEditor(); go('edit');
  if (isNew && !draft.name) setTimeout(() => { if (!document.activeElement?.matches('input,textarea,select')) $('#fName').focus(); }, 50);
}
const linkSel = $('#fLink');
linkSel.innerHTML += COCO.map(c => `<option value="${c}">${c}</option>`).join('');
function renderEditor() {
  $('#editTitle').textContent = isNew ? 'New object' : draft.name || 'Object';
  $('#fName').value = draft.name; $('#fDesc').value = draft.desc; linkSel.value = draft.link || '';
  $('#fNum').value = draft.num || ''; $('#fType').value = draft.type || ''; $('#fPart').value = draft.part || '';
  renderLoc();
  $('#chars').innerHTML = draft.chars.map((c, i) => `
    <li><input type="text" value="${esc(c)}" data-i="${i}" aria-label="Characteristic ${i + 1}">
    <button data-del="${i}" aria-label="Remove">×</button></li>`).join('');
  $('#samples').innerHTML = draft.samples.map((s, i) => `
    <div class="sample"><img src="${s.thumb}" alt="Teaching photo ${i + 1}"><button data-ds="${i}" aria-label="Remove photo">×</button></div>`).join('');
  $('#btnDelete').hidden = isNew;
}
const syncFields = () => {
  draft.name = $('#fName').value.trim(); draft.desc = $('#fDesc').value.trim(); draft.link = linkSel.value;
  draft.num = $('#fNum').value.trim(); draft.type = $('#fType').value.trim(); draft.part = $('#fPart').value.trim();
};
// the Location section of the editor
function renderLoc() {
  refreshLoc(draft);
  const l = draft.loc, h = fresh();
  $('#locBox').innerHTML = l
    ? `${PIN}<span><b>${l.pinned ? 'Pinned' : 'From its photos'}</b> · ±${Math.round(l.acc)} m · ${esc(fmtWhen(l.t || Date.now()))}` +
      (h ? `<br>${esc(fmtDist(distM(h, l)))} from you now` : '') + '</span>'
    : `${PIN}<span>No location yet.${settings.geo ? '' : ' Location is turned off in Settings.'}</span>`;
  $('#mapLink').hidden = !l;
  if (l) $('#mapLink').href = `https://www.google.com/maps/search/?api=1&query=${l.lat.toFixed(6)},${l.lon.toFixed(6)}`;
  $('#btnUnpin').hidden = !l;
}
// take several GPS readings while standing next to the object and average them
$('#btnPin').onclick = async () => {
  if (!navigator.geolocation) return toast('No GPS in this browser');
  if (!settings.geo) { saveSetting('geo', true); $('#geo').checked = true; startGeo(); }
  const b = $('#btnPin'); b.disabled = true;
  // collect the readings the phone sends over the next ~10 s (plus the latest one if it is recent)
  const got = pinBuf = here && Date.now() - here.t < 10000 ? [here] : [];
  const t0 = Date.now();
  await new Promise(res => {
    const iv = setInterval(() => {
      const s = Math.ceil((10000 - (Date.now() - t0)) / 1000);
      b.textContent = got.length ? `Measuring… ${got.length} reading${got.length > 1 ? 's' : ''}, ±${Math.round(Math.min(...got.map(g => g.acc)))} m · ${s}s`
                                 : `Waiting for GPS… ${s}s`;
      if (got.length >= 10 || Date.now() - t0 >= 10000 || geoErr && !got.length) { clearInterval(iv); res(); }
    }, 250);
  });
  pinBuf = null;
  b.disabled = false; b.textContent = 'Pin to where I am now';
  if (!got.length && fresh()) got.push(fresh());   // phone standing still: no new readings, the last one is still valid
  const l = meanLoc(got);
  if (!l) return toast('Could not get a GPS reading here');
  syncFields(); draft.loc = { ...l, pinned: true }; renderLoc(); toast(`Pinned (±${Math.round(l.acc)} m)`);
};
$('#btnUnpin').onclick = () => { syncFields(); draft.loc = null; draft.samples.forEach(s => delete s.loc); renderLoc(); };
$('#charForm').onsubmit = e => {
  e.preventDefault();
  const v = $('#fChar').value.trim(); if (!v) return;
  syncFields(); draft.chars.push(v); $('#fChar').value = ''; renderEditor(); $('#fChar').focus();
};
$('#chars').oninput = e => { const i = e.target.dataset.i; if (i != null) draft.chars[i] = e.target.value; };
$('#chars').onclick = e => { const i = e.target.dataset.del; if (i != null) { syncFields(); draft.chars.splice(i, 1); renderEditor(); } };
$('#samples').onclick = e => { const i = e.target.dataset.ds; if (i != null) { syncFields(); draft.samples.splice(i, 1); renderEditor(); } };
$('#btnTeach').onclick = () => { syncFields(); startTeach(); };

async function save() {
  syncFields();
  draft.chars = draft.chars.map(c => c.trim()).filter(Boolean);
  refreshLoc(draft);
  if (!draft.name) { toast('Give it a name first'); $('#fName').focus(); return false; }
  draft.updated = Date.now();
  await dbPut(draft); await reload();
  toast('Saved'); isNew = false; return true;
}
const leave = () => go(returnTo);
$('#btnSave').onclick = async () => { if (await save()) leave(); };
$('#editBack').onclick = async () => {
  syncFields();
  const empty = !draft.name && !draft.desc && !draft.chars.length && !draft.samples.length;
  if (empty) return leave();
  if (await save()) leave();
};
$('#btnDelete').onclick = () => openSheet(`<h3>Delete “${esc(draft.name)}”?</h3>
  <p>This removes its description, characteristics and teaching photos.</p>
  <div class="acts"><button class="pill danger" data-a="yes">Delete</button><button class="pill" data-a="no">Cancel</button></div>`,
  { yes: async () => { await dbDel(draft.id); await reload(); toast('Deleted'); go('lib'); }, no: () => {} });

/* ---------- start ---------- */
(async () => {
  await reload();
  try { await navigator.storage?.persist?.(); } catch {}   // ask the browser not to auto-clear saved objects
  startCamera(); startGeo(); startCompass(false);
  const start = async () => {
    try {
      await loadModels();
      $('#loader').hidden = true; loop(); setTimeout(loadSegmenter, 1500);
    } catch {}
  };
  $('#btnRetry').onclick = start;
  $('#btnSkip').onclick = () => { $('#loader').hidden = true; setStatus('AI not loaded — library only'); };
  start();
})();
}
