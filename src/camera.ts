import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import type { Registry } from './registry';
import type { Ragdoll } from './ragdoll';
import { settings } from './settings';

interface PointerInfo {
  x: number;
  y: number;
  startX: number;
  startY: number;
  startTime: number;
  moved: number;
}

/**
 * Third-person orbit camera with right-mouse / touch orbit, wheel zoom, soft
 * follow and a simple wall-aware zoom. Left mouse is reserved for tools.
 */
export class OrbitCamera {
  private camera: THREE.PerspectiveCamera;
  private canvas: HTMLCanvasElement;
  private world: RAPIER.World;
  private registry: Registry;
  private ragdoll: Ragdoll;
  private onTap?: (clientX: number, clientY: number) => void;

  target = new THREE.Vector3(0, 1.0, 0);
  theta = 0.5;
  phi = 1.12;
  radius = 5.3;
  follow = settings.follow;
  shakeEnabled = settings.shake;

  private pointers = new Map<number, PointerInfo>();
  private orbiting = false;
  private pinchDistance = 0;
  private movement = new THREE.Vector2(0, 0);
  private shake = 0;
  private tmp = new THREE.Vector3();
  private tmp2 = new THREE.Vector3();

  constructor(
    camera: THREE.PerspectiveCamera,
    canvas: HTMLCanvasElement,
    world: RAPIER.World,
    registry: Registry,
    ragdoll: Ragdoll,
    onTap?: (clientX: number, clientY: number) => void,
  ) {
    this.camera = camera;
    this.canvas = canvas;
    this.world = world;
    this.registry = registry;
    this.ragdoll = ragdoll;
    this.onTap = onTap;

    canvas.addEventListener('pointerdown', (e) => this.onPointerDown(e));
    canvas.addEventListener('pointermove', (e) => this.onPointerMove(e));
    canvas.addEventListener('pointerup', (e) => this.onPointerUp(e));
    canvas.addEventListener('pointercancel', (e) => this.onPointerUp(e));
    canvas.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private onPointerDown(e: PointerEvent): void {
    if (e.pointerType === 'mouse' && e.button === 0) return;
    this.canvas.setPointerCapture?.(e.pointerId);
    const info: PointerInfo = {
      x: e.clientX,
      y: e.clientY,
      startX: e.clientX,
      startY: e.clientY,
      startTime: performance.now(),
      moved: 0,
    };
    this.pointers.set(e.pointerId, info);
    if (this.pointers.size === 1) {
      this.orbiting = true;
    } else if (this.pointers.size === 2) {
      this.orbiting = false;
      const [a, b] = [...this.pointers.values()];
      this.pinchDistance = Math.hypot(a.x - b.x, a.y - b.y);
    }
    e.preventDefault();
  }

  private onPointerMove(e: PointerEvent): void {
    const info = this.pointers.get(e.pointerId);
    if (!info) return;
    const dx = e.clientX - info.x;
    const dy = e.clientY - info.y;
    info.x = e.clientX;
    info.y = e.clientY;
    info.moved += Math.hypot(dx, dy);

    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (this.pinchDistance > 0) {
        this.radius = THREE.MathUtils.clamp(this.radius * (this.pinchDistance / Math.max(1, dist)), 3.1, 10.5);
      }
      this.pinchDistance = dist;
      return;
    }

    if (!this.orbiting) return;
    this.theta -= dx * 0.006;
    this.phi = THREE.MathUtils.clamp(this.phi - dy * 0.005, 0.28, 1.46);
  }

  private onPointerUp(e: PointerEvent): void {
    const info = this.pointers.get(e.pointerId);
    if (!info) return;
    const wasTap =
      e.pointerType === 'touch' &&
      info.moved < 9 &&
      performance.now() - info.startTime < 420 &&
      this.pointers.size === 1;
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) this.pinchDistance = 0;
    if (this.pointers.size === 1) {
      this.orbiting = true;
    } else if (this.pointers.size === 0) {
      this.orbiting = false;
    }
    if (wasTap && this.onTap) this.onTap(e.clientX, e.clientY);
  }

  private onWheel(e: WheelEvent): void {
    e.preventDefault();
    this.radius = THREE.MathUtils.clamp(this.radius + e.deltaY * 0.0035, 3.1, 10.5);
  }

  addShake(amount: number): void {
    if (!this.shakeEnabled) return;
    this.shake = Math.min(1.15, this.shake + amount);
  }

  update(dt: number, time: number): void {
    const pelvis = this.ragdoll.getPelvisPosition(this.tmp);
    if (this.follow) {
      this.target.x = THREE.MathUtils.damp(this.target.x, pelvis.x, 2.5, dt);
      this.target.z = THREE.MathUtils.damp(this.target.z, pelvis.z, 2.5, dt);
      this.target.y = THREE.MathUtils.damp(this.target.y, Math.max(0.72, pelvis.y + 0.1), 2.2, dt);
    } else {
      this.target.x = THREE.MathUtils.damp(this.target.x, 0, 2.0, dt);
      this.target.z = THREE.MathUtils.damp(this.target.z, 0, 2.0, dt);
      this.target.y = THREE.MathUtils.damp(this.target.y, 1.0, 2.0, dt);
    }

    const sinPhi = Math.sin(this.phi);
    const desired = new THREE.Vector3(
      this.target.x + this.radius * sinPhi * Math.sin(this.theta),
      this.target.y + this.radius * Math.cos(this.phi),
      this.target.z + this.radius * sinPhi * Math.cos(this.theta),
    );

    // Pull the camera in if a wall is between it and the target.
    const dir = desired.clone().sub(this.target);
    const distance = dir.length();
    dir.normalize();
    const ray = new RAPIER.Ray(
      { x: this.target.x, y: this.target.y, z: this.target.z },
      { x: dir.x, y: dir.y, z: dir.z },
    );
    const hit = this.world.castRay(ray, distance, true, undefined, undefined, undefined, undefined, (collider) => {
      return this.registry.get(collider.handle)?.kind === 'world';
    });
    if (hit) {
      const safe = Math.max(1.2, hit.timeOfImpact - 0.25);
      desired.copy(this.target).addScaledVector(dir, safe);
    }

    // Small rotational breathing so the frame never feels static.
    const breathe = Math.sin(time * 0.24) * 0.012;
    this.camera.position.set(desired.x, desired.y + breathe, desired.z);

    if (this.shake > 0.001) {
      const s = this.shake * this.shake;
      this.camera.position.x += (Math.random() - 0.5) * 0.22 * s;
      this.camera.position.y += (Math.random() - 0.5) * 0.16 * s;
      this.camera.position.z += (Math.random() - 0.5) * 0.22 * s;
      this.shake = Math.max(0, this.shake - dt * 2.8);
    }

    this.camera.lookAt(this.target.x, this.target.y + 0.1, this.target.z);
    this.movement.set(0, 0);
  }

  getForward(target = new THREE.Vector3()): THREE.Vector3 {
    this.camera.getWorldDirection(target);
    target.y = 0;
    if (target.lengthSq() < 1e-5) target.set(0, 0, -1);
    return target.normalize();
  }

  getRight(target = new THREE.Vector3()): THREE.Vector3 {
    const fwd = this.getForward(this.tmp2);
    return target.set(-fwd.z, 0, fwd.x);
  }
}
