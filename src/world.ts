import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import type { Registry } from './registry';
import { WORLD_GROUPS, PROP_GROUPS } from './registry';

export interface Crate {
  body: RAPIER.RigidBody;
  mesh: THREE.Mesh;
}

export interface WreckingBall {
  anchor: THREE.Vector3;
  body: RAPIER.RigidBody;
  mesh: THREE.Group;
  chain: THREE.Mesh;
  length: number;
}

export interface RoomRefs {
  scene: THREE.Scene;
  world: RAPIER.World;
  registry: Registry;
  crates: Crate[];
  wrecking: WreckingBall;
  update: (dt: number, elapsed: number) => void;
  sun: THREE.DirectionalLight;
}

const INK = 0x172033;
const PAPER = 0xf3e8cf;
const PAPER_2 = 0xe9dcc0;
const COBALT = 0x16265b;
const COBALT_DEEP = 0x0e1a41;
const TOMATO = 0xff5a36;
const MINT = 0x7ce3bb;
const SUN = 0xffc247;

export function buildRoom(
  scene: THREE.Scene,
  world: RAPIER.World,
  registry: Registry,
): RoomRefs {
  const crates: Crate[] = [];
  const disposables: Array<THREE.BufferGeometry | THREE.Material | THREE.Texture> = [];

  const floorTex = makeGridTexture();
  disposables.push(floorTex);
  const floorMat = new THREE.MeshStandardMaterial({
    map: floorTex,
    color: 0xffffff,
    roughness: 0.92,
    metalness: 0.02,
  });
  disposables.push(floorMat);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(20, 20), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0.001;
  floor.receiveShadow = true;
  scene.add(floor);
  addStaticBox(world, registry, new THREE.Vector3(0, -0.2, 0), new THREE.Vector3(20, 0.4, 20), null, 'world');

  const wallMat = new THREE.MeshStandardMaterial({ color: COBALT, roughness: 0.82, metalness: 0.04 });
  const wallDeepMat = new THREE.MeshStandardMaterial({ color: COBALT_DEEP, roughness: 0.9 });
  const wainscotMat = new THREE.MeshStandardMaterial({ color: PAPER_2, roughness: 0.85 });
  const stripeMat = new THREE.MeshStandardMaterial({ color: TOMATO, roughness: 0.7 });
  disposables.push(wallMat, wallDeepMat, wainscotMat, stripeMat);

  const wallH = 6;
  const wallT = 0.4;
  const roomHalf = 8.2;

  // Three solid walls plus a front wall behind the camera.
  addStaticBox(world, registry, new THREE.Vector3(0, wallH / 2, -roomHalf), new THREE.Vector3(20, wallH, wallT), null, 'world');
  addStaticBox(world, registry, new THREE.Vector3(-roomHalf, wallH / 2, 0), new THREE.Vector3(wallT, wallH, 20), null, 'world');
  addStaticBox(world, registry, new THREE.Vector3(roomHalf, wallH / 2, 0), new THREE.Vector3(wallT, wallH, 20), null, 'world');
  addStaticBox(world, registry, new THREE.Vector3(0, wallH / 2, roomHalf), new THREE.Vector3(20, wallH, wallT), null, 'world');

  const wallMeshes = [
    [0, wallH / 2, -roomHalf, 20, wallH, wallT],
    [-roomHalf, wallH / 2, 0, wallT, wallH, 20],
    [roomHalf, wallH / 2, 0, wallT, wallH, 20],
    [0, wallH / 2, roomHalf, 20, wallH, wallT],
  ] as const;
  for (const [x, y, z, w, h, d] of wallMeshes) {
    const wall = meshBox(w, h, d, wallMat);
    wall.position.set(x, y, z);
    wall.receiveShadow = true;
    scene.add(wall);
  }
  const backDark = meshBox(19.9, 0.45, 0.02, wallDeepMat);
  backDark.position.set(0, 0.22, -roomHalf + wallT / 2 + 0.015);
  scene.add(backDark);

  // Wainscot + tomato line on the back wall.
  const wainscot = meshBox(19.6, 1.25, 0.06, wainscotMat);
  wainscot.position.set(0, 0.625, -roomHalf + wallT / 2 + 0.035);
  scene.add(wainscot);
  const stripe = meshBox(19.6, 0.07, 0.07, stripeMat);
  stripe.position.set(0, 1.28, -roomHalf + wallT / 2 + 0.07);
  scene.add(stripe);

  // Side wall wainscot.
  for (const side of [-1, 1]) {
    const w = meshBox(0.06, 1.25, 19.6, wainscotMat);
    w.position.set(side * (roomHalf - wallT / 2 - 0.035), 0.625, 0);
    scene.add(w);
    const s = meshBox(0.07, 0.07, 19.6, stripeMat);
    s.position.set(side * (roomHalf - wallT / 2 - 0.07), 1.28, 0);
    scene.add(s);
  }

  // Back-wall identity panel.
  const sign = makeSignPlane();
  sign.position.set(0, 2.52, -roomHalf + wallT / 2 + 0.04);
  scene.add(sign);

  // Target board.
  const targetTex = makeTargetTexture();
  disposables.push(targetTex);
  const targetMat = new THREE.MeshStandardMaterial({ map: targetTex, roughness: 0.86 });
  disposables.push(targetMat);
  const target = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.8), targetMat);
  target.position.set(3.0, 2.1, -roomHalf + wallT / 2 + 0.05);
  target.receiveShadow = true;
  scene.add(target);
  addStaticBox(
    world,
    registry,
    new THREE.Vector3(3.0, 2.1, -roomHalf + wallT / 2 + 0.02),
    new THREE.Vector3(1.8, 1.8, 0.06),
    null,
    'world',
  );

  // Ceiling trusses.
  const beamMat = new THREE.MeshStandardMaterial({ color: 0x1d2c5c, roughness: 0.55, metalness: 0.5 });
  disposables.push(beamMat);
  for (const z of [-5.6, -1.2, 3.2, 6.6]) {
    const beam = meshBox(16.4, 0.16, 0.28, beamMat);
    beam.position.set(0, 5.62, z);
    beam.castShadow = true;
    scene.add(beam);
  }
  for (const x of [-6.4, 6.4]) {
    const beam = meshBox(0.28, 0.16, 15.4, beamMat);
    beam.position.set(x, 5.6, 0);
    scene.add(beam);
  }

  // Light panels.
  const lampMat = new THREE.MeshStandardMaterial({
    color: PAPER,
    emissive: 0xffdda8,
    emissiveIntensity: 1.35,
    roughness: 0.35,
  });
  disposables.push(lampMat);
  for (const [x, z] of [
    [-3.2, -2.6],
    [3.2, -2.6],
    [-3.2, 3.2],
    [3.2, 3.2],
  ]) {
    const lamp = meshBox(1.5, 0.06, 0.36, lampMat);
    lamp.position.set(x, 5.5, z);
    scene.add(lamp);
  }

  // Platform and ramp.
  const platformMat = new THREE.MeshStandardMaterial({ color: 0x22356f, roughness: 0.78, metalness: 0.1 });
  const platformTopMat = new THREE.MeshStandardMaterial({ color: PAPER_2, roughness: 0.9 });
  const hazardMat = new THREE.MeshStandardMaterial({ color: SUN, roughness: 0.7 });
  disposables.push(platformMat, platformTopMat, hazardMat);

  const platform = meshBox(3.2, 1.15, 2.4, platformMat);
  platform.position.set(4.3, 0.575, -4.2);
  platform.castShadow = true;
  platform.receiveShadow = true;
  scene.add(platform);
  addStaticBox(world, registry, platform.position, new THREE.Vector3(3.2, 1.15, 2.4), null, 'world');

  const top = meshBox(3.3, 0.08, 2.5, platformTopMat);
  top.position.set(4.3, 1.19, -4.2);
  top.receiveShadow = true;
  scene.add(top);

  const ramp = meshBox(2.7, 0.18, 2.4, platformMat);
  ramp.position.set(2.1, 0.62, -4.2);
  ramp.rotation.z = -0.27;
  ramp.castShadow = true;
  ramp.receiveShadow = true;
  scene.add(ramp);
  addStaticBox(
    world,
    registry,
    ramp.position,
    new THREE.Vector3(2.7, 0.18, 2.4),
    null,
    'world',
    true,
    ramp.quaternion,
  );

  for (let i = 0; i < 5; i++) {
    const strip = meshBox(0.12, 0.03, 2.1, hazardMat);
    strip.position.set(1.35 + i * 0.48, 0.52 + i * 0.13, -4.2);
    strip.rotation.z = -0.27;
    scene.add(strip);
  }

  // Warning circle under the mannequin.
  const circleTex = makeCircleTexture();
  disposables.push(circleTex);
  const circleMat = new THREE.MeshBasicMaterial({
    map: circleTex,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    toneMapped: false,
  });
  disposables.push(circleMat);
  const circle = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 3.4), circleMat);
  circle.rotation.x = -Math.PI / 2;
  circle.position.set(0, 0.012, 0);
  circle.renderOrder = 2;
  scene.add(circle);

  // Crates.
  const crateSpecs: Array<[number, number, number, number, number]> = [
    [-4.0, 0.44, 1.45, 0.88, TOMATO],
    [-3.1, 0.44, 1.55, 0.88, MINT],
    [-3.55, 1.32, 1.5, 0.88, SUN],
    [3.9, 0.44, 1.35, 0.88, MINT],
    [3.9, 1.32, 1.35, 0.88, TOMATO],
    [4.25, 1.62, -4.2, 0.72, TOMATO],
    [4.25, 2.34, -4.2, 0.72, MINT],
    [-2.7, 0.38, -5.6, 0.76, SUN],
  ];
  for (const [x, y, z, s, color] of crateSpecs) {
    const crate = makeCrate(world, registry, new THREE.Vector3(x, y, z), s, color);
    crates.push(crate);
    scene.add(crate.mesh);
  }

  // Wrecking ball on a rope.
  const anchorPoint = new THREE.Vector3(-2.6, 5.0, -2.6);
  const anchorBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(anchorPoint.x, anchorPoint.y, anchorPoint.z));
  const ballBody = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(anchorPoint.x, 3.76, anchorPoint.z)
      .setLinearDamping(0.06)
      .setAngularDamping(0.35)
      .setCcdEnabled(true),
  );
  const ballCollider = world.createCollider(
    RAPIER.ColliderDesc.ball(0.44)
      .setMass(120)
      .setFriction(0.55)
      .setRestitution(0.18)
      .setCollisionGroups(PROP_GROUPS)
      .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
      .setContactForceEventThreshold(1400),
    ballBody,
  );
  registry.set(ballCollider.handle, { kind: 'wrecking', body: ballBody, label: 'wrecking-ball' });
  const ballMesh = makeWreckingBall();
  ballMesh.position.set(anchorPoint.x, 3.76, anchorPoint.z);
  scene.add(ballMesh);
  const chain = makeChain(anchorPoint, new THREE.Vector3(anchorPoint.x, 3.76, anchorPoint.z));
  scene.add(chain);
  const rope = world.createImpulseJoint(
    RAPIER.JointData.rope(1.24, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }),
    anchorBody,
    ballBody,
    true,
  );
  rope.setContactsEnabled(false);

  const gantry = meshBox(4.4, 0.18, 0.35, beamMat);
  gantry.position.set(-2.6, 5.15, -2.6);
  gantry.castShadow = true;
  scene.add(gantry);
  const postL = meshBox(0.18, 1.2, 0.35, beamMat);
  postL.position.set(-4.8, 4.6, -2.6);
  scene.add(postL);
  const postR = postL.clone();
  postR.position.x = -0.4;
  scene.add(postR);

  // Lights.
  const hemi = new THREE.HemisphereLight(0xbcd2ff, 0x1b2a5c, 0.9);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff0d6, 1.9);
  sun.position.set(5.5, 9.5, 5.5);
  sun.target.position.set(0, 0.6, 0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -10;
  sun.shadow.camera.right = 10;
  sun.shadow.camera.top = 10;
  sun.shadow.camera.bottom = -10;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 24;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.025;
  scene.add(sun, sun.target);

  const tomatoLight = new THREE.PointLight(TOMATO, 11, 13, 1.8);
  tomatoLight.position.set(-5.2, 3.9, -5.2);
  scene.add(tomatoLight);

  const mintLight = new THREE.PointLight(MINT, 14, 12, 2.0);
  mintLight.position.set(5.1, 4.0, 2.4);
  scene.add(mintLight);

  const fillLight = new THREE.PointLight(0x9fb6ff, 16, 16, 2.0);
  fillLight.position.set(0, 3.4, 6.2);
  scene.add(fillLight);

  const warmLight = new THREE.PointLight(0xffd9a0, 12, 12, 2.0);
  warmLight.position.set(0, 4.6, 0);
  scene.add(warmLight);

  scene.fog = new THREE.Fog(0x0f1c43, 15, 36);

  const wrecking: WreckingBall = {
    anchor: anchorPoint,
    body: ballBody,
    mesh: ballMesh,
    chain,
    length: 1.24,
  };

  const update = (dt: number, elapsed: number): void => {
    const t = ballBody.translation();
    const pos = new THREE.Vector3(t.x, t.y, t.z);
    ballMesh.position.copy(pos);
    const q = ballBody.rotation();
    ballMesh.quaternion.set(q.x, q.y, q.z, q.w);
    updateChain(chain, anchorPoint, pos);
    for (const crate of crates) {
      const ct = crate.body.translation();
      crate.mesh.position.set(ct.x, ct.y, ct.z);
      const cq = crate.body.rotation();
      crate.mesh.quaternion.set(cq.x, cq.y, cq.z, cq.w);
    }
    tomatoLight.intensity = 12 + Math.sin(elapsed * 2.1) * 1.5 + Math.sin(elapsed * 7.3) * 0.5;
    mintLight.intensity = 15 + Math.sin(elapsed * 1.7 + 2) * 1.2;
    void dt;
  };

  return { scene, world, registry, crates, wrecking, update, sun };
}

function addStaticBox(
  world: RAPIER.World,
  registry: Registry,
  position: THREE.Vector3,
  size: THREE.Vector3,
  material: THREE.Material | null,
  kind: 'world' = 'world',
  visible = false,
  quaternion?: THREE.Quaternion,
): void {
  const bodyDesc = RAPIER.RigidBodyDesc.fixed().setTranslation(position.x, position.y, position.z);
  if (quaternion) bodyDesc.setRotation({ x: quaternion.x, y: quaternion.y, z: quaternion.z, w: quaternion.w });
  const body = world.createRigidBody(bodyDesc);
  const collider = world.createCollider(
    RAPIER.ColliderDesc.cuboid(size.x / 2, size.y / 2, size.z / 2)
      .setFriction(0.9)
      .setRestitution(0.02)
      .setCollisionGroups(WORLD_GROUPS)
      .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
      .setContactForceEventThreshold(1600),
    body,
  );
  registry.set(collider.handle, { kind });
  if (visible && material) {
    const mesh = meshBox(size.x, size.y, size.z, material);
    mesh.position.copy(position);
    if (quaternion) mesh.quaternion.copy(quaternion);
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    // The caller adds the mesh to the scene; this path is only for convenience.
  }
}

function meshBox(w: number, h: number, d: number, material: THREE.Material): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function makeCrate(world: RAPIER.World, registry: Registry, position: THREE.Vector3, size: number, color: number): Crate {
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(position.x, position.y, position.z)
      .setLinearDamping(0.12)
      .setAngularDamping(0.4),
  );
  const collider = world.createCollider(
    RAPIER.ColliderDesc.cuboid(size / 2, size / 2, size / 2)
      .setMass(size * 10)
      .setFriction(0.8)
      .setRestitution(0.08)
      .setCollisionGroups(PROP_GROUPS)
      .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
      .setContactForceEventThreshold(1800),
    body,
  );
  registry.set(collider.handle, { kind: 'prop', body });

  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.72, metalness: 0.08 });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(size, size, size), mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.position.copy(position);

  // Simple crate frame.
  const edgeMat = new THREE.MeshStandardMaterial({ color: INK, roughness: 0.55, metalness: 0.2 });
  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(size * 1.012, size * 1.012, size * 1.012)),
    new THREE.LineBasicMaterial({ color: INK, transparent: true, opacity: 0.55 }),
  );
  mesh.add(edges);
  const label = new THREE.Mesh(
    new THREE.PlaneGeometry(size * 0.48, size * 0.16),
    new THREE.MeshBasicMaterial({ color: PAPER, transparent: true, opacity: 0.8, toneMapped: false }),
  );
  label.position.set(0, 0, size / 2 + 0.002);
  mesh.add(label);
  void edgeMat;
  return { body, mesh };
}

function makeWreckingBall(): THREE.Group {
  const group = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0x283453, roughness: 0.34, metalness: 0.82 });
  const stripe = new THREE.MeshStandardMaterial({ color: TOMATO, roughness: 0.5, metalness: 0.2 });
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.44, 28, 20), metal);
  ball.castShadow = true;
  ball.receiveShadow = true;
  group.add(ball);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.452, 0.452, 0.1, 28, 1, true), stripe);
  band.rotation.z = Math.PI / 2;
  band.position.y = 0.12;
  group.add(band);
  const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.18, 8), metal);
  bolt.position.y = 0.45;
  group.add(bolt);
  return group;
}

let chainTemplate: THREE.CylinderGeometry | null = null;

function makeChain(from: THREE.Vector3, to: THREE.Vector3): THREE.Mesh {
  const mat = new THREE.MeshStandardMaterial({ color: 0x2d3858, roughness: 0.35, metalness: 0.8 });
  const chain = new THREE.Mesh(chainTemplate ?? (chainTemplate = new THREE.CylinderGeometry(0.022, 0.022, 1, 6)), mat);
  chain.castShadow = true;
  updateChain(chain, from, to);
  return chain;
}

function updateChain(chain: THREE.Mesh, from: THREE.Vector3, to: THREE.Vector3): void {
  const delta = to.clone().sub(from);
  const len = delta.length();
  chain.position.copy(from).addScaledVector(delta, 0.5);
  chain.scale.set(1, Math.max(0.01, len), 1);
  chain.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize());
}

function makeGridTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#e9dcc0';
  ctx.fillRect(0, 0, size, size);

  // Subtle paper grain.
  for (let i = 0; i < 2200; i++) {
    ctx.fillStyle = `rgba(23,32,51,${0.012 + Math.random() * 0.018})`;
    ctx.fillRect(Math.random() * size, Math.random() * size, 1.5, 1.5);
  }

  ctx.strokeStyle = 'rgba(23,32,51,0.16)';
  ctx.lineWidth = 2;
  ctx.strokeRect(0.5, 0.5, size - 1, size - 1);

  ctx.strokeStyle = 'rgba(23,32,51,0.075)';
  ctx.lineWidth = 1;
  for (let i = 1; i < 4; i++) {
    const p = (size / 4) * i;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  ctx.fillStyle = 'rgba(255,90,54,0.32)';
  ctx.fillRect(size - 26, 18, 8, 8);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(10, 10);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function makeSignPlane(): THREE.Mesh {
  const w = 1024;
  const h = 420;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#f3e8cf';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#172033';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, w - 8, h - 8);

  ctx.fillStyle = '#ff5a36';
  ctx.beginPath();
  ctx.arc(118, 214, 64, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f3e8cf';
  ctx.font = '900 62px Futura, "Avenir Next Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('04', 118, 218);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#172033';
  ctx.font = '700 94px Futura, "Avenir Next Condensed", sans-serif';
  ctx.fillText('ПОЛИГОН', 220, 168);
  ctx.fillStyle = '#16265b';
  ctx.font = '700 42px Futura, "Avenir Next Condensed", sans-serif';
  ctx.fillText('АКТИВНЫЙ РЕГДОЛ · 17 ТЕЛ', 224, 236);

  ctx.font = '500 24px "SF Mono", Menlo, monospace';
  ctx.fillStyle = 'rgba(23,32,51,0.62)';
  ctx.fillText('IMPACT / BLOOD / BALANCE', 224, 296);
  ctx.fillText('LAB 04 · BUILD 0.1', 224, 334);

  ctx.fillStyle = '#7ce3bb';
  ctx.fillRect(22, 356, w - 44, 10);
  ctx.fillStyle = '#ff5a36';
  ctx.fillRect(22, 374, 220, 10);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 2.3), mat);
  return plane;
}

function makeTargetTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#e9dcc0';
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = '#172033';
  ctx.lineWidth = 5;
  ctx.strokeRect(3, 3, size - 6, size - 6);
  const rings: Array<[number, string]> = [
    [210, '#f3e8cf'],
    [165, '#16265b'],
    [120, '#ff5a36'],
    [75, '#f3e8cf'],
    [34, '#ff5a36'],
  ];
  for (const [r, color] of rings) {
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, r, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(243,232,207,0.5)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(size / 2, 40);
  ctx.lineTo(size / 2, size - 40);
  ctx.moveTo(40, size / 2);
  ctx.lineTo(size - 40, size / 2);
  ctx.stroke();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function makeCircleTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);
  ctx.strokeStyle = 'rgba(255,90,54,0.68)';
  ctx.lineWidth = 5;
  ctx.setLineDash([24, 18]);
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, 200, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.strokeStyle = 'rgba(243,232,207,0.38)';
  ctx.lineWidth = 3;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const x = size / 2 + Math.cos(a) * 225;
    const y = size / 2 + Math.sin(a) * 225;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * 22, y + Math.sin(a) * 22);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
