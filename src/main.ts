import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { buildRoom } from './world';
import { Ragdoll } from './ragdoll';
import { Tools, type ToolName } from './tools';
import { OrbitCamera } from './camera';
import { BloodFX } from './fx';
import { AudioFX } from './audio';
import { UI } from './ui';
import { settings, saveSettings, getBestDrop, setBestDrop } from './settings';
import type { Registry } from './registry';
import './style.css';

const canvas = document.getElementById('scene') as HTMLCanvasElement;
const crosshair = document.getElementById('crosshair') as HTMLElement;

let renderer: THREE.WebGLRenderer | null = null;
let scene: THREE.Scene;
let camera: THREE.PerspectiveCamera;
let world: RAPIER.World;
let registry: Registry;
let room: ReturnType<typeof buildRoom>;
let ragdoll: Ragdoll;
let fx: BloodFX;
let tools: Tools;
let cameraRig: OrbitCamera;
let ui: UI;
let audio: AudioFX;
let eventQueue: RAPIER.EventQueue;

let state: 'loading' | 'intro' | 'playing' | 'paused' = 'loading';
let slow = false;
let timeScale = 1;
let accumulator = 0;
let elapsed = 0;
let last = performance.now();
let fps = 60;
let fpsAccum = 0;
let fpsFrames = 0;
let pointerInside = false;
let dropToken = 0;

const keys = new Set<string>();
const move = new THREE.Vector3();
const tmpVec = new THREE.Vector3();
const tmpVec2 = new THREE.Vector3();

const FIXED_DT = 1 / 60;
const ZERO = { x: 0, y: 0, z: 0 };

function frame(now: number): void {
  requestAnimationFrame(frame);
  const rawDt = Math.min(0.05, Math.max(0.0001, (now - last) / 1000));
  last = now;
  elapsed += rawDt;
  fpsAccum += rawDt;
  fpsFrames++;
  if (fpsAccum > 0.4) {
    fps = fpsFrames / fpsAccum;
    fpsAccum = 0;
    fpsFrames = 0;
  }

  if (state === 'playing') {
    const targetScale = slow ? 0.34 : 1;
    timeScale = THREE.MathUtils.damp(timeScale, targetScale, 7, rawDt);
    accumulator += rawDt * timeScale;
    let steps = 0;
    while (accumulator >= FIXED_DT && steps < 4) {
      updateMoveVector();
      ragdoll.update(FIXED_DT, move, keys.has('ShiftLeft') || keys.has('ShiftRight'));
      world.step(eventQueue);
      drainEvents();
      tools.update(FIXED_DT);
      fx.update(FIXED_DT);
      accumulator -= FIXED_DT;
      steps++;
    }
    if (steps === 4) accumulator = Math.min(accumulator, FIXED_DT);
    ragdoll.sync(THREE.MathUtils.clamp(accumulator / FIXED_DT, 0, 1));
  }

  room.update(rawDt, elapsed);
  cameraRig.shakeEnabled = settings.shake;
  cameraRig.update(state === 'paused' ? 0 : rawDt, elapsed);

  const snapshot = ragdoll.getSnapshot();
  ui.update(snapshot, fps, ragdoll.getBodyCount(), tools.getBallCount(), now);
  updateCrosshair();

  renderer?.render(scene, camera);
}

function updateMoveVector(): void {
  move.set(0, 0, 0);
  if (!ragdoll.active) return;
  const forward = cameraRig.getForward(tmpVec);
  const right = cameraRig.getRight(tmpVec2);
  if (keys.has('KeyW')) move.add(forward);
  if (keys.has('KeyS')) move.sub(forward);
  if (keys.has('KeyD')) move.add(right);
  if (keys.has('KeyA')) move.sub(right);
  if (move.lengthSq() > 1) move.normalize();
}

function updateCrosshair(): void {
  const visible = state === 'playing' && pointerInside && !ui.isModalOpen();
  ui.setCrosshair(visible, tools.isGrabbing());
  crosshair.style.left = `${tools.getPointerClient().x}px`;
  crosshair.style.top = `${tools.getPointerClient().y}px`;
}

function drainEvents(): void {
  eventQueue.drainContactForceEvents((event) => {
    const h1 = event.collider1();
    const h2 = event.collider2();
    const a = registry.get(h1);
    const b = registry.get(h2);
    if (!a || !b) return;
    const rag = a.kind === 'ragdoll' ? a : b.kind === 'ragdoll' ? b : null;
    const other = rag === a ? b : a;
    if (!rag?.part) return;
    if (other.kind === 'ragdoll') return;

    const part = rag.part;
    const force = event.maxForceMagnitude();
    if (force < 1200) return;

    const otherBody = other.body;
    const ov = otherBody?.linvel() ?? ZERO;
    const otherSpeed = Math.hypot(ov.x, ov.y, ov.z);
    const projectile = other.kind === 'ball' || other.kind === 'wrecking';
    if (!projectile && part.prevSpeed < 1.7 && otherSpeed < 2.4 && force < 3000) return;

    const now = performance.now();
    if (now - part.lastDamageAt < 170) return;

    let point = new THREE.Vector3(
      part.body.translation().x,
      part.body.translation().y,
      part.body.translation().z,
    );
    let normal = new THREE.Vector3(
      event.maxForceDirection().x,
      event.maxForceDirection().y,
      event.maxForceDirection().z,
    );
    if (normal.lengthSq() < 1e-5) normal.set(0, 1, 0);

    // Ask the contact manifold for the actual world-space contact point.
    try {
      const c1 = world.getCollider(h1);
      const c2 = world.getCollider(h2);
      if (c1 && c2) {
        world.contactPair(c1, c2, (manifold) => {
          if (manifold.numSolverContacts() > 0) {
            const p = manifold.solverContactPoint(0);
            if (p) point.set(p.x, p.y, p.z);
            const n = manifold.normal();
            normal.set(n.x, n.y, n.z);
          }
        });
      }
    } catch {
      /* manifold is optional */
    }

    const headMultiplier = part.def.group === 'head' ? 1.4 : 1;
    const ballMultiplier = other.kind === 'ball' ? 1.2 : 1;
    const damage = THREE.MathUtils.clamp(((force - 1200) / 55) * headMultiplier * ballMultiplier, 0, 52);
    if (damage < 0.6) return;

    ragdoll.applyDamage(part, damage);
    ragdoll.setLastForce(force);

    const surface = findBloodSurface(point, normal);
    if (settings.blood) {
      fx.blood(point, normal, force, surface?.point, surface?.normal);
    } else {
      fx.dust(point, normal, force);
    }

    audio.impact(force);
    cameraRig.addShake(Math.min(1.05, force / 11000));
    ui.hitFlash(Math.min(0.8, force / 10000));
    if (force > 3600) {
      ui.toast(`ИМПУЛЬС ${formatForce(force)} · ${part.def.name.toUpperCase()}`, 1100);
    }
  });
  eventQueue.drainCollisionEvents(() => {
    /* collision start/stop is not needed; contact forces carry damage */
  });
}

function findBloodSurface(
  point: THREE.Vector3,
  normal: THREE.Vector3,
): { point: THREE.Vector3; normal: THREE.Vector3 } | null {
  if (!Number.isFinite(normal.x) || normal.lengthSq() < 1e-4) return null;
  const n = normal.clone().normalize();
  if (n.y < -0.5) n.negate();
  const origin = point.clone().addScaledVector(n, 0.7);
  const dir = n.clone().negate();
  const ray = new RAPIER.Ray(
    { x: origin.x, y: origin.y, z: origin.z },
    { x: dir.x, y: dir.y, z: dir.z },
  );
  const hit = world.castRayAndGetNormal(ray, 1.5, true, undefined, undefined, undefined, undefined, (collider) => {
    return registry.get(collider.handle)?.kind === 'world';
  });
  if (hit) {
    return {
      point: origin.clone().addScaledVector(dir, hit.timeOfImpact),
      normal: new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z),
    };
  }

  // Normals from the manifold can point either way; try the opposite ray too.
  const origin2 = point.clone().addScaledVector(n, -0.7);
  const ray2 = new RAPIER.Ray(
    { x: origin2.x, y: origin2.y, z: origin2.z },
    { x: n.x, y: n.y, z: n.z },
  );
  const hit2 = world.castRayAndGetNormal(ray2, 1.5, true, undefined, undefined, undefined, undefined, (collider) => {
    return registry.get(collider.handle)?.kind === 'world';
  });
  if (hit2) {
    return {
      point: origin2.clone().addScaledVector(n, hit2.timeOfImpact),
      normal: new THREE.Vector3(hit2.normal.x, hit2.normal.y, hit2.normal.z),
    };
  }
  return null;
}

function formatForce(force: number): string {
  if (!force || force < 1) return '—';
  if (force >= 1_000_000) return `${(force / 1_000_000).toFixed(2)} МН`;
  if (force >= 1000) return `${(force / 1000).toFixed(1)} кН`;
  return `${Math.round(force)} Н`;
}

function setTool(tool: ToolName): void {
  tools.setTool(tool);
  ui.setTool(tool);
  audio.ui();
  if (tool === 'grab') ui.toast('ЗАХВАТ: удерживайте ЛКМ и тяните', 1400);
}

function toggleMuscle(): void {
  ragdoll.setActive(!ragdoll.active);
  ui.setMuscle(ragdoll.active);
  ui.toast(ragdoll.active ? 'МЫШЕЧНЫЙ ТОНУС: ВКЛ' : 'МЫШЕЧНЫЙ ТОНУС: ВЫКЛ', 1200);
  audio.ui();
}

function toggleSlow(): void {
  slow = !slow;
  ui.setSlow(slow);
  audio.slow(slow);
  ui.toast(slow ? 'ЗАМЕДЛЕНИЕ 0.34×' : 'НОРМАЛЬНОЕ ВРЕМЯ', 1000);
}

function toggleFollow(): void {
  settings.follow = !settings.follow;
  cameraRig.follow = settings.follow;
  saveSettings();
  ui.setFollow(settings.follow);
  ui.toast(settings.follow ? 'КАМЕРА СЛЕДИТ ЗА ОБЪЕКТОМ' : 'КАМЕРА ЗАФИКСИРОВАНА', 1200);
}

function toggleSound(): void {
  settings.sound = !settings.sound;
  saveSettings();
  if (settings.sound) audio.init();
  audio.setEnabled(settings.sound);
  ui.setSound(settings.sound);
  ui.toast(settings.sound ? 'ЗВУК: ВКЛ' : 'ЗВУК: ВЫКЛ', 1000);
  if (settings.sound) audio.ui();
}

function resetScene(): void {
  ragdoll.setActive(true);
  ragdoll.reset();
  tools.endGrab();
  tools.clearBalls();
  fx.clear();
  cameraRig.target.set(0, 1.0, 0);
  ui.setMuscle(true);
  ui.toast('СЦЕНА СБРОШЕНА', 1200);
  audio.ui();
  dropToken++;
}

function dropTest(): void {
  ragdoll.dropTest();
  ui.setMuscle(false);
  ui.toast('ПОДЪЁМ НА 3 М · СВОБОДНОЕ ПАДЕНИЕ', 1500);
  audio.drop();
  const token = ++dropToken;
  window.setTimeout(() => {
    if (token !== dropToken) return;
    const snap = ragdoll.getSnapshot();
    const best = getBestDrop();
    if (snap.total > best) {
      setBestDrop(snap.total);
      ui.setBestDrop(snap.total);
      ui.toast(`УРОН ${snap.total.toFixed(0)}% · НОВЫЙ РЕКОРД`, 2600);
    } else {
      ui.toast(`УРОН ПОСЛЕ ПАДЕНИЯ: ${snap.total.toFixed(0)}%`, 2200);
    }
  }, 2400);
}

function togglePause(): void {
  if (state === 'playing') {
    state = 'paused';
    keys.clear();
    ui.showPause();
  } else if (state === 'paused') {
    state = 'playing';
    last = performance.now();
    accumulator = 0;
    ui.hidePause();
  }
}

function startGame(): void {
  if (state !== 'intro') return;
  audio.init();
  audio.setEnabled(settings.sound);
  audio.ui();
  ui.hideIntro();
  ui.showHud();
  ui.setBodies(ragdoll.getBodyCount());
  ui.setMuscle(ragdoll.active);
  ui.setTool(tools.tool);
  ui.toast('ЛАБОРАТОРИЯ ОТКРЫТА · H — СПРАВКА', 2200);
  state = 'playing';
  last = performance.now();
  accumulator = 0;
}

function applyQuality(quality: 'high' | 'low'): void {
  settings.quality = quality;
  saveSettings();
  if (!renderer) return;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality === 'high' ? 2 : 1.25));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  room.sun.castShadow = quality === 'high';
  room.sun.shadow.mapSize.set(quality === 'high' ? 2048 : 1024, quality === 'high' ? 2048 : 1024);
  room.sun.shadow.map?.dispose();
  room.sun.shadow.map = null;
  fx.setQuality(quality);
  tools.setQuality(quality);
  ui.toast(quality === 'high' ? 'КАЧЕСТВО: ВЫСОКОЕ' : 'КАЧЕСТВО: ЭКОНОМНОЕ', 1200);
}

function bindInput(): void {
  window.addEventListener('keydown', (e) => {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA')) return;
    if (['Space', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
    keys.add(e.code);
    if (e.repeat) return;

    if (e.code === 'Escape') {
      if (ui.isModalOpen()) {
        ui.closeModals();
      } else if (state === 'playing' || state === 'paused') {
        togglePause();
      }
      return;
    }
    if (e.code === 'KeyH') {
      if (ui.isModalOpen()) ui.closeModals();
      else ui.openModal('help');
      return;
    }
    if (state !== 'playing') return;

    switch (e.code) {
      case 'Digit1':
        setTool('push');
        break;
      case 'Digit2':
        setTool('grab');
        break;
      case 'Digit3':
        setTool('ball');
        break;
      case 'KeyM':
        toggleMuscle();
        break;
      case 'KeyT':
        toggleSlow();
        break;
      case 'KeyG':
        dropTest();
        break;
      case 'KeyR':
        resetScene();
        break;
      case 'KeyF':
        toggleFollow();
        break;
      case 'KeyN':
        toggleSound();
        break;
    }
  });

  window.addEventListener('keyup', (e) => keys.delete(e.code));
  window.addEventListener('blur', () => keys.clear());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) keys.clear();
    last = performance.now();
  });

  canvas.addEventListener('pointermove', () => {
    pointerInside = true;
  });
  canvas.addEventListener('pointerenter', () => {
    pointerInside = true;
  });
  canvas.addEventListener('pointerleave', () => {
    pointerInside = false;
    tools.endGrab();
  });
}

async function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

async function boot(): Promise<void> {
  try {
    ui = new UI({
      onStart: startGame,
      onReset: resetScene,
      onDrop: dropTest,
      onTool: setTool,
      onMuscle: toggleMuscle,
      onSlow: toggleSlow,
      onFollow: toggleFollow,
      onSound: toggleSound,
      onPause: togglePause,
      onResume: togglePause,
      onQuality: applyQuality,
      onSettingsChange: () => {
        cameraRig.follow = settings.follow;
        cameraRig.shakeEnabled = settings.shake;
        fx.bloodEnabled = settings.blood;
        audio.setEnabled(settings.sound);
      },
    });
  } catch (err) {
    showFatal(err);
    return;
  }

  ui.setLoading(0.06, 'ПРОВЕРКА WEBGL…');
  await nextFrame();

  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: settings.quality === 'high',
      powerPreference: 'high-performance',
      alpha: false,
    });
  } catch (err) {
    showFatal(err);
    return;
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, settings.quality === 'high' ? 2 : 1.25));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.96;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0f1c43);
  camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.05, 80);
  camera.position.set(4.5, 3.2, 6.5);

  ui.setLoading(0.16, 'ИНИЦИАЛИЗАЦИЯ RAPIER…');
  await nextFrame();

  try {
    await RAPIER.init();
  } catch (err) {
    showFatal(err);
    return;
  }

  world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = FIXED_DT;
  eventQueue = new RAPIER.EventQueue(true);
  registry = new Map();

  ui.setLoading(0.42, 'СБОРКА ЛАБОРАТОРИИ…');
  await nextFrame();
  room = buildRoom(scene, world, registry);

  ui.setLoading(0.64, 'СБОРКА МАНЕКЕНА…');
  await nextFrame();
  ragdoll = new Ragdoll(world, scene, registry);

  ui.setLoading(0.82, 'ПРОЦЕДУРНЫЕ ЭФФЕКТЫ…');
  await nextFrame();
  fx = new BloodFX(scene, settings.quality);
  fx.bloodEnabled = settings.blood;
  audio = new AudioFX();
  audio.enabled = settings.sound;
  tools = new Tools(canvas, scene, camera, world, registry, ragdoll, fx, audio);
  tools.setQuality(settings.quality);
  tools.setPointerClient(window.innerWidth / 2, window.innerHeight / 2);

  cameraRig = new OrbitCamera(camera, canvas, world, registry, ragdoll, (x, y) => {
    tools.setPointerClient(x, y);
    tools.tap();
  });

  ui.setLoading(0.95, 'ЗАГРУЗКА ИНТЕРФЕЙСА…');
  await nextFrame();
  ui.setBodies(ragdoll.getBodyCount());
  ui.setBestDrop(getBestDrop());
  ui.setTool(tools.tool);
  ui.setMuscle(ragdoll.active);
  ui.setSlow(false);
  ui.setFollow(settings.follow);
  ui.setSound(settings.sound);
  ui.setLoading(1, 'ГОТОВО');
  await nextFrame();
  ui.hideLoading();
  ui.showIntro();
  state = 'intro';

  bindInput();
  window.addEventListener('resize', () => {
    if (!renderer) return;
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, settings.quality === 'high' ? 2 : 1.25));
    renderer.setSize(window.innerWidth, window.innerHeight, false);
  });

  last = performance.now();
  requestAnimationFrame(frame);

  (window as unknown as { __lab: unknown }).__lab = {
    get state() {
      return state;
    },
    get snapshot() {
      return ragdoll.getSnapshot();
    },
    ragdoll,
    tools,
    cameraRig,
    ui,
    room,
  };
}

function showFatal(err: unknown): void {
  const message =
    err instanceof Error ? err.message : typeof err === 'string' ? err : 'Неизвестная ошибка инициализации.';
  if (ui) {
    ui.hideLoading();
    ui.showFatal(message);
  } else {
    const fatal = document.getElementById('fatal');
    const text = document.getElementById('fatalText');
    if (fatal && text) {
      fatal.classList.remove('hidden');
      text.textContent = message;
    }
  }
  console.error(err);
}

void boot();
