/* Object Lens AI engine: object detection (COCO-SSD) + image fingerprints (MobileNet).
 * Runs inside a Web Worker (worker.js) so the camera view never waits for it,
 * or on the page itself as a fallback. All coordinates are in pixels of the image passed in.
 */
(function (G) {
  const BATCH = 6;   // fixed number of regions per live pass, so the GPU programs never need recompiling
  let coco, net;

  async function load({ base }) {
    try { tf.enableProdMode(); } catch (e) {}
    await tf.ready();
    [net, coco] = await Promise.all([
      mobilenet.load({ version: 2, alpha: 1.0, modelUrl: new URL('models/mobilenet/model.json', base).href }),
      cocoSsd.load({ base: 'lite_mobilenet_v2', modelUrl: new URL('models/coco/model.json', base).href }),
    ]);
    return tf.getBackend();
  }

  const iou = (a, b) => {
    const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    const i = w > 0 && h > 0 ? w * h : 0; return i / (a.w * a.h + b.w * b.h - i);
  };

  // fingerprints (L2-normalised MobileNet embeddings) of square crops around each region
  async function embedT(img, regions) {
    const H = img.shape[0], W = img.shape[1];
    const t = tf.tidy(() => {
      const boxes = tf.tensor2d(regions.map(r => {
        const s = Math.max(r.w, r.h), cx = r.x + r.w / 2, cy = r.y + r.h / 2;
        return [(cy - s / 2) / H, (cx - s / 2) / W, (cy + s / 2) / H, (cx + s / 2) / W];
      }));
      const crops = tf.image.cropAndResize(tf.expandDims(tf.cast(img, 'float32')), boxes, tf.zeros([regions.length], 'int32'), [224, 224]);
      const e = net.infer(crops, true);
      return tf.div(e, tf.norm(e, 'euclidean', 1, true));
    });
    const d = await t.data(), D = t.shape[1]; t.dispose();
    return regions.map((_, i) => d.slice(i * D, (i + 1) * D));
  }

  // One live pass: detect objects, then fingerprint (1) the regions to re-check, (2) some detections,
  // (3) grid squares, up to BATCH in total.
  async function tick({ src, verify = [], grid = [], embed = true }) {
    const img = tf.browser.fromPixels(src);
    try {
      const t0 = performance.now();
      const raw = await coco.detect(img, 15, 0.35);
      const detectMs = Math.round(performance.now() - t0);
      if (!embed) return { raw, regs: [], embs: [], detectMs, embedMs: 0 };
      const regs = verify.slice(0, BATCH);
      const dets = raw.filter(p => p.score >= 0.4).map(p => ({ x: p.bbox[0], y: p.bbox[1], w: p.bbox[2], h: p.bbox[3], det: true }))
        .filter(b => !regs.some(r => iou(r, b) > 0.5));
      for (const b of dets.slice(0, Math.max(0, BATCH - regs.length - 2))) regs.push(b);
      for (const g of grid) { if (regs.length >= BATCH) break; regs.push(g); }
      while (regs.length && regs.length < BATCH) regs.push({ ...regs[0], pad: true });
      const t1 = performance.now();
      const embs = regs.length ? await embedT(img, regs) : [];
      return { raw, regs, embs, detectMs, embedMs: Math.round(performance.now() - t1) };
    } finally { img.dispose(); if (src.close) src.close(); }
  }

  async function embed({ src, regions }) {
    const img = tf.browser.fromPixels(src);
    try { return await embedT(img, regions); } finally { img.dispose(); if (src.close) src.close(); }
  }

  // run each kind of work once so the GPU programs are compiled before the camera starts
  async function warmUp({ w = 640, h = 360 } = {}) {
    const img = tf.zeros([h, w, 3], 'int32');
    try {
      await coco.detect(img);
      const r = { x: 0, y: 0, w: 100, h: 100 };
      await embedT(img, Array.from({ length: BATCH }, () => r));
      await embedT(img, [r, r]);
    } finally { img.dispose(); }
    return true;
  }

  G.OLEngine = { load, tick, embed, warmUp, BATCH };
})(self);
