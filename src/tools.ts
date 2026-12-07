import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import type { Registry, Entity } from './registry';
import { BALL_GROUPS } from './registry';
import type { Ragdoll } from './ragdoll';
import type { BloodFX } from './fx';
import type { AudioFX } from './audio';

export type ToolName = 'push' | 'grab' | 'ball';

interface Ball {
  body: RAPIER.RigidBody;
  mesh: THREE.Mesh;
  life: number;
  colliderHandle: number;
}

interface GrabState {
  body: RAPIER.RigidBody;
  localPoint: THREE.Vector3;
  distance: number;
}

const TMP = new THREE.Vector3();
const TMP2 = new THREE.Vector3();
const TMP_Q = new THREE.Quaternion();

export class Tools {
  tool: ToolName = 'push';
  private canvas: HTMLCanvasElement;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private world: RAPIER.World;
  private registry: Registry;
  private ragdoll: Ragdoll;
  private fx: BloodFX;
  private audio: AudioFX;
  private balls: Ball[] = [];
  private grab: GrabState | null = null;
  private raycaster = new THREE.Raycaster();
  private ndc = new THREE.Vector2(0, 0);
  private client = { x: 0, y: 0 };
  private ballGeometry = new THREE.SphereGeometry(0.115, 18, 12);
  private ballMaterial = new THREE.MeshStandardMaterial({
    color: 0x2a385c,
    roughness: 0.25,
    metalness: 0.85,
  });
  private ballBandMaterial = new THREE.MeshStandardMaterial({
    color: 0xff5a36,
    roughness: 0.4,
    metalness: 0.3,
  });
  private maxBalls = 14;

  constructor(
    canvas: HTMLCanvasElement,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    world: RAPIER.World,
    registry: Registry,
    ragdoll: Ragdoll,
    fx: BloodFX,
    audio: AudioFX,
  ) {
    this.canvas = canvas;
    this.scene = scene;
    this.camera = camera;
    this.world = world;
    this.registry = registry;
    this.ragdoll = ragdoll;
    this.fx = fx;
    this.audio = audio;

    canvas.addEventListener('pointermove', (e) => this.onPointerMove(e));
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      if (e.pointerType === 'touch') return;
      this.updatePointer(e);
      this.useAtPointer();
    });
    window.addEventListener('pointerup', (e) => {
      if (e.button === 0) this.endGrab();
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  setTool(tool: ToolName): void {
    if (this.tool === 'grab' && tool !== 'grab') this.endGrab();
    this.tool = tool;
  }

  private onPointerMove(e: PointerEvent): void {
    this.updatePointer(e);
  }

  updatePointer(e: PointerEvent): void {
    const rect = this.canvas.getBoundingClientRect();
    this.client.x = e.clientX;
    this.client.y = e.clientY;
    this.ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  }

  setPointerClient(x: number, y: number): void {
    const rect = this.canvas.getBoundingClientRect();
    this.client.x = x;
    this.client.y = y;
    this.ndc.x = ((x - rect.left) / rect.width) * 2 - 1;
    this.ndc.y = -((y - rect.top) / rect.height) * 2 + 1;
  }

  getPointerNdc(): THREE.Vector2 {
    return this.ndc;
  }

  getPointerClient(): { x: number; y: number } {
    return this.client;
  }

  cast(): { point: THREE.Vector3; normal: THREE.Vector3; entity: Entity; body: RAPIER.RigidBody } | null {
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const origin = this.raycaster.ray.origin;
    const dir = this.raycaster.ray.direction;
    const ray = new RAPIER.Ray(
      { x: origin.x, y: origin.y, z: origin.z },
      { x: dir.x, y: dir.y, z: dir.z },
    );
    const hit = this.world.castRayAndGetNormal(ray, 100, true, undefined, undefined, undefined, undefined, (collider) => {
      return this.registry.has(collider.handle);
    });
    if (!hit) return null;
    const entity = this.registry.get(hit.collider.handle);
    if (!entity) return null;
    const point = origin.clone().addScaledVector(dir, hit.timeOfImpact);
    const normal = new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z);
    const body = entity.part?.body ?? entity.body;
    if (!body) return null;
    return { point, normal, entity, body };
  }

  useAtPointer(): void {
    if (this.tool === 'ball') {
      this.spawnBall();
      return;
    }
    const hit = this.cast();
    if (!hit) return;
    if (hit.entity.kind === 'world') {
      this.fx.dust(hit.point, hit.normal, 800);
      return;
    }
    if (this.tool === 'push') {
      this.push(hit.body, hit.point, hit.normal);
    } else if (this.tool === 'grab') {
      this.beginGrab(hit.body, hit.point);
    }
  }

  private push(body: RAPIER.RigidBody, point: THREE.Vector3, normal: THREE.Vector3): void {
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const dir = this.raycaster.ray.direction.clone().normalize();
    dir.addScaledVector(normal, 0.18).normalize();
    const mass = body.mass();
    const impulse = Math.min(290, Math.max(34, mass * 15));
    body.applyImpulseAtPoint(
      { x: dir.x * impulse, y: dir.y * impulse + impulse * 0.12, z: dir.z * impulse },
      { x: point.x, y: point.y, z: point.z },
      true,
    );
    this.audio.impact(2400);
    this.fx.dust(point, normal, 600);
  }

  private beginGrab(body: RAPIER.RigidBody, point: THREE.Vector3): void {
    const t = body.translation();
    const q = body.rotation();
    TMP_Q.set(q.x, q.y, q.z, q.w);
    const local = new THREE.Vector3(point.x - t.x, point.y - t.y, point.z - t.z).applyQuaternion(TMP_Q.clone().invert());
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const distance = this.raycaster.ray.origin.distanceTo(point);
    this.grab = { body, localPoint: local, distance: Math.max(1.2, distance) };
    this.audio.grab();
  }

  endGrab(): void {
    if (this.grab) {
      this.grab = null;
      this.audio.release();
    }
  }

  isGrabbing(): boolean {
    return this.grab !== null;
  }

  private spawnBall(): void {
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const origin = this.raycaster.ray.origin.clone().addScaledVector(this.raycaster.ray.direction, 1.0);
    const dir = this.raycaster.ray.direction.clone().normalize();

    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(origin.x, origin.y, origin.z)
        .setLinvel(dir.x * 26, dir.y * 26 + 1.2, dir.z * 26)
        .setLinearDamping(0.02)
        .setAngularDamping(0.2)
        .setCcdEnabled(true),
    );
    const collider = this.world.createCollider(
      RAPIER.ColliderDesc.ball(0.115)
        .setMass(2.4)
        .setFriction(0.45)
        .setRestitution(0.3)
        .setCollisionGroups(BALL_GROUPS)
        .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
        .setContactForceEventThreshold(500),
      body,
    );
    this.registry.set(collider.handle, { kind: 'ball', body });

    const mesh = new THREE.Mesh(this.ballGeometry, this.ballMaterial);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.118, 0.014, 6, 18), this.ballBandMaterial);
    band.rotation.x = Math.PI / 2;
    mesh.add(band);
    mesh.position.copy(origin);
    this.scene.add(mesh);
    this.fx.dust(origin, dir.clone().negate(), 300);
    this.audio.shot();
    this.balls.push({ body, mesh, life: 0, colliderHandle: collider.handle });
    if (this.balls.length > this.maxBalls) {
      const old = this.balls.shift();
      if (old) this.removeBall(old);
    }
  }

  update(dt: number): void {
    if (this.grab) {
      this.raycaster.setFromCamera(this.ndc, this.camera);
      const target = this.raycaster.ray.origin
        .clone()
        .addScaledVector(this.raycaster.ray.direction, this.grab.distance);
      const t = this.grab.body.translation();
      const q = this.grab.body.rotation();
      TMP_Q.set(q.x, q.y, q.z, q.w);
      const worldPoint = this.grab.localPoint.clone().applyQuaternion(TMP_Q).add(new THREE.Vector3(t.x, t.y, t.z));
      const v = this.grab.body.linvel();
      const delta = target.sub(worldPoint);
      const force = delta.multiplyScalar(95).addScaledVector(new THREE.Vector3(v.x, v.y, v.z), -12);
      const len = force.length();
      if (len > 950) force.multiplyScalar(950 / len);
      this.grab.body.applyImpulseAtPoint(
        { x: force.x * dt, y: force.y * dt, z: force.z * dt },
        { x: worldPoint.x, y: worldPoint.y, z: worldPoint.z },
        true,
      );
      // A little damping torque keeps grabbed limbs from spinning wildly.
      const av = this.grab.body.angvel();
      this.grab.body.applyTorqueImpulse(
        { x: -av.x * 0.8 * dt, y: -av.y * 0.8 * dt, z: -av.z * 0.8 * dt },
        true,
      );
    }

    for (let i = this.balls.length - 1; i >= 0; i--) {
      const ball = this.balls[i];
      ball.life += dt;
      const t = ball.body.translation();
      ball.mesh.position.set(t.x, t.y, t.z);
      const q = ball.body.rotation();
      ball.mesh.quaternion.set(q.x, q.y, q.z, q.w);
      if (ball.life > 10 || t.y < -3) {
        this.removeBall(ball);
        this.balls.splice(i, 1);
      }
    }
  }

  private removeBall(ball: Ball): void {
    this.registry.delete(ball.colliderHandle);
    this.world.removeRigidBody(ball.body);
    ball.mesh.removeFromParent();
  }

  clearBalls(): void {
    for (const ball of this.balls) this.removeBall(ball);
    this.balls.length = 0;
  }

  getBallCount(): number {
    return this.balls.length;
  }

  setQuality(quality: 'high' | 'low'): void {
    this.maxBalls = quality === 'high' ? 14 : 8;
  }

  /** For the HUD crosshair: whether the pointer currently hovers a dynamic body. */
  hoverEntity(): Entity | null {
    const hit = this.cast();
    return hit?.entity ?? null;
  }

  /** Touch tap support: a tap is a push at the current pointer. */
  tap(): void {
    const previous = this.tool;
    this.tool = 'push';
    this.useAtPointer();
    this.tool = previous;
    void this.ragdoll;
  }
}
