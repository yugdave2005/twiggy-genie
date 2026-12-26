// The live 3D scene: lights, camera, the current dish, its floating ingredients, and the slide between dishes.
// Loaded only in the browser and only when a stage is on screen, so chat pages don't pay for three.js.
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { StageDish } from "./dishes";
import { BITS, BUILD } from "./models";

type Key = StageDish["key"];
type Bit = { o: THREE.Object3D; home: THREE.Vector3; phase: number; spin: number };
type Set = { root: THREE.Group; dish: THREE.Group; bits: Bit[] };

export type Stage = { show(key: Key, direction: number): void; tilt(x: number, y: number): void; dispose(): void };

const SLIDE = 0.75; // seconds
const ease = (t: number) => 1 - (1 - t) ** 4;

/** `textHeight` says how much of the bottom is covered by words, so the dish can sit above them. */
export function createStage(canvas: HTMLCanvasElement, still: boolean, textHeight: () => number): Stage {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 0.92;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.42;
  const sun = new THREE.DirectionalLight("#fff1dc", 2.7);
  sun.position.set(-4.5, 8, 4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.radius = 5;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.03;
  Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 1, far: 20 });
  scene.add(sun);
  const rim = new THREE.DirectionalLight("#ffffff", 1.1);
  rim.position.set(5, 3, -5);
  scene.add(rim);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.ShadowMaterial({ opacity: 0.24 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.95;
  floor.receiveShadow = true;
  scene.add(floor);

  const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 60);
  const look = new THREE.Vector2();
  const aim = new THREE.Vector2();
  let distance = 11;

  const sets = new Map<Key, Set>();
  function build(key: Key): Set {
    const root = new THREE.Group();
    const dish = BUILD[key]();
    root.add(dish);
    const bits = BITS[key]().map((o, i, all) => {
      const a = (i / all.length) * Math.PI * 2 + 0.5;
      // A loose ring round the dish: near ones low and in front, far ones high and behind.
      const home = new THREE.Vector3(Math.cos(a) * (2.75 + (i % 3) * 0.28), 0.75 + (i % 4) * 0.42 - Math.sin(a) * 0.55, Math.sin(a) * 1.5);
      if (home.x < -1.2 && home.y > 1.5) home.y -= 0.75;
      o.position.copy(home);
      o.rotation.set(i * 1.3, i * 0.9, i * 0.6);
      o.scale.setScalar(1.12);
      root.add(o);
      return { o, home, phase: i * 1.7, spin: (i % 2 ? 1 : -1) * (0.16 + (i % 3) * 0.07) };
    });
    root.visible = false;
    scene.add(root);
    return { root, dish, bits };
  }
  const get = (key: Key) => {
    if (!sets.has(key)) sets.set(key, build(key));
    return sets.get(key)!;
  };

  let current: Set | null = null;
  let leaving: Set | null = null;
  let dir = 1;
  let started = 0;
  let turn = 0;
  let frame = 0;
  let visible = true;
  let last = performance.now() / 1000;

  function draw(now: number, dt: number) {
    look.lerp(aim, still ? 1 : Math.min(1, dt * 5));
    camera.position.set(look.x * 1.5, 0.55 * distance - look.y * 0.8, 0.84 * distance);
    camera.lookAt(0, 0.15, 0);
    const t = still ? 1 : Math.min(1, (now - started) / SLIDE);
    if (current) {
      const k = ease(t);
      current.root.position.x = (1 - k) * dir * 7.5;
      current.dish.rotation.y = 0.35 + (still ? 0 : turn) + (1 - k) * dir * 2.4;
      current.root.scale.setScalar(0.7 + 0.3 * k);
      current.bits.forEach((b, i) => {
        const late = ease(Math.min(1, Math.max(0, t * 1.5 - i * 0.06)));
        b.o.position.copy(b.home).multiplyScalar(1 + (1 - late) * 1.4);
        if (still) return;
        b.o.position.y += Math.sin(now * 0.9 + b.phase) * 0.1;
        b.o.rotation.x += b.spin * dt;
        b.o.rotation.y += b.spin * dt * 0.8;
      });
    }
    if (leaving) {
      const k = t * t;
      leaving.root.position.x = -dir * 8 * k;
      leaving.dish.rotation.y -= dir * dt * 3;
      leaving.root.scale.setScalar(1 - 0.35 * k);
      if (t >= 1) {
        leaving.root.visible = false;
        leaving = null;
      }
    }
    renderer.render(scene, camera);
  }

  function loop() {
    frame = 0;
    const now = performance.now() / 1000;
    const dt = Math.min(now - last, 0.05);
    last = now;
    turn += dt * 0.22;
    draw(now, dt);
    // With reduced motion, only the frames that change something are drawn.
    if (!still && visible && !document.hidden) frame = requestAnimationFrame(loop);
  }
  const wake = () => {
    if (!frame) frame = requestAnimationFrame(loop);
  };

  const resize = new ResizeObserver(() => {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // Step back so the dish fits the space above the text, and on narrow screens the full width.
    const text = Math.min(textHeight(), h * 0.6);
    distance = Math.max((10.4 * h) / (h - text * 0.5), 13.4 / camera.aspect);
    camera.setViewOffset(w, h, 0, text * 0.42, w, h); // slides the picture up; also updates the projection
    wake();
  });
  resize.observe(canvas);
  const seen = new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    if (visible) wake();
  });
  seen.observe(canvas);
  document.addEventListener("visibilitychange", wake);

  return {
    show(key, direction) {
      const next = get(key);
      if (next === current) return;
      if (leaving) leaving.root.visible = false;
      leaving = still ? null : current;
      if (still && current) current.root.visible = false;
      current = next;
      next.root.visible = true;
      dir = direction;
      started = performance.now() / 1000;
      wake();
    },
    tilt(x, y) {
      aim.set(x, y);
      if (still) wake();
    },
    dispose() {
      cancelAnimationFrame(frame);
      frame = -1; // stops wake() from starting again
      resize.disconnect();
      seen.disconnect();
      document.removeEventListener("visibilitychange", wake);
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        for (const one of [m.material ?? []].flat() as THREE.MeshPhysicalMaterial[]) {
          one.map?.dispose();
          one.bumpMap?.dispose();
          one.dispose();
        }
      });
      pmrem.dispose();
      renderer.dispose();
    },
  };
}
