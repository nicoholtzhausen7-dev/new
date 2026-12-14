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
  detect: store.get('detect', true),
  facing: store.get('facing', 'environment'),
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
  if (v === 'cam') loop();
}
document.querySelectorAll('[data-go]').forEach(b => b.onclick = () => go(b.dataset.go));

/* ---------- camera ---------- */
const video = $('#video'), overlay = $('#overlay'), octx = overlay.getContext('2d');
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
    video.style.transform = settings.facing === 'user' ? 'scaleX(-1)' : '';
    overlay.style.transform = video.style.transform;
  } catch (e) {
    setStatus(e.name === 'NotAllowedError' ? 'Camera permission denied' : 'Camera error: ' + e.message);
  }
}
$('#btnFlip').onclick = () => { saveSetting('facing', settings.facing === 'user' ? 'environment' : 'user'); startCamera(); };
const setStatus = s => $('#status').textContent = s;

// mapping between video pixels and on-screen (object-fit: cover) pixels
function fit() {
  const cw = overlay.clientWidth, ch = overlay.clientHeight, vw = video.videoWidth, vh = video.videoHeight;
  const s = Math.max(cw / vw, ch / vh);
  return { s, ox: (cw - vw * s) / 2, oy: (ch - vh * s) / 2, cw, ch, vw, vh };
}
// region of the video inside the on-screen square reticle
function reticleRegion() {
  const f = fit(), st = overlay.getBoundingClientRect(), r = $('#reticle').getBoundingClientRect();
  let x = r.left - st.left;
  if (settings.facing === 'user') x = f.cw - x - r.width;   // mirrored preview
  return { x: (x - f.ox) / f.s, y: (r.top - st.top - f.oy) / f.s, w: r.width / f.s, h: r.height / f.s };
}
const crop = document.createElement('canvas'); crop.width = crop.height = 224;
const cctx = crop.getContext('2d', { willReadFrequently: true });
function grab({ x, y, w, h }) {
  const side = Math.max(w, h), cx = x + w / 2, cy = y + h / 2;
  cctx.fillStyle = '#000'; cctx.fillRect(0, 0, 224, 224);
  cctx.drawImage(video, cx - side / 2, cy - side / 2, side, side, 0, 0, 224, 224);
  return crop;
}
function thumb() {
  const t = document.createElement('canvas'); t.width = t.height = 160;
  t.getContext('2d').drawImage(crop, 0, 0, 160, 160);
  return t.toDataURL('image/jpeg', 0.75);
}

/* ---------- models ---------- */
let coco, net;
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
    [net, coco] = await Promise.all([
      mobilenet.load({ version: 2, alpha: 1.0, modelUrl: 'models/mobilenet/model.json' }),
      cocoSsd.load({ base: 'lite_mobilenet_v2', modelUrl: 'models/coco/model.json' }),
    ]);
  } catch (e) {
    console.error(e);
    msg.textContent = 'Could not load the AI models: ' + (e.message || e) + '. Check your connection and tap Retry.';
    $('#loader .spin').hidden = true; $('#loadActs').hidden = false;
    throw e;
  } finally { clearInterval(stall); }
}
function embed(canvas) {
  return tf.tidy(() => {
    const v = net.infer(canvas, true).flatten();
    return v.div(v.norm()).dataSync().slice();   // L2-normalised Float32Array
  });
}
function cosine(a, b) { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; }

// nearest-neighbour matching against your taught photos
function classify(e) {
  const scores = [];
  for (const o of objects) {
    if (!o.samples?.length) continue;
    const sims = o.samples.map(s => cosine(e, s.emb)).sort((a, b) => b - a);
    const k = Math.min(3, sims.length);
    scores.push({ o, score: sims.slice(0, k).reduce((a, b) => a + b, 0) / k });
  }
  scores.sort((a, b) => b.score - a.score);
  const [best, second] = scores;
  if (!best || best.score < settings.threshold) return null;
  if (second && best.score - second.score < 0.015) return null;   // too close to call
  return best;
}

/* ---------- main loop ---------- */
let running = false, preds = [], lastEmbed = 0, history = [], match = null, spoken = null;
async function loop() {
  if (running) return;
  running = true;
  while (view === 'cam' && document.visibilityState === 'visible') {
    if (coco && net && video.readyState >= 2 && video.videoWidth) {
      try {
        preds = settings.detect ? await coco.detect(video, 12, 0.5) : [];
        const now = performance.now();
        if (!teach && now - lastEmbed > 350 && objects.some(o => o.samples?.length)) {
          lastEmbed = now;
          const r = classify(embed(grab(reticleRegion())));
          history = [...history.slice(-2), r?.o.id || null];
          const stable = history.filter(id => id && id === r?.o.id).length >= 2 ? r : (r ? match : null);
          setMatch(stable);
        } else if (teach || !objects.some(o => o.samples?.length)) setMatch(null);
        draw();
      } catch (e) { console.error(e); }
    }
    await new Promise(r => requestAnimationFrame(r));
  }
  running = false;
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') loop(); });

function setMatch(m) {
  match = m;
  const b = $('#match');
  $('#reticle').classList.toggle('hit', !!m);
  if (!m) { b.hidden = true; spoken = null; return; }
  const o = objects.find(x => x.id === m.o.id) || m.o;
  b.innerHTML = `<b>${esc(o.name)}</b> <span class="muted">${Math.round(m.score * 100)}%</span><small>${esc(o.desc || (o.chars?.length ? o.chars.join(' · ') : 'Tap for details'))}</small>`;
  b.hidden = false;
  if (settings.speak && spoken !== o.id && 'speechSynthesis' in window) {
    spoken = o.id; speechSynthesis.cancel(); speechSynthesis.speak(new SpeechSynthesisUtterance(o.name));
  }
}
$('#match').onclick = () => match && showObject(objects.find(x => x.id === match.o.id));

function boxes() {
  const f = fit();
  return preds.map(p => {
    const [x, y, w, h] = p.bbox, linked = objects.find(o => o.link === p.class);
    return { p, linked, x: x * f.s + f.ox, y: y * f.s + f.oy, w: w * f.s, h: h * f.s };
  });
}
function draw() {
  const dpr = devicePixelRatio || 1, W = overlay.clientWidth, H = overlay.clientHeight;
  if (overlay.width !== W * dpr || overlay.height !== H * dpr) { overlay.width = W * dpr; overlay.height = H * dpr; }
  octx.setTransform(dpr, 0, 0, dpr, 0, 0);
  octx.clearRect(0, 0, W, H);
  const mirror = settings.facing === 'user';
  octx.font = '600 14px system-ui,sans-serif';
  for (const b of boxes()) {
    const col = b.linked ? '#ff6b4a' : '#ffffff';
    octx.lineWidth = 2.5; octx.strokeStyle = col;
    octx.beginPath(); octx.roundRect(b.x, b.y, b.w, b.h, 10); octx.stroke();
    const label = (b.linked ? b.linked.name : b.p.class) + ' ' + Math.round(b.p.score * 100) + '%';
    const tw = octx.measureText(label).width + 14, ty = Math.min(H - 26, Math.max(4, b.y - 26)), lx = Math.max(4, Math.min(b.x, W - tw - 4));
    octx.save();
    if (mirror) { octx.translate(lx * 2 + tw, 0); octx.scale(-1, 1); }   // keep text readable when mirrored
    octx.fillStyle = col; octx.beginPath(); octx.roundRect(lx, ty, tw, 24, 7); octx.fill();
    octx.fillStyle = b.linked ? '#fff' : '#111'; octx.fillText(label, lx + 7, ty + 17);
    octx.restore();
  }
  const n = preds.length;
  setStatus(teach ? 'Teach mode' : settings.detect ? (n ? `${n} object${n > 1 ? 's' : ''} detected` : 'Looking…') : 'Detection off');
}

// tap a detection box
overlay.addEventListener('click', ev => {
  const r = overlay.getBoundingClientRect();
  let x = ev.clientX - r.left; const y = ev.clientY - r.top;
  if (settings.facing === 'user') x = r.width - x;
  const hit = boxes().filter(b => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h)
                     .sort((a, b) => a.w * a.h - b.w * b.h)[0];
  if (!hit) return;
  if (hit.linked) return showObject(hit.linked);
  const [bx, by, bw, bh] = hit.p.bbox;
  grab({ x: bx, y: by, w: bw, h: bh });
  const shot = { id: uid(), emb: embed(crop), thumb: thumb() };
  openSheet(`
    <img src="${shot.thumb}" alt="" style="width:96px;border-radius:12px;float:right;margin-left:12px">
    <h3>${esc(cap(hit.p.class))}</h3>
    <p class="muted">Built-in detection · ${Math.round(hit.p.score * 100)}% sure</p>
    <p>Save it to your library to add your own description and characteristics.</p>
    <div class="acts" style="clear:both">
      <button class="pill accent" data-a="new">Save as my object</button>
      ${objects.length ? '<button class="pill" data-a="pick">Add photo to existing…</button>' : ''}
    </div>`, {
    new: () => openEditor(null, { name: cap(hit.p.class), link: hit.p.class, samples: [shot] }),
    pick: () => pickExisting(shot),
  });
});
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

$('#btnDetect').onclick = () => {
  saveSetting('detect', !settings.detect);
  $('#btnDetect').classList.toggle('on', settings.detect);
  if (!settings.detect) { preds = []; draw(); }
};

/* ---------- shutter ---------- */
let teach = null;   // draft object being taught
$('#btnShutter').onclick = () => {
  if (!net || !video.videoWidth) return toast('Camera not ready yet');
  const shot = { id: uid(), emb: embed(grab(reticleRegion())), thumb: thumb() };
  if (teach) {
    teach.samples.push(shot);
    $('#teachCount').textContent = teach.samples.length;
    flash();
    return;
  }
  const guess = match && objects.find(o => o.id === match.o.id);
  const center = boxes().find(b => {
    const r = $('#reticle').getBoundingClientRect(), s = overlay.getBoundingClientRect();
    const cx = r.left - s.left + r.width / 2, cy = r.top - s.top + r.height / 2;
    return cx >= b.x && cx <= b.x + b.w && cy >= b.y && cy <= b.y + b.h;
  });
  openSheet(`
    <img src="${shot.thumb}" alt="" style="width:96px;border-radius:12px;float:right;margin-left:12px">
    <h3>${guess ? 'Looks like ' + esc(guess.name) : center ? 'Looks like a ' + esc(center.p.class) : 'New photo'}</h3>
    <p class="muted">What would you like to do with this photo?</p>
    <div class="acts" style="clear:both">
      ${guess ? `<button class="pill accent" data-a="add">Add to “${esc(guess.name)}”</button>` : ''}
      <button class="pill ${guess ? '' : 'accent'}" data-a="new">Create new object</button>
      ${objects.length ? '<button class="pill" data-a="pick">Add to another object…</button>' : ''}
    </div>`, {
    add: () => addSample(guess, shot),
    new: () => openEditor(null, { name: center && !guess ? cap(center.p.class) : '', link: center?.p.class || '', samples: [shot] }),
    pick: () => pickExisting(shot),
  });
};
function flash() {
  const s = $('#stage'); s.animate?.([{ filter: 'brightness(1.8)' }, { filter: 'none' }], { duration: 180 });
}
async function addSample(o, shot) {
  o.samples = [...(o.samples || []), shot]; o.updated = Date.now();
  await dbPut(o); await reload(); closeSheet(); toast(`Photo added to ${o.name} (${o.samples.length})`);
}
function pickExisting(shot) {
  openSheet(`<h3>Add photo to…</h3>
    <ul id="pickList" style="list-style:none;padding:0">${objects.map(o =>
      `<li><button class="pill wide" data-a="o${esc(o.id)}" style="text-align:left">${esc(o.name)}</button></li>`).join('')}</ul>`,
    Object.fromEntries(objects.map(o => ['o' + o.id, () => addSample(o, shot)])));
}

$('#btnLibrary').onclick = () => go('lib');
$('#btnNewHint').onclick = () => openEditor(null, {});
$('#btnTeachDone').onclick = () => endTeach();

function startTeach() {
  teach = draft;
  $('#teachName').textContent = draft.name || 'new object';
  $('#teachCount').textContent = draft.samples.length;
  $('#teachBar').hidden = false; $('#btnTeachDone').hidden = false;
  $('#btnLibrary').hidden = true; $('#btnNewHint').hidden = true;
  $('#reticle').classList.add('teach'); $('#btnShutter').classList.add('teach');
  setMatch(null);
  go('cam');
}
function endTeach() {
  teach = null;
  $('#teachBar').hidden = true; $('#btnTeachDone').hidden = true;
  $('#btnLibrary').hidden = false; $('#btnNewHint').hidden = false;
  $('#reticle').classList.remove('teach'); $('#btnShutter').classList.remove('teach');
  renderEditor(); go('edit');
}

/* ---------- info sheet ---------- */
let sheetActs = {};
function openSheet(html, acts = {}) {
  $('#sheetBody').innerHTML = html; sheetActs = acts; $('#sheet').hidden = false;
}
function closeSheet() { $('#sheet').hidden = true; }
$('#sheetClose').onclick = closeSheet;
$('#sheet').onclick = e => {
  if (e.target.id === 'sheet') return closeSheet();
  const a = e.target.closest('[data-a]')?.dataset.a;
  if (a && sheetActs[a]) { const fn = sheetActs[a]; if (!/^(add)$/.test(a)) closeSheet(); fn(); }
};
function showObject(o) {
  if (!o) return;
  openSheet(`
    ${o.samples?.[0] ? `<img src="${o.samples[0].thumb}" alt="" style="width:96px;border-radius:12px;float:right;margin-left:12px">` : ''}
    <h3>${esc(o.name)}</h3>
    ${o.link ? `<p class="muted">Also detected as: ${esc(o.link)}</p>` : ''}
    <p>${o.desc ? esc(o.desc) : '<span class="muted">No description yet.</span>'}</p>
    <div style="clear:both"></div>
    ${o.chars?.length ? `<b>Characteristics</b><ul>${o.chars.map(c => `<li>${esc(c)}</li>`).join('')}</ul>` : ''}
    <p class="muted">${o.samples?.length || 0} teaching photo${o.samples?.length === 1 ? '' : 's'}</p>
    <div class="acts"><button class="pill accent" data-a="edit">Edit</button></div>`,
    { edit: () => openEditor(o) });
}

/* ---------- library ---------- */
$('#search').oninput = renderList;
function renderList() {
  const q = $('#search').value.trim().toLowerCase();
  const list = objects.filter(o => !q || [o.name, o.desc, o.link, ...(o.chars || [])].join(' ').toLowerCase().includes(q));
  $('#list').innerHTML = list.map(o => `
    <li data-id="${esc(o.id)}">
      ${o.samples?.[0] ? `<img src="${o.samples[0].thumb}" alt="">` : '<span class="ph">?</span>'}
      <div class="t"><b>${esc(o.name)}</b>
        <small>${esc(o.desc || 'No description')}</small>
        <span class="tag">${o.chars?.length || 0} characteristics · ${o.samples?.length || 0} photos</span></div>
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
$('#btnDetect').classList.toggle('on', settings.detect);

$('#btnExport').onclick = () => {
  const data = { app: 'object-lens', version: 1, exported: new Date().toISOString(),
    objects: objects.map(o => ({ ...o, samples: (o.samples || []).map(s => ({ ...s, emb: Array.from(s.emb) })) })) };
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
      o.samples = (o.samples || []).map(s => ({ ...s, emb: Float32Array.from(s.emb) }));
      o.chars = Array.isArray(o.chars) ? o.chars.map(String) : [];
      await dbPut(o);
    }
    await reload(); renderList(); toast(`Imported ${data.objects.length} objects`);
  } catch (err) { toast('Import failed: ' + err.message); }
  e.target.value = '';
};

/* ---------- editor ---------- */
let draft = null, isNew = false;
function openEditor(o, preset = {}) {
  closeSheet();
  isNew = !o;
  draft = o ? structuredClone(o) : { id: uid(), name: '', desc: '', chars: [], samples: [], link: '', created: Date.now(), ...preset };
  renderEditor(); go('edit');
  if (isNew && !draft.name) setTimeout(() => $('#fName').focus(), 50);
}
const sel = $('#fLink');
sel.innerHTML += COCO.map(c => `<option value="${c}">${c}</option>`).join('');
function renderEditor() {
  $('#editTitle').textContent = isNew ? 'New object' : draft.name || 'Object';
  $('#fName').value = draft.name; $('#fDesc').value = draft.desc; sel.value = draft.link || '';
  $('#chars').innerHTML = draft.chars.map((c, i) => `
    <li><input type="text" value="${esc(c)}" data-i="${i}" aria-label="Characteristic ${i + 1}">
    <button data-del="${i}" aria-label="Remove">×</button></li>`).join('');
  $('#samples').innerHTML = draft.samples.map((s, i) => `
    <div class="sample"><img src="${s.thumb}" alt="Teaching photo ${i + 1}"><button data-ds="${i}" aria-label="Remove photo">×</button></div>`).join('');
  $('#btnDelete').hidden = isNew;
}
const syncFields = () => { draft.name = $('#fName').value.trim(); draft.desc = $('#fDesc').value.trim(); draft.link = sel.value; };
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
  if (!draft.name) { toast('Give it a name first'); $('#fName').focus(); return false; }
  draft.updated = Date.now();
  await dbPut(draft); await reload();
  toast('Saved'); isNew = false; return true;
}
$('#btnSave').onclick = async () => { if (await save()) go('lib'); };
$('#editBack').onclick = async () => {
  syncFields();
  const empty = !draft.name && !draft.desc && !draft.chars.length && !draft.samples.length;
  if (empty) return go('lib');
  if (await save()) go('lib');
};
$('#btnDelete').onclick = () => openSheet(`<h3>Delete “${esc(draft.name)}”?</h3>
  <p>This removes its description, characteristics and teaching photos.</p>
  <div class="acts"><button class="pill danger" data-a="yes">Delete</button><button class="pill" data-a="no">Cancel</button></div>`,
  { yes: async () => { await dbDel(draft.id); await reload(); toast('Deleted'); go('lib'); }, no: () => {} });

/* ---------- start ---------- */
(async () => {
  await reload();
  try { await navigator.storage?.persist?.(); } catch {}   // ask the browser not to auto-clear saved objects
  startCamera();
  const start = async () => {
    try { await loadModels(); $('#loader').hidden = true; loop(); } catch {}
  };
  $('#btnRetry').onclick = start;
  $('#btnSkip').onclick = () => { $('#loader').hidden = true; setStatus('AI not loaded — library only'); };
  start();
})();
}
