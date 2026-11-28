(() => {
  const root = document.documentElement;
  const rows = [...document.querySelectorAll('.row')];
  const stage = document.querySelector('.stage');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let active = -1, kick = () => {};

  // --- Selection: the row the visitor is on. Works with or without the 3D stage. ---
  const select = i => {
    if (i === active) return;
    active = i;
    rows.forEach((r, j) => r.classList.toggle('on', j === i));
    kick();
  };
  root.classList.add('js');
  rows.forEach((r, i) => {
    r.addEventListener('pointerenter', () => select(i));
    r.addEventListener('focus', () => select(i));
  });
  // No hover on touch screens, so the selection follows the scroll: a line that slides
  // from the top of the screen to the bottom as the page scrolls picks the row under it.
  if (!matchMedia('(hover: hover)').matches) {
    addEventListener('scroll', () => {
      const max = root.scrollHeight - innerHeight;
      const y = (max > 0 ? scrollY / max : 0) * innerHeight;
      const i = rows.findIndex(r => r.getBoundingClientRect().bottom > y);
      select(i < 0 ? rows.length - 1 : i);
    }, { passive: true });
  }
  select(0);

  // --- 3D stage: one line-drawn object per project, in that project's colour. ---
  const T = window.THREE;
  let renderer;
  try { renderer = new T.WebGLRenderer({ antialias: true, alpha: true }); }
  catch { return; }                       // no three.js or no WebGL: the list stands alone
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  stage.append(renderer.domElement);
  root.classList.add('three');

  const scene = new T.Scene(), pivot = new T.Group();
  const cam = new T.PerspectiveCamera(35, 1, .1, 60);
  scene.add(pivot);

  const lines = (geo, color) => new T.LineSegments(geo, new T.LineBasicMaterial({ color }));
  const outline = (geo, color) => lines(new T.EdgesGeometry(geo, 20), color);

  const gear = (teeth, color) => {
    const pitch = teeth * .1125, s = new T.Shape();
    for (let i = 0; i < teeth * 4; i++) {
      const a = i / (teeth * 4) * Math.PI * 2, r = pitch + (i % 4 < 2 ? .15 : -.15);
      s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
    }
    const hole = new T.Path();
    hole.absarc(0, 0, pitch * .35, 0, Math.PI * 2, true);
    s.holes.push(hole);
    const geo = new T.ExtrudeGeometry(s, { depth: .4, bevelEnabled: false, curveSegments: 24 });
    geo.translate(0, 0, -.2);
    return outline(geo, color);
  };

  const models = {
    // Two meshing gears, 12 and 8 teeth, turning at the matching 2:3 ratio.
    gears(color) {
      const g = new T.Group(), a = gear(12, color), b = gear(8, color);
      a.position.x = -1.35; b.position.x = .9;
      g.add(a, b); g.position.x = .32; g.scale.setScalar(.72);
      g.tick = t => {
        a.rotation.z = -Math.PI / 48 + t * .5;                  // tooth centred on the line of centres
        b.rotation.z = Math.PI - 5 * Math.PI / 32 - t * .75;    // gap centred to receive it
      };
      return g;
    },
    // A waterfall of travelling waves, like a scope trace stacked in depth.
    signal(color) {
      const R = 16, N = 64, pos = new Float32Array(R * (N - 1) * 6);
      const geo = new T.BufferGeometry().setAttribute('position', new T.BufferAttribute(pos, 3));
      const o = lines(geo, color);
      const y = (x, z, t) => Math.sin(x * 3.2 + z * 1.6 + t * 2) * .32 * Math.cos(x * .92) ** 2;
      o.tick = t => {
        let k = 0;
        for (let r = 0; r < R; r++) {
          const z = (r / (R - 1) - .5) * 2.2;
          for (let i = 0; i < N - 1; i++) for (let e = 0; e < 2; e++) {
            const x = ((i + e) / (N - 1) - .5) * 3.4;
            pos[k++] = x; pos[k++] = y(x, z, t); pos[k++] = z;
          }
        }
        geo.attributes.position.needsUpdate = true;
      };
      return o;
    },
    // Three orbits, a nucleus and an electron on each orbit.
    atom(color) {
      const g = new T.Group(), dots = [];
      const ring = new T.BufferGeometry().setFromPoints(new T.EllipseCurve(0, 0, 1.6, .6).getPoints(96));
      const ball = new T.SphereGeometry(.07, 12, 8), fill = new T.MeshBasicMaterial({ color });
      for (let k = 0; k < 3; k++) {
        const orbit = new T.LineLoop(ring, new T.LineBasicMaterial({ color })), dot = new T.Mesh(ball, fill);
        orbit.rotation.z = k * Math.PI / 3;
        orbit.add(dot); dots.push(dot); g.add(orbit);
      }
      g.add(outline(new T.IcosahedronGeometry(.3, 0), color));
      g.tick = t => dots.forEach((d, k) => {
        const a = t * 1.6 + k * 2.1;
        d.position.set(Math.cos(a) * 1.6, Math.sin(a) * .6, 0);
      });
      return g;
    },
    // A pocket calculator: a display over four rows of keys, the keys rippling as if pressed in turn.
    keys(color) {
      const g = new T.Group(), keys = [], key = new T.EdgesGeometry(new T.BoxGeometry(.42, .42, .16));
      for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
        const k = lines(key, color);
        k.position.set((c - 1.5) * .58, -.2 - r * .62, 0);
        keys.push(k); g.add(k);
      }
      const display = outline(new T.BoxGeometry(2.1, .72, .16), color);
      display.position.y = .62;
      g.add(display); g.position.y = .58; g.scale.setScalar(.88);
      g.tick = t => keys.forEach((k, i) => { k.position.z = Math.max(0, Math.sin(t * 3 - i * .9)) * -.12; });
      return g;
    },
    // A solid inside a solid, turning against each other.
    solid(color) {
      const g = new T.Group(), inner = outline(new T.OctahedronGeometry(.75, 0), color);
      g.add(outline(new T.IcosahedronGeometry(1.5, 0), color), inner);
      g.tick = t => { inner.rotation.y = -t * .8; inner.rotation.x = t * .5; };
      return g;
    },
  };

  const objs = rows.map(r => {
    const color = getComputedStyle(r).getPropertyValue('--accent').trim();
    const o = (models[r.dataset.model] || models.solid)(color);
    o.userData.size = o.scale.x;          // the model's own full size
    o.userData.grow = 0;
    o.visible = false;
    pivot.add(o);
    return o;
  });

  let px = 0, py = 0, t = 0, last = 0, raf = 0, seen = true;
  const frame = now => {
    raf = 0;
    const dt = Math.min((now - last) / 1000, .05);
    last = now;
    if (!reduce) t += dt;
    const k = reduce ? 1 : 1 - Math.exp(-dt * 7);   // reduced motion: snap, no easing
    objs.forEach((o, i) => {
      const d = o.userData;
      d.grow += ((i === active) - d.grow) * k;
      o.visible = d.grow > .002;
      if (!o.visible) return;
      o.scale.setScalar(d.grow * d.size);
      o.tick(t);
    });
    pivot.rotation.y += (px * 1.1 + Math.sin(t * .4) * .3 - pivot.rotation.y) * k;
    pivot.rotation.x += (py * .7 + .35 - pivot.rotation.x) * k;
    renderer.render(scene, cam);
    if (!reduce && seen) raf = requestAnimationFrame(frame);
  };
  kick = () => { if (!raf) raf = requestAnimationFrame(frame); };

  if (!reduce) addEventListener('pointermove', e => {
    px = e.clientX / innerWidth - .5;
    py = e.clientY / innerHeight - .5;
  }, { passive: true });

  new ResizeObserver(() => {
    const w = stage.clientWidth, h = stage.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    cam.aspect = w / h;
    cam.position.z = 7.5 / Math.min(1, cam.aspect);   // keep the object inside a tall, narrow stage
    cam.updateProjectionMatrix();
    kick();
  }).observe(stage);
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen) kick(); }).observe(stage);
})();
