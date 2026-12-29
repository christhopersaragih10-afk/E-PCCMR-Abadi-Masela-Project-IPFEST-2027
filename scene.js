// Lapangan Abadi 3D (skematik, tidak berskala)
// Efek: instancing prosedural, tekstur PBR, refleksi planar, emissive bloom, garis volumetrik, color grading film
(function () {
  const box = document.getElementById('scene');
  if (!window.THREE || !THREE.EffectComposer || !THREE.UnrealBloomPass || !THREE.Reflector) {
    box.innerHTML = '<p class="err">Library 3D gagal dimuat — butuh koneksi internet.</p>'; return;
  }
  const T = THREE;
  const fx = { inst: true, pbr: true, refl: true, bloom: true, vol: true, grade: true };
  const lin = c => new T.Color(c).convertSRGBToLinear();
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  const renderer = new T.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  const DPR = Math.min(devicePixelRatio, 1.5);
  renderer.setPixelRatio(DPR);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  box.appendChild(renderer.domElement);
  const scene = new T.Scene();
  const HORIZON = lin(0xe7b98f);
  scene.fog = new T.Fog(HORIZON, 540, 1200);
  const cam = new T.PerspectiveCamera(42, 2, 1, 2500);

  // ---- langit sore + environment map untuk pantulan PBR
  const sunDir = new T.Vector3(-0.55, 0.42, 0.72).normalize();
  const skyMat = new T.ShaderMaterial({
    side: T.BackSide, depthWrite: false, fog: false,
    uniforms: { sunDir: { value: sunDir }, hor: { value: HORIZON }, zen: { value: lin(0x2d5f93) }, night: { value: 0 } },
    vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: `uniform vec3 sunDir, hor, zen; uniform float night; varying vec3 d;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
      float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+1.),f.x), f.y); }
      void main(){ vec3 v = normalize(d);
        vec3 c = mix(hor, zen, pow(clamp(v.y,0.,1.), .55));
        vec2 q = v.xz / (max(v.y, 0.) + .12) * 1.6;
        float cl = n(q) * .6 + n(q*2.7) * .3 + n(q*6.1) * .15;
        c = mix(c, mix(vec3(1.05,.78,.62), vec3(.025,.035,.065), night), smoothstep(.55,.9,cl) * smoothstep(.02,.2,v.y) * .6);
        float s = max(dot(v, sunDir), 0.);
        c += (vec3(1.,.62,.28) * pow(s, 12.) * .35 + vec3(1.,.85,.6) * pow(s, 900.) * 6.) * (1. - night);
        c += night * (vec3(.75,.85,1.) * smoothstep(.99965,.9998,s) * 2.2 + vec3(.05,.09,.18) * pow(s, 30.));
        vec3 cell = floor(v * 260.);
        c += night * step(.9965, fract(sin(dot(cell, vec3(12.9898,78.233,37.719))) * 43758.5453)) * smoothstep(.05,.3,v.y) * 1.1;
        gl_FragColor = linearToOutputTexel(vec4(c, 1.)); }`   // PMREM butuh keluaran ter-encode (RGBE)
  });
  const sky = new T.Mesh(new T.SphereGeometry(1400, 32, 20), skyMat); scene.add(sky);
  const pmrem = new T.PMREMGenerator(renderer);
  const envScene = new T.Scene(); envScene.add(new T.Mesh(new T.SphereGeometry(100, 32, 20), skyMat));
  const envMap = pmrem.fromScene(envScene, .02).texture;

  const hemi = new T.HemisphereLight(lin(0xbfd8ff), lin(0x3a3028), .55); scene.add(hemi);
  const sun = new T.DirectionalLight(lin(0xffd3a1), 1.9);
  sun.position.copy(sunDir).multiplyScalar(360); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -.0006; sun.shadow.normalBias = .6;
  Object.assign(sun.shadow.camera, { left: -320, right: 320, top: 220, bottom: -220, far: 800 });
  scene.add(sun);

  // ---- tekstur PBR prosedural: albedo + roughness + normal dari satu peta tinggi
  function canvasTex(N, paint, srgb) {
    const c = document.createElement('canvas'); c.width = c.height = N;
    paint(c.getContext('2d'), N);
    const t = new T.CanvasTexture(c);
    t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 8;
    if (srgb) t.encoding = T.sRGBEncoding;
    return t;
  }
  const speckle = (g, N, n, lo, hi, a, max) => {
    for (let i = 0; i < n; i++) {
      const v = lo + rnd() * (hi - lo) | 0, s = 1 + rnd() * max;
      g.fillStyle = `rgba(${v},${v},${v},${a})`; g.fillRect(rnd() * N, rnd() * N, s, s);
    }
  };
  function normalFrom(height, strength) {
    const N = height.image.width, src = height.image.getContext('2d').getImageData(0, 0, N, N).data;
    return canvasTex(N, g => {
      const out = g.createImageData(N, N), h = (x, y) => src[(((y + N) % N) * N + (x + N) % N) * 4] / 255;
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const v = new T.Vector3((h(x - 1, y) - h(x + 1, y)) * strength, (h(x, y + 1) - h(x, y - 1)) * strength, 1).normalize();
        out.data.set([(v.x + 1) * 127.5, (v.y + 1) * 127.5, (v.z + 1) * 127.5, 255], (y * N + x) * 4);
      }
      g.putImageData(out, 0, 0);
    });
  }
  function makeSet(base, paintH, paintA, rough, strength) {
    const height = canvasTex(256, (g, N) => { g.fillStyle = '#808080'; g.fillRect(0, 0, N, N); paintH(g, N); });
    return {
      map: canvasTex(256, (g, N) => { g.fillStyle = base; g.fillRect(0, 0, N, N); paintA(g, N); }, true),
      normalMap: normalFrom(height, strength),
      roughnessMap: canvasTex(256, (g, N) => { g.fillStyle = `rgb(${rough},${rough},${rough})`; g.fillRect(0, 0, N, N); speckle(g, N, 500, 90, 255, .35, 14); })
    };
  }
  const plates = (g, N, style, w) => {
    g.strokeStyle = style; g.lineWidth = w;
    for (let y = 0; y < N; y += 64) {
      g.beginPath(); g.moveTo(0, y + 1); g.lineTo(N, y + 1); g.stroke();
      for (let x = (y / 64 % 2) * 48; x < N; x += 96) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 64); g.stroke(); }
    }
  };
  const streaks = (g, N, n, rgb) => {
    for (let i = 0; i < n; i++) {
      const x = rnd() * N, y = rnd() * N, l = 12 + rnd() * 70, gr = g.createLinearGradient(0, y, 0, y + l);
      gr.addColorStop(0, `rgba(${rgb},.55)`); gr.addColorStop(1, `rgba(${rgb},0)`);
      g.fillStyle = gr; g.fillRect(x, y, 1 + rnd() * 4, l);
    }
  };
  const SETS = {
    paint: makeSet('#e6e6e6', (g, N) => { plates(g, N, '#505050', 3); speckle(g, N, 700, 100, 160, .5, 3); },
      (g, N) => { speckle(g, N, 1800, 150, 255, .18, 5); plates(g, N, 'rgba(0,0,0,.28)', 2); streaks(g, N, 40, '95,70,50'); }, 150, 3),
    rust: makeSet('#dcd6d2', (g, N) => { plates(g, N, '#404040', 4); speckle(g, N, 2500, 60, 200, .5, 5); },
      (g, N) => { speckle(g, N, 2000, 90, 230, .25, 8); streaks(g, N, 120, '110,55,20'); plates(g, N, 'rgba(0,0,0,.35)', 2); }, 190, 4),
    concrete: makeSet('#d8d5cd', (g, N) => { speckle(g, N, 5000, 40, 220, .5, 3); plates(g, N, '#303030', 2); },
      (g, N) => { speckle(g, N, 6000, 90, 250, .3, 4); }, 235, 2.5),
    ground: makeSet('#d0d0c8', (g, N) => speckle(g, N, 6000, 20, 240, .6, 7),
      (g, N) => speckle(g, N, 7000, 60, 255, .35, 9), 245, 4)
  };

  const pbrMats = [], mats = {};
  function mat(color, o = {}) {
    const key = color + JSON.stringify(o);
    if (mats[key]) return mats[key];
    const { tex = 'paint', ...rest } = o;
    if (rest.emissive !== undefined) rest.emissive = lin(rest.emissive);
    const m = new T.MeshStandardMaterial(Object.assign({ color: lin(color), roughness: .75, metalness: .35, envMap, envMapIntensity: .7 }, rest));
    m.userData = { set: SETS[tex], rough: m.roughness, metal: m.metalness };
    pbrMats.push(m); return (mats[key] = m);
  }
  function applyPBR(on) {
    pbrMats.forEach(m => {
      const s = on ? m.userData.set : null;
      m.map = s ? s.map : null; m.normalMap = s ? s.normalMap : null; m.roughnessMap = s ? s.roughnessMap : null;
      m.roughness = on ? Math.min(1, m.userData.rough * 1.35) : .85;
      m.metalness = on ? m.userData.metal : 0;
      m.envMapIntensity = on ? .7 : 0;
      m.needsUpdate = true;
    });
  }
  // UV mengikuti ukuran dunia supaya skala tekstur konsisten
  function worldUV(geo, texel = 14) {
    const p = geo.attributes.position, n = geo.attributes.normal, uv = geo.attributes.uv;
    if (!uv || !n) return geo;
    const type = geo.type;
    for (let i = 0; i < p.count; i++) {
      const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
      if (type === 'CylinderGeometry' && ay < .9) {
        const par = geo.parameters;
        uv.setXY(i, uv.getX(i) * Math.max(1, Math.round(6.283 * par.radiusBottom / texel)), uv.getY(i) * par.height / texel);
      } else if (ay >= ax && ay >= az) uv.setXY(i, p.getX(i) / texel, p.getZ(i) / texel);
      else if (ax >= az) uv.setXY(i, p.getZ(i) / texel, p.getY(i) / texel);
      else uv.setXY(i, p.getX(i) / texel, p.getY(i) / texel);
    }
    return geo;
  }
  function add(geo, color, x, y, z, parent, o) {
    const m = new T.Mesh(worldUV(geo), mat(color, o));
    m.position.set(x, y, z); m.castShadow = m.receiveShadow = true;
    (parent || scene).add(m); return m;
  }
  const bx = (w, h, d, c, x, y, z, p, o) => add(new T.BoxGeometry(w, h, d), c, x, y, z, p, o);
  const cy = (r, h, c, x, y, z, p, o, r2) => add(new T.CylinderGeometry(r2 === undefined ? r : r2, r, h, 24), c, x, y, z, p, o);
  const ball = (r, c, x, y, z, p, o) => add(new T.SphereGeometry(r, 32, 14, 0, Math.PI * 2, 0, Math.PI / 2), c, x, y, z, p, o);
  function pipe(pts, r, color, parent) {
    const curve = new T.CatmullRomCurve3(pts.map(p => new T.Vector3(...p)), false, 'catmullrom', 0.05);
    add(new T.TubeGeometry(curve, 160, r, 10, false), color, 0, 0, 0, parent, { metalness: .7, roughness: .45 });
    return curve;
  }
  // benda menyala (nilai > 1 = sumber bloom)
  const glowMat = (color, k) => { const m = new T.MeshBasicMaterial({ color: lin(color).multiplyScalar(k), toneMapped: false }); return m; };
  function lamp(x, y, z, color, parent, r = .45, k = 4) {
    const m = new T.Mesh(new T.SphereGeometry(r, 8, 8), glowMat(color, k));
    m.position.set(x, y, z); (parent || scene).add(m); return m;
  }

  // ---- instancing prosedural
  const instanced = new T.Group(); scene.add(instanced);
  const dummy = new T.Object3D();
  function scatter(geo, material, list, parent = instanced, shadow = true) {
    const m = new T.InstancedMesh(geo, material, list.length);
    list.forEach((it, i) => {
      dummy.position.set(it[0], it[1], it[2]);
      dummy.scale.set(it[3] || 1, it[4] || it[3] || 1, it[5] || it[3] || 1);
      dummy.rotation.set(0, it[6] || 0, 0); dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
      if (it[7]) m.setColorAt(i, it[7]);
    });
    m.castShadow = shadow; m.receiveShadow = true; parent.add(m); return m;
  }

  // ---- dasar laut & pulau Yamdena
  const seabed = bx(900, 2, 700, 0x5a5140, -100, -56, 0, null, { tex: 'ground', metalness: 0 });
  seabed.material = seabed.material.clone(); seabed.material.userData = mats[Object.keys(mats).pop()].userData; pbrMats.push(seabed.material);
  const coast = [[70,-150],[95,-80],[78,-20],[88,50],[72,110],[100,160],[360,160],[360,-150]];
  const shore = new T.Shape();
  coast.forEach((p, i) => i ? shore.lineTo(p[0], -p[1]) : shore.moveTo(p[0], -p[1]));
  const land = new T.ExtrudeGeometry(shore, { depth: 59, bevelEnabled: false }); land.rotateX(-Math.PI / 2);
  add(land, 0x3f5f30, 0, -55, 0, null, { tex: 'ground', metalness: 0, roughness: .9 });
  bx(200, 1, 222, 0x8f918c, 193, 4.3, 0, null, { tex: 'concrete', metalness: 0 });

  const coastX = z => { for (let i = 0; i < 5; i++) { const a = coast[i], b = coast[i + 1]; if (z >= a[1] && z <= b[1]) return a[0] + (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]); } return 90; };
  const onPad = (x, z) => x < 296 && x > 88 && Math.abs(z) < 115;
  const trunks = [], crowns = [], palms = [], grass = [], rocks = [];
  while (trunks.length < 2600) {
    const x = 78 + rnd() * 278, z = -146 + rnd() * 300;
    const clump = Math.sin(x * .07) * Math.cos(z * .055) + Math.sin((x + z) * .11) * .5;
    if (onPad(x, z) || x < coastX(z) + 5 || rnd() > .55 + clump * .45) continue;
    const s = .55 + rnd() * .8, c = new T.Color().setHSL(.27 + rnd() * .08, .42, .09 + rnd() * .09);
    trunks.push([x, 4 + s * 1.2, z, s]);
    crowns.push([x, 4 + s * 3.6, z, s * (1 + rnd() * .3), s * (.8 + rnd() * .5), s, rnd() * 6, c]);
  }
  for (let i = 0; i < 5200; i++) {
    const x = 76 + rnd() * 280, z = -146 + rnd() * 300;
    if (!onPad(x, z) && x > coastX(z) + 1) grass.push([x, 4.6, z, .5 + rnd(), .5 + rnd() * 1.4, .5 + rnd(), rnd() * 6]);
  }
  for (let i = 0; i < 700; i++) {
    const z = -146 + rnd() * 300;
    rocks.push([coastX(z) + rnd() * 5 - 2.5, -.5 + rnd() * 3.5, z, .6 + rnd() * 1.8, .5 + rnd(), .6 + rnd() * 1.8, rnd() * 6]);
  }
  for (let i = 0; i < 500; i++) rocks.push([-240 + rnd() * 300, -54.5, -150 + rnd() * 300, .5 + rnd() * 3, .4 + rnd() * 1.5, .5 + rnd() * 3, rnd() * 6]);
  scatter(new T.CylinderGeometry(.25, .4, 2.6, 5), mat(0x5b4330, { tex: 'ground', metalness: 0 }), trunks);
  const crownMat = new T.MeshStandardMaterial({ color: 0xffffff, roughness: .9, flatShading: true });
  scatter(new T.IcosahedronGeometry(2.1, 0), crownMat, crowns);
  scatter(new T.ConeGeometry(.5, 1.2, 4), mat(0x55752f, { tex: 'ground', metalness: 0 }), grass, instanced, false);
  scatter(new T.DodecahedronGeometry(1.2, 0), mat(0x6b665c, { tex: 'ground', metalness: 0 }), rocks);

  // ---- FPSO (terinspirasi bentuk FPSO modern: lambung hitam-merah, dek proses padat, menara flare kisi)
  // Sumbu lokal: +x = haluan. Kapal diputar 180° supaya flare di kiri dan helideck di kanan.
  const fpso = new T.Group(); fpso.position.set(-105, 0, 0); fpso.rotation.y = Math.PI; scene.add(fpso);
  const UP = new T.Vector3(0, 1, 0);
  // semua baja struktur, pipa, pelat dan peralatan kecil digabung per bentuk + warna (InstancedMesh)
  const bins = {};
  function bin(shape, color, parent, item) {
    const key = shape + color + parent.uuid;
    (bins[key] || (bins[key] = { shape, color, parent, list: [] })).list.push(item);
  }
  const beam = (a, b, th, color, parent = fpso) => bin('beam', color, parent, { a: new T.Vector3(...a), b: new T.Vector3(...b), th });
  const tube = (a, b, r, color, parent = fpso) => bin('tube', color, parent, { a: new T.Vector3(...a), b: new T.Vector3(...b), th: r });
  const plate = (w, h, d, color, x, y, z, parent = fpso) => bin('plate', color, parent, { p: [x, y, z], s: [w, h, d] });
  const drum = (r, len, color, x, y, z, axis = 'y', parent = fpso) => bin('drum', color, parent, { p: [x, y, z], s: [r, len, r], axis });
  const knob = (r, color, x, y, z, parent = fpso) => bin('knob', color, parent, { p: [x, y, z], s: [r, r, r] });
  const nightBins = {};
  const nightLamp = (parent, x, y, z) => (nightBins[parent.uuid] || (nightBins[parent.uuid] = { parent, list: [] })).list.push([x, y, z]);
  function buildBeams() {
    const geos = {
      beam: new T.BoxGeometry(1, 1, 1), plate: new T.BoxGeometry(1, 1, 1),
      tube: new T.CylinderGeometry(1, 1, 1, 7), drum: new T.CylinderGeometry(1, 1, 1, 14), knob: new T.SphereGeometry(1, 10, 8)
    };
    Object.values(bins).forEach(({ shape, color, parent, list }) => {
      const round = shape === 'tube' || shape === 'drum' || shape === 'knob';
      const m = new T.InstancedMesh(geos[shape], mat(color, { tex: 'paint', metalness: round ? .65 : .4, roughness: round ? .4 : .62 }), list.length);
      list.forEach((it, i) => {
        dummy.quaternion.identity();
        if (it.a) {
          const d = it.b.clone().sub(it.a), len = d.length();
          dummy.position.copy(it.a).add(it.b).multiplyScalar(.5);
          dummy.quaternion.setFromUnitVectors(UP, d.normalize());
          dummy.scale.set(it.th, len, it.th);
        } else {
          dummy.position.set(...it.p); dummy.scale.set(...it.s);
          if (it.axis === 'x') dummy.rotation.z = Math.PI / 2;
          if (it.axis === 'z') dummy.rotation.x = Math.PI / 2;
        }
        dummy.updateMatrix(); m.setMatrixAt(i, dummy.matrix);
      });
      m.castShadow = m.receiveShadow = true; m.frustumCulled = false; parent.add(m);
    });
    dummy.quaternion.identity();
  }
  const YEL = 0xe0a21c, CRM = 0xd9d4c4, GRY = 0x8f979c, ORG = 0xd1701c, STL = 0xc3c9cd, DRK = 0x3a4147, RED = 0xa5231b;
  const pick = a => a[rnd() * a.length | 0];
  const rail = (a, b, color = YEL, parent = fpso) => {
    const len = Math.hypot(b[0] - a[0], b[2] - a[2]), n = Math.max(1, Math.round(len / 1.3));
    for (let k = 0; k <= n; k++) { const x = a[0] + (b[0] - a[0]) * k / n, z = a[2] + (b[2] - a[2]) * k / n; beam([x, a[1], z], [x, a[1] + 1.1, z], .07, color, parent); }
    for (const h of [.6, 1.1]) beam([a[0], a[1] + h, a[2]], [b[0], b[1] + h, b[2]], .08, color, parent);
  };
  function stairs(x, y, z, H, dir) {
    for (let k = 0; k < 9; k++) plate(.45, .09, 1.2, GRY, x + dir * k * .5, y + (k + 1) * H / 9, z);
    for (const s of [-.65, .65]) { beam([x, y, z + s], [x + dir * 4.5, y + H, z + s], .14, YEL); beam([x, y + 1.1, z + s], [x + dir * 4.5, y + H + 1.1, z + s], .07, YEL); }
  }

  // ---- lambung
  const outline = [[-108,-12.5],[-102,-14.5],[50,-14.5],[62,-10],[70,-3.5],[70,3.5],[62,10],[50,14.5],[-102,14.5],[-108,12.5]];
  const hull = new T.Shape();
  outline.forEach((p, i) => i ? hull.lineTo(...p) : hull.moveTo(...p));
  const extr = d => { const g = new T.ExtrudeGeometry(hull, { depth: d, bevelEnabled: false }); g.rotateX(-Math.PI / 2); return g; };
  add(extr(6), RED, 0, -3, 0, fpso, { tex: 'rust' });
  add(extr(4.2), 0x17191c, 0, 3, 0, fpso, { tex: 'rust' });
  add(extr(.4), 0x7a2a22, 0, 7.2, 0, fpso, { tex: 'rust' });
  drum(3.2, 7, RED, 69, -.6, 0, 'x'); knob(3.2, RED, 72.5, -.6, 0);                 // haluan bulb
  outline.forEach((a, i) => {
    const b = outline[(i + 1) % outline.length];
    rail([a[0], 7.6, a[1]], [b[0], 7.6, b[1]]);
    beam([a[0] * 1.004, 6.9, a[1] * 1.02], [b[0] * 1.004, 6.9, b[1] * 1.02], .35, DRK);     // sabuk gesek
    beam([a[0] * 1.004, 3, a[1] * 1.02], [b[0] * 1.004, 3, b[1] * 1.02], .22, 0xe8e6df);    // garis air
  });
  for (let x = -99; x <= 46; x += 5) for (const z of [-14.75, 14.75]) { beam([x, 3.4, z], [x, 6.8, z], .22, DRK); }
  for (let x = -98; x <= 44; x += 12) for (const z of [-15, 15]) drum(.9, 2.4, 0x151515, x + 3, 2.2, z, 'x');   // fender
  for (let k = 0; k < 8; k++) for (const z of [-14.72, 14.72]) { plate(1.1, .14, .1, 0xffffff, 47, -.5 + k * .9, z); plate(1.1, .14, .1, 0xffffff, -100, -.5 + k * .9, z); }
  for (let x = -100; x <= 58; x += 10) for (const z of [-1, 1]) { const zz = z * (x > 50 ? 9 : 13); drum(.45, .9, DRK, x, 8.1, zz); knob(.55, DRK, x, 8.6, zz); }

  // ---- modul proses bertingkat yang padat
  function topside(x0, x1, z0, z1, levels) {
    const xs = [], zs = [];
    for (let i = 0, n = Math.max(1, Math.round((x1 - x0) / 5)); i <= n; i++) xs.push(x0 + (x1 - x0) * i / n);
    for (let i = 0, n = Math.round((z1 - z0) / 5.6); i <= n; i++) zs.push(z0 + (z1 - z0) * i / n);
    const base = 10, H = 4.3, top = base + levels * H;
    for (const x of xs) for (const z of zs) { beam([x, 7.6, z], [x, top, z], .32, CRM); plate(.8, .4, .8, DRK, x, 7.8, z); }
    for (let l = 0; l <= levels; l++) {
      const y = base + l * H;
      for (const z of zs) beam([x0, y, z], [x1, y, z], .3, l % 2 ? CRM : YEL);
      for (const x of xs) beam([x, y, z0], [x, y, z1], .26, CRM);
      for (let x = x0 + 1.2; x < x1; x += 1.2) beam([x, y - .1, z0], [x, y - .1, z1], .08, GRY);
      rail([x0, y, z0], [x1, y, z0]); rail([x0, y, z1], [x1, y, z1]); rail([x0, y, z0], [x0, y, z1]); rail([x1, y, z0], [x1, y, z1]);
      for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < zs.length - 1; j++) {
        const cx = (xs[i] + xs[i + 1]) / 2, cz = (zs[j] + zs[j + 1]) / 2, w = xs[i + 1] - xs[i], d = zs[j + 1] - zs[j];
        if (rnd() < .55) plate(w - .2, .12, d - .2, pick([GRY, DRK, 0x6d6a60]), cx, y + .05, cz);
        if (l === levels) {                                   // atap: cooler, vent, davit
          const r = rnd();
          if (r < .3) { plate(w - 1, 1.1, d - 1, STL, cx, y + .9, cz); for (const dx of [-1, 1]) drum(.9, .3, DRK, cx + dx, y + 1.6, cz); }
          else if (r < .55) { drum(.35, 2.6 + rnd() * 3, STL, cx, y + 2, cz); knob(.5, STL, cx, y + 3.6, cz); }
          else if (r < .7) { beam([cx, y, cz], [cx, y + 3, cz], .2, YEL); beam([cx, y + 3, cz], [cx + 2, y + 3.4, cz], .16, YEL); }
          continue;
        }
        const r = rnd();
        if (r < .2) { const rr = .85 + rnd() * .5; drum(rr, w - 1, pick([STL, CRM, GRY]), cx, y + 1.5, cz, 'x'); knob(rr, STL, cx - w / 2 + .5, y + 1.5, cz); knob(rr, STL, cx + w / 2 - .5, y + 1.5, cz); plate(.4, .8, 1.4, DRK, cx - w / 4, y + .4, cz); plate(.4, .8, 1.4, DRK, cx + w / 4, y + .4, cz); }
        else if (r < .36) { const rr = .7 + rnd() * .55; drum(rr, H - .9, STL, cx, y + (H - .9) / 2, cz); knob(rr, STL, cx, y + H - .9, cz); for (const h of [1, 2.4]) drum(rr + .15, .12, YEL, cx, y + h, cz); }
        else if (r < .55) { for (let k = 0; k < 3; k++) drum(.42, w - .9, pick([STL, ORG, CRM]), cx, y + .7 + k * .95, cz + (k % 2 ? .8 : -.2), 'x'); }
        else if (r < .75) { plate(1.6 + rnd() * 2, 1.3 + rnd() * 1.2, 1.4 + rnd() * 1.6, pick([GRY, CRM, 0x5f7d8c, 0xd9d4c4]), cx, y + 1.1, cz); drum(.3, 1.4, DRK, cx + 1.2, y + .9, cz + 1, 'z'); knob(.55, ORG, cx + 1.2, y + .9, cz + 1.8); }
        else for (let k = 0; k < 4; k++) { const vx = cx + (rnd() - .5) * (w - 1), vz = cz + (rnd() - .5) * (d - 1); tube([vx, y, vz], [vx, y + 1.6 + rnd() * 2, vz], .14, pick([ORG, YEL, STL])); knob(.28, RED, vx, y + 1.2, vz); }
        for (let k = 0; k < 4; k++) {                        // pipa antar-sel dengan belokan
          const py = y + 1.2 + rnd() * (H - 1.8), pz = zs[j] + rnd() * d, qz = zs[j] + rnd() * d, col = pick([YEL, CRM, STL, ORG, STL]), rr = .09 + rnd() * .17;
          tube([xs[i], py, pz], [cx, py, pz], rr, col); tube([cx, py, pz], [cx, py, qz], rr, col); tube([cx, py, qz], [xs[i + 1], py, qz], rr, col);
          knob(rr * 1.25, col, cx, py, pz); knob(rr * 1.25, col, cx, py, qz);
        }
      }
      for (let x = x0; x <= x1; x += 2.4) { nightLamp(fpso, x, y + .7, z0 - .2); nightLamp(fpso, x, y + .7, z1 + .2); }
      if (l === levels) continue;
      for (let i = 0; i < xs.length - 1; i++) for (const z of [z0, z1]) { beam([xs[i], y, z], [xs[i + 1], y + H, z], .14, i % 2 ? CRM : GRY); if (i % 2) beam([xs[i + 1], y, z], [xs[i], y + H, z], .14, CRM); }
      stairs(l % 2 ? x1 - 5 : x0 + .5, y, z1 + .9, H, 1);
    }
  }
  topside(-79, -64, -12, 12, 3); topside(-60, -41, -12, 12, 3); topside(-37, -23, -12, 12, 3); topside(-20, -2, -12, 12, 4); topside(1, 19, -12, 12, 3); topside(22, 37, -12, 12, 3);
  // rak pipa utama di sepanjang kedua sisi
  for (const side of [-13.2, 13.2]) {
    for (let x = -80; x <= 44; x += 4) { beam([x, 7.6, side - .9], [x, 10, side - .9], .2, CRM); beam([x, 7.6, side + .7], [x, 10, side + .7], .2, CRM); beam([x, 9.4, side - .9], [x, 9.4, side + .7], .2, CRM); }
    for (let k = 0; k < 4; k++) tube([-80, 9.75, side - .75 + k * .45], [44, 9.75, side - .75 + k * .45], .2, [YEL, CRM, ORG, STL][k]);
  }
  for (let k = 0; k < 3; k++) tube([-80, 8 + k * .5, -12.6], [44, 8 + k * .5, -12.6], .16, [STL, YEL, STL][k]);
  // turbin gas, saluran buang & cerobong
  for (let i = 0; i < 4; i++) {
    const x = -35 + i * 4.6;
    plate(3.8, 3.2, 7, GRY, x, 24.6, -5); plate(3, .8, 5, DRK, x, 26.6, -5);
    for (let k = 0; k < 5; k++) plate(3.9, .12, 7.1, DRK, x, 23.3 + k * .65, -5);
    plate(2.3, 11, 2.3, 0x6b7075, x, 32, -6.5); plate(2.7, .9, 2.7, DRK, x, 37.8, -6.5); plate(2.5, .3, 2.5, ORG, x, 34, -6.5);
    drum(.9, 2.6, STL, x, 27.6, -2.6, 'z');
  }
  // kolom proses tinggi
  for (const [x, z, h, r] of [[-12, -5, 14, 1.9], [-6, 5, 17, 1.4], [8, -6, 12, 1.5], [29, 5, 15, 1.7], [-72, -5, 14, 1.6], [-52, 5, 18, 1.3], [-46, -6, 11, 1.9]]) {
    const y0 = x < -38 ? 23 : x < -2 ? 27 : 23;
    drum(r, h, STL, x, y0 + h / 2 - 1, z); knob(r, STL, x, y0 + h - 1, z);
    for (let k = 1; k < 4; k++) { drum(r + .55, .15, YEL, x, y0 - 1 + k * h / 4, z); }
    tube([x + r + .3, y0 - 4, z], [x + r + .3, y0 + h - 1, z], .22, YEL);
  }

  // ---- menara flare kisi di haluan
  const flames = [];
  function flame(x, y, z, sc, parent) {
    const g = new T.Group(); g.position.set(x, y, z); parent.add(g);
    [[0xff5a0a, 1.8, 7, 2.5], [0xffd060, 1, 4.5, 5]].forEach(([c, r, h, k]) => {
      const m = new T.Mesh(new T.ConeGeometry(r * sc, h * sc, 12), glowMat(c, k));
      m.position.y = h * sc / 2 - 3 * sc; g.add(m);
    });
    g.add(new T.PointLight(lin(0xff7a20), 2.2, 90, 2)); flames.push(g);
  }
  const FX = 49, SEG = 14, TH = 64;
  const half = k => 6.2 - 5 * Math.pow(k / SEG, .8);
  const corner = (k, c) => { const w = half(k); return [FX + [-w, w, w, -w][c], 7.6 + TH * k / SEG, [-w, -w, w, w][c]]; };
  for (let k = 0; k < SEG; k++) for (let c = 0; c < 4; c++) {
    const n = (c + 1) % 4;
    beam(corner(k, c), corner(k + 1, c), .46, CRM);
    beam(corner(k + 1, c), corner(k + 1, n), .2, k % 2 ? YEL : CRM);
    beam(corner(k, c), corner(k + 1, n), .14, CRM);
    beam(corner(k, n), corner(k + 1, c), .14, CRM);
    nightLamp(fpso, ...corner(k + 1, c));
  }
  for (const k of [3, 6, 9, 12, 14]) {
    const w = half(k) + 1.3, y = 7.6 + TH * k / SEG;
    plate(w * 2, .18, w * 2, GRY, FX, y, 0);
    rail([FX - w, y, -w], [FX + w, y, -w]); rail([FX + w, y, -w], [FX + w, y, w]); rail([FX + w, y, w], [FX - w, y, w]); rail([FX - w, y, w], [FX - w, y, -w]);
    lamp(FX + w, y + 1.4, w, 0xffc56e, fpso, .28);
  }
  for (const [dx, dz, r] of [[0, 0, .5], [.8, .4, .2], [-.7, -.5, .2]]) tube([FX + dx, 7.6, dz], [FX + dx, 75, dz], r, GRY);
  flame(FX, 78, 0, 1, fpso); lamp(FX + 1.6, 72, 1.6, 0xff3020, fpso);
  drum(2.2, 6, STL, FX - 8, 11.5, 0, 'x'); knob(2.2, STL, FX - 11, 11.5, 0); knob(2.2, STL, FX - 5, 11.5, 0);   // KO drum
  tube([FX - 8, 13.5, 0], [FX, 16, 0], .5, STL);

  // ---- reel umbilical & peralatan haluan
  for (const z of [-6, -2, 4]) {
    const t = new T.Mesh(new T.TorusGeometry(3.6, .28, 8, 28), mat(CRM)); t.position.set(63, 12, z); fpso.add(t);
    for (let a = 0; a < 8; a++) beam([63, 12, z], [63 + Math.cos(a * .785) * 3.6, 12 + Math.sin(a * .785) * 3.6, z], .16, CRM);
    drum(1.8, 1.4, DRK, 63, 12, z, 'z');
    beam([60, 7.6, z], [63, 12, z], .4, YEL); beam([66, 7.6, z], [63, 12, z], .4, YEL);
  }
  beam([60, 7.6, 7], [72, 15, 7], .5, YEL); beam([60, 9.6, 7], [72, 15, 7], .25, YEL);
  for (let k = 0; k < 6; k++) beam([61 + k * 1.8, 8.2 + k * 1.1, 7], [61 + k * 1.8, 10.3 + k * .75, 7], .14, YEL);

  // ---- crane kisi kuning
  for (const [x, z, dir, len] of [[-21.5, -13.4, 1, 22], [20.5, 13.4, -1, 24], [40, -9, -1, 15], [-62, 13.4, 1, 20]]) {
    drum(1.3, 22, YEL, x, 18.5, z); plate(3.8, 3, 3.4, YEL, x, 30.8, z); plate(1.6, 1.4, 1.8, 0x27404f, x + dir * 2, 31, z + 1);
    const tip = [x + dir * len, 40, z * .5];
    const pt = (f, o, up) => [x + (tip[0] - x) * f, 31 + 9 * f + up * (1 - f * .8), z + (tip[2] - z) * f + o * (1 - f * .8)];
    for (const [o, u] of [[-1, 0], [1, 0], [0, 1.6]]) beam(pt(0, o, u), tip, .26, YEL);
    for (let k = 0; k < 10; k++) { const f = k / 10, g = (k + 1) / 10; beam(pt(f, -1, 0), pt(g, 1, 0), .1, YEL); beam(pt(f, -1, 0), pt(f, 0, 1.6), .1, YEL); beam(pt(f, 1, 0), pt(g, 0, 1.6), .1, YEL); }
    beam([x, 39, z], tip, .1, GRY); beam([x, 32, z], [x, 39, z], .4, YEL);
    beam(tip, [tip[0], 30, tip[2]], .08, DRK); knob(.6, DRK, tip[0], 30, tip[2]);
    lamp(tip[0], tip[1] + .6, tip[2], 0xff3020, fpso);
  }

  // ---- akomodasi bertingkat + helideck di buritan
  const windows = [];
  for (const [x0, x1, y, h, hz] of [[-103,-83,7.6,3.4,13.8], [-102,-84,11,3.4,13], [-101,-85,14.4,3.4,12], [-101,-86,17.8,3.4,11], [-100,-87,21.2,3.4,10], [-97,-87,24.6,3.6,9]]) {
    bx(x1 - x0, h, hz * 2, 0xeeeadd, (x0 + x1) / 2, y + h / 2, 0, fpso);
    plate(x1 - x0 + 1.4, .22, hz * 2 + 1.4, GRY, (x0 + x1) / 2, y + h, 0);
    rail([x1 + .6, y + h, -hz - .6], [x1 + .6, y + h, hz + .6], 0xdfe3e5);
    for (const s of [-1, 1]) rail([x0, y + h, s * (hz + .6)], [x1 + .6, y + h, s * (hz + .6)], 0xdfe3e5);
    for (let z = -hz + 1; z <= hz - 1; z += 1.5) if (rnd() > .2) windows.push([x1 + .02, y + 1.8, z]);
    for (let x = x0 + 1.5; x < x1 - 1; x += 1.7) for (const s of [-1, 1]) plate(.8, .9, .15, 0x27404f, x, y + 1.8, s * (hz + .02));
  }
  scatter(new T.BoxGeometry(.2, .9, .9), glowMat(0xffd48a, 2), windows, fpso, false);
  plate(9, 2.4, 14, 0x27404f, -91, 29.4, 0);                                        // anjungan
  plate(10, .4, 15, CRM, -91, 30.8, 0);
  cy(11, .8, 0x4f9a5a, -111, 33, 0, fpso); cy(11.8, .35, YEL, -111, 32.5, 0, fpso);
  for (const [dx, dz] of [[0, 0], [-2.8, 0], [2.8, 0]]) plate(dx ? 1 : 5.4, .2, dx ? 6.6 : 1, 0xffffff, -111 + dx, 33.5, dz);
  for (let a = 0; a < 16; a++) { const c = Math.cos(a * .3927), s = Math.sin(a * .3927); beam([-111 + c * 11.6, 32.4, s * 11.6], [-111 + c * 13.4, 31.6, s * 13.4], .14, ORG); lamp(-111 + c * 10.6, 33.6, s * 10.6, 0x66ff99, fpso, .24); }
  for (const z of [-7, 0, 7]) { beam([-102, 13, z * .7], [-111, 32.2, z], .55, CRM); beam([-101, 24, z * .7], [-111, 32.2, z], .4, CRM); beam([-102, 32.2, z], [-119, 32.2, z], .4, CRM); }
  for (const x of [-99, -93, -87]) for (const s of [-1, 1]) {
    drum(1.15, 4.6, 0xe2641c, x, 12.6, s * 15.2, 'x'); knob(1.15, 0xe2641c, x - 2.3, 12.6, s * 15.2); knob(1.15, 0xe2641c, x + 2.3, 12.6, s * 15.2);
    for (const dx of [-1.6, 1.6]) { beam([x + dx, 11, s * 13.6], [x + dx, 15, s * 13.8], .22, YEL); beam([x + dx, 15, s * 13.8], [x + dx, 14.6, s * 15.6], .22, YEL); }
  }
  for (const [x, z, r] of [[-95, -6, 1.6], [-89, 6, 1.6], [-98, 4, .9]]) { tube([x, 28, z], [x, 36, z], .3, CRM); knob(r, 0xf4f4f0, x, 36.6, z); }
  for (const z of [-3, 3]) { plate(2.4, 8, 2.4, DRK, -101, 29, z); plate(2.6, 1, 2.6, RED, -101, 33.4, z); }
  for (let k = 0; k < 8; k++) tube([-94, 30.8 + k * .9, 0], [-94 + (k % 2 ? .6 : -.6), 31.7 + k * .9, 0], .12, CRM);
  for (const z of [-9, 0, 9]) { drum(1.4, 2, DRK, -106, 9, z, 'z'); knob(.8, ORG, -106, 10.6, z); }   // reel offloading

  // ---- balkon riser di lambung samping (sisi yang menghadap kamera)
  plate(36, .8, 3.4, 0x8a2a20, -8, 5.6, -16.1); plate(36, .4, 3.4, YEL, -8, 9.2, -16.1);
  rail([-26, 9.4, -17.7], [10, 9.4, -17.7]); rail([-26, 6, -17.7], [10, 6, -17.7]);
  for (let i = 0; i < 14; i++) {
    const x = -24 + i * 2.5;
    tube([x, -2.5, -17], [x, 9, -17], .42, 0xeeebe0); drum(.6, .4, YEL, x, 9.4, -17); drum(.55, .7, 0xc0392b, x, -2.6, -17);
    beam([x, 5.4, -14.6], [x, 9, -17], .22, RED); beam([x, 2.6, -14.6], [x, 5.4, -17.4], .22, RED);
    tube([x, 9.4, -17], [x + .6, 9.9, -13.2], .2, [YEL, STL, ORG][i % 3]);
  }
  for (let x = -100; x <= 46; x += 6) for (const z of [-14.6, 14.6]) lamp(x, 7.4, z, 0xffc56e, fpso, .26);
  const drums = [];
  for (let i = 0; i < 50; i++) drums.push([39 + rnd() * 4, 8.5, (i % 2 ? 1 : -1) * (6 + rnd() * 5), 1, 1, 1, 0, lin([0x2b6ca3, 0xb5452f, 0x3f7f4c, 0xc9a227][i % 4])]);
  scatter(worldUV(new T.CylinderGeometry(.6, .6, 1.8, 10), 4), mat(0xffffff, { tex: 'rust' }), drums, fpso);
  for (let i = 0; i < 26; i++) {                               // kontainer & skid di geladak buritan/haluan
    const x = i < 13 ? -82 + rnd() * 1 : 40 + rnd() * 3, z = -10 + (i % 13) * 1.65;
    plate(1.8, 1.4, 1.4, pick([0x2b6ca3, 0xb5452f, 0xd9d4c4, 0x3f7f4c]), x, 8.3 + (rnd() > .7 ? 1.5 : 0), z);
  }
  // tambat sebar (spread mooring)
  for (const [x, z] of [[-100, -13], [-100, 13], [58, -10], [58, 10]]) for (const k of [0, 1]) {
    const sx = Math.sign(x), sz = Math.sign(z);
    pipe([[x, 1, z], [x + sx * (20 + k * 8), -28, z + sz * (26 - k * 8)], [x + sx * (40 + k * 16), -54, z + sz * (52 - k * 16)]], .16, 0x222a2e, fpso);
  }

  // ---- bawah laut
  const wells = [[-150,62],[-118,78],[-70,70],[-140,-68],[-95,-80]];
  bx(12, 4, 8, 0xe07b00, -95, -53, 38);
  wells.forEach(([x, z]) => {
    cy(2.6, 3, 0xf2b705, x, -53.5, z); cy(1.1, 4, 0x333333, x, -51, z); lamp(x, -48.5, z, 0xffd040, null, .7);
    pipe([[x,-54,z],[(x - 95) / 2,-54.3,(z + 38) / 2],[-95,-53,38]], .6, 0xf2b134);
  });
  const riser = pipe([[-95,-53,38],[-96,-44,30],[-97,-16,21],[-97,-4,17],[-97,7,17]], .9, 0xf2b134);
  const gep = pipe([[-95,6,-9],[-80,-24,-22],[-55,-53,-30],[30,-53,-30],[62,-36,-30],[76,6,-30],[104,7,-30],[122,7,-24]], 1.2, 0xd9d9d9);
  const ccs = pipe([[178,7,-70],[150,6,-72],[100,6,-40],[76,5,-38],[62,-36,-39],[30,-53,-39],[-20,-53,-39],[-44,-53,0],[-28,-53,62],[-28,-50,66]], .8, 0x6d4c9f);
  const co2fpso = pipe([[-92,8,-11],[-84,-20,-32],[-60,-53,-48],[30,-53,-48],[62,-36,-48],[76,6,-48],[104,7,-50],[132,9,-52]], .55, 0x9b86c4);
  cy(3, 4, 0x6d4c9f, -28, -52, 66); lamp(-28, -48.8, 66, 0xc890ff, null, .8);
  function ship(x, z, len, color, tanks) {
    const g = new T.Group(); g.position.set(x, 0, z); scene.add(g);
    const s = new T.Shape(), h = len / 2;
    [[-h,-7],[h - 10,-7],[h,0],[h - 10,7],[-h,7]].forEach((p, i) => i ? s.lineTo(...p) : s.moveTo(...p));
    const e = new T.ExtrudeGeometry(s, { depth: 6, bevelEnabled: false }); e.rotateX(-Math.PI / 2);
    add(e, color, 0, -2, 0, g, { tex: 'rust' });
    bx(7, 11, 11, 0xeeeeee, -h + 6, 9, 0, g); cy(1.4, 5, 0xc0392b, -h + 5, 17, 0, g);
    for (let i = 0; i < tanks; i++) ball(5.5, 0xdfe6ea, -h + 17 + i * 12, 4, 0, g, { metalness: .6, roughness: .35 });
    for (let k = 0; k < 6; k++) lamp(-h + 9.6, 9 + (k % 3) * 2, -3 + Math.floor(k / 3) * 6, 0xffd48a, g, .35, 3);
    lamp(h - 2, 5.5, 0, 0xff3020, g);
    return g;
  }
  const ammoniaShip = ship(30, -74, 44, 0x1f6f5c, 2);
  const route = new T.CatmullRomCurve3([[30,1.5,-74],[-10,1.5,-66],[-55,1.5,-50],[-92,1.5,-30]].map(p => new T.Vector3(...p)));
  
  // ---- kilang LNG darat
  const Y = 4.8, supports = [], fence = [], coolers = [], fans = [];
  for (const z of [-30, 8]) {
    bx(56, .6, 20, 0x6d7377, 146, Y, z, null, { tex: 'concrete' });
    for (let i = 0; i < 3; i++) {
      const h = 14 + i * 3, x = 124 + i * 7;
      cy(1.6 + (i % 2) * .5, h, 0xd8dde0, x, Y + h / 2, z - 4, null, { metalness: .85, roughness: .3 });
      lamp(x, Y + h + .6, z - 4, 0xff3020);
      for (let y = 4; y < h; y += 4) { const r = new T.Mesh(new T.TorusGeometry(2.5, .15, 6, 20), mat(0xe0a100)); r.rotation.x = Math.PI / 2; r.position.set(x, Y + y, z - 4); scene.add(r); lamp(x + 2.6, Y + y, z - 4, 0xffc56e, null, .25, 3); }
    }
    cy(3.4, 34, 0xcfd8dc, 148, Y + 17, z, null, { metalness: .8, roughness: .35 }); lamp(148, Y + 35, z, 0xff3020, null, .7);
    for (let i = 0; i < 3; i++) { const c = cy(2.2, 9, 0x3f7cac, 158 + i * 7, Y + 3, z + 3); c.rotation.x = Math.PI / 2; }
    for (let i = 0; i < 9; i++) for (const dz of [5.6, 8.4]) { coolers.push([126 + i * 5.5, Y + 9, z + dz]); fans.push([126 + i * 5.5, Y + 9.8, z + dz]); }
    bx(50, .6, 6, 0xaab2b6, 147, Y + 8, z + 7);
    for (let i = 0; i < 14; i++) for (const dz of [4.5, 9.5]) supports.push([123 + i * 4, Y + 4, z + dz]);
    pipe([[120,7,-24],[122,9,z],[140,12,z],[148,Y + 30,z],[170,12,z],[186,9,z],[188,10,42]], .7, 0x9fd8ff);
    for (let k = 0; k < 4; k++) pipe([[121, 6 + k * .9, z - 9 + k * .8],[174, 6 + k * .9, z - 9 + k * .8]], .3, [0xb9c2c7, 0x9fd8ff, 0xf2b134, 0xb9c2c7][k]);
  }
  for (let x = 94; x <= 292; x += 2.6) for (const z of [-110, 110]) fence.push([x, 5.8, z]);
  for (let z = -110; z <= 110; z += 2.6) for (const x of [94, 292]) fence.push([x, 5.8, z]);
  scatter(new T.BoxGeometry(.4, 8, .4), mat(0x8d969b), supports);
  scatter(new T.BoxGeometry(.2, 2, .2), mat(0x6f777c), fence, instanced, false);
  scatter(worldUV(new T.BoxGeometry(4.4, 1.1, 2.6), 6), mat(0x707b83), coolers);
  scatter(new T.CylinderGeometry(1.1, 1.1, .35, 14), mat(0x1f272c, { metalness: .7 }), fans);
  const poleList = [];
  for (let x = 100; x <= 216; x += 19) for (const z of [-70, -11, 70]) { poleList.push([x, Y + 4, z]); lamp(x, Y + 8.3, z, 0xffdca0, null, .55, 3.5); }
  scatter(new T.CylinderGeometry(.18, .28, 8, 6), mat(0x596166), poleList);
  for (const x of [134, 172]) {
    cy(15, 15, 0xe9ecee, x, Y + 7.5, 52, null, { tex: 'concrete', metalness: .1 });
    ball(15, 0xf4f6f7, x, Y + 15, 52, null, { metalness: .3 }).scale.y = .45;
    for (let i = 0; i < 16; i++) lamp(x + Math.cos(i / 16 * 6.283) * 15.2, Y + 15, 52 + Math.sin(i / 16 * 6.283) * 15.2, 0xffdca0, null, .28, 3);
  }
  cy(1, 46, 0x7f8c8d, 214, Y + 23, -62); flame(214, Y + 49, -62, 1.15, scene);
  for (const [x, z, w, d] of [[205, 10, 20, 26], [205, 45, 14, 18], [112, -62, 24, 14]]) {
    bx(w, 8, d, 0xd9d3c3, x, Y + 4, z, null, { tex: 'concrete', metalness: 0 }); bx(w + 1, 1, d + 1, 0x8e3b32, x, Y + 8.5, z, null, { tex: 'rust' });
    const win = []; for (let i = 0; i < w / 3; i++) for (const s of [-1, 1]) if (rnd() > .3) win.push([x - w / 2 + 2 + i * 3, Y + 4, z + s * (d / 2 + .05)]);
    scatter(new T.BoxGeometry(1.4, 1.6, .15), glowMat(0xffd48a, 2), win, scene, false);
  }
  bx(62, 1.2, 4, 0xb8b2a4, 66, 5, 52, null, { tex: 'concrete' });
  const piles = [];
  for (let x = 36; x < 96; x += 6) for (const z of [50.4, 53.6]) piles.push([x, -20, z]);
  scatter(worldUV(new T.CylinderGeometry(.6, .6, 50, 8), 6), mat(0x55504a, { tex: 'rust' }), piles);
  for (let x = 40; x < 96; x += 9) lamp(x, 6.6, 54, 0xffc56e, null, .35);
  const lng = pipe([[134,16,52],[100,9,52],[60,7,52],[40,8,56],[18,11,62]], .8, 0x9fd8ff);

  // ---- usulan: AGRU → E-PCCMR → amonia, di kilang darat (sisi utara)
  bx(96, .7, 30, 0x5d666b, 160, Y, -60, null, { tex: 'concrete' });
  for (const x of [130, 137]) { cy(2.6, 24, 0xcfd8dc, x, Y + 12, -55, null, { metalness: .8, roughness: .35 }); ball(2.6, 0xcfd8dc, x, Y + 24, -55, null, { metalness: .8 }); lamp(x, Y + 27, -55, 0xff3020); }
  cy(1.6, 13, 0x6d4c9f, 134, Y + 6.5, -66);
  const reactors = [], rings = [];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    const x = 149 + i * 6.5, z = -68 + j * 7;
    reactors.push(cy(2.3, 11, 0x6fcfc0, x, Y + 6.5, z, null, { emissive: 0x0f8f7a, metalness: .75, roughness: .28 }));
    ball(2.3, 0xe9eef0, x, Y + 12, z, null, { metalness: .85, roughness: .25 });
    cy(2.55, .6, 0x37474f, x, Y + 3.6, z); cy(2.55, .6, 0x37474f, x, Y + 8.6, z);
    for (const y of [Y + 5.4, Y + 7.4]) {
      const ring = new T.Mesh(new T.TorusGeometry(2.34, .12, 8, 32), glowMat(0x39ffd8, 3));
      ring.rotation.x = Math.PI / 2; ring.position.set(x, y, z); scene.add(ring); rings.push(ring);
    }
  }
  for (const z of [-68, -61, -54]) pipe([[140,14,z],[149,19,z],[162,19,z],[170,13,z]], .35, 0x9fd8ff);
  for (let i = 0; i < 3; i++) bx(5, 4, 5, 0x6d4c9f, 174 + i * 6, Y + 2.5, -70);
  for (const x of [188, 199]) {
    add(new T.SphereGeometry(5.2, 32, 20), 0xdff3e6, x, Y + 8, -55, null, { metalness: .45, roughness: .35 });
    for (let a = 0; a < 6; a++) cy(.3, 7, 0x6f777c, x + Math.cos(a * 1.047) * 3.6, Y + 3.5, -55 + Math.sin(a * 1.047) * 3.6);
    lamp(x, Y + 13.6, -55, 0x35ff85);
  }
  const agruCo2 = pipe([[134,17,-55],[134,21,-61],[143,19,-64],[149,15,-64]], .5, 0x9b86c4);
  const gas = pipe([[122,7,-24],[122,9,-44],[128,10,-50],[130,10,-55]], .7, 0xd9d9d9);
  bx(48, 1, 3, 0xb8b2a4, 72, 5, -62, null, { tex: 'concrete' });
  const nPiles = [];
  for (let x = 50; x < 96; x += 6) for (const z of [-63.2, -60.8]) nPiles.push([x, -20, z]);
  scatter(worldUV(new T.CylinderGeometry(.5, .5, 50, 8), 6), mat(0x55504a, { tex: 'rust' }), nPiles);
  const nh3 = pipe([[188,11,-55],[170,8,-48],[110,7,-50],[94,6.5,-62],[52,6.5,-62],[42,7,-68]], .55, 0x35c46f);
  // ==== kapal pengangkut LNG tipe Moss (4 tangki bola)
  function lngCarrier(x, z) {
    const g = new T.Group(); g.position.set(x, 0, z); scene.add(g);
    const out = [[-66,-9],[-60,-11.5],[40,-11.5],[53,-8.5],[64,0],[53,8.5],[40,11.5],[-60,11.5],[-66,9]];
    const s = new T.Shape(); out.forEach((p, i) => i ? s.lineTo(...p) : s.moveTo(...p));
    const ex = d => { const e = new T.ExtrudeGeometry(s, { depth: d, bevelEnabled: false }); e.rotateX(-Math.PI / 2); return e; };
    add(ex(3.4), RED, 0, -2.4, 0, g, { tex: 'rust' });
    add(ex(6.6), 0x0e1114, 0, 1, 0, g, { tex: 'rust', metalness: .2 });
    add(ex(.35), 0x5f8a62, 0, 7.6, 0, g);
    knob(2.6, RED, 63, -.6, 0, g);
    out.forEach((a, i) => { const b = out[(i + 1) % out.length];
      rail([a[0], 7.95, a[1]], [b[0], 7.95, b[1]], 0xdfe3e5, g);
      beam([a[0] * 1.004, 1.1, a[1] * 1.015], [b[0] * 1.004, 1.1, b[1] * 1.015], .25, 0xe8e6df, g); });
    // huruf L N G di lambung
    ['L', 'N', 'G'].forEach((ch, i) => {
      const tx = canvasTex(128, c => { c.fillStyle = '#fff'; c.font = 'bold 118px Arial'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(ch, 64, 70); }, true);
      const m = new T.MeshStandardMaterial({ map: tx, transparent: true, roughness: .7, emissive: 0x333333, emissiveMap: tx });
      for (const side of [1, -1]) { const p = new T.Mesh(new T.PlaneGeometry(6, 6), m); p.position.set(side * (-20 + i * 20), 4.3, side * 11.75); p.rotation.y = side > 0 ? 0 : Math.PI; g.add(p); }
    });
    // tangki bola + sabuk dudukan + kubah katup
    const TX = [-20, .5, 21, 41.5], R = 9.4;
    TX.forEach((tx, i) => {
      const r = i === 3 ? 8.4 : R;
      add(new T.SphereGeometry(r, 48, 32), 0xf3efe4, tx, 8.6, 0, g, { metalness: .08, roughness: .42 });
      cy(r + .25, 1.6, 0xd8d3c6, tx, 8.6, 0, g);
      const eq = new T.Mesh(new T.TorusGeometry(r + .35, .16, 8, 64), mat(0x9aa0a3)); eq.rotation.x = Math.PI / 2; eq.position.set(tx, 9.4, 0); g.add(eq);
      drum(1.5, 1.2, CRM, tx, 8.6 + r + .2, 0, 'y', g); drum(.5, 1.8, STL, tx, 9.4 + r, 0, 'y', g);
      for (let a = 0; a < 16; a++) { const c = Math.cos(a * .3927), sn = Math.sin(a * .3927); beam([tx + c * 2.2, 8.6 + r, sn * 2.2], [tx + c * 2.2, 9.7 + r, sn * 2.2], .08, CRM, g); }
      // tangga lengkung di permukaan tangki
      let prev = null;
      for (let k = 0; k <= 12; k++) { const a = k / 12 * 1.5, p = [tx + Math.sin(a) * .2 * r, 8.6 + Math.cos(a) * (r + .15), Math.sin(a) * (r + .15) * .98]; if (prev) { beam(prev, p, .22, 0xb9bfc2, g); beam([prev[0] + 1, prev[1], prev[2]], [p[0] + 1, p[1], p[2]], .1, STL, g); } prev = p; }
    });
    // jembatan pipa di atas tangki + rangka penopang
    const top = 20.4;
    for (const [dz, c, rr] of [[-1.6, STL, .35], [-.5, CRM, .28], [.6, ORG, .2], [1.7, STL, .3]]) tube([-31, top, dz], [50, top, dz], rr, c, g);
    for (let gx = -31; gx <= 49; gx += 2.5) { beam([gx, top - .5, -2.4], [gx, top - .5, 2.4], .14, GRY, g); beam([gx, top - .5, 2.4], [gx, top + .9, 2.4], .08, CRM, g); beam([gx, top - .5, -2.4], [gx, top + .9, -2.4], .08, CRM, g); beam([gx, top - .5, -2.4], [gx + 2.5, top - 1.6, -2.4], .12, CRM, g); beam([gx + 2.5, top - 1.6, 2.4], [gx, top - .5, 2.4], .12, CRM, g); }
    for (const dz of [-2.4, 2.4]) { beam([-31, top + .9, dz], [50, top + .9, dz], .1, CRM, g); beam([-31, top - .5, dz], [50, top - .5, dz], .3, CRM, g); beam([-31, top - 1.6, dz], [50, top - 1.6, dz], .18, CRM, g); }
    for (const gx of [-30, -9.8, 10.8, 31.3, 50]) {
      for (const dz of [-3, 3]) { beam([gx, 7.9, dz * 1.7], [gx, top - .5, dz * .8], .35, CRM, g); beam([gx, 8, dz * 1.7], [gx, top - 5, -dz * .9], .18, CRM, g); drum(.22, 5, CRM, gx, top + 2.5, dz * .7, 'y', g); lamp(gx, top + 5.2, dz * .7, 0xffc56e, g, .25); }
    }
    // manifold muat di tengah kapal
    for (let k = 0; k < 6; k++) { const mx = 8 + k * 1.1; tube([mx, 9, -11], [mx, 9, 11], .28, [STL, ORG, CRM][k % 3], g); for (const zz of [-11, 11]) { drum(.55, .5, RED, mx, 9, zz, 'z', g); beam([mx, 7.9, zz * .93], [mx, 9, zz * .93], .2, GRY, g); } }
    for (let k = 0; k < 80; k++) { const px = -30 + rnd() * 78, pz = (rnd() > .5 ? 1 : -1) * (7.6 + rnd() * 3); if (rnd() > .5) { drum(.18, .8 + rnd(), GRY, px, 8.4, pz, 'y', g); knob(.25, DRK, px, 9, pz, g); } else plate(.8 + rnd(), .6, .7, pick([GRY, CRM, 0x3f6f58]), px, 8.3, pz, g); }
    for (const [px, pz] of [[55, -4], [55, 4], [50, 0], [-62, -6], [-62, 6]]) { drum(1, 1.1, DRK, px, 8.5, pz, 'z', g); plate(2.2, .6, 1.6, 0x2b4b39, px, 8.1, pz, g); }
    beam([60, 8, 0], [60, 17, 0], .3, CRM, g); lamp(60, 17.3, 0, 0xffffff, g, .35, 3);
    // anjungan & akomodasi di buritan
    const win = [];
    [[-48,-34,8,3.4,10.6],[-48,-35,11.4,3.2,9.6],[-47,-35.5,14.6,3.2,8.8],[-47,-36,17.8,3.2,8],[-46,-37,21,3,11.2]].forEach(([a, b, y, h, hz], i) => {
      bx(b - a, h, i === 4 ? 15 : hz * 2, 0xf2f1ec, (a + b) / 2, y + h / 2, 0, g);
      plate(b - a + 1.2, .22, hz * 2 + .8, GRY, (a + b) / 2, y + h, 0, g);
      rail([b + .6, y + h, -hz - .4], [b + .6, y + h, hz + .4], 0xffffff, g); rail([a - .6, y + h, -hz - .4], [a - .6, y + h, hz + .4], 0xffffff, g);
      for (const sd of [-1, 1]) rail([a - .6, y + h, sd * (hz + .4)], [b + .6, y + h, sd * (hz + .4)], 0xffffff, g);
      const zw = i === 4 ? 7.4 : hz - .8;
      for (let wz = -zw; wz <= zw; wz += 1.3) win.push([b + .05, y + h * .55, wz]);
      if (i < 4) for (let wx = a + 1.2; wx < b - .8; wx += 1.6) for (const sd of [-1, 1]) plate(.7, .85, .12, 0x1d3340, wx, y + h * .55, sd * (hz + .02), g);
    });
    scatter(new T.BoxGeometry(.18, 1, .9), glowMat(0xffd48a, 1.4), win, g, false);
    beam([-42, 24, 0], [-42, 37, 0], .55, 0xf2f1ec, g); beam([-42, 30, -4], [-42, 30, 4], .25, 0xf2f1ec, g); beam([-42, 34, -2.5], [-42, 34, 2.5], .18, 0xf2f1ec, g);
    plate(3.4, .5, .5, 0xf2f1ec, -41, 35.4, 0, g); knob(1.1, 0xffffff, -40, 27, 4.5, g); knob(.8, 0xffffff, -40, 26.6, -5, g); lamp(-42, 37.5, 0, 0xff3020, g);
    const fun = cy(2.9, 13, 0x143a78, -55, 21, 0, g, undefined, 2.5); fun.scale.z = .75;
    cy(2.75, 1.4, 0xf2f1ec, -55, 23.5, 0, g).scale.z = .77; bx(9, 6, 13, 0xf2f1ec, -54, 11, 0, g);
    for (const [dx, dz] of [[0, 0], [.9, .7], [-.9, -.7]]) drum(.45, 3, DRK, -55 + dx, 28.6, dz, 'y', g);
    for (const sd of [-1, 1]) { drum(1.1, 4.4, 0xe2641c, -41, 13, sd * 11.8, 'x', g); knob(1.1, 0xe2641c, -43.2, 13, sd * 11.8, g); knob(1.1, 0xe2641c, -38.8, 13, sd * 11.8, g); beam([-42.6, 11, sd * 10.4], [-42.6, 15, sd * 12], .2, YEL, g); beam([-39.4, 11, sd * 10.4], [-39.4, 15, sd * 12], .2, YEL, g); }
    // helideck menjorok di buritan
    cy(9.5, .5, 0x56775a, -70, 14, 0, g).rotation.y = .3927;
    const ring = new T.Mesh(new T.TorusGeometry(5.6, .28, 6, 40), mat(YEL)); ring.rotation.x = Math.PI / 2; ring.position.set(-70, 14.32, 0); g.add(ring);
    for (const [dx, dz] of [[-1.7, 0], [1.7, 0], [0, 0]]) plate(dx ? .8 : 2.8, .12, dx ? 4.6 : .8, 0xffffff, -70 + dx, 14.35, dz, g);
    for (let a = 0; a < 12; a++) { const c = Math.cos(a * .5236), sn = Math.sin(a * .5236); beam([-70 + c * 9.4, 13.9, sn * 9.4], [-70 + c * 10.6, 13.2, sn * 10.6], .12, ORG, g); lamp(-70 + c * 9, 14.5, sn * 9, 0x66ff99, g, .18); }
    for (const zz of [-6, 6]) for (const hx of [-65, -73]) beam([hx < -70 ? -65 : -62, 7.9, zz], [hx, 13.8, zz], .4, CRM, g);
    for (let px = -58; px <= 52; px += 7) for (const zz of [-11.3, 11.3]) lamp(px, 8.5, zz, 0xffd48a, g, .2, 3);
    for (let px = -30; px <= 50; px += 2.6) for (const zz of [-2.6, 2.6]) nightLamp(g, px, top - .2, zz);
    for (let px = -58; px <= 52; px += 3) for (const zz of [-11, 11]) nightLamp(g, px, 9.4, zz);
    // tali tambat ke dermaga
    for (const px of [-50, -20, 30, 55]) pipe([[px, 8, -10.8], [px + 2, 5, -13], [Math.max(38 - x, px + 4), 5.6, 54 - z]], .08, 0xcfc9b8, g);
    return g;
  }
  const lngShip = lngCarrier(10, 70);

  // ==== perluasan kilang darat
  const sb = (a, b, th, c) => beam(a, b, th, c, scene);
  const st = (a, b, r, c) => tube(a, b, r, c, scene);
  function rack(x0, z0, x1, z1) {   // rak pipa bertingkat
    const len = Math.hypot(x1 - x0, z1 - z0), n = Math.round(len / 5), ux = (x1 - x0) / len, uz = (z1 - z0) / len, nx = -uz * 2, nz = ux * 2;
    for (let i = 0; i <= n; i++) {
      const x = x0 + (x1 - x0) * i / n, z = z0 + (z1 - z0) * i / n;
      for (const s of [-1, 1]) sb([x + nx * s, Y, z + nz * s], [x + nx * s, Y + 8.4, z + nz * s], .28, 0x8d969b);
      for (const h of [3.6, 6, 8.4]) sb([x + nx, Y + h, z + nz], [x - nx, Y + h, z - nz], .22, 0x8d969b);
      nightLamp(scene, x + nx, Y + 8.8, z + nz);
    }
    for (const h of [3.9, 6.3, 8.7]) for (let k = -3; k <= 3; k++) st([x0 + nx * k / 3.6, Y + h, z0 + nz * k / 3.6], [x1 + nx * k / 3.6, Y + h, z1 + nz * k / 3.6], .16 + rnd() * .16, pick([0xb9c2c7, 0xb9c2c7, 0x9fd8ff, 0xf2b134, 0x8d969b, 0x35a46f]));
  }
  rack(96, -11, 286, -11); rack(226, -104, 226, 100); rack(228, 44, 286, 44); rack(110, -82, 220, -82); rack(100, 30, 200, 30);
  function column(x, z, h, r) {
    cy(r, h, 0xd8dde0, x, Y + h / 2, z, null, { metalness: .85, roughness: .3 }); ball(r, 0xd8dde0, x, Y + h, z, null, { metalness: .85 });
    for (let y = 5; y < h; y += 5) {
      drum(r + .9, .14, 0xe0a100, x, Y + y, z, 'y', scene);
      for (let a = 0; a < 8; a++) { const c = Math.cos(a * .785) * (r + .85), s = Math.sin(a * .785) * (r + .85); sb([x + c, Y + y, z + s], [x + c, Y + y + 1.1, z + s], .09, 0xe0a100); }
      nightLamp(scene, x + r + 1, Y + y + .5, z); nightLamp(scene, x - r - 1, Y + y + .5, z);
    }
    st([x + r + .35, Y, z], [x + r + .35, Y + h, z], .22, 0xb9c2c7); st([x + r + .35, Y + 2, z], [x + r + 4, Y + 2, z], .22, 0xb9c2c7);
    for (let y = 0; y < h; y += .8) sb([x - .4, Y + y, z + r + .15], [x + .4, Y + y, z + r + .15], .07, 0xe0a100);
    lamp(x, Y + h + r + .5, z, 0xff3020);
  }
  [[234,12,24,1.8],[242,14,18,2.4],[251,11,30,1.5],[260,16,14,2.8],[270,12,22,1.7],[279,15,17,2],[236,28,16,2],[250,30,21,1.4],[266,29,26,1.9]].forEach(a => column(...a));
  [[118,-22,16,1.1],[180,-22,20,1.3],[188,-20,13,1.6],[180,18,18,1.2],[190,16,12,1.8]].forEach(a => column(...a));
  for (let i = 0; i < 16; i++) { const x = 234 + (i % 8) * 6.6, z = 4 + Math.floor(i / 8) * 34; drum(1.5, 4.6, pick([STL, CRM]), x, Y + 2.4, z, 'x', scene); knob(1.5, STL, x - 2.3, Y + 2.4, z, scene); knob(1.5, STL, x + 2.3, Y + 2.4, z, scene); }
  // pembangkit turbin gas
  const stacks = [];
  for (let i = 0; i < 4; i++) {
    const x = 236 + i * 14, z = -84;
    bx(9, 8, 22, 0x87939a, x, Y + 4, z); bx(7, 2, 18, 0x4b555b, x, Y + 9, z);
    for (let k = 0; k < 10; k++) sb([x - 4.55, Y + 1, z - 9 + k * 2], [x - 4.55, Y + 7, z - 9 + k * 2], .2, 0x4b555b);
    cy(1.6, 24, 0x8a9196, x, Y + 12, z - 15, null, { metalness: .7 }); cy(1.75, 2, RED, x, Y + 23, z - 15); lamp(x, Y + 25, z - 15, 0xff3020); stacks.push([x, Y + 25, z - 15]);
    st([x, Y + 10, z - 9], [x, Y + 10, z - 15], 1, GRY); st([x, Y + 6, z + 11], [x, Y + 6, z + 20], .5, 0xf2b134);
  }
  // menara pendingin
  for (let i = 0; i < 5; i++) for (let j = 0; j < 2; j++) {
    const x = 236 + i * 10, z = -48 + j * 13;
    bx(9, 6, 11, 0xa8a396, x, Y + 3, z, null, { tex: 'concrete', metalness: 0 }); cy(3.4, 2, 0x70777b, x, Y + 7, z); cy(2.9, .4, 0x1f272c, x, Y + 8.1, z); stacks.push([x, Y + 9, z]);
  }
  // tangki kondensat & air
  for (let i = 0; i < 6; i++) {
    const x = 238 + (i % 3) * 20, z = 64 + Math.floor(i / 3) * 24;
    cy(8, 9, 0xe4e6e2, x, Y + 4.5, z, null, { metalness: .2 }); cy(8.25, .4, 0x6f777c, x, Y + 9, z);
    for (let a = 0; a < 20; a++) { const c = Math.cos(a * .314) * 8.2, s = Math.sin(a * .314) * 8.2; sb([x + c, Y + 9, z + s], [x + c, Y + 10.2, z + s], .1, YEL); }
    for (let k = 0; k < 12; k++) sb([x - 8.6 + k * .1, Y + k * .75, z - 4 + k * .65], [x - 8 + k * .1, Y + k * .75, z - 4 + k * .65], .2, GRY);
    nightLamp(scene, x, Y + 10, z - 8); nightLamp(scene, x, Y + 10, z + 8);
  }
  // bullet LPG sisi utara
  for (let i = 0; i < 9; i++) { const x = 108 + i * 12; drum(2.4, 9, 0xe9ecee, x, Y + 3, -97, 'z', scene); knob(2.4, 0xe9ecee, x, Y + 3, -101.5, scene); knob(2.4, 0xe9ecee, x, Y + 3, -92.5, scene); for (const dz of [-3, 3]) plate(3.4, 1.4, .8, DRK, x, Y + .8, -97 + dz, scene); st([x, Y + 5.4, -97], [x, Y + 5.4, -88], .2, 0xf2b134); }
  st([108, Y + 5.4, -88], [204, Y + 5.4, -88], .3, 0xf2b134);
  // gedung, gardu listrik, jalan
  for (const [x, z, w, h, d] of [[108,92,20,9,16],[136,95,24,6,14],[166,94,18,12,12],[194,92,22,7,18]]) {
    bx(w, h, d, 0xd9d3c3, x, Y + h / 2, z, null, { tex: 'concrete', metalness: 0 }); bx(w + 1, .8, d + 1, 0x35566b, x, Y + h + .4, z);
    const win = []; for (let y = 2.4; y < h; y += 3) for (let i = 1.5; i < w - 1; i += 2.4) for (const s of [-1, 1]) if (rnd() > .25) win.push([x - w / 2 + i, Y + y, z + s * (d / 2 + .05)]);
    scatter(new T.BoxGeometry(1.2, 1.3, .12), glowMat(0xffd48a, 1.6), win, scene, false);
  }
  for (let i = 0; i < 5; i++) { const x = 212 + (i % 3) * 3.4; for (const z of [86, 100]) { sb([x, Y, z + i], [x, Y + 9, z + i], .25, 0x8d969b); sb([x - 1.6, Y + 8, z + i], [x + 1.6, Y + 8, z + i], .18, 0x8d969b); } st([x, Y + 8, 86 + i], [x, Y + 8, 100 + i], .06, DRK); }
  for (const [x, z, w, d] of [[190,76,192,5],[190,-72,192,3.4],[217,0,5,200],[190,-106,192,4]]) bx(w, .25, d, 0x2f3437, x, Y + .15, z, null, { tex: 'concrete', metalness: 0 });
  for (let x = 98; x < 284; x += 6) plate(2.4, .1, .3, 0xf0e9c8, x, Y + .32, 76, scene);
  const trucks = [0xc0392b, 0xf2b705, 0x2b6ca3, 0xe9ecee].map((c, i) => {
    const g = new T.Group(); scene.add(g);
    bx(4.4, 2, 2, c, -.6, 1.6, 0, g); bx(1.8, 2.6, 2.1, 0xe9ecee, 2.6, 1.9, 0, g);
    for (const x of [-2, .4, 2.6]) for (const z of [-1.1, 1.1]) { const w = cy(.55, .4, 0x14161a, x, .55, z, g); w.rotation.x = Math.PI / 2; }
    for (const z of [-.7, .7]) lamp(3.6, 1.4, z, 0xfff0c0, g, .2, 4);
    return g;
  });
  // uap/asap dari cerobong
  const puffs = new T.InstancedMesh(new T.SphereGeometry(1, 8, 8), new T.MeshStandardMaterial({ color: 0xcfd4d8, transparent: true, opacity: .2, depthWrite: false, roughness: 1 }), stacks.length * 8);
  puffs.frustumCulled = false; scene.add(puffs);

  // ==== rig pengeboran semi-submersible
  const rig = new T.Group(); rig.position.set(-150, 0, 62); scene.add(rig);
  for (const z of [-11, 11]) { drum(2.6, 34, RED, 0, -5, z, 'x', rig); knob(2.6, RED, 17, -5, z, rig); knob(2.6, RED, -17, -5, z, rig); for (const x of [-12, 12]) { cy(2.4, 17, YEL, x, 4, z, rig); beam([x, -3, z], [-x, 10, z], .5, YEL, rig); } }
  for (const x of [-12, 12]) beam([x, 1, -11], [x, 1, 11], .7, YEL, rig);
  bx(32, 2.4, 28, 0x59636a, 0, 13.6, 0, rig);
  for (const [a, b] of [[[-16,-14],[16,-14]],[[16,-14],[16,14]],[[16,14],[-16,14]],[[-16,14],[-16,-14]]]) rail([a[0], 14.8, a[1]], [b[0], 14.8, b[1]], YEL, rig);
  const dk = (k, c) => { const w = 4.6 - k * .42; return [[-w, w, w, -w][c], 14.8 + k * 3.6, [-w, -w, w, w][c]]; };
  for (let k = 0; k < 9; k++) for (let c = 0; c < 4; c++) { const n = (c + 1) % 4; beam(dk(k, c), dk(k + 1, c), .4, k % 2 ? RED : CRM, rig); beam(dk(k + 1, c), dk(k + 1, n), .18, CRM, rig); beam(dk(k, c), dk(k + 1, n), .13, CRM, rig); beam(dk(k, n), dk(k + 1, c), .13, CRM, rig); nightLamp(rig, ...dk(k + 1, c)); }
  lamp(0, 48.5, 0, 0xff3020, rig);
  bx(8, 5, 8, 0xe9ecee, -11, 17.3, -9, rig); bx(9, 4, 10, 0x87939a, 10, 16.8, 8, rig);
  for (let k = 0; k < 9; k++) drum(.3, 14, pick([STL, GRY]), 9, 15.2 + (k % 3) * .7, -11 + Math.floor(k / 3), 'x', rig);
  const topDrive = bx(2, 2.4, 2, 0xf2b705, 0, 40, 0, rig);
  const string = cy(.65, 116, 0xc3c9cd, 0, -22, 0, rig);        // drill string menembus laut
  for (let y = 10; y > -78; y -= 6) drum(1, .5, YEL, 0, y, 0, 'y', rig);
  const bit = new T.Group(); rig.add(bit);
  cy(1.7, 2.4, 0x8a9196, 0, 1.2, 0, bit, { metalness: .9 }, 1.7);
  for (let a = 0; a < 6; a++) { const c = new T.Mesh(new T.ConeGeometry(.6, 1.8, 6), mat(0xf2b705)); c.position.set(Math.cos(a * 1.047) * 1.1, -.8, Math.sin(a * 1.047) * 1.1); c.rotation.x = Math.PI; bit.add(c); }
  cy(2.6, 4, 0x2b6ca3, -150, -53, 62); for (const a of [0, 1.57]) { const v = drum(.5, 7, RED, -150, -52, 62, a ? 'x' : 'z', scene); }
  const cuttings = new T.InstancedMesh(new T.SphereGeometry(.55, 6, 6), glowMat(0xc9975a, 1.4), 60); cuttings.frustumCulled = false; scene.add(cuttings);

  // ==== detail bawah laut: flowline, umbilikal, jumper, manifold, sambungan pipa
  const sub = (pts, r, c) => pipe(pts, r, c);
  wells.forEach(([x, z], i) => {
    for (let a = 0; a < 4; a++) { const c = Math.cos(a * 1.57 + .78) * 3.6, s = Math.sin(a * 1.57 + .78) * 3.6; sb([x + c, -55, z + s], [x + c * .6, -48.6, z + s * .6], .35, YEL); sb([x + c * .6, -48.6, z + s * .6], [x - s * .6, -48.6, z + c * .6], .28, YEL); }
    for (const h of [-52.4, -50.6]) drum(1.7, .5, RED, x, h, z, 'y', scene);
    sub([[x + 2, -53, z + 2], [(x - 95) / 2 + 6, -54.4, (z + 38) / 2 + 5], [-91, -53, 42]], .28, 0x4aa3d8);
    sub([[x - 2, -53.5, z - 2], [(x - 95) / 2 - 7, -54.7, (z + 38) / 2 - 6], [-99, -54, 34]], .18, 0x2c3338);
    sub([[x, -50, z], [x + 3, -46.5, z + 1], [x + 7, -54, z + 3]], .3, ORG);
    lamp(x + 3, -48, z + 3, 0x7fe8ff, null, .35);
  });
  for (let a = -6; a <= 6; a += 3) { sb([-95 + a, -55, 33], [-95 + a, -49, 33], .35, YEL); sb([-95 + a, -55, 43], [-95 + a, -49, 43], .35, YEL); sb([-95 + a, -49, 33], [-95 + a, -49, 43], .3, YEL); drum(.6, 9, STL, -95 + a, -50.6, 38, 'z', scene); knob(.9, RED, -95 + a, -49.6, 36, scene); knob(.9, RED, -95 + a, -49.6, 40, scene); }
  for (const z of [33, 43]) sb([-101, -49, z], [-89, -49, z], .35, YEL);
  sub([[-99,-53,38],[-101,-30,27],[-102,-4,19],[-102,7,18]], .35, 0x2c3338);
  sub([[-91,-53,40],[-90,-35,30],[-91,-4,19],[-91,7,18]], .55, 0x4aa3d8);
  [gep, ccs, co2fpso].forEach((c, k) => {
    const n = Math.floor(c.getLength() / 7);
    for (let i = 1; i < n; i++) {
      const p = c.getPointAt(i / n), tg = c.getTangentAt(i / n);
      const r = new T.Mesh(new T.TorusGeometry([1.4, 1, .75][k], .22, 6, 16), mat(0x40474c)); r.position.copy(p); r.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), tg); scene.add(r);
      if (p.y < -50 && i % 2) plate(3.4, 1.2, 3.4, 0x8a867a, p.x, -54.6, p.z, scene);
    }
  });
  const rov = new T.Group(); scene.add(rov);
  bx(4, 2.2, 2.6, 0xf2b705, 0, 0, 0, rov); bx(4.2, .7, 2.8, 0x14161a, 0, 1.4, 0, rov);
  for (const z of [-.8, .8]) { lamp(2.3, 0, z, 0xd8fbff, rov, .35, 5); }

  // ==== bawah dasar laut: lapisan batuan, reservoir gas, sumur bor
  const deep = new T.Group(); deep.visible = false; scene.add(deep);
  const deepMats = [];
  const ghost = (geo, color, op, x, y, z, k = 1) => { const m = new T.MeshBasicMaterial({ color: lin(color).multiplyScalar(k), transparent: true, opacity: 0, depthWrite: false, toneMapped: false }); deepMats.push([m, op]); const s = new T.Mesh(geo, m); s.position.set(x, y, z); deep.add(s); return s; };
  { const floor = new T.Mesh(new T.PlaneGeometry(2400, 2400), new T.MeshBasicMaterial({ color: lin(0x0a2233), fog: false })); floor.rotation.x = -Math.PI / 2; floor.position.y = -128; deep.add(floor); }
  [[0x8a7656, -62], [0x6f5a48, -74], [0x55483f, -86]].forEach(([c, y], i) => {
    const s = ghost(new T.BoxGeometry(150, 9, 190), c, .16, -105, y, 0);
    const e = new T.LineSegments(new T.EdgesGeometry(s.geometry), new T.LineBasicMaterial({ color: c, transparent: true, opacity: .7 })); e.position.copy(s.position); deep.add(e);
  });
  ghost(new T.SphereGeometry(1, 40, 20), 0xffa531, .42, -112, -100, 4, 1.3).scale.set(62, 11, 86);
  ghost(new T.SphereGeometry(1, 40, 20), 0x2f7fd0, .3, -112, -106, 4).scale.set(68, 9, 92);
  wells.concat([[-28, 66]]).forEach(([x, z], i) => {
    const co2 = i === wells.length, end = [x + (-112 - x) * .35, -100, z + (4 - z) * .35];
    const c = new T.CatmullRomCurve3([[x, -54, z], [x, -72, z], [(x + end[0]) / 2, -90, (z + end[2]) / 2], end].map(p => new T.Vector3(...p)));
    deep.add(new T.Mesh(new T.TubeGeometry(c, 60, .8, 8, false), glowMat(co2 ? 0xc890ff : 0xffd27a, 1.3)));
    for (let k = 1; k < 9; k++) { const p = c.getPointAt(k / 9), r = new T.Mesh(new T.TorusGeometry(1.5 - k * .09, .2, 6, 14), mat(0x9aa0a3)); r.position.copy(p); r.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), c.getTangentAt(k / 9)); deep.add(r); }
  });

  // ==== helikopter + penumpang (koordinat lokal FPSO)
  const PAD = [-111, 33.7, 0];
  const heli = new T.Group(); fpso.add(heli);
  const body = add(new T.SphereGeometry(1, 28, 18), 0xf2f1ec, .3, 2.6, 0, heli, { metalness: .4, roughness: .35 }); body.scale.set(4, 1.9, 1.8);
  const glass = add(new T.SphereGeometry(1, 24, 16), 0x16303f, 2.7, 2.8, 0, heli, { metalness: .9, roughness: .1 }); glass.scale.set(2, 1.35, 1.5);
  bx(7.8, .45, 3.62, RED, .1, 2.2, 0, heli);
  const boom = cy(.6, 7, 0xf2f1ec, -6.2, 3.1, 0, heli, undefined, .22); boom.rotation.z = Math.PI / 2;
  bx(1.3, 2.8, .2, RED, -9.6, 4.2, 0, heli); bx(1.2, .15, 3.2, RED, -8.4, 3.2, 0, heli);
  bx(2.4, .9, 1.6, 0xd9d4c4, -.3, 4.6, 0, heli); cy(.25, 1.2, DRK, .2, 5.3, 0, heli);
  for (const z of [-1.7, 1.7]) { const sk = cy(.16, 7, DRK, .4, .2, z, heli); sk.rotation.z = Math.PI / 2; for (const x of [-1.2, 2]) { const l = cy(.12, 1.7, DRK, x, 1, z * .8, heli); l.rotation.x = z > 0 ? -.35 : .35; } }
  const rotor = new T.Group(); rotor.position.set(.2, 5.95, 0); heli.add(rotor);
  for (let a = 0; a < 4; a++) { const g = new T.Group(); g.rotation.y = a * Math.PI / 2; rotor.add(g); bx(6.6, .08, .5, 0x22282c, 3.4, 0, 0, g); bx(.8, .1, .52, YEL, 6.4, 0, 0, g); }
  const tail = new T.Group(); tail.position.set(-9.6, 4.4, .35); heli.add(tail);
  bx(2.8, .18, .08, 0x22282c, 0, 0, 0, tail); bx(.18, 2.8, .08, 0x22282c, 0, 0, 0, tail);
  const door = bx(2, 2.1, .12, 0x9fb4bf, .3, 2.6, -1.82, heli);
  lamp(-9.6, 5.8, 0, 0xff3020, heli, .25); lamp(.3, 2.6, 1.9, 0x35ff85, heli, .22); lamp(3.6, 1.4, 0, 0xfff4d0, heli, .3, 6);
  const people = [0xf06a1d, 0xf2b705, 0x2b6ca3].map(c => {
    const g = new T.Group(); g.visible = false; fpso.add(g);
    const legs = [-.22, .22].map(z => { const p = new T.Group(); p.position.set(0, 1.15, z); g.add(p); bx(.34, 1.15, .32, 0x1f2a36, 0, -.57, 0, p); return p; });
    bx(.55, 1.15, .85, c, 0, 1.72, 0, g); for (const z of [-.55, .55]) bx(.25, 1, .2, c, 0, 1.7, z, g);
    knob(.36, 0xc98f6b, 0, 2.6, 0, g); add(new T.SphereGeometry(.42, 12, 8, 0, 6.283, 0, 1.6), 0xffffff, 0, 2.68, 0, g);
    lamp(.3, 2.9, 0, 0xfff0c0, g, .1, 3);
    return { g, legs };
  });
  const HELI_T = 42;
  const hpath = new T.CatmullRomCurve3([[-330,110,-170],[-220,82,-90],[-150,60,-25],[PAD[0], 47, 0]].map(p => new T.Vector3(...p)));
  const hout = new T.CatmullRomCurve3([[PAD[0], 47, 0],[-150,62,30],[-230,90,100],[-330,115,180]].map(p => new T.Vector3(...p)));
  const ease = x => x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x);
  let heliT = 4, spin = 0;
  function animateHeli(dt) {
    heliT = (heliT + dt) % HELI_T; const h = heliT; let speed = 26;
    if (h < 12) { hpath.getPointAt(ease(h / 12) * .999, heli.position); heli.rotation.y = Math.atan2(-.15, 1) * (1 - ease((h - 9) / 3)); }
    else if (h < 15.5) { heli.position.set(PAD[0], 47 + (PAD[1] - 47) * ease((h - 12) / 3.5), 0); heli.rotation.y = 0; }
    else if (h < 31) { heli.position.set(...PAD); speed = 9; }
    else if (h < 34) { heli.position.set(PAD[0], PAD[1] + (47 - PAD[1]) * ease((h - 31) / 3), 0); heli.rotation.y = Math.PI * ease((h - 31.5) / 2.5); }
    else { hout.getPointAt(ease((h - 34) / 8) * .999, heli.position); heli.rotation.y = Math.PI + .5; }
    spin += dt * speed; rotor.rotation.y = spin; tail.rotation.z = spin * 1.7;
    door.position.x = .3 - 2.1 * (ease((h - 16.5) / 1) - ease((h - 29) / 1));
    people.forEach((p, i) => {
      const s = h - (17.6 + i * 2); p.g.visible = s > 0 && s < 9.5; if (!p.g.visible) return;
      // keluar pintu, turun ke dek helipad, lalu berjalan ke tangga menuju akomodasi
      const way = [[PAD[0] + .3, 34.3, -2.4], [PAD[0] + 1, 33.55, -5], [PAD[0] + 9.5, 33.55, -4 + i * .8], [PAD[0] + 13.5, 31.4, -4 + i * .8]];
      const u = Math.min(2.999, s / 9.5 * 3), k = u | 0, a = way[k], b = way[k + 1], f = u - k;
      p.g.position.set(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f);
      p.g.rotation.y = Math.atan2(-(b[2] - a[2]), b[0] - a[0]);
      p.legs.forEach((l, j) => l.rotation.z = Math.sin(s * 8 + j * Math.PI) * .6);
    });
  }

  // ==== lampu malam
  const nightRoot = [];
  buildBeams();
  Object.values(nightBins).forEach(({ parent, list }) => {
    const m = scatter(new T.SphereGeometry(.2, 6, 6), glowMat(0xffc977, 3.2), list, parent, false);
    m.visible = false; m.frustumCulled = false; nightRoot.push(m);
  });
  [[fpso,-92,30,-20,0xffb566],[fpso,-50,34,-22,0xffc47a],[fpso,0,36,-24,0xffb566],[fpso,35,34,-22,0xcfe4ff],[fpso,-20,34,24,0xffb566],
   [scene,150,30,-30,0xffc47a],[scene,190,30,20,0xffb566],[scene,255,32,15,0xffc47a],[scene,10,34,70,0xfff0d8]].forEach(([p, x, y, z, c]) => {
    const l = new T.PointLight(lin(c), 2.6, 85, 2); l.position.set(x, y, z); l.visible = false; p.add(l); nightRoot.push(l);
  });

  // ---- laut dengan refleksi planar
  const waterShader = {
    uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, time: { value: 0 }, mirror: { value: 1 }, clear: { value: 0 }, night: { value: 0 }, sunDir: { value: sunDir }, hor: { value: HORIZON } },
    vertexShader: `uniform mat4 textureMatrix; varying vec4 vUv; varying vec3 wp;
      void main(){ vUv = textureMatrix * vec4(position,1.); wp = (modelMatrix * vec4(position,1.)).xyz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
    fragmentShader: `uniform sampler2D tDiffuse; uniform vec3 color, sunDir, hor; uniform float time, mirror, clear, night; varying vec4 vUv; varying vec3 wp;
      vec2 wave(vec2 p, vec2 d, float f, float s){ return d * cos(dot(p,d)*f + time*s); }
      void main(){
        vec2 p = wp.xz;
        vec2 g = wave(p, vec2(.92,.39), .16, 1.3)*.06 + wave(p, vec2(-.45,.89), .31, 1.9)*.05
               + wave(p, vec2(.2,-.98), .73, 2.8)*.035 + wave(p, vec2(.78,.62), 1.57, 3.9)*.022;
        vec3 n = normalize(vec3(-g.x, 1., -g.y));
        vec3 v = normalize(cameraPosition - wp);
        float fres = .04 + .96 * pow(1. - max(dot(n,v),0.), 4.);
        vec4 uv = vUv; uv.xy += g * uv.w * .16;
        vec3 refl = mix(hor * .8, texture2DProj(tDiffuse, uv).rgb, mirror);
        vec3 c = mix(color, refl, clamp(fres*1.3 + .07, 0., 1.));
        c += mix(vec3(1.,.7,.4) * 2.2, vec3(.25,.35,.55), night) * pow(max(dot(reflect(-sunDir,n), v),0.), 180.);
        c = mix(c, vec3(.02,.19,.3) * (1. - night * .75), clear);
        float a = mix(clamp(.62 + fres, 0., .97), .13, clear);
        float fogF = smoothstep(430., 980., distance(cameraPosition, wp));
        gl_FragColor = vec4(mix(c, hor, fogF), mix(a, 1. - clear * .85, fogF)); }`
  };
  const water = new T.Reflector(new T.PlaneGeometry(2400, 2400), { textureWidth: 1024, textureHeight: 512, clipBias: .02, color: 0x000000, shader: waterShader });
  water.getRenderTarget().texture.format = T.RGBAFormat;
  water.material.transparent = true; water.material.depthWrite = false;
  water.material.uniforms.color.value = lin(0x0b4560);
  water.material.uniforms.sunDir.value = sunDir;
  water.material.uniforms.hor.value = HORIZON;
  water.rotation.x = -Math.PI / 2; water.renderOrder = 1; scene.add(water);
  const renderMirror = water.onBeforeRender;
  water.onBeforeRender = () => {};   // cermin dirender manual sebelum composer (hindari render bersarang)

  // ---- garis aliran volumetrik + partikel
  const volumes = new T.Group(); scene.add(volumes);
  const time = { value: 0 };
  function volumetric(curve, color, radius) {
    [[radius, .85], [radius * 2.3, .3]].forEach(([r, strength]) => {
      const m = new T.Mesh(new T.TubeGeometry(curve, 200, r, 12, false), new T.ShaderMaterial({
        transparent: true, depthWrite: false, blending: T.AdditiveBlending,
        uniforms: { time, color: { value: lin(color) }, strength: { value: strength }, len: { value: curve.getLength() } },
        vertexShader: `varying vec2 vUv; varying vec3 n, e; void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position,1.);
          n = normalMatrix * normal; e = -mv.xyz; gl_Position = projectionMatrix * mv; }`,
        fragmentShader: `uniform float time, strength, len; uniform vec3 color; varying vec2 vUv; varying vec3 n, e;
          void main(){ float core = pow(abs(dot(normalize(n), normalize(e))), 2.5);
            float pulse = pow(.5 + .5*sin((vUv.x*len - time*24.) * .42), 6.);
            float ends = smoothstep(0.,.03,vUv.x) * smoothstep(1.,.97,vUv.x);
            gl_FragColor = vec4(color * (.35 + pulse*3.2), core * strength * ends); }`
      }));
      m.renderOrder = 2; volumes.add(m);
    });
  }
  const flows = [[riser, 0xffc23a, 10, 1.4], [gep, 0xdfefff, 28, 1.8], [ccs, 0xa56bff, 34, 1.3], [co2fpso, 0xe27bff, 30, .9], [agruCo2, 0xe27bff, 4, .9], [gas, 0xdfefff, 5, 1], [nh3, 0x35ff85, 16, .9], [route, 0x35ff85, 14, .8], [lng, 0x5fd0ff, 14, 1.3]].map(([c, col, n, r]) => {
    volumetric(c, col, r);
    const dots = new T.InstancedMesh(new T.SphereGeometry(.85, 8, 8), glowMat(col, 2.4), n);
    dots.frustumCulled = false; scene.add(dots);
    return { c, n, dots, speed: 26 / c.getLength() };
  });

  // ---- pasca-proses: bloom + color grading film
  const size = new T.Vector2(2, 2);
  const Target = renderer.capabilities.isWebGL2 ? T.WebGLMultisampleRenderTarget : T.WebGLRenderTarget;
  const composer = new T.EffectComposer(renderer, new Target(2, 2, { type: T.HalfFloatType, format: T.RGBAFormat }));
  composer.addPass(new T.RenderPass(scene, cam));
  const bloom = new T.UnrealBloomPass(size, .85, .5, 1.05);
  composer.addPass(bloom);
  const grade = new T.ShaderPass({
    uniforms: { tDiffuse: { value: null }, time: { value: 0 }, film: { value: 1 }, res: { value: size } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: `uniform sampler2D tDiffuse; uniform float time, film; uniform vec2 res; varying vec2 vUv;
      vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14), 0., 1.); }
      void main(){
        vec2 d = vUv - .5;
        vec2 ca = d * dot(d,d) * .006 * film;
        vec3 c = vec3(texture2D(tDiffuse, vUv + ca).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - ca).b);
        c = mix(clamp(c,0.,1.), aces(c * 1.08), film);
        c = pow(c, vec3(1./2.2));
        if (film > .5) {
          float l = dot(c, vec3(.2126,.7152,.0722));
          c += vec3(-.035,.012,.05) * (1. - smoothstep(0.,.55,l));   // bayangan teal
          c += vec3(.055,.018,-.04) * smoothstep(.45,1.,l);          // highlight oranye
          c = mix(vec3(dot(c, vec3(.2126,.7152,.0722))), c, 1.08);
          c = mix(c, c*c*(3.-2.*c), .28);                            // kurva S
          c *= 1. - smoothstep(.28,.85,length(d)) * .55;             // vignette
          float g = fract(sin(dot(vUv*res + fract(time)*91.7, vec2(12.9898,78.233))) * 43758.5453);
          c += (g - .5) * .045;                                      // grain
        }
        gl_FragColor = linearToOutputTexel(vec4(c, 1.)); }`   // PMREM butuh keluaran ter-encode (RGBE)
  });
  composer.addPass(grade);

  // ---- tombol efek
  const bar = document.getElementById('fxbar');
  [['inst', 'Instancing'], ['pbr', 'Tekstur PBR'], ['refl', 'Refleksi'], ['bloom', 'Bloom'], ['vol', 'Volumetrik'], ['grade', 'Grading film']].forEach(([k, text]) => {
    const b = document.createElement('button'); b.textContent = text; b.className = 'on'; b.setAttribute('aria-pressed', 'true');
    b.onclick = () => {
      fx[k] = !fx[k]; b.classList.toggle('on', fx[k]); b.setAttribute('aria-pressed', fx[k]);
      instanced.visible = fx.inst; volumes.visible = fx.vol; bloom.enabled = fx.bloom;
      grade.uniforms.film.value = fx.grade ? 1 : 0; water.material.uniforms.mirror.value = fx.refl ? 1 : 0;
      if (k === 'pbr') { applyPBR(fx.pbr); pbrMats.forEach(m => m.envMapIntensity = fx.pbr ? .7 - .55 * night : 0); }
    };
    bar.appendChild(b);
  });
  applyPBR(true);

  // ---- label & kamera
  const views = {
    all:    [35, -5, 0,   0.0, 1.05, 450],
    fpso:   [-84, 24, 0,  0.42, 1.2, 235],
    lng:    [8, 14, 70,   -0.5, 1.15, 150],
    heli:   [3, 36, 0,    0.95, 1.18, 68],
    ccmr:   [158, 12, -60, 2.75, 1.02, 100],
    onshore:[190, 10, 0,   -0.6, 0.88, 300],
    subsea: [-85, -46, 20, 0.2, 1.22, 290]
  };
  const labels = [
    ['E-PCCMR (usulan, di darat)', [163, 30, -62], 'ccmr', 'Reaktor membran keramik di kilang darat, di hilir AGRU: reforming 650–800 °C → H₂ dipompa lewat BZCYYb → sintesis NH₃ 400–450 °C di atas Ru–perovskit. CO₂ keluar pekat, lalu ke kompresor dan pipa CCS. Posisi dan jumlah vessel bersifat konseptual.'],
    ['AGRU (pemisah CO₂)', [131, 36, -52], 'ccmr', 'Acid Gas Removal Unit: CO₂ dipisahkan dari gas sebelum pencairan. Ini sumber CO₂ utama di darat.'],
    ['Tangki NH₃', [196, 16, -50], 'ccmr', 'Penyimpanan amonia biru sebelum dimuat ke tanker.'],
    ['FPSO Abadi (offshore)', [-105, 50, 0], 'fpso', 'Laut Arafura: pemisahan, kondensat (s.d. 35.000 bbl/hari) dan pengeringan gas; gas kering dikirim ke darat. Bahan bakar NH₃ dikirim balik ke sini (usulan).'],
    ['Sumur & manifold bawah laut', [-95, -46, 40], 'subsea', 'SURF: sumur produksi, manifold, flowline dan riser menuju FPSO.'],
    ['Sumur injeksi CO₂ (CCS)', [-28, -46, 66], 'subsea', 'CO₂ terkompresi dari darat diinjeksikan di Lapangan Abadi.'],
    ['Pipa gas (GEP) + pipa CCS', [-5, -50, -34], 'subsea', 'Gas kering ke darat; CO₂ kembali lewat pipa yang sejajar. Panjang GEP sekitar 170–180 km.'],
    ['CO₂ FPSO → darat (usulan)', [20, -50, -52], 'subsea', 'Usulan tim: CO₂ dari sisi offshore ikut dialirkan ke unit di darat. Jalur ini tidak ada dalam rencana publik proyek.'],
    ['Tanker amonia → FPSO', [-20, 14, -64], 'all', 'Usulan tim: NH₃ dari darat menjadi bahan bakar FPSO; kelebihannya dijual.'],
    ['Kilang LNG darat — Yamdena, Tanimbar', [150, 52, -8], 'onshore', 'Onshore LNG 9,5 Mtpa (digambarkan 2 train), termasuk penukar panas kriogenik utama. Plus 150 MMSCFD gas pipa.'],
    ['Tangki LNG & jetty', [155, 30, 52], 'onshore', 'Penyimpanan −162 °C dan pemuatan ke LNG carrier.'],
    ['LNG carrier (tipe Moss)', [10, 40, 70], 'lng', 'Kapal pengangkut LNG dengan empat tangki bola, sedang memuat di jetty.'],
    ['Rig pengeboran', [-150, 54, 62], 'subsea', 'Semi-submersible: drill string dan mata bor menembus laut hingga dasar laut.'],
    ['Reservoir gas (ilustrasi)', [-112, -100, 60], 'subsea', 'Penampang skematik lapisan batuan dan reservoir; kedalaman tidak berskala.']
  ].map(([text, pos, view, info]) => {
    const el = document.createElement('button');
    el.className = 'tag' + (text.startsWith('E-PCCMR') ? ' hot' : ''); el.textContent = text;
    el.onclick = () => { go(view); const i = document.getElementById('info'); i.hidden = false; i.innerHTML = '<b>' + text + '</b><br>' + info; };
    box.appendChild(el);
    return { el, text, pos: new T.Vector3(...pos) };
  });

  let target = new T.Vector3(), th = 0, ph = 1, dist = 390, goal = null;
  const SHOW = {
    all: ['E-PCCMR', 'FPSO', 'Kilang', 'Sumur injeksi', 'Pipa gas', 'LNG carrier', 'Rig'], fpso: ['FPSO', 'Tanker'], ccmr: ['E-PCCMR', 'AGRU', 'Tangki NH₃'], lng: ['LNG carrier', 'Tangki LNG'], heli: [],
    onshore: ['Kilang', 'Tangki LNG', 'E-PCCMR'], subsea: ['Sumur', 'Pipa gas', 'CO₂ FPSO', 'Rig', 'Reservoir']
  };
  let current = 'all', showLabels = true;
  addEventListener('pointerdown', e => { const m = document.querySelector('details.menu'); if (!m.contains(e.target)) m.open = false; });
  const lb = document.getElementById('lblBtn');
  lb.onclick = () => { showLabels = !showLabels; lb.setAttribute('aria-pressed', showLabels); };
  const nb = document.getElementById('nightBtn');
  let night = 0, wantNight = 0, clear = 0;
  nb.onclick = () => { wantNight = 1 - wantNight; nb.setAttribute('aria-pressed', !!wantNight); nb.textContent = wantNight ? '☀ Mode siang' : '☾ Mode malam'; nightRoot.forEach(o => o.visible = !!wantNight); };
  const day = { hor: HORIZON.clone(), zen: skyMat.uniforms.zen.value.clone(), sun: sun.color.clone() };
  const dark = { hor: lin(0x14233c), zen: lin(0x030813), sun: lin(0x8fb0ff) };
  function ambience(dt) {
    if (night !== wantNight) {
      night += Math.sign(wantNight - night) * Math.min(Math.abs(wantNight - night), dt * .9);
      HORIZON.copy(day.hor).lerp(dark.hor, night); scene.fog.color.copy(HORIZON);
      skyMat.uniforms.zen.value.copy(day.zen).lerp(dark.zen, night); skyMat.uniforms.night.value = water.material.uniforms.night.value = night;
      sun.color.copy(day.sun).lerp(dark.sun, night); sun.intensity = 1.9 - 1.55 * night; hemi.intensity = .55 - .39 * night;
      pbrMats.forEach(m => m.envMapIntensity = fx.pbr ? .7 - .55 * night : 0);
      bloom.strength = .85 + .35 * night;
    }
    const want = current === 'subsea' ? 1 : 0;
    if (clear !== want) {
      clear += Math.sign(want - clear) * Math.min(Math.abs(want - clear), dt * 1.2);
      water.material.uniforms.clear.value = clear;
      const m = seabed.material, see = clear > .01;
      if (m.transparent !== see) { m.transparent = see; m.needsUpdate = true; }
      m.opacity = 1 - .78 * clear; m.depthWrite = !see;
      deep.visible = see; deepMats.forEach(([dm, op]) => dm.opacity = op * clear);
    }
  }
  document.getElementById('fullBtn').onclick = () => document.fullscreenElement ? document.exitFullscreen() : box.parentNode.requestFullscreen();
  function go(name) { current = name; if (name === 'heli') heliT = 7; document.querySelectorAll('[data-view]').forEach(b => b.classList.toggle('on', b.dataset.view === name)); const v = views[name]; goal = { t: new T.Vector3(v[0], v[1], v[2]), th: v[3], ph: v[4], d: v[5] }; }
  go('all'); target.copy(goal.t); th = goal.th; ph = goal.ph; dist = goal.d; goal = null;
  document.querySelectorAll('[data-view]').forEach(b => b.onclick = () => go(b.dataset.view));
  let drag = null;
  const cv = renderer.domElement;
  cv.onpointerdown = e => { drag = [e.clientX, e.clientY, e.button === 2 || e.shiftKey]; goal = null; cv.setPointerCapture(e.pointerId); };
  cv.onpointerup = () => drag = null;
  cv.oncontextmenu = e => e.preventDefault();
  cv.onpointermove = e => {
    if (!drag) return;
    const dx = e.clientX - drag[0], dy = e.clientY - drag[1];
    if (drag[2]) {
      const k = dist * .0014;
      target.x += (-dx * Math.cos(th) - dy * Math.sin(th)) * k;
      target.z += (dx * Math.sin(th) - dy * Math.cos(th)) * k;
    } else { th -= dx * .005; ph = Math.min(1.52, Math.max(.2, ph - dy * .005)); }
    drag[0] = e.clientX; drag[1] = e.clientY;
  };
  cv.addEventListener('wheel', e => { e.preventDefault(); goal = null; dist = Math.min(750, Math.max(35, dist * (1 + Math.sign(e.deltaY) * .1))); }, { passive: false });

  let W = 0, H = 0, last = 0, t = 0;
  const q = new T.Vector3();
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(.05, (now - last) / 1000 || 0); last = now; t += dt;
    if (!box.clientWidth) return;
    if (box.clientWidth !== W || box.clientHeight !== H) {
      W = box.clientWidth; H = box.clientHeight;
      renderer.setSize(W, H); composer.setPixelRatio(DPR); composer.setSize(W, H); size.set(W * DPR, H * DPR);
      cam.aspect = W / H; cam.updateProjectionMatrix();
    }
    if (goal) {
      const k = 1 - Math.exp(-dt * 4);
      target.lerp(goal.t, k); th += (goal.th - th) * k; ph += (goal.ph - ph) * k; dist += (goal.d - dist) * k;
    }
    const d = dist * Math.min(1.6, Math.max(1, 1.7 / cam.aspect));
    cam.position.set(target.x + d * Math.sin(ph) * Math.sin(th), Math.max(6, target.y + d * Math.cos(ph)), target.z + d * Math.sin(ph) * Math.cos(th));
    cam.lookAt(target); cam.updateMatrixWorld();
    sky.position.copy(cam.position);
    time.value = water.material.uniforms.time.value = grade.uniforms.time.value = t;
    fpso.position.y = Math.sin(t * .8) * .35;
    const trip = .5 - .5 * Math.cos(t * .12);   // tanker amonia bolak-balik dermaga ↔ FPSO
    route.getPointAt(trip * .86, q); ammoniaShip.position.set(q.x, Math.sin(t + 1) * .4, q.z);
    route.getTangentAt(trip * .86, q); ammoniaShip.rotation.y = Math.atan2(-q.z, q.x) + (Math.sin(t * .12) < 0 ? Math.PI : 0); lngShip.position.y = Math.sin(t * .9 + 2) * .4;
    ambience(dt); animateHeli(dt);
    string.rotation.y = bit.rotation.y = t * 5; const depth = -76 - 3 * Math.sin(t * .35); bit.position.y = depth; topDrive.position.y = 37 + 3 * Math.cos(t * .35 + 1.6);
    for (let i = 0; i < 60; i++) { const u = (i / 60 + t * .09) % 1; dummy.position.set(-150 + Math.cos(i * 2.4 + t) * (1.4 + u), -76 + u * 24, 62 + Math.sin(i * 2.4 + t) * (1.4 + u)); dummy.rotation.set(0, 0, 0); dummy.scale.setScalar(1 - u * .6); dummy.updateMatrix(); cuttings.setMatrixAt(i, dummy.matrix); }
    cuttings.instanceMatrix.needsUpdate = true;
    rov.position.set(-110 + Math.sin(t * .17) * 34, -44 + Math.sin(t * .6) * 2, 52 + Math.cos(t * .17) * 20); rov.rotation.y = t * .17 + Math.PI;
    trucks.forEach((tr, i) => { const u = (t * .025 + i * .25) % 1, go = i % 2 ? 1 - u : u; tr.position.set(100 + go * 180, 4.8, i % 2 ? 74.6 : 77.4); tr.rotation.y = i % 2 ? Math.PI : 0; });
    stacks.forEach((s, i) => { for (let k = 0; k < 8; k++) { const u = (k / 8 + t * .09 + i * .13) % 1; dummy.position.set(s[0] + u * u * 14, s[1] + u * 20, s[2] + u * 4); dummy.scale.setScalar((.8 + u * 3.4) * Math.min(1, (1 - u) * 3)); dummy.updateMatrix(); puffs.setMatrixAt(i * 8 + k, dummy.matrix); } });
    puffs.instanceMatrix.needsUpdate = true;
    flames.forEach((f, i) => { f.scale.set(1, 1 + Math.sin(t * 11 + i) * .14 + Math.sin(t * 23 + i) * .08, 1); });
    const on = window.simState ? window.simState.yieldFrac : 1;
    reactors[0].material.emissiveIntensity = .1 + on * (.45 + .25 * Math.sin(t * 3));
    rings.forEach((r, i) => r.scale.setScalar(1 + on * .03 * Math.sin(t * 3 + i)));
    rings[0].material.color.copy(lin(0x39ffd8)).multiplyScalar(.15 + on * 2.8);
    flows.forEach((f, k) => {
      for (let i = 0; i < f.n; i++) {
        f.c.getPointAt((i / f.n + t * f.speed) % 1, q);
        dummy.position.copy(q); dummy.rotation.set(0, 0, 0); dummy.scale.setScalar((k === 6 || k === 7) && on < .05 ? 0 : 1); dummy.updateMatrix();
        f.dots.setMatrixAt(i, dummy.matrix);
      }
      f.dots.instanceMatrix.needsUpdate = true;
    });
    labels.forEach(l => {
      const v = l.pos.clone().project(cam);
      l.el.style.display = showLabels && SHOW[current].some(k => l.text.startsWith(k)) && v.z < 1 && Math.abs(v.x) < 1 && Math.abs(v.y) < 1 ? '' : 'none';
      l.el.style.left = (v.x + 1) / 2 * W + 'px'; l.el.style.top = (1 - v.y) / 2 * H + 'px';
    });
    if (fx.refl) { scene.updateMatrixWorld(); renderMirror.call(water, renderer, scene, cam); }
    composer.render();
  }
  requestAnimationFrame(frame);
})();
