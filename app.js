// One heap of blocks. On the front page it rebuilds itself into each project as you scroll; an app's own page shows
// that app; the Apps page builds whichever tile you point at. Blocks glow like plankton: brighter when disturbed.
// Every block is a small weight on a spring. Changing project only changes where its spring is tied.
(() => {
  const root = document.documentElement;
  const bands = [...document.querySelectorAll('[data-model]')].filter(b => b.querySelector('.slot'));
  const tiles = [...document.querySelectorAll('.app[data-model]')];
  const slots = bands.map(b => b.querySelector('.slot'));
  const dock = [...document.querySelectorAll('.dock a')];
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const small = matchMedia('(max-width: 799px)');
  root.classList.add('js');

  // --- Dock: mark the project on screen. Works without 3D. ---
  const io = new IntersectionObserver(es => es.forEach(e => {
    if (!e.isIntersecting) return;
    dock.forEach(a => a.getAttribute('href') === '#' + e.target.id ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current'));
  }), { rootMargin: '-50% 0px -50% 0px' });
  document.querySelectorAll('.band').forEach(b => io.observe(b));
  if (!bands.length) return;

  // --- 3D ---
  const T = window.THREE;
  let renderer;
  try { renderer = new T.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' }); }
  catch { return; }                          // no three.js or no WebGL: each section shows its icon instead
  renderer.outputEncoding = T.sRGBEncoding;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  let ratio = Math.min(devicePixelRatio, small.matches ? 1.5 : 1.75);
  const canvas = renderer.domElement;
  canvas.className = 'stage';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.prepend(canvas);
  root.classList.add('three');

  const N = small.matches ? 1300 : 3000;
  const scene = new T.Scene(), cam = new T.PerspectiveCamera(30, 1, .1, 80), pivot = new T.Group();
  cam.position.z = 14;
  scene.add(pivot);

  // Soft studio light: bright panels in a dark room, blurred into the reflections.
  {
    const room = new T.Scene(), panel = (x, y, z, w, h, v) => {
      const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color(v, v, v), side: T.DoubleSide }));
      m.position.set(x, y, z); m.lookAt(0, 0, 0); room.add(m);
    };
    room.add(new T.Mesh(new T.BoxGeometry(30, 30, 30), new T.MeshBasicMaterial({ color: new T.Color(.32, .32, .36), side: T.BackSide })));
    panel(0, 12, 4, 14, 8, 4); panel(-12, 3, 6, 6, 12, 3); panel(12, 0, 3, 4, 12, 2);
    const pm = new T.PMREMGenerator(renderer);
    scene.environment = pm.fromScene(room, .04).texture;
    pm.dispose();
  }
  const sun = new T.DirectionalLight(0xdff4ff, 1.05);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.bias = -.0004;
  sun.shadow.normalBias = .03;
  sun.shadow.radius = 5;
  scene.add(sun, sun.target);
  const rim = new T.DirectionalLight(0x1296ff, 1.1);      // a blue edge from behind
  rim.position.set(4, 1, -5);
  scene.add(rim);

  const sq = new T.Shape();
  sq.moveTo(-.4, -.4); sq.lineTo(.4, -.4); sq.lineTo(.4, .4); sq.lineTo(-.4, .4); sq.closePath();
  const geo = new T.ExtrudeGeometry(sq, { depth: .8, bevelEnabled: true, bevelThickness: .08, bevelSize: .08, bevelSegments: 1, curveSegments: 1 });
  geo.center();
  const glow = new Float32Array(N), glowAttr = new T.InstancedBufferAttribute(glow, 1);
  geo.setAttribute('aGlow', glowAttr);
  const skin = new T.MeshStandardMaterial({ roughness: .36, metalness: .15, envMapIntensity: .5 });
  skin.onBeforeCompile = s => {              // each block gives off its own light, in its own colour
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aGlow; varying float vGlow;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = aGlow;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vGlow;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor * vGlow;');
  };
  const mesh = new T.InstancedMesh(geo, skin, N);
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  mesh.instanceColor = new T.InstancedBufferAttribute(new Float32Array(N * 3), 3);
  mesh.frustumCulled = false;
  mesh.castShadow = mesh.receiveShadow = true;
  pivot.add(mesh);
  const floor = new T.Mesh(new T.PlaneGeometry(16, 16), new T.ShadowMaterial({ opacity: .42 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  const ground = new T.Group();              // follows the model but does not turn with it
  ground.add(floor);
  scene.add(ground);

  // --- Shapes -------------------------------------------------------------------------
  let seed = 7;
  const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const hyp = Math.hypot, abs = Math.abs, sin = Math.sin, cos = Math.cos, PI = Math.PI;

  // Fill a solid with cubes of size h and keep only the outside layer. f gives a colour number, 0 = empty.
  const vox = (f, bx, by, bz, h, part = 0, cx = 0, cy = 0, cz = 0) => {
    const nx = Math.ceil(bx / h), ny = Math.ceil(by / h), nz = Math.ceil(bz / h), out = [];
    const W = 2 * nx + 3, H = 2 * ny + 3, D = 2 * nz + 3, g = new Uint8Array(W * H * D), at = (i, j, k) => (i * H + j) * D + k;
    for (let i = 1; i < W - 1; i++) for (let j = 1; j < H - 1; j++) for (let k = 1; k < D - 1; k++)
      g[at(i, j, k)] = f((i - nx - 1) * h, (j - ny - 1) * h, (k - nz - 1) * h);
    for (let i = 1; i < W - 1; i++) for (let j = 1; j < H - 1; j++) for (let k = 1; k < D - 1; k++) {
      const c = g[at(i, j, k)];
      if (c && !(g[at(i - 1, j, k)] && g[at(i + 1, j, k)] && g[at(i, j - 1, k)] && g[at(i, j + 1, k)] && g[at(i, j, k - 1)] && g[at(i, j, k + 1)]))
        out.push({ x: cx + (i - nx - 1) * h, y: cy + (j - ny - 1) * h, z: cz + (k - nz - 1) * h, c, p: part });
    }
    return out;
  };
  // The finest cube size whose surface still fits in the blocks we have.
  const fit = make => { let h = .09, p; while ((p = make(h)).length > N - 30) h *= 1.06; return { h, pts: p }; };
  const seg = (x, y, ax, ay, bx, by) => {
    const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
    return hyp(x - ax - t * dx, y - ay - t * dy);
  };
  // Turn a point round a part's centre.
  const turn = (o, p, cx, cy, a) => {
    const x = p.x - cx, y = p.y - cy, c = cos(a), s = sin(a);
    o.x = cx + x * c - y * s; o.y = cy + x * s + y * c; o.rz = a;
  };

  const GLYPH = {
    R: ['#####.', '######', '##..##', '##..##', '#####.', '####..', '##.##.', '##..##', '##..##'],
    O: ['.####.', '######', '##..##', '##..##', '##..##', '##..##', '##..##', '######', '.####.'],
    N: ['##...##', '###..##', '####.##', '####.##', '##.####', '##.####', '##..###', '##...##', '##...##'],
    I: ['##', '##', '##', '##', '##', '##', '##', '##', '##'],
    T: ['######', '######', '..##..', '..##..', '..##..', '..##..', '..##..', '..##..', '..##..'],
    E: ['######', '######', '##....', '##....', '#####.', '#####.', '##....', '######', '######'],
    U: ['##..##', '##..##', '##..##', '##..##', '##..##', '##..##', '##..##', '######', '.####.'],
    M: ['##....##', '###..###', '########', '########', '##.##.##', '##.##.##', '##....##', '##....##', '##....##'],
    A: ['.####.', '######', '##..##', '##..##', '######', '######', '##..##', '##..##', '##..##'],
    P: ['#####.', '######', '##..##', '##..##', '######', '#####.', '##....', '##....', '##....'],
    S: ['.#####', '######', '##....', '##....', '#####.', '.#####', '....##', '######', '#####.'],
    4: ['##..##', '##..##', '##..##', '##..##', '######', '######', '....##', '....##', '....##'],
    0: ['.####.', '######', '##..##', '##..##', '##..##', '##..##', '##..##', '######', '.####.'],
  };
  const gear = (n, r) => (x, y, z) => {
    const d = hyp(x, y);
    if (abs(z) > .3 || d < r * .28 || d > r + (cos(n * Math.atan2(y, x)) > 0 ? .13 : -.13)) return 0;
    return d < r * .5 ? 2 : d > r - .2 ? (n > 9 ? 3 : 4) : 1;
  };
  // The palette: dark greys, deep blue, blue, aqua, turquoise, and the pale light at the centre of a glow.
  const G = '#2f3741', SL = '#4c5967', D = '#0b55c9', B = '#1296ff', Q = '#14c4ee', TQ = '#12f0d0', PALE = '#d7fff8';

  const word = text => {
    const cells = new Set();
    let x0 = 0;
    for (const ch of text) { GLYPH[ch].forEach((row, r) => [...row].forEach((v, c) => v === '#' && cells.add((x0 + c) + ',' + (8 - r)))); x0 += GLYPH[ch][0].length + 1; }
    const u = 5.4 / (x0 - 1), f = (x, y) => cells.has(Math.floor(x / u + (x0 - 1) / 2) + ',' + Math.floor(y / u + 4.5));
    const at = k => {
      const h = u / k, pts = [];
      for (let x = -2.7 + h / 2; x < 2.7; x += h) for (let y = -4.5 * u + h / 2; y < 4.5 * u; y += h) {
        if (!f(x, y)) continue;
        const edge = !(f(x - h, y) && f(x + h, y) && f(x, y - h) && f(x, y + h));
        for (let d = 0; d < 3; d++) if (d !== 1 || edge) pts.push({ x, y, z: (d - 1) * h, c: d === 2 ? 1 + Math.min(2, Math.floor((x + 2.7) / 1.8)) : 4 });
      }
      return { pts, h };
    };
    let k = 4, r = at(k);
    while (k > 1 && r.pts.length > N - 30) r = at(--k);
    return { ...r, w: 2.75, v: 4.5 * u + .12, colors: [TQ, Q, B, G], glow: [.5, .5, .5, 0], at(o, p, t) { o.z = p.z + sin(p.x * 1.7 - t * 1.8) * .16; } };
  };

  // glow: how much light each colour gives off, from 0. w, v: the half-width and half-height each shape needs. at(o, p, t, i) places block p at time t.
  const MODELS = {
    name: () => word('ITERUM'),
    apps: () => word('APPS'),
    lost: () => word('404'),
    gears() {                                // 12 and 8 teeth, turning 2:3 so they mesh
      const { h, pts } = fit(h => [...vox(gear(12, 1.05), 1.3, 1.3, .35, h, 0, -.7, 0), ...vox(gear(8, .7), .95, .95, .35, h, 1, 1.05, 0)]);
      return { pts, h, w: 1.95, v: 1.25, yaw: -.4, colors: [SL, TQ, B, Q], glow: [0, .75, .35, .4], at(o, p, t) { p.p ? turn(o, p, 1.05, 0, PI / 8 - t * .6) : turn(o, p, -.7, 0, t * .4); } };
    },
    bee() {                                  // Kunektor's bee: striped body, round head, beating wings
      const body = (x, y, z) => {
        const az = abs(z);
        if (hyp(x - 1.1, y - .08, z) < .6) return hyp(x - 1.45, y - .2, az - .3) < .22 ? 2 : 3;
        if ((x / 1.2) ** 2 + (y / .8) ** 2 + (z / .8) ** 2 < 1) return ((x + 3.2) % .56) < .28 ? 2 : 1;
        if (x < -1.1 && x > -1.5 && hyp(y, z) < .09) return 5;
        return x > 1.2 && x < 1.75 && y > .5 && abs(y - .55 - (x - 1.2) * .75) < .09 && abs(az - .24) < .07 ? 5 : 0;
      };
      const wing = (x, y, z) => ((x + .15) / .5) ** 2 + ((z - .75) / .68) ** 2 < 1 && abs(y) < .06 ? 4 : 0;
      const { h, pts } = fit(h => [...vox(body, 1.9, 1.1, .9, h), ...vox(wing, .8, .1, 1.5, h, 1), ...vox(wing, .8, .1, 1.5, h, 2)]);
      return { pts, h, w: 1.8, v: 1.3, yaw: -.4, colors: [TQ, '#0d1a24', B, PALE, Q], glow: [.5, 0, .25, .2, .7],
        at(o, p, t) {
          const bob = sin(t * 2) * .1;
          if (!p.p) { o.y = p.y + bob; return; }
          const a = .65 + sin(t * 8) * .3, s = p.p === 1 ? 1 : -1;
          o.y = .68 + bob + p.z * sin(a); o.z = s * p.z * cos(a);
        } };
    },
    wave() {                                 // a sheet of travelling waves
      const g = Math.min(46, Math.floor(Math.sqrt(N - 30))), h = 3.9 / g, pts = [];
      for (let i = 0; i < g; i++) for (let k = 0; k < g; k++) pts.push({ x: (i - (g - 1) / 2) * h, y: 0, z: (k - (g - 1) / 2) * h, c: 1 + Math.floor(k / g * 4) });
      return { pts, h, w: 2.3, v: 1.5, drop: .75, tilt: .32, yaw: .6, colors: [D, B, Q, TQ], glow: [.3, .3, .3, .3],
        at(o, p, t) { const r = hyp(p.x, p.z); o.y = (sin(p.x * 2.4 + t * 1.7) * .22 + cos(p.z * 2 - t * 1.3) * .2) + sin(r * 4 - t * 3) * .12; o.g = .12 + Math.max(0, o.y) * 2; } };
    },
    car() {                                  // a buggy with four turning wheels
      const body = (x, y, z) => {
        if (abs(x) < 1.75 && abs(z) < .72 && y > -.35 && y < .2) return abs(x) > 1.6 && y < .02 ? 3 : y < -.22 ? 4 : 1;
        if (x > -1.05 - (y - .2) * -.35 && x < .55 - (y - .2) * .45 && abs(z) < .64 && y >= .2 && y < .86) return y > .3 && y < .72 ? 2 : 1;
        if (x > -1.62 && x < -1.2 && abs(z) < .5 && y >= .2 && y < .52) return 3;
        return 0;
      };
      const wheel = (x, y, z) => { const d = hyp(x, y); return d > .46 || abs(z) > .2 ? 0 : d < .15 ? 3 : d < .32 && (abs(x) < .1 || abs(y) < .1) ? 5 : 4; };
      const C = [[-1.05, -.45, .78], [1.05, -.45, .78], [-1.05, -.45, -.78], [1.05, -.45, -.78]];
      const { h, pts } = fit(h => [...vox(body, 1.9, 1, .8, h), ...C.flatMap((c, i) => vox(wheel, .6, .6, .25, h, i + 1, ...c))]);
      return { pts, h, w: 2.1, v: 1.2, yaw: -.65, colors: ['#1478d8', '#0d1a24', TQ, '#3a444f', TQ], glow: [.12, 0, .9, 0, .45],
        at(o, p, t) { if (p.p) { const c = C[p.p - 1]; turn(o, p, c[0], c[1], -t * 3); o.y += sin(t * 7 + p.p) * .03; } else o.y = p.y + sin(t * 5) * .05 + sin(t * 3 + p.x) * .03; } };
    },
    cat() {
      const el = (x, y, cx, cy, a, b) => ((x - cx) / a) ** 2 + ((y - cy) / b) ** 2 < 1;
      const f = (x, y, z) => {
        const ax = abs(x), r = (x / 1.5) ** 2 + (y / 1.15) ** 2, dome = .75 * Math.sqrt(Math.max(0, 1 - r));
        if (ax > .95 && ax < 2 && abs(z - .3) < .07 && (abs(y + .18 + (ax - 1) * .04) < .05 || abs(y + .5 + (ax - 1) * .1) < .05)) return 5;
        if (r < 1 && abs(z) < dome + .1) {
          if (z > 0) {
            if (el(ax, y, .56, .16, .13, .2)) return 3;
            if (el(ax, y, .56, .16, .25, .32)) return 2;
            if (el(x, y, 0, -.24, .17, .12)) return 4;
            if (el(ax, y, .2, -.5, .34, .26)) return 2;
          }
          return 1;
        }
        if (y > .4 && y < 1.6 && ax > .15 + (y - .4) * .75 && ax < 1.5 - (y - .4) * .33 && abs(z) < .25)
          return z > .05 && y < 1.4 && ax > .36 + (y - .4) * .75 && ax < 1.34 - (y - .4) * .33 ? 6 : 1;
        return 0;
      };
      const { h, pts } = fit(h => vox(f, 2.1, 1.7, .9, h));
      return { pts, h, w: 2, v: 1.5, colors: ['#1c74bf', PALE, '#06141c', TQ, TQ, TQ], glow: [.1, .18, 0, .8, .7, .5],
        at(o, p, t) {
          const ear = p.y > .95 ? sin(t * 9) * Math.max(0, sin(t * 1.1) - .85) * .6 : 0;
          o.x = p.x + ear; o.y = p.y + sin(t * 1.6) * .05;
          if ((p.c === 3) && t % 3.4 < .14 ) o.y = .16 + (p.y - .16) * .12;      // blink
        } };
    },
    reel() {                                 // a film reel
      const f = (x, y, z) => {
        const d = hyp(x, y), az = abs(z);
        if (d < .14 || az > .4) return 0;
        if (az < .24) return d < 1.2 ? (d > 1.05 ? 3 : 4) : 0;
        if (d > 1.6) return 0;
        for (let k = 0; k < 5; k++) if (hyp(x - cos(k * PI * .4) * .98, y - sin(k * PI * .4) * .98) < .36) return 0;
        return d > 1.42 ? 2 : d < .42 ? 2 : 1;
      };
      const { h, pts } = fit(h => vox(f, 1.7, 1.7, .45, h));
      return { pts, h, w: 1.75, v: 1.7, yaw: .55, colors: ['#1a66b8', TQ, PALE, '#0d1319'], glow: [.1, .6, .2, 0], at(o, p, t) { turn(o, p, 0, 0, -t * .7); } };
    },
    shield() {
      const f = (x, y, z) => {
        if (y > 1.5 - .3 * sin(abs(x) / 1.4 * PI) || y < -1.75) return 0;
        const w = y > 0 ? 1.4 : 1.4 * Math.sqrt(Math.max(0, 1 - (y / 1.75) ** 2));
        if (abs(x) > w) return 0;
        const dome = .22 + .3 * (1 - (x / 1.5) ** 2), tick = Math.min(seg(x, y, -.65, 0, -.15, -.52), seg(x, y, -.15, -.52, .72, .58)) < .2;
        if (z > dome + (tick ? .16 : 0) || z < -.25) return 0;
        return tick && z > 0 ? 3 : abs(x) > w - .2 || y > 1.3 - .3 * sin(abs(x) / 1.4 * PI) ? 2 : 1;
      };
      const { h, pts } = fit(h => vox(f, 1.55, 1.85, .8, h));
      return { pts, h, w: 1.55, v: 1.8, yaw: -.35, colors: ['#46617a', B, TQ], glow: [0, .45, .85], at(o, p, t) { o.z = p.z + sin(hyp(p.x, p.y) * 3.2 - t * 2.6) * .06; } };
    },
    knot() {                                 // blocks running along a knot
      const n = N - 30, pts = [], cols = [D, B, Q, TQ, Q];
      for (let i = 0; i < n; i++) pts.push({ x: 0, y: 0, z: 0, u: i / n, a: i * 2.39996, c: 1 + Math.floor(i / n * 10) % 5 });
      const P = (u, o) => { const a = u * PI * 4, r = 1.15 + .48 * cos(a * 1.5); o[0] = r * cos(a); o[1] = r * sin(a); o[2] = .62 * sin(a * 1.5); }, A = [], E = [];
      return { pts, h: small.matches ? .16 : .115, w: 1.95, v: 1.95, colors: cols, glow: [.3, .3, .3, .3, .3], at(o, p, t) {
        const u = (p.u + t * .012) % 1;
        P(u, A); P(u + .002, E);
        // Two directions across the tube at this point.
        let tx = E[0] - A[0], ty = E[1] - A[1], tz = E[2] - A[2], l = hyp(tx, ty, tz); tx /= l; ty /= l; tz /= l;
        const k = hyp(tx, ty) || 1, nx = -ty / k, ny = tx / k, bx = -tz * ny, by = tz * nx, bz = tx * ny - ty * nx, c = cos(p.a) * .3, s = sin(p.a) * .3;
        o.x = A[0] + nx * c + bx * s; o.y = A[1] + ny * c + by * s; o.z = A[2] + bz * s; o.rz = u * PI * 4; o.g = .08 + .9 * Math.max(0, sin(p.u * PI * 8 - t * 1.8)) ** 3;
      } };
    },
    heap() {                                 // everything back in a pile
      const pts = [], n = N - 30;
      for (let i = 0; i < n; i++) {
        const a = rnd() * PI * 2, r = Math.sqrt(rnd()) * 3, top = 1.5 * Math.exp(-r * r / 2.2) + .1;
        pts.push({ x: cos(a) * r, y: -.6 + rnd() * top, z: sin(a) * r * .5, r: rnd() * 6, c: 1 + Math.floor(rnd() * 6) });
      }
      return { pts, h: small.matches ? .19 : .14, w: 3, v: .9, colors: [SL, G, B, TQ, D, Q], glow: [0, 0, .5, .75, .25, .5], at(o, p) { o.rz = p.r; } };
    },
    scope() {                                // an oscilloscope with a live trace
      const box = (x, y, z) => {
        const ax = abs(x), ay = abs(y);
        if (ax < 1.75 && ay < 1.15 && abs(z) < .4) return z > .2 && x > -1.55 && x < .75 && ay < .92 ? (z > .3 ? 0 : 2) : 1;
        for (const k of [.62, 0, -.62]) if (hyp(x - 1.22, y - k) < .25 && z >= .4 && z < .62) return 3;
        return ay >= 1.15 && y < 0 && y > -1.32 && ax > 1.2 && ax < 1.5 && abs(z) < .3 ? 1 : 0;
      };
      const { h, pts } = fit(h => {
        const a = vox(box, 1.9, 1.4, .7, h);
        for (let x = -1.45; x < .68; x += h * .4) a.push({ x, y: 0, z: .42, c: 4, p: 1 });
        return a;
      });
      return { pts, h, w: 1.85, v: 1.35, yaw: -.4, colors: [SL, '#08161c', B, TQ], glow: [0, .1, .45, 1], at(o, p, t) { if (p.p) { o.y = sin(p.x * 4.4 - t * 3) * .5 * (.75 + .25 * sin(t * .7)); o.g = 1.1; } } };
    },
    book() {                                 // an open book, its pages breathing
      const f = (x, y, z) => {
        const ax = abs(x), ay = abs(y), s = .34 * sin(Math.min(1, ax / 1.6) * PI * .85);
        if (ax < 1.75 && ay < 1.25 && z > s - .3 && z <= s - .12) return 1;
        if (ax < 1.6 && ay < 1.13 && z > s - .12 && z < s + .16) return z > s - .01 && ax > .25 && ax < 1.35 && ay < .85 && ((y + 3) % .36) < .13 ? 3 : 2;
        return 0;
      };
      const { h, pts } = fit(h => vox(f, 1.85, 1.35, .6, h));
      return { pts, h, w: 1.85, v: 1.35, tilt: -.35, yaw: .35, colors: [B, '#b9d3dc', TQ], glow: [.3, .03, .8], at(o, p, t) { o.z = p.z + (sin(t * 1.4 + abs(p.x) * 2) * .07 - .03) * abs(p.x); } };
    },
  };

  const cache = {};
  const build = key => {
    if (cache[key]) return cache[key];
    const m = MODELS[key]();
    m.pts = m.pts.slice(0, N);
    for (let i = m.pts.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [m.pts[i], m.pts[j]] = [m.pts[j], m.pts[i]]; }
    m.lit = m.glow;
    m.rgb = m.colors.map(c => new T.Color(c).convertSRGBToLinear());
    return cache[key] = m;
  };

  // --- Blocks -------------------------------------------------------------------------
  const pos = new Float32Array(N * 3), vel = new Float32Array(N * 3), size = new Float32Array(N), wait = new Float32Array(N);
  const stiff = new Float32Array(N), axis = [], col = mesh.instanceColor.array, spare = new Float32Array(N * 3);
  let first = true;
  const aim0 = new Float32Array(N * 3), tied = new Array(N);      // where each block was headed last frame, and for which model
  for (let i = 0; i < N; i++) {
    stiff[i] = 26 + rnd() * 34;
    axis.push(new T.Vector3(rnd() - .5, rnd() - .5, rnd() - .5).normalize());
    const a = rnd() * PI * 2, r = 1.5 + rnd() * .6;
    spare.set([cos(a) * r, (rnd() - .5) * 2.6, sin(a) * r], i * 3);
    pos.set([(rnd() - .5) * 14, (rnd() - .5) * 9, (rnd() - .5) * 8], i * 3);     // the page opens with them scattered
  }
  let model = null, old = null, active = '';
  const show = i => {
    const key = bands[i].dataset.model;
    if (key === active) return;
    active = key;
    old = model;
    model = build(key);
    for (let b = 0; b < N; b++) {
      wait[b] = old ? rnd() * .3 : rnd() * .6;
      if (!old || reduce) continue;
      const k = b * 3, f = 1.5 + rnd() * 3;      // a puff outwards, then the springs pull it together
      vel[k] += axis[b].x * f; vel[k + 1] += axis[b].y * f; vel[k + 2] += axis[b].z * f;
    }
    (window.requestIdleCallback || setTimeout)(() => { [i + 1, i - 1].forEach(j => bands[j] && build(bands[j].dataset.model)); });
  };

  // Light that spills out of the glowing blocks: a soft dot on every other one, added over whatever is behind.
  const haloMat = new T.ShaderMaterial({
    uniforms: { uSize: { value: 1 }, uI: { value: .16 } }, transparent: true, depthWrite: false,
    blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneFactor, blendSrcAlpha: T.ZeroFactor, blendDstAlpha: T.OneFactor,
    vertexShader: 'attribute float aG; attribute vec3 aC; varying vec3 vC; uniform float uSize; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * mv; float g = min(aG, 1.4); gl_PointSize = g < .2 ? 0. : uSize * (.6 + g * .5) / -mv.z; vC = pow(aC, vec3(.6)) * g; }',
    fragmentShader: 'varying vec3 vC; uniform float uI; void main() { float d = max(0., 1. - length(gl_PointCoord - .5) * 2.); gl_FragColor = vec4(vC * d * d * uI, 0.); }',
  });
  const dots = (p, c, g, mat, idx) => {
    const b = new T.BufferGeometry();
    b.setAttribute('position', new T.BufferAttribute(p, 3)); b.setAttribute('aC', new T.BufferAttribute(c, 3)); b.setAttribute('aG', new T.BufferAttribute(g, 1));
    if (idx) b.setIndex(idx);
    const d = new T.Points(b, mat);
    d.frustumCulled = false;
    return d;
  };
  const halo = dots(pos, col, glow, haloMat, Array.from({ length: N >> 1 }, (_, i) => i * 2));
  pivot.add(halo);
  // Plankton: specks drifting through the whole page, lighting up near the pointer.
  const K = small.matches ? 60 : 150, sp = new Float32Array(K * 3), sc3 = new Float32Array(K * 3), sg = new Float32Array(K), home = [];
  for (let i = 0; i < K; i++) { home.push([rnd(), rnd(), rnd() * 4 - 3, rnd() * 6.3]); sc3.set(i % 3 ? [.01, .86, .62] : [.02, .3, 1], i * 3); }
  const speckMat = haloMat.clone();
  speckMat.uniforms.uI.value = .55;
  const specks = dots(sp, sc3, sg, speckMat);
  scene.add(specks);
  const swim = () => {
    const w = W * unit * 1.2, h = H * unit * 1.2, px = ndc.x * W * unit / 2, py = ndc.y * H * unit / 2;
    for (let i = 0; i < K; i++) {
      const [a, b, z, f] = home[i], k = i * 3;
      const y = (((b + t * .006 + scrollY * unit / h * (.25 + (z + 3) * .06)) % 1) + 1) % 1;
      sp[k] = (a - .5) * w + sin(t * .35 + f) * .3; sp[k + 1] = (y - .5) * h; sp[k + 2] = z;
      const d = hyp(sp[k] - px, sp[k + 1] - py), n = .25 + .2 * sin(t * 1.3 + f * 3) + (d < 1.6 ? (1.6 - d) * .9 : 0);
      sg[i] += (Math.max(.2, n) - sg[i]) * .08;
    }
    ['position', 'aG'].forEach(n => { specks.geometry.attributes[n].needsUpdate = true; });
  };

  // --- Pointer ------------------------------------------------------------------------
  const ray = new T.Raycaster(), ndc = new T.Vector2(9, 9), plane = new T.Plane(new T.Vector3(0, 0, 1), 0), hit = new T.Vector3(0, 0, 99);
  let mx = 0, my = 0, yaw = 0, spin = 0, drag = null, moved = 0;
  if (!reduce) {
    addEventListener('pointermove', e => {
      if (e.pointerType === 'touch') return;
      mx = e.clientX / innerWidth - .5; my = e.clientY / innerHeight - .5;
      ndc.set(mx * 2, -my * 2);
      if (drag !== null) { const d = e.clientX - drag; drag = e.clientX; moved += abs(d); spin = d * .012; yaw += spin; }
    }, { passive: true });
    document.addEventListener('pointerleave', () => ndc.set(9, 9));
    addEventListener('pointerdown', e => {
      if (e.pointerType === 'touch' || e.button || !e.target.closest('.slot')) return;
      drag = e.clientX; moved = 0;
    });
    addEventListener('pointerup', () => { drag = null; });
    addEventListener('click', e => {           // knock the blocks apart
      if (!e.target.closest('.slot') || moved > 8) return;
      ndc.set(e.clientX / innerWidth * 2 - 1, 1 - e.clientY / innerHeight * 2);
      aim();
      for (let b = 0; b < N; b++) {
        const k = b * 3, x = pos[k] - hit.x, y = pos[k + 1] - hit.y, z = pos[k + 2] - hit.z + .6, d = hyp(x, y, z) || 1, f = 15 * Math.exp(-d * .9) / d * (.5 + rnd());
        vel[k] += x * f; vel[k + 1] += y * f; vel[k + 2] += z * f + f * .3;
      }
    });
  }
  const aim = () => {
    plane.constant = -pivot.position.z;
    ray.setFromCamera(ndc, cam);
    if (abs(ndc.x) > 1 || !ray.ray.intersectPlane(plane, hit)) hit.set(0, 0, 99); else pivot.worldToLocal(hit);
  };

  // --- Frame --------------------------------------------------------------------------
  let W = 1, H = 1, unit = 1, t = 0, last = 0, slow = 0, frames = 0, K2 = true, sc = 1, tilt = .15, base = 0, vh = 1;
  const q = new T.Quaternion(), qz = new T.Quaternion(), Z = new T.Vector3(0, 0, 1), M = new T.Matrix4(), V = new T.Vector3(), S = new T.Vector3();
  const o = { x: 0, y: 0, z: 0, rz: 0, s: 1 };
  const place = () => {
    // Which slot are we on, and how far towards the next?
    const R = slots.map(s => s.getBoundingClientRect()), mid = H / 2, cy = R.map(r => r.top + r.height / 2);
    if (R.length === 1) {                      // an inner page: one place for the blocks to stand
      show(0);
      const m = model, r = R[0], to = Math.min(r.width * unit / (2 * m.w), r.height * unit / (2 * m.v)) * .9;
      sc = first || reduce ? to : sc + (to - sc) * .08;
      first = false;
      pivot.position.set((r.left + r.width / 2 - W / 2) * unit, (mid - cy[0]) * unit, 0);
      pivot.scale.setScalar(sc);
      vh = m.drop ?? m.v; tilt = m.tilt ?? .12; base = m.yaw ?? 0;
      return r.bottom > -H * .3 && r.top < H * 1.3;
    }
    let a = 0;
    while (a < R.length - 2 && cy[a + 1] < mid) a++;
    const f = Math.max(0, Math.min(1, (mid - cy[a]) / (cy[a + 1] - cy[a]))), b = a + 1;
    let e = reduce ? +(f > .5) : Math.max(0, Math.min(1, (f - .28) / .44));
    e = e * e * (3 - 2 * e);
    show(f > .5 ? b : a);
    const A = build(bands[a].dataset.model), B = build(bands[b].dataset.model);
    const scale = (m, r) => Math.min(r.width * unit / (2 * m.w), r.height * unit / (2 * m.v)) * .92;
    const mix = (p, n) => p + (n - p) * e;
    const x = mix(R[a].left + R[a].width / 2, R[b].left + R[b].width / 2), y = mix(cy[a], cy[b]);
    const dip = b === R.length - 1 ? 1 : small.matches ? .75 : .12;      // smaller in flight, so it stays off the words
    sc = Math.max(.001, mix(scale(A, R[a]), scale(B, R[b])) * (1 - dip * sin(e * PI)));
    pivot.position.set((x - W / 2) * unit, (H / 2 - y) * unit, 0);
    pivot.scale.setScalar(sc);
    vh = mix(A.drop ?? A.v, B.drop ?? B.v);
    tilt = mix(A.tilt ?? .12, B.tilt ?? .12);
    base = mix(A.yaw ?? 0, B.yaw ?? 0);
    return true;
  };

  const frame = now => {
    const raw = (now - last) / 1000, dt = Math.min(raw, 1 / 30);
    last = now;
    const seen = place();
    mesh.visible = halo.visible = floor.visible = seen;
    if (!seen && !reduce) {                    // scrolled past: only the specks keep moving
      t += dt; swim(); renderer.render(scene, cam);
      requestAnimationFrame(frame);
      return;
    }
    if (!reduce) {
      t += dt;
      if (drag === null) { spin *= Math.exp(-dt * 3); yaw += spin - yaw * (1 - Math.exp(-dt * .6)); }
      aimRot(dt);
      pivot.updateMatrixWorld();
      aim();
    } else pivot.rotation.set(tilt, base, 0);
    const damp = Math.exp(-dt * 7), ease = reduce ? 1 : 1 - Math.exp(-dt * 6);
    for (let i = 0; i < N; i++) {
      const k = i * 3;
      if (wait[i] > 0 && !reduce) wait[i] -= dt;
      const m = wait[i] > 0 && old && !reduce ? old : model, p = m.pts[i];
      o.rz = 0; o.s = 1; o.g = -1;
      if (p) { o.x = p.x; o.y = p.y; o.z = p.z; m.at(o, p, t, i); }
      else {                                    // left over: a few spare parts drift round the model, the rest hide
        const a = t * .25 + i;
        o.x = spare[k] * cos(a) - spare[k + 2] * sin(a); o.z = spare[k] * sin(a) + spare[k + 2] * cos(a); o.y = spare[k + 1];
        o.s = i % 70 ? 0 : .7;
      }
      // How fast the block's place itself is moving, so a turning wheel carries its blocks instead of dragging them.
      let vx = 0, vy = 0, vz = 0;
      if (tied[i] === m && dt > 0) { vx = (o.x - aim0[k]) / dt; vy = (o.y - aim0[k + 1]) / dt; vz = (o.z - aim0[k + 2]) / dt; if (vx * vx + vy * vy + vz * vz > 60) vx = vy = vz = 0; }
      tied[i] = m; aim0[k] = o.x; aim0[k + 1] = o.y; aim0[k + 2] = o.z;
      let dist = 0;
      if (reduce) { pos[k] = o.x; pos[k + 1] = o.y; pos[k + 2] = o.z; }
      else {
        const s = wait[i] > 0 && !old ? 0 : stiff[i], dx = o.x - pos[k], dy = o.y - pos[k + 1], dz = o.z - pos[k + 2];
        let fx = dx * s, fy = dy * s, fz = dz * s;
        const hx = pos[k] - hit.x, hy = pos[k + 1] - hit.y, hd = hx * hx + hy * hy;
        if (hd < .5 && hit.z < 90) { const g = (.5 - hd) * 26; fx += hx * g; fy += hy * g; fz += g * .55; }   // the pointer pushes blocks aside
        vel[k] = vx + (vel[k] - vx + fx * dt) * damp; vel[k + 1] = vy + (vel[k + 1] - vy + fy * dt) * damp; vel[k + 2] = vz + (vel[k + 2] - vz + fz * dt) * damp;
        pos[k] += vel[k] * dt; pos[k + 1] += vel[k + 1] * dt; pos[k + 2] += vel[k + 2] * dt;
        dist = Math.max(0, hyp(dx, dy, dz) - .12);
      }
      size[i] += (m.h * o.s - size[i]) * ease;
      q.setFromAxisAngle(axis[i], Math.min(dist, 3) * 1.6);       // far from home = tumbling
      if (o.rz) q.multiply(qz.setFromAxisAngle(Z, o.rz));
      M.compose(V.set(pos[k], pos[k + 1], pos[k + 2]), q, S.setScalar(size[i])).toArray(mesh.instanceMatrix.array, i * 16);
      const ci = p ? p.c - 1 : i % m.rgb.length, c = m.rgb[ci];
      // Disturbed blocks flush turquoise and shine; at rest, a slow pulse of light passes through the lit parts.
      const stir = reduce ? 0 : Math.min(1, Math.max(0, hyp(vel[k] - vx, vel[k + 1] - vy, vel[k + 2] - vz) - .35) * .22), keep = 1 - stir;
      const beat = Math.max(0, sin(pos[k] * 1.5 + pos[k + 1] * 1.1 - t * 1.5));
      const g = o.s === 0 ? 0 : (o.g >= 0 ? o.g : m.lit[ci] * (.7 + .6 * beat * beat)) + stir * .9;
      glow[i] += (g - glow[i]) * ease;
      col[k] += (c.r * keep + .005 * stir - col[k]) * ease; col[k + 1] += (c.g * keep + .84 * stir - col[k + 1]) * ease; col[k + 2] += (c.b * keep + .64 * stir - col[k + 2]) * ease;
    }
    mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = glowAttr.needsUpdate = true;
    for (const n of ['position', 'aC', 'aG']) halo.geometry.attributes[n].needsUpdate = true;
    haloMat.uniforms.uSize.value = H * ratio / (2 * Math.tan(cam.fov * PI / 360)) * sc * model.h * 7;
    speckMat.uniforms.uSize.value = H * ratio / (2 * Math.tan(cam.fov * PI / 360)) * .16;
    if (!reduce) swim();
    ground.position.copy(pivot.position);
    ground.rotation.x = tilt + .22;
    ground.scale.setScalar(sc);
    floor.position.y = -vh - .2;
    sun.target.position.copy(pivot.position);
    sun.position.copy(pivot.position).add(V.set(-2.5, 7, 5));
    const sh = sun.shadow.camera, ext = 4.2 * sc;
    if (abs(sh.right - ext) > .02) { sh.left = sh.bottom = -ext; sh.right = sh.top = ext; sh.near = .5; sh.far = 20; sh.updateProjectionMatrix(); }
    renderer.render(scene, cam);

    // A slow machine gives up the shadows first, then some sharpness.
    if (!reduce && now > 3000 && raw < .25) {
      frames++; slow += raw > .04 ? 1 : 0;      // under 25 a second; a browser saving power runs at a steady 30
      if (frames === 90) {
        if (slow > 55) { if (renderer.shadowMap.enabled) { renderer.shadowMap.enabled = false; sun.castShadow = false; floor.material.opacity = 0; mesh.material.needsUpdate = true; } else if (K2) { K2 = false; pivot.remove(halo); } else if (ratio > .8) { ratio *= .8; resize(); } }
        frames = slow = 0;
      }
    }
    if (!reduce) requestAnimationFrame(frame);
  };
  const aimRot = dt => {
    const k = 1 - Math.exp(-dt * 5);
    pivot.rotation.y += (base + yaw + mx * .7 + sin(t * .5) * .16 - pivot.rotation.y) * k;
    pivot.rotation.x += (tilt + my * .35 - pivot.rotation.x) * k;
  };

  const resize = () => {
    W = canvas.clientWidth; H = canvas.clientHeight;
    renderer.setPixelRatio(ratio);
    renderer.setSize(W, H, false);
    cam.aspect = W / H;
    cam.updateProjectionMatrix();
    unit = 2 * Math.tan(cam.fov * PI / 360) * cam.position.z / H;
    if (reduce) requestAnimationFrame(frame);
  };
  // Apps page: the tile you point at, or tab to, gets built. Phones take turns.
  if (tiles.length) {
    const pick = el => { bands[0].dataset.model = el.dataset.model; if (reduce) requestAnimationFrame(frame); };
    tiles.forEach(el => { el.addEventListener('pointerenter', e => e.pointerType !== 'touch' && pick(el)); el.addEventListener('focusin', () => pick(el)); });
    if (small.matches) { let n = 0; setInterval(() => { if (!reduce && !document.hidden) pick(tiles[n++ % tiles.length]); }, 4200); }
    const queue = tiles.map(el => el.dataset.model), idle = window.requestIdleCallback || (f => setTimeout(f, 200));
    const prep = () => { const key = queue.shift(); if (key) { build(key); idle(prep); } };
    idle(prep);
  }
  new ResizeObserver(resize).observe(canvas);
  resize();
  if (reduce) addEventListener('scroll', () => requestAnimationFrame(frame), { passive: true });
  else requestAnimationFrame(now => { last = now; frame(now); });
})();
