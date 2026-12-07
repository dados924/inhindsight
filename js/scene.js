// Wireframe globe (M2SP-style network sphere) in olive. Each reflection is a node; replay flies through the week.
export function initScene(el, { onPick, hue }) {
  if (!window.THREE) { el.classList.add('flat'); return null; }
  try {
    const T = THREE;
    const R = new T.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
    R.setPixelRatio(Math.min(devicePixelRatio || 1, 2)); el.appendChild(R.domElement);
    const S = new T.Scene(), C = new T.PerspectiveCamera(40, 1, 0.1, 100);
    let camZ = 7.2, camZT = 7.2; C.position.set(0, 0, camZ);
    const col = (l = 0.55) => new T.Color().setHSL(hue() / 360, 0.5, l);

    const world = new T.Group(); world.position.x = 1.1; S.add(world);
    const pivot = new T.Group(); pivot.rotation.order = 'XYZ'; world.add(pivot);
    const wireM = new T.LineBasicMaterial({ color: col(0.5), transparent: true, opacity: 0.32 });
    const wire = new T.LineSegments(new T.WireframeGeometry(new T.IcosahedronGeometry(2.2, 3)), wireM); pivot.add(wire);
    const outerM = new T.LineBasicMaterial({ color: 0x5b97ff, transparent: true, opacity: 0.1 });
    const outer = new T.LineSegments(new T.WireframeGeometry(new T.IcosahedronGeometry(2.95, 1)), outerM); pivot.add(outer);
    const dotsM = new T.PointsMaterial({ color: col(0.7), size: 0.035, transparent: true, opacity: 0.8 });
    pivot.add(new T.Points(new T.IcosahedronGeometry(2.2, 3), dotsM));
    const coreM = new T.MeshBasicMaterial({ color: col(0.25), transparent: true, opacity: 0.35 });
    pivot.add(new T.Mesh(new T.SphereGeometry(2.12, 48, 32), coreM));

    const nodes = new T.Group(), arcs = new T.Group(); pivot.add(nodes); pivot.add(arcs);
    const nodeGeo = new T.SphereGeometry(0.075, 16, 12), haloGeo = new T.SphereGeometry(0.17, 16, 12);
    const statusCol = s => s === 'applied' ? col(0.62) : s === 'flag' ? new T.Color(0xff7b5e) : new T.Color(0x8fb6ff);
    const hash = s => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) | 0; return h; };
    const place = r => {
      const week = 7 * 864e5, lon = ((r.created % week) / week) * Math.PI * 2;
      const lat = ((((hash(r.category || r.tags?.[0] || 'x') % 1000) + 1000) % 1000) / 1000 - 0.5) * 1.7;
      return { lon, lat };
    };
    let map = new Map();
    function rebuild(list) {
      [...nodes.children, ...arcs.children].forEach(o => { if (o.material) o.material.dispose(); if (o.geometry && o.geometry !== nodeGeo && o.geometry !== haloGeo) o.geometry.dispose(); });
      nodes.clear(); arcs.clear(); map = new Map();
      const L = list.slice(0, 80);
      L.forEach(r => {
        const { lon, lat } = place(r), rad = 2.24;
        const p = new T.Vector3(rad * Math.cos(lat) * Math.cos(lon), rad * Math.sin(lat), rad * Math.cos(lat) * Math.sin(lon));
        const c = statusCol(r.status);
        const n = new T.Mesh(nodeGeo, new T.MeshBasicMaterial({ color: c })); n.position.copy(p);
        const h = new T.Mesh(haloGeo, new T.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.22, depthWrite: false })); h.position.copy(p);
        h.userData.id = r.id; n.userData.id = r.id; nodes.add(n); nodes.add(h); map.set(r.id, { p, lon, lat, n, h });
      });
      // arcs between reflections that share a tag
      const byTag = {}; L.slice().reverse().forEach(r => (r.tags || []).slice(0, 2).forEach(t => (byTag[t] = byTag[t] || []).push(r.id)));
      const arcM = new T.LineBasicMaterial({ color: col(0.6), transparent: true, opacity: 0.45 });
      Object.values(byTag).forEach(ids => { for (let i = 1; i < ids.length && i < 8; i++) {
        const a = map.get(ids[i - 1]), b = map.get(ids[i]); if (!a || !b) continue;
        const mid = a.p.clone().add(b.p).multiplyScalar(0.5); mid.setLength(2.24 + a.p.distanceTo(b.p) * 0.45);
        const pts = new T.QuadraticBezierCurve3(a.p, mid, b.p).getPoints(28);
        arcs.add(new T.Line(new T.BufferGeometry().setFromPoints(pts), arcM));
      } });
    }
    function recolor() { wireM.color = col(0.5); dotsM.color = col(0.7); coreM.color = col(0.25); }

    const size = () => { const w = el.clientWidth, h = el.clientHeight; if (!w || !h) return; R.setSize(w, h, false); C.aspect = w / h; world.position.x = w < 700 ? 0 : 1.3; world.position.y = w < 700 ? -0.35 : 0; camZT = camZ = w < 700 ? 8.2 : 7.2; C.updateProjectionMatrix(); };
    const ro = new ResizeObserver(size); ro.observe(el); size();

    let vis = true, drag = null, vy = 0, tgt = null, replayT = null, auto = true;
    new IntersectionObserver(es => { vis = es[0].isIntersecting; }).observe(el);
    const rc = new T.Raycaster(), pt = new T.Vector2();
    R.domElement.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY, m: 0 }; });
    addEventListener('pointermove', e => { if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.m += Math.abs(dx) + Math.abs(dy); drag.x = e.clientX; drag.y = e.clientY; pivot.rotation.y += dx * 0.008; pivot.rotation.x = Math.max(-1, Math.min(1, pivot.rotation.x + dy * 0.005)); vy = dx * 0.0004; tgt = null; });
    addEventListener('pointerup', e => {
      if (!drag) return; const moved = drag.m; drag = null; if (moved > 6) return;
      const b = R.domElement.getBoundingClientRect(); if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) return;
      pt.set((e.clientX - b.left) / b.width * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1); rc.setFromCamera(pt, C);
      const hit = rc.intersectObjects(nodes.children)[0]; if (hit && onPick) onPick(hit.object.userData.id);
    });
    const reduce = matchMedia('(prefers-reduced-motion: reduce)');
    let last = performance.now(), focus = null;
    const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
    function tick(t) {
      requestAnimationFrame(tick); if (!vis || document.hidden) { last = t; return; }
      const dt = Math.min(0.05, (t - last) / 1000); last = t;
      if (tgt) {
        pivot.rotation.y += wrap(tgt.y - pivot.rotation.y) * Math.min(1, dt * 3.2);
        pivot.rotation.x += (tgt.x - pivot.rotation.x) * Math.min(1, dt * 3.2);
      } else if (auto && !drag && !reduce.matches) { pivot.rotation.y += dt * 0.12 + vy; pivot.rotation.x += (0.25 - pivot.rotation.x) * dt * 0.3; }
      vy *= 0.94; camZ += (camZT - camZ) * Math.min(1, dt * 2.5); C.position.z = camZ;
      outer.rotation.y -= dt * 0.03;
      const pulse = 1 + Math.sin(t / 300) * 0.25;
      map.forEach((v, id) => { const s = id === focus ? 2.2 * pulse : 1; v.n.scale.setScalar(s); v.h.scale.setScalar(id === focus ? 2.4 : 1); });
      R.render(S, C);
    }
    requestAnimationFrame(tick);

    function look(id) { const v = map.get(id); if (!v) return; tgt = { y: v.lon - Math.PI / 2, x: v.lat }; focus = id; camZT = (el.clientWidth < 700 ? 6.4 : 5.6); }
    function replay(list, onStep) {
      stop(); const L = list.slice().sort((a, b) => a.created - b.created); if (!L.length) return;
      auto = false; let i = 0;
      const step = () => { if (i >= L.length) { stop(); onStep(null); return; } look(L[i].id); onStep(L[i], i, L.length); i++; replayT = setTimeout(step, 3200); };
      step();
    }
    function stop() { clearTimeout(replayT); replayT = null; tgt = null; focus = null; auto = true; camZT = el.clientWidth < 700 ? 8.2 : 7.2; }
    return { rebuild, recolor, replay, stop, look, playing: () => !!replayT };
  } catch (e) { el.classList.add('flat'); return null; }
}
