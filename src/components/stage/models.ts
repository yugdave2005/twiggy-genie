// The dishes, modelled in code with three.js: no image or model files to load or license.
// Each builder returns the dish; each `bits` function returns small ingredients that float around it.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { StageDish } from "./dishes";

// ---------- helpers ----------

/** Repeatable random numbers, so a dish looks the same every time. */
function seeded(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

type Look = Partial<{
  rough: number;
  metal: number;
  coat: number;
  side: THREE.Side;
  map: THREE.Texture;
  bump: THREE.Texture;
  bumpScale: number;
  opacity: number;
}>;

function mat(color: THREE.ColorRepresentation, l: Look = {}) {
  return new THREE.MeshPhysicalMaterial({
    color,
    roughness: l.rough ?? 0.6,
    metalness: l.metal ?? 0,
    clearcoat: l.coat ?? 0,
    clearcoatRoughness: 0.15,
    side: l.side ?? THREE.FrontSide,
    map: l.map ?? null,
    bumpMap: l.bump ?? null,
    bumpScale: l.bumpScale ?? 1,
    transparent: l.opacity != null,
    opacity: l.opacity ?? 1,
  });
}

function mesh(g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) {
  const o = new THREE.Mesh(g, m);
  o.position.set(x, y, z);
  o.castShadow = true;
  o.receiveShadow = true;
  return o;
}

/** A shape spun round the vertical axis: plates, bowls, pots. Points are [radius, height]. */
const spin = (points: [number, number][], segments = 72) =>
  new THREE.LatheGeometry(new THREE.SplineCurve(points.map(([x, y]) => new THREE.Vector2(x, y))).getPoints(48), segments);

/** Pushes vertices about a little, so food doesn't look machined. */
function lumpy<G extends THREE.BufferGeometry>(g: G, amount: number, scale = 3): G {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const n = Math.sin(x * scale + 1.3) * Math.cos(z * scale * 1.1) + Math.sin(y * scale * 1.7 + x * 2.1) * 0.6 + Math.sin((x + z) * scale * 2.3) * 0.3;
    const len = Math.hypot(x, y, z) || 1;
    const k = 1 + (n * amount) / len;
    p.setXYZ(i, x * k, y * k, z * k);
  }
  g.computeVertexNormals();
  return g;
}

/** A small painted texture. */
function paint(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext("2d")!);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** Baked, speckled skin: base colour with soft browner patches. */
function toasted(base: string, patches: string[], seed: number, count = 700) {
  const r = seeded(seed);
  return paint(512, 512, (c) => {
    c.fillStyle = base;
    c.fillRect(0, 0, 512, 512);
    for (let i = 0; i < count; i++) {
      c.globalAlpha = 0.05 + r() * 0.16;
      c.fillStyle = patches[Math.floor(r() * patches.length)];
      const s = 3 + r() ** 3 * 46;
      c.beginPath();
      c.ellipse(r() * 512, r() * 512, s, s * (0.5 + r() * 0.6), r() * 3, 0, 7);
      c.fill();
    }
  });
}

const steel = () => mat("#d9dde0", { metal: 1, rough: 0.24, side: THREE.DoubleSide });

function leafShape(w: number, l: number) {
  const s = new THREE.Shape();
  s.moveTo(0, -l);
  s.bezierCurveTo(w * 1.3, -l * 0.5, w, l * 0.6, 0, l);
  s.bezierCurveTo(-w, l * 0.6, -w * 1.3, -l * 0.5, 0, -l);
  return s;
}

/** A curved leaf: mint, coriander, curry leaf, petals. */
function leaf(color: string, w = 0.16, l = 0.28, bend = 0.8) {
  const g = new THREE.ShapeGeometry(leafShape(w, l), 10);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setZ(i, -bend * p.getY(i) ** 2 + Math.abs(p.getX(i)) * 0.5);
  g.computeVertexNormals();
  return mesh(g, mat(color, { rough: 0.45, coat: 0.3, side: THREE.DoubleSide }));
}

function sprig(color = "#3f9b3a") {
  const g = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    const l = leaf(color, 0.11, 0.17);
    l.position.set(Math.sin((i - 1) * 1.1) * 0.15, Math.cos((i - 1) * 1.1) * 0.15, 0);
    l.rotation.z = -(i - 1) * 1.1;
    g.add(l);
  }
  return g;
}

function chilli(color = "#d3201f") {
  const g = new THREE.Group();
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.42, 0, 0),
    new THREE.Vector3(-0.1, 0.09, 0),
    new THREE.Vector3(0.22, 0.03, 0),
    new THREE.Vector3(0.5, -0.14, 0),
  ]);
  const body = new THREE.TubeGeometry(curve, 28, 0.095, 12);
  const p = body.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const ring = Math.floor(i / 13) / 28;
    const c = curve.getPoint(ring);
    const k = Math.min(1, 0.55 + ring * 3) * Math.sqrt(Math.max(0.002, 1 - ring ** 2.2));
    p.setXYZ(i, c.x + (p.getX(i) - c.x) * k, c.y + (p.getY(i) - c.y) * k, c.z + (p.getZ(i) - c.z) * k);
  }
  body.computeVertexNormals();
  g.add(mesh(body, mat(color, { rough: 0.25, coat: 1 })));
  const stem = mesh(new THREE.CylinderGeometry(0.02, 0.035, 0.24, 8), mat("#4c8a35"), -0.52, -0.02, 0);
  stem.rotation.z = 1.3;
  g.add(stem);
  return g;
}

function onionRing(color = "#c46a9b") {
  return mesh(new THREE.TorusGeometry(0.24, 0.035, 10, 36), mat(color, { rough: 0.3, coat: 0.6 }));
}

function lime() {
  const face = paint(128, 128, (c) => {
    c.fillStyle = "#5fa02c";
    c.fillRect(0, 0, 128, 128);
    c.fillStyle = "#f1f6cf";
    c.beginPath();
    c.arc(64, 64, 58, 0, 7);
    c.fill();
    c.fillStyle = "#b7d84e";
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      c.beginPath();
      c.moveTo(64 + Math.cos(a) * 7, 64 + Math.sin(a) * 7);
      c.arc(64, 64, 51, a - 0.3, a + 0.3);
      c.fill();
    }
  });
  const o = mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.07, 40), mat("#ffffff"));
  (o as THREE.Mesh).material = [
    mat("#5fa02c", { rough: 0.4 }),
    mat("#ffffff", { map: face, rough: 0.3, coat: 0.8 }),
    mat("#ffffff", { map: face, rough: 0.3, coat: 0.8 }),
  ];
  return o;
}

const cube = (color: string, s = 0.32) => mesh(new RoundedBoxGeometry(s, s * 0.8, s, 3, s * 0.13), mat(color, { rough: 0.5, coat: 0.25 }));

// ---------- dishes ----------

function dosa() {
  const g = new THREE.Group();
  g.add(
    mesh(
      spin([
        [0, -0.05],
        [1.7, -0.05],
        [2, 0.02],
        [2.12, 0.16],
        [2.17, 0.17],
        [2.05, -0.02],
        [1.7, -0.12],
        [0, -0.12],
      ]),
      steel(),
    ),
  );
  const banana = paint(256, 256, (c) => {
    c.fillStyle = "#3f8f3a";
    c.fillRect(0, 0, 256, 256);
    c.strokeStyle = "#6bb253";
    for (let i = 0; i < 256; i += 9) {
      c.globalAlpha = 0.45;
      c.beginPath();
      c.moveTo(i, 0);
      c.lineTo(i, 256);
      c.stroke();
    }
  });
  g.add(mesh(new THREE.CylinderGeometry(1.72, 1.72, 0.03, 60), mat("#ffffff", { map: banana, rough: 0.4, coat: 0.5 }), 0, -0.02, 0));

  // The dosa: a sheet rolled up with a gap, slightly flared, wider than the plate.
  const skin = toasted("#e2a04a", ["#b5641c", "#8f4510", "#f3c878", "#c97b2a"], 7, 900);
  const L = 4.5;
  const roll = new THREE.PlaneGeometry(1, 1, 90, 70);
  const p = roll.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) + 0.5; // round the roll
    const v = p.getY(i); // along its length
    const a = u * Math.PI * 2.55 + 1.2;
    const wave = Math.sin(v * 9 + u * 5) * 0.012 + Math.sin(v * 23 + a * 2) * 0.007;
    const rad = 0.53 - u * 0.1 + Math.abs(v) ** 3 * 0.35 + wave;
    p.setXYZ(i, v * L + Math.sin(a) * 0.05, 0.5 + Math.sin(a) * rad * 0.88, Math.cos(a) * rad);
  }
  roll.computeVertexNormals();
  g.add(mesh(roll, mat("#ffffff", { map: skin, bump: skin, bumpScale: 1.5, rough: 0.5, coat: 0.25, side: THREE.DoubleSide }), 0, 0, 0.25));
  const r = seeded(3);
  for (let i = 0; i < 46; i++) {
    const end = i % 2 ? 1 : -1;
    const bit = mesh(
      lumpy(new THREE.IcosahedronGeometry(0.1 + r() * 0.07, 2), 0.03, 9),
      mat(i % 9 ? "#eebc3c" : "#4d8f36", { rough: 0.6 }),
      end * (1.72 + r() * 0.42),
      0.26 + r() * 0.34,
      0.25 + (r() - 0.5) * 0.5,
    );
    g.add(bit);
  }
  // Coconut chutney, tomato chutney, sambar.
  (
    [
      ["#f6f3e6", -1.05],
      ["#cf3a1d", 0],
      ["#b9691c", 1.05],
    ] as const
  ).forEach(([color, x], i) => {
    const cup = new THREE.Group();
    cup.add(
      mesh(
        spin(
          [
            [0, 0],
            [0.26, 0],
            [0.4, 0.14],
            [0.43, 0.36],
            [0.46, 0.37],
            [0.44, 0.12],
            [0.28, -0.03],
            [0, -0.03],
          ],
          40,
        ),
        steel(),
      ),
    );
    cup.add(mesh(lumpy(new THREE.CylinderGeometry(0.405, 0.36, 0.1, 40, 1), 0.01), mat(color, { rough: 0.3, coat: 0.7 }), 0, 0.25, 0));
    const top = i === 0 ? leaf("#2f7a2c", 0.07, 0.13) : sprig();
    top.position.set(0.04, 0.33, 0.03);
    top.rotation.set(-1.4, 0, i);
    top.scale.setScalar(0.7);
    cup.add(top);
    cup.position.set(x, 0.02, 1.2 - Math.abs(x) * 0.22);
    g.add(cup);
  });
  return g;
}

function jamun() {
  const g = new THREE.Group();
  g.add(
    mesh(
      spin([
        [0, -0.42],
        [0.5, -0.42],
        [0.62, -0.32],
        [1.25, 0],
        [1.72, 0.52],
        [1.8, 0.54],
        [1.76, 0.44],
        [1.3, -0.1],
        [0.66, -0.42],
        [0.6, -0.52],
        [0, -0.52],
      ]),
      mat("#fbf6ee", { rough: 0.18, coat: 1, side: THREE.DoubleSide }),
    ),
  );
  g.add(mesh(new THREE.CylinderGeometry(1.52, 1.2, 0.3, 64), mat("#b3560a", { rough: 0.06, coat: 1, opacity: 0.93 }), 0, 0.17, 0));
  const skin = toasted("#7a3410", ["#4a1a06", "#a24c18", "#5e250a"], 11, 420);
  const spots: [number, number, number][] = [
    [0, 0.42, 0],
    [0.86, 0.36, 0.12],
    [-0.84, 0.36, 0.2],
    [0.36, 0.36, 0.86],
    [-0.42, 0.36, -0.78],
    [0.5, 0.36, -0.72],
    [-0.36, 0.36, 0.92],
    [0.05, 0.98, 0.1],
  ];
  const r = seeded(5);
  spots.forEach(([x, y, z]) => {
    const ball = mesh(lumpy(new THREE.SphereGeometry(0.47, 40, 30), 0.012, 5), mat("#ffffff", { map: skin, rough: 0.32, coat: 1 }), x, y, z);
    ball.rotation.set(r() * 6, r() * 6, 0);
    g.add(ball);
    for (let i = 0; i < 5; i++) {
      const a = r() * 6.28;
      const t = r() * 0.55;
      const nut = mesh(
        new RoundedBoxGeometry(0.13, 0.025, 0.045, 2, 0.01),
        mat(r() > 0.4 ? "#8dae3d" : "#f0dfb4", { rough: 0.6 }),
        x + Math.cos(a) * Math.sin(t) * 0.47,
        y + Math.cos(t) * 0.48,
        z + Math.sin(a) * Math.sin(t) * 0.47,
      );
      nut.rotation.set(Math.sin(a) * t, a, -Math.cos(a) * t);
      g.add(nut);
    }
  });
  return g;
}

function biryani() {
  const g = new THREE.Group();
  const clay = toasted("#b5613a", ["#8d4322", "#cf7f55", "#a2522d"], 21, 300);
  g.add(
    mesh(
      spin([
        [0, -0.85],
        [0.7, -0.85],
        [1.35, -0.5],
        [1.62, 0],
        [1.42, 0.42],
        [1.38, 0.52],
        [1.62, 0.66],
        [1.66, 0.72],
        [1.56, 0.74],
        [1.3, 0.56],
        [1.3, 0.4],
        [1.2, 0.2],
      ]),
      mat("#ffffff", { map: clay, rough: 0.75, side: THREE.DoubleSide }),
    ),
  );
  const band = mesh(new THREE.TorusGeometry(1.6, 0.03, 8, 90), mat("#f2e3c6", { rough: 0.8 }), 0, 0.06, 0);
  band.rotation.x = Math.PI / 2;
  g.add(band);
  g.add(mesh(new THREE.SphereGeometry(1.32, 40, 20, 0, 7, 0, 1.5).scale(1, 0.56, 1), mat("#d98a1c", { rough: 0.8 }), 0, 0.42, 0));

  // Thousands of separate grains, drawn in one go.
  const N = 4200;
  const r = seeded(9);
  const grains = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.021, 0.15, 3, 6), mat("#ffffff", { rough: 0.45, coat: 0.2 }), N);
  const o = new THREE.Object3D();
  const colors = ["#fbeecb", "#f6dc9c", "#f6b93a", "#ee9412", "#dd7406"].map((c) => new THREE.Color(c));
  for (let i = 0; i < N; i++) {
    const a = r() * 6.283;
    const d = Math.sqrt(r()) * 1.34;
    const top = 0.42 + 0.76 * Math.sqrt(Math.max(0, 1 - (d / 1.36) ** 2));
    o.position.set(Math.cos(a) * d, top + r() * 0.07 - 0.02, Math.sin(a) * d);
    o.rotation.set(1.57 + (r() - 0.5) * 1.1, r() * 6.283, (r() - 0.5) * 1.1);
    o.updateMatrix();
    grains.setMatrixAt(i, o.matrix);
    const patch = Math.sin(o.position.x * 3.1 + 1) + Math.cos(o.position.z * 3.7);
    grains.setColorAt(i, colors[Math.min(4, Math.max(0, Math.floor(patch + 1 + r() * 2)))]);
  }
  grains.castShadow = grains.receiveShadow = true;
  g.add(grains);

  const meat = toasted("#9a4a1c", ["#5f240a", "#c56a26", "#7a3410"], 31, 400);
  (
    [
      [0.1, 1.16, 0.32, 0.38],
      [-0.66, 0.98, 0.2, 0.32],
      [0.66, 0.98, -0.18, 0.34],
      [-0.1, 1.08, -0.6, 0.3],
    ] as const
  ).forEach(([x, y, z, s], i) => {
    const piece = mesh(
      lumpy(new THREE.SphereGeometry(s, 30, 22), 0.05, 6),
      mat("#ffffff", { map: meat, bump: meat, bumpScale: 2, rough: 0.42, coat: 0.7 }),
      x,
      y,
      z,
    );
    piece.scale.set(1.25, 0.72, 0.9);
    piece.rotation.set(0.2, i * 1.3, 0.2);
    g.add(piece);
  });
  for (let i = 0; i < 30; i++) {
    const a = r() * 6.283;
    const d = r() * 1.05;
    const y = 0.5 + 0.76 * Math.sqrt(1 - (d / 1.36) ** 2);
    const bit = i % 3 === 0 ? sprig("#3b9440") : mesh(new THREE.TorusGeometry(0.09 + r() * 0.05, 0.014, 6, 16, 4), mat("#7b3a12", { rough: 0.5, coat: 0.5 }));
    bit.position.set(Math.cos(a) * d, y + 0.05, Math.sin(a) * d);
    bit.rotation.set(-1.4 + r() * 0.5, r() * 0.6, r() * 6);
    bit.scale.setScalar(0.85);
    g.add(bit);
  }
  return g;
}

function puri() {
  const g = new THREE.Group();
  g.add(
    mesh(
      spin([
        [0, -0.1],
        [1.7, -0.1],
        [2.05, 0.08],
        [2.12, 0.1],
        [2.02, 0],
        [1.7, -0.2],
        [0, -0.2],
      ]),
      mat("#f4efe4", { rough: 0.2, coat: 1, side: THREE.DoubleSide }),
    ),
  );
  const skin = toasted("#dc9b45", ["#b36a1f", "#f2c67c", "#9c5313"], 41, 520);
  const r = seeded(8);
  const place = (x: number, z: number, tilt: number, turn: number) => {
    const one = new THREE.Group();
    const shell = lumpy(new THREE.SphereGeometry(0.47, 44, 34, 0, 6.2832, 0.62, 2.52), 0.018, 7);
    one.add(mesh(shell, mat("#ffffff", { map: skin, bump: skin, bumpScale: 1.6, rough: 0.5, coat: 0.3, side: THREE.DoubleSide })));
    one.add(mesh(new THREE.CylinderGeometry(0.33, 0.3, 0.05, 30), mat("#5d8f1e", { rough: 0.05, coat: 1 }), 0, 0.23, 0));
    for (let i = 0; i < 6; i++)
      one.add(
        mesh(
          lumpy(new THREE.SphereGeometry(0.075, 14, 12), 0.008, 14),
          mat(i % 3 ? "#e3bd74" : "#f0d66b", { rough: 0.5 }),
          Math.cos(i * 1.05) * 0.17,
          0.27 + r() * 0.03,
          Math.sin(i * 1.05) * 0.17,
        ),
      );
    const top = sprig("#3f9b3a");
    top.position.set(0, 0.36, 0);
    top.rotation.set(-1.2, 0, turn);
    top.scale.setScalar(0.8);
    one.add(top);
    one.scale.y = 0.95;
    one.position.set(x, 0.36, z);
    one.rotation.set(tilt, turn, tilt * 0.6);
    g.add(one);
  };
  for (let i = 0; i < 6; i++) place(Math.cos((i / 6) * 6.283 + 0.4) * 1.28, Math.sin((i / 6) * 6.283 + 0.4) * 1.28, 0.12, i);
  // The mint water in the middle.
  g.add(
    mesh(
      spin(
        [
          [0, -0.02],
          [0.3, -0.02],
          [0.52, 0.25],
          [0.56, 0.72],
          [0.6, 0.73],
          [0.57, 0.22],
          [0.34, -0.06],
          [0, -0.06],
        ],
        48,
      ),
      steel(),
    ),
  );
  g.add(mesh(new THREE.CylinderGeometry(0.545, 0.5, 0.1, 48), mat("#4f8a18", { rough: 0.04, coat: 1 }), 0, 0.56, 0));
  const mint = sprig("#49ab42");
  mint.position.set(0.05, 0.66, 0.05);
  mint.rotation.x = -1.2;
  g.add(mint);
  return g;
}

function paneer() {
  const g = new THREE.Group();
  const copper = mat("#d77f4e", { metal: 1, rough: 0.27, side: THREE.DoubleSide, bump: toasted("#808080", ["#303030", "#e0e0e0"], 51, 260), bumpScale: 1.2 });
  g.add(
    mesh(
      spin([
        [0, -0.72],
        [0.7, -0.7],
        [1.38, -0.3],
        [1.62, 0.28],
        [1.7, 0.44],
        [1.78, 0.45],
        [1.7, 0.26],
        [1.45, -0.38],
        [0.74, -0.8],
        [0, -0.82],
      ]),
      copper,
    ),
  );
  [-1, 1].forEach((s) => {
    const handle = mesh(new THREE.TorusGeometry(0.26, 0.05, 12, 30, Math.PI), copper, s * 1.68, 0.3, 0);
    handle.rotation.set(Math.PI / 2, 0, -s * (Math.PI / 2));
    g.add(handle);
  });
  const gravy = new THREE.CircleGeometry(1.62, 64, 0, 6.2832);
  g.add(mesh(new THREE.CylinderGeometry(1.6, 1.4, 0.3, 64), mat("#b52c0a", { rough: 0.24, coat: 0.8 }), 0, 0.12, 0));
  gravy.dispose();
  const r = seeded(13);
  const spots: [number, number][] = [
    [0, 0.1],
    [0.72, 0.3],
    [-0.72, 0.2],
    [0.25, 0.86],
    [-0.42, 0.86],
    [0.42, -0.6],
    [-0.35, -0.62],
    [1, -0.32],
    [-1.05, -0.36],
    [0.95, 0.9],
    [-1.05, 0.72],
  ];
  spots.forEach(([x, z], i) => {
    const c = cube("#f7e3b8", 0.5);
    c.position.set(x, 0.33 + (i === 0 ? 0.16 : r() * 0.08), z);
    c.rotation.set((r() - 0.5) * 0.6, r() * 3, (r() - 0.5) * 0.6);
    g.add(c);
    const glaze = mesh(
      lumpy(new THREE.SphereGeometry(0.22, 20, 14).scale(1.1, 0.28, 1), 0.02, 9),
      mat("#c03a0e", { rough: 0.18, coat: 1 }),
      x + 0.05,
      c.position.y + 0.2,
      z,
    );
    glaze.rotation.copy(c.rotation);
    g.add(glaze);
  });
  // A swirl of cream.
  const swirl = Array.from({ length: 60 }, (_, i) => {
    const t = i / 59;
    const a = t * 11;
    return new THREE.Vector3(Math.cos(a) * (0.2 + t * 1.18), 0.285, Math.sin(a) * (0.2 + t * 1.18));
  });
  g.add(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(swirl), 220, 0.032, 8), mat("#fff6e6", { rough: 0.25, coat: 0.8 })));
  for (let i = 0; i < 9; i++) {
    const s = sprig();
    s.position.set((r() - 0.5) * 1.9, 0.62, (r() - 0.5) * 1.7);
    s.rotation.set(-1.4, 0, r() * 6);
    s.scale.setScalar(0.85);
    g.add(s);
  }
  return g;
}

function noodles() {
  const g = new THREE.Group();
  g.add(
    mesh(
      spin([
        [0, -0.72],
        [0.62, -0.72],
        [0.7, -0.6],
        [1.35, -0.2],
        [1.68, 0.42],
        [1.76, 0.43],
        [1.72, 0.34],
        [1.42, -0.3],
        [0.8, -0.7],
        [0.72, -0.84],
        [0, -0.84],
      ]),
      mat("#24262b", { rough: 0.22, coat: 1, side: THREE.DoubleSide }),
    ),
  );
  const rim = mesh(new THREE.TorusGeometry(1.72, 0.025, 8, 90), mat("#d8a24a", { metal: 1, rough: 0.3 }), 0, 0.43, 0);
  rim.rotation.x = Math.PI / 2;
  g.add(rim);
  g.add(mesh(new THREE.SphereGeometry(1.45, 40, 20, 0, 7, 0, 1.5).scale(1, 0.42, 1), mat("#8f5417", { rough: 0.6 }), 0, 0.2, 0));
  const r = seeded(17);
  const strands = ["#d9983a", "#c98328", "#e2a94f", "#b87220"].map((c) => mat(c, { rough: 0.32, coat: 0.6 }));
  const height = (d: number) => 0.24 + 0.72 * Math.sqrt(Math.max(0, 1 - (d / 1.56) ** 2));
  for (let i = 0; i < 120; i++) {
    const cx = (r() - 0.5) * 1.5;
    const cz = (r() - 0.5) * 1.5;
    const rad = 0.3 + r() * 0.55;
    const a0 = r() * 6.283;
    const sweep = 2.5 + r() * 3.5;
    const pts = Array.from({ length: 9 }, (_, k) => {
      const a = a0 + (k / 8) * sweep;
      let x = cx + Math.cos(a) * rad * (0.85 + r() * 0.3);
      let z = cz + Math.sin(a) * rad * (0.85 + r() * 0.3);
      const d = Math.hypot(x, z);
      if (d > 1.46) [x, z] = [(x / d) * 1.46, (z / d) * 1.46];
      return new THREE.Vector3(x, height(Math.hypot(x, z)) + (r() - 0.4) * 0.17, z);
    });
    g.add(mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.036, 6), strands[i % 4]));
  }
  const veg = ["#f07a1c", "#3f9f3b", "#d92f27", "#f4ecd2", "#7fbf4a"];
  for (let i = 0; i < 42; i++) {
    const a = r() * 6.283;
    const d = Math.sqrt(r()) * 1.25;
    const strip = mesh(
      new RoundedBoxGeometry(0.42 + r() * 0.16, 0.05, 0.085, 2, 0.02),
      mat(veg[i % 5], { rough: 0.3, coat: 0.7 }),
      Math.cos(a) * d,
      height(d) + 0.08,
      Math.sin(a) * d,
    );
    strip.rotation.set((r() - 0.5) * 0.7, r() * 6, (r() - 0.5) * 0.7);
    g.add(strip);
  }
  for (let i = 0; i < 2; i++) {
    const stick = mesh(new THREE.CylinderGeometry(0.03, 0.055, 4, 14), mat("#8e2a1c", { rough: 0.3, coat: 0.9 }), 0.95 + i * 0.05, 1.12, -0.3 + i * 0.26);
    stick.rotation.set(0.1 + i * 0.05, 0, -1.02);
    g.add(stick);
  }
  return g;
}

export const BUILD: Record<StageDish["key"], () => THREE.Group> = { dosa, jamun, biryani, puri, paneer, noodles };

// ---------- floating ingredients ----------

const petal = () => leaf("#f2527d", 0.2, 0.22, 1.6);
const nut = (c: string) => mesh(lumpy(new THREE.SphereGeometry(0.16, 20, 14).scale(0.62, 1, 0.42), 0.01, 9), mat(c, { rough: 0.5, coat: 0.2 }));
const ball = (c: string, s: number) => mesh(lumpy(new THREE.SphereGeometry(s, 20, 16), 0.012, 12), mat(c, { rough: 0.4, coat: 0.4 }));

export const BITS: Record<StageDish["key"], () => THREE.Object3D[]> = {
  dosa: () => [
    leaf("#2f7a2c", 0.13, 0.3),
    chilli(),
    leaf("#3f9b3a", 0.13, 0.3),
    ball("#eebc3c", 0.17),
    onionRing(),
    leaf("#2f7a2c", 0.12, 0.27),
    chilli("#4a9a2e"),
  ],
  jamun: () => [petal(), nut("#8dae3d"), petal(), nut("#c98a4b"), petal(), nut("#8dae3d"), petal()],
  biryani: () => [sprig(), chilli("#4a9a2e"), lime(), onionRing("#d6a0c0"), sprig("#3b9440"), nut("#7aa04a"), chilli()],
  puri: () => [lime(), sprig("#49ab42"), ball("#e3bd74", 0.12), chilli("#4a9a2e"), sprig(), ball("#e3bd74", 0.1), lime()],
  paneer: () => [cube("#fbeed3", 0.4), sprig(), chilli(), cube("#fbeed3", 0.34), ball("#d9341f", 0.24), sprig(), onionRing()],
  noodles: () => [chilli(), cube("#3f9f3b", 0.26), onionRing("#f3efe0"), cube("#f07a1c", 0.24), chilli("#4a9a2e"), sprig(), cube("#d92f27", 0.24)],
};
