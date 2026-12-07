import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import type { Registry } from './registry';
import { RAGDOLL_GROUPS } from './registry';

export type RagdollGroupName = 'head' | 'torso' | 'armL' | 'armR' | 'legL' | 'legR';

type Shape = 'capsule' | 'box' | 'sphere' | 'cylinder';
type JointKind = 'spherical' | 'revolute' | 'fixed';

export interface PartDef {
  name: string;
  group: RagdollGroupName;
  parent: string | null;
  pos: [number, number, number];
  parentAnchor?: [number, number, number];
  shape: Shape;
  size?: [number, number, number];
  length?: number;
  radius?: number;
  height?: number;
  offset: [number, number, number];
  mass: number;
  tone: 'wood' | 'wood-light' | 'dark';
  joint: JointKind;
  axis?: [number, number, number];
  limits?: [number, number];
}

export interface RagdollPart {
  def: PartDef;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  group: THREE.Group;
  material: THREE.MeshStandardMaterial;
  baseColor: THREE.Color;
  hp: number;
  strength: number;
  prevSpeed: number;
  lastDamageAt: number;
  prevPos: THREE.Vector3;
  prevQuat: THREE.Quaternion;
}

interface SphericalControl {
  joint: RAPIER.SphericalImpulseJoint;
  part: RagdollPart;
  parent: RagdollPart;
  kp: number;
  kd: number;
  maxTorque: number;
  target: THREE.Quaternion;
}

interface RevoluteControl {
  joint: RAPIER.RevoluteImpulseJoint;
  part: RagdollPart;
  target: number;
  stiffness: number;
  damping: number;
  maxForce: number;
  passiveLimits: [number, number];
  activeLimits: [number, number];
}

export interface DamageSnapshot {
  total: number;
  groups: Record<RagdollGroupName, number>;
  lastForce: number;
  state: string;
}

const LIFT = 0.02;
const WOOD = 0xd8b78a;
const WOOD_LIGHT = 0xe8cba1;
const DARK = 0x26345c;
const DAMAGE_TINT = new THREE.Color(0x8e2a22);

const DEFS: PartDef[] = [
  {
    name: 'pelvis',
    group: 'torso',
    parent: null,
    pos: [0, 0.92, 0],
    shape: 'box',
    size: [0.34, 0.22, 0.2],
    offset: [0, 0, 0],
    mass: 8,
    tone: 'wood',
    joint: 'spherical',
  },
  {
    name: 'spine',
    group: 'torso',
    parent: 'pelvis',
    pos: [0, 1.02, 0],
    parentAnchor: [0, 0.1, 0],
    shape: 'box',
    size: [0.3, 0.18, 0.19],
    offset: [0, 0.09, 0],
    mass: 5,
    tone: 'wood',
    joint: 'fixed',
  },
  {
    name: 'chest',
    group: 'torso',
    parent: 'spine',
    pos: [0, 1.2, 0],
    parentAnchor: [0, 0.18, 0],
    shape: 'box',
    size: [0.4, 0.34, 0.22],
    offset: [0, 0.17, 0],
    mass: 9,
    tone: 'wood',
    joint: 'fixed',
  },
  {
    name: 'neck',
    group: 'head',
    parent: 'chest',
    pos: [0, 1.54, 0],
    parentAnchor: [0, 0.34, 0],
    shape: 'cylinder',
    height: 0.08,
    radius: 0.05,
    offset: [0, 0.04, 0],
    mass: 1,
    tone: 'dark',
    joint: 'spherical',
  },
  {
    name: 'head',
    group: 'head',
    parent: 'neck',
    pos: [0, 1.62, 0],
    parentAnchor: [0, 0.08, 0],
    shape: 'sphere',
    radius: 0.13,
    offset: [0, 0.1, 0],
    mass: 4,
    tone: 'wood-light',
    joint: 'spherical',
  },

  // Left arm.
  {
    name: 'upperArmL',
    group: 'armL',
    parent: 'chest',
    pos: [0.225, 1.48, 0],
    parentAnchor: [0.225, 0.28, 0],
    shape: 'capsule',
    length: 0.28,
    radius: 0.055,
    offset: [0, -0.14, 0],
    mass: 2,
    tone: 'wood',
    joint: 'spherical',
  },
  {
    name: 'foreArmL',
    group: 'armL',
    parent: 'upperArmL',
    pos: [0.225, 1.2, 0],
    parentAnchor: [0, -0.28, 0],
    shape: 'capsule',
    length: 0.26,
    radius: 0.045,
    offset: [0, -0.13, 0],
    mass: 1.4,
    tone: 'wood',
    joint: 'revolute',
    axis: [1, 0, 0],
    limits: [-2.35, 0.08],
  },
  {
    name: 'handL',
    group: 'armL',
    parent: 'foreArmL',
    pos: [0.225, 0.94, 0],
    parentAnchor: [0, -0.26, 0],
    shape: 'box',
    size: [0.085, 0.13, 0.07],
    offset: [0, -0.06, 0],
    mass: 0.5,
    tone: 'wood-light',
    joint: 'fixed',
  },

  // Right arm.
  {
    name: 'upperArmR',
    group: 'armR',
    parent: 'chest',
    pos: [-0.225, 1.48, 0],
    parentAnchor: [-0.225, 0.28, 0],
    shape: 'capsule',
    length: 0.28,
    radius: 0.055,
    offset: [0, -0.14, 0],
    mass: 2,
    tone: 'wood',
    joint: 'spherical',
  },
  {
    name: 'foreArmR',
    group: 'armR',
    parent: 'upperArmR',
    pos: [-0.225, 1.2, 0],
    parentAnchor: [0, -0.28, 0],
    shape: 'capsule',
    length: 0.26,
    radius: 0.045,
    offset: [0, -0.13, 0],
    mass: 1.4,
    tone: 'wood',
    joint: 'revolute',
    axis: [1, 0, 0],
    limits: [-2.35, 0.08],
  },
  {
    name: 'handR',
    group: 'armR',
    parent: 'foreArmR',
    pos: [-0.225, 0.94, 0],
    parentAnchor: [0, -0.26, 0],
    shape: 'box',
    size: [0.085, 0.13, 0.07],
    offset: [0, -0.06, 0],
    mass: 0.5,
    tone: 'wood-light',
    joint: 'fixed',
  },

  // Left leg.
  {
    name: 'thighL',
    group: 'legL',
    parent: 'pelvis',
    pos: [0.15, 0.84, 0],
    parentAnchor: [0.15, -0.08, 0],
    shape: 'capsule',
    length: 0.36,
    radius: 0.075,
    offset: [0, -0.18, 0],
    mass: 5,
    tone: 'wood',
    joint: 'spherical',
  },
  {
    name: 'shinL',
    group: 'legL',
    parent: 'thighL',
    pos: [0.15, 0.48, 0],
    parentAnchor: [0, -0.36, 0],
    shape: 'capsule',
    length: 0.36,
    radius: 0.06,
    offset: [0, -0.18, 0],
    mass: 3,
    tone: 'wood',
    joint: 'revolute',
    axis: [1, 0, 0],
    limits: [0.02, 2.35],
  },
  {
    name: 'footL',
    group: 'legL',
    parent: 'shinL',
    pos: [0.15, 0.12, 0],
    parentAnchor: [0, -0.36, 0],
    shape: 'box',
    size: [0.115, 0.12, 0.25],
    offset: [0, -0.06, 0.055],
    mass: 1,
    tone: 'dark',
    joint: 'revolute',
    axis: [1, 0, 0],
    limits: [-0.55, 0.65],
  },

  // Right leg.
  {
    name: 'thighR',
    group: 'legR',
    parent: 'pelvis',
    pos: [-0.15, 0.84, 0],
    parentAnchor: [-0.15, -0.08, 0],
    shape: 'capsule',
    length: 0.36,
    radius: 0.075,
    offset: [0, -0.18, 0],
    mass: 5,
    tone: 'wood',
    joint: 'spherical',
  },
  {
    name: 'shinR',
    group: 'legR',
    parent: 'thighR',
    pos: [-0.15, 0.48, 0],
    parentAnchor: [0, -0.36, 0],
    shape: 'capsule',
    length: 0.36,
    radius: 0.06,
    offset: [0, -0.18, 0],
    mass: 3,
    tone: 'wood',
    joint: 'revolute',
    axis: [1, 0, 0],
    limits: [0.02, 2.35],
  },
  {
    name: 'footR',
    group: 'legR',
    parent: 'shinR',
    pos: [-0.15, 0.12, 0],
    parentAnchor: [0, -0.36, 0],
    shape: 'box',
    size: [0.115, 0.12, 0.25],
    offset: [0, -0.06, 0.055],
    mass: 1,
    tone: 'dark',
    joint: 'revolute',
    axis: [1, 0, 0],
    limits: [-0.55, 0.65],
  },
];

const GROUP_PARTS: Record<RagdollGroupName, string[]> = {
  head: ['neck', 'head'],
  torso: ['pelvis', 'spine', 'chest'],
  armL: ['upperArmL', 'foreArmL', 'handL'],
  armR: ['upperArmR', 'foreArmR', 'handR'],
  legL: ['thighL', 'shinL', 'footL'],
  legR: ['thighR', 'shinR', 'footR'],
};

const SPHERICAL_GAINS: Record<string, { kp: number; kd: number; max: number }> = {
  spine: { kp: 40, kd: 4, max: 50 },
  chest: { kp: 35, kd: 3.5, max: 45 },
  neck: { kp: 45, kd: 4.5, max: 45 },
  head: { kp: 32, kd: 3.2, max: 32 },
  upperArmL: { kp: 20, kd: 2, max: 25 },
  upperArmR: { kp: 20, kd: 2, max: 25 },
  thighL: { kp: 60, kd: 6, max: 70 },
  thighR: { kp: 60, kd: 6, max: 70 },
};

const REVOLUTE_GAINS: Record<string, { stiffness: number; damping: number; max: number }> = {
  foreArmL: { stiffness: 35, damping: 3.5, max: 30 },
  foreArmR: { stiffness: 35, damping: 3.5, max: 30 },
  shinL: { stiffness: 90, damping: 9, max: 70 },
  shinR: { stiffness: 90, damping: 9, max: 70 },
  footL: { stiffness: 60, damping: 6, max: 45 },
  footR: { stiffness: 60, damping: 6, max: 45 },
};

/**
 * A 3D wooden artist's mannequin: 18 rigid bodies, spherical joints for the
 * torso/shoulders/hips and revolute joints for the elbows/knees/ankles.
 * PD torques pull the spherical joints toward a target pose; revolute joints
 * use Rapier motors. Everything is original geometry built from primitives.
 */
export class Ragdoll {
  readonly parts: RagdollPart[] = [];
  private byName = new Map<string, RagdollPart>();
  private spherical: SphericalControl[] = [];
  private revolute: RevoluteControl[] = [];
  private joints: RAPIER.ImpulseJoint[] = [];
  private world: RAPIER.World;
  private scene: THREE.Scene;
  private registry: Registry;
  private root = new THREE.Group();
  active = true;
  private gaitPhase = 0;
  private gaitBlend = 0;
  private lastForce = 0;
  private balanceTarget = new THREE.Vector3(0, 0.94, 0);
  private tmpQ = new THREE.Quaternion();
  private tmpV = new THREE.Vector3();
  private tmpV2 = new THREE.Vector3();
  private tmpQ2 = new THREE.Quaternion();
  private tmpQ3 = new THREE.Quaternion();

  constructor(world: RAPIER.World, scene: THREE.Scene, registry: Registry) {
    this.world = world;
    this.scene = scene;
    this.registry = registry;
    scene.add(this.root);

    for (const def of DEFS) {
      const part = this.createPart(def);
      this.parts.push(part);
      this.byName.set(def.name, part);
    }

    for (const def of DEFS) {
      if (!def.parent) continue;
      const part = this.byName.get(def.name)!;
      const parent = this.byName.get(def.parent)!;
      this.createJoint(def, part, parent);
    }

    this.root.add(...this.parts.map((p) => p.group));
    this.reset();
    this.applyJointLimits();
  }

  private createPart(def: PartDef): RagdollPart {
    const pos = new THREE.Vector3(def.pos[0], def.pos[1] + LIFT, def.pos[2]);
    const body = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(pos.x, pos.y, pos.z)
        .setLinearDamping(0.045)
        .setAngularDamping(0.55)
        .setCcdEnabled(true),
    );

    const desc = this.makeColliderDesc(def)
      .setTranslation(def.offset[0], def.offset[1], def.offset[2])
      .setMass(def.mass)
      .setFriction(def.name.startsWith('foot') ? 1.15 : 0.72)
      .setRestitution(0.04)
      .setCollisionGroups(RAGDOLL_GROUPS)
      .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
      .setContactForceEventThreshold(1100);
    const collider = this.world.createCollider(desc, body);

    const baseColor = new THREE.Color(
      def.tone === 'wood' ? WOOD : def.tone === 'wood-light' ? WOOD_LIGHT : DARK,
    );
    const material = new THREE.MeshStandardMaterial({
      color: baseColor,
      roughness: def.tone === 'dark' ? 0.45 : 0.72,
      metalness: def.tone === 'dark' ? 0.35 : 0.03,
    });
    const group = new THREE.Group();
    group.position.copy(pos);

    const mesh = this.makePartMesh(def, material);
    group.add(mesh);
    this.addJointDetails(def, group);
    this.root.add(group);

    const part: RagdollPart = {
      def,
      body,
      collider,
      group,
      material,
      baseColor,
      hp: 100,
      strength: 1,
      prevSpeed: 0,
      lastDamageAt: 0,
      prevPos: pos.clone(),
      prevQuat: new THREE.Quaternion(),
    };
    this.registry.set(collider.handle, { kind: 'ragdoll', part });
    return part;
  }

  private makeColliderDesc(def: PartDef): RAPIER.ColliderDesc {
    switch (def.shape) {
      case 'capsule': {
        const radius = def.radius ?? 0.05;
        const halfHeight = Math.max(0.01, (def.length ?? 0.2) / 2 - radius);
        return RAPIER.ColliderDesc.capsule(halfHeight, radius);
      }
      case 'sphere':
        return RAPIER.ColliderDesc.ball(def.radius ?? 0.1);
      case 'cylinder':
        return RAPIER.ColliderDesc.cylinder((def.height ?? 0.1) / 2, def.radius ?? 0.05);
      case 'box':
      default: {
        const [w, h, d] = def.size ?? [0.1, 0.1, 0.1];
        return RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2);
      }
    }
  }

  private makePartMesh(def: PartDef, material: THREE.MeshStandardMaterial): THREE.Object3D {
    let geometry: THREE.BufferGeometry;
    if (def.shape === 'capsule') {
      const radius = def.radius ?? 0.05;
      const length = def.length ?? 0.2;
      geometry = new THREE.CapsuleGeometry(radius, Math.max(0.01, length - radius * 2), 4, 10);
    } else if (def.shape === 'sphere') {
      geometry = new THREE.SphereGeometry(def.radius ?? 0.1, 20, 14);
    } else if (def.shape === 'cylinder') {
      geometry = new THREE.CylinderGeometry(def.radius ?? 0.05, def.radius ?? 0.05, def.height ?? 0.1, 16);
    } else {
      const [w, h, d] = def.size ?? [0.1, 0.1, 0.1];
      geometry = new THREE.BoxGeometry(w, h, d);
    }

    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(def.offset[0], def.offset[1], def.offset[2]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    // A slightly darker seam around the torso boxes makes them read as parts.
    if (def.shape === 'box' && (def.name === 'pelvis' || def.name === 'spine' || def.name === 'chest')) {
      const edge = new THREE.LineSegments(
        new THREE.EdgesGeometry(geometry),
        new THREE.LineBasicMaterial({ color: 0x172033, transparent: true, opacity: 0.2 }),
      );
      edge.position.copy(mesh.position);
      mesh.add(edge);
    }

    return mesh;
  }

  private addJointDetails(def: PartDef, group: THREE.Group): void {
    const dark = new THREE.MeshStandardMaterial({ color: DARK, roughness: 0.4, metalness: 0.4 });
    const jointRadius =
      def.name.startsWith('thigh') || def.name.startsWith('upperArm')
        ? 0.052
        : def.name.startsWith('shin') || def.name.startsWith('foreArm')
          ? 0.042
          : def.name === 'neck' || def.name === 'head'
            ? 0.035
            : 0.03;
    const sphere = new THREE.Mesh(new THREE.SphereGeometry(jointRadius, 16, 10), dark);
    sphere.castShadow = true;
    group.add(sphere);

    // Neck collar.
    if (def.name === 'chest') {
      const collar = new THREE.Mesh(
        new THREE.TorusGeometry(0.085, 0.017, 8, 24),
        new THREE.MeshStandardMaterial({ color: DARK, roughness: 0.4, metalness: 0.4 }),
      );
      collar.rotation.x = Math.PI / 2;
      collar.position.set(0, 0.345, 0);
      group.add(collar);
    }

    // Chest badge: a small mint sensor.
    if (def.name === 'chest') {
      const badge = new THREE.Mesh(
        new THREE.CylinderGeometry(0.052, 0.052, 0.012, 20),
        new THREE.MeshStandardMaterial({ color: 0x7ce3bb, emissive: 0x2f8c6f, emissiveIntensity: 0.55, roughness: 0.35 }),
      );
      badge.rotation.x = Math.PI / 2;
      badge.position.set(0, 0.17, 0.115);
      group.add(badge);
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.065, 0.008, 8, 24),
        new THREE.MeshStandardMaterial({ color: 0x172033, roughness: 0.5, metalness: 0.3 }),
      );
      ring.position.set(0, 0.17, 0.116);
      group.add(ring);
    }

    // Head: a dark visor band and a tiny sensor.
    if (def.name === 'head') {
      const band = new THREE.Mesh(
        new THREE.BoxGeometry(0.17, 0.04, 0.018),
        new THREE.MeshStandardMaterial({ color: 0x1b2749, roughness: 0.35, metalness: 0.45 }),
      );
      band.position.set(0, 0.115, 0.122);
      group.add(band);
      const eye = new THREE.Mesh(
        new THREE.SphereGeometry(0.016, 12, 8),
        new THREE.MeshStandardMaterial({ color: 0x7ce3bb, emissive: 0x2f8c6f, emissiveIntensity: 1.2 }),
      );
      eye.position.set(0, 0.115, 0.135);
      group.add(eye);
    }
  }

  private createJoint(def: PartDef, part: RagdollPart, parent: RagdollPart): void {
    const anchor = def.parentAnchor ?? [0, 0, 0];
    const anchor1 = { x: anchor[0], y: anchor[1], z: anchor[2] };
    const anchor2 = { x: 0, y: 0, z: 0 };
    let joint: RAPIER.ImpulseJoint;
    let kind: JointKind = def.joint;

    if (kind === 'fixed') {
      joint = this.world.createImpulseJoint(
        RAPIER.JointData.fixed(anchor1, { x: 0, y: 0, z: 0, w: 1 }, anchor2, { x: 0, y: 0, z: 0, w: 1 }),
        parent.body,
        part.body,
        true,
      );
    } else if (kind === 'revolute') {
      const axis = def.axis ?? [1, 0, 0];
      joint = this.world.createImpulseJoint(
        RAPIER.JointData.revolute(anchor1, anchor2, { x: axis[0], y: axis[1], z: axis[2] }),
        parent.body,
        part.body,
        true,
      );
      const rev = joint as RAPIER.RevoluteImpulseJoint;
      if (def.limits) rev.setLimits(def.limits[0], def.limits[1]);
      const gains = REVOLUTE_GAINS[def.name] ?? { stiffness: 100, damping: 10, max: 80 };
      const passiveLimits: [number, number] = def.limits ? [def.limits[0], def.limits[1]] : [-Math.PI, Math.PI];
      const activeLimits: [number, number] = def.name.startsWith('shin')
        ? [0.03, 0.07]
        : def.name.startsWith('foot')
          ? [-0.05, 0.05]
          : [-0.22, -0.06];
      rev.setLimits(activeLimits[0], activeLimits[1]);
      rev.configureMotorPosition(0, gains.stiffness, gains.damping);
      rev.setMotorMaxForce(this.active ? gains.max : 0);
      this.revolute.push({
        joint: rev,
        part,
        target: def.name.startsWith('shin') ? 0.05 : 0,
        stiffness: gains.stiffness,
        damping: gains.damping,
        maxForce: gains.max,
        passiveLimits,
        activeLimits,
      });
    } else {
      joint = this.world.createImpulseJoint(RAPIER.JointData.spherical(anchor1, anchor2), parent.body, part.body, true);
      const gains = SPHERICAL_GAINS[def.name] ?? { kp: 60, kd: 6, max: 60 };
      this.spherical.push({
        joint: joint as RAPIER.SphericalImpulseJoint,
        part,
        parent,
        kp: gains.kp,
        kd: gains.kd,
        maxTorque: gains.max,
        target: new THREE.Quaternion(),
      });
    }
    joint.setContactsEnabled(false);
    this.joints.push(joint);
  }

  /** Called before world.step(): apply motors/PD and remember the pre-step state. */
  update(dt: number, move: THREE.Vector3, running: boolean): void {
    const moving = move.lengthSq() > 0.0004;
    this.gaitBlend = THREE.MathUtils.damp(this.gaitBlend, moving ? 1 : 0.2, 4.5, dt);
    if (moving) this.gaitPhase += dt * (running ? 7.2 : 4.8);

    if (this.active) {
      this.applySupport(dt, move, running, moving);
    }

    const swing = Math.sin(this.gaitPhase) * 0.58 * this.gaitBlend;
    const lean = 0.05 + this.gaitBlend * 0.08;

    for (const c of this.spherical) {
      c.target.identity();
      const name = c.part.def.name;
      if (name === 'thighL') {
        c.target.setFromAxisAngle(new THREE.Vector3(1, 0, 0), swing);
        c.target.multiply(this.tmpQ2.setFromAxisAngle(new THREE.Vector3(0, 0, 1), 0.035));
      } else if (name === 'thighR') {
        c.target.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -swing);
        c.target.multiply(this.tmpQ2.setFromAxisAngle(new THREE.Vector3(0, 0, 1), -0.035));
      } else if (name === 'upperArmL') {
        c.target.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -swing * 0.85);
      } else if (name === 'upperArmR') {
        c.target.setFromAxisAngle(new THREE.Vector3(1, 0, 0), swing * 0.85);
      } else if (name === 'spine') {
        c.target.setFromAxisAngle(new THREE.Vector3(1, 0, 0), lean * this.gaitBlend);
        c.target.multiply(this.tmpQ2.setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.sin(this.gaitPhase * 2) * 0.035 * this.gaitBlend));
      } else if (name === 'chest') {
        c.target.setFromAxisAngle(new THREE.Vector3(1, 0, 0), lean * 0.35 * this.gaitBlend);
      }

      if (this.active) this.applySpherical(c, dt);
    }

    for (const c of this.revolute) {
      const name = c.part.def.name;
      let target = c.target;
      if (name.startsWith('shin')) {
        const phase = name.endsWith('L') ? this.gaitPhase : this.gaitPhase + Math.PI;
        target = 0.05 + Math.max(0, -Math.sin(phase)) * 0.95 * this.gaitBlend;
      } else if (name.startsWith('foreArm')) {
        target = -0.14 - Math.max(0, Math.sin(this.gaitPhase)) * 0.08 * this.gaitBlend;
      } else if (name.startsWith('foot')) {
        target = 0;
      }
      c.target = target;
      c.joint.configureMotorPosition(target, c.stiffness, c.damping);
      c.joint.setMotorMaxForce(this.active ? c.maxForce * c.part.strength : 0);
    }

    this.capture();
  }

  /**
   * "Training rig": a soft spring at the pelvis plus an upright torque. It is
   * what lets the mannequin stand up, recover from a shove, and follow WASD
   * without turning into a full bipedal controller. Turn muscles off to make
   * it a pure ragdoll.
   */
  private applySupport(dt: number, move: THREE.Vector3, running: boolean, moving: boolean): void {
    const pelvis = this.byName.get('pelvis')!;
    const pp = pelvis.body.translation();
    const v = pelvis.body.linvel();

    if (moving) {
      const speed = running ? 1.75 : 0.95;
      this.balanceTarget.x += move.x * speed * dt;
      this.balanceTarget.z += move.z * speed * dt;
    } else {
      this.balanceTarget.x = THREE.MathUtils.damp(this.balanceTarget.x, pp.x, 1.4, dt);
      this.balanceTarget.z = THREE.MathUtils.damp(this.balanceTarget.z, pp.z, 1.4, dt);
    }
    this.balanceTarget.x = THREE.MathUtils.clamp(this.balanceTarget.x, -4.4, 4.4);
    this.balanceTarget.z = THREE.MathUtils.clamp(this.balanceTarget.z, -4.4, 4.4);

    const bob = Math.abs(Math.sin(this.gaitPhase)) * 0.02 * this.gaitBlend;
    const targetY = 0.94 + bob;
    const fy = THREE.MathUtils.clamp((targetY - pp.y) * 900 - v.y * 90 + 120, -260, 900);
    const fx = THREE.MathUtils.clamp((this.balanceTarget.x - pp.x) * 950 - v.x * 95, -680, 680);
    const fz = THREE.MathUtils.clamp((this.balanceTarget.z - pp.z) * 950 - v.z * 95, -680, 680);
    pelvis.body.applyImpulse({ x: fx * dt, y: fy * dt, z: fz * dt }, true);

    // Magnetic boots: keep the feet near their planted targets so the rig can
    // actually stand instead of dangling from the pelvis spring. They are soft
    // enough that a hard shove still knocks the mannequin over.
    for (const [name, side, offset] of [
      ['footL', 1, 0],
      ['footR', -1, Math.PI],
    ] as const) {
      const foot = this.byName.get(name)!;
      const fp = foot.body.translation();
      const fv = foot.body.linvel();
      const step = moving ? Math.sin(this.gaitPhase + offset) : 0;
      const lift = moving ? Math.max(0, Math.sin(this.gaitPhase + offset)) * 0.11 : 0;
      const tx = this.balanceTarget.x + side * 0.155 + step * 0.08;
      const ty = 0.14 + lift;
      const tz = this.balanceTarget.z + (moving ? Math.cos(this.gaitPhase + offset) * 0.06 : 0);
      const ffx = THREE.MathUtils.clamp((tx - fp.x) * 820 - fv.x * 62, -520, 520);
      const ffy = THREE.MathUtils.clamp((ty - fp.y) * 820 - fv.y * 62, -520, 520);
      const ffz = THREE.MathUtils.clamp((tz - fp.z) * 820 - fv.z * 62, -520, 520);
      foot.body.applyImpulse({ x: ffx * dt, y: ffy * dt, z: ffz * dt }, true);

      // Keep the sole roughly flat.
      const fq = foot.body.rotation();
      this.tmpQ.set(fq.x, fq.y, fq.z, fq.w);
      this.tmpQ3.copy(this.tmpQ).invert();
      this.quatToAxisAngle(this.tmpQ3, this.tmpV, this.tmpV2);
      const fav = foot.body.angvel();
      const ft = this.tmpV
        .multiplyScalar(this.tmpV2.x * 90)
        .addScaledVector(new THREE.Vector3(fav.x, fav.y, fav.z), -10);
      const flen = ft.length();
      if (flen > 60) ft.multiplyScalar(60 / flen);
      foot.body.applyTorqueImpulse({ x: ft.x * dt, y: ft.y * dt, z: ft.z * dt }, true);
    }

    // Upright torque: the body behaves like it is suspended from a soft gyro.
    const q = pelvis.body.rotation();
    this.tmpQ.set(q.x, q.y, q.z, q.w);
    this.tmpQ2.setFromAxisAngle(new THREE.Vector3(1, 0, 0), moving ? 0.07 : 0);
    this.tmpQ3.copy(this.tmpQ).invert().multiply(this.tmpQ2);
    this.quatToAxisAngle(this.tmpQ3, this.tmpV, this.tmpV2);
    const av = pelvis.body.angvel();
    const torque = this.tmpV
      .multiplyScalar(this.tmpV2.x * 190)
      .addScaledVector(new THREE.Vector3(av.x, av.y, av.z), -24);
    const len = torque.length();
    if (len > 150) torque.multiplyScalar(150 / len);
    pelvis.body.applyTorqueImpulse({ x: torque.x * dt, y: torque.y * dt, z: torque.z * dt }, true);
  }

  private applySpherical(c: SphericalControl, dt: number): void {
    const pq = c.parent.body.rotation();
    const cq = c.part.body.rotation();
    this.tmpQ.set(pq.x, pq.y, pq.z, pq.w);
    this.tmpQ2.set(cq.x, cq.y, cq.z, cq.w);

    // Relative rotation (parent space), then the error to the target pose.
    const qRel = this.tmpQ.clone().invert().multiply(this.tmpQ2);
    const qErr = c.target.clone().multiply(qRel.invert());
    const { axis, angle } = this.quatToAxisAngle(qErr, this.tmpV, this.tmpV2);

    const pv = c.parent.body.angvel();
    const cv = c.part.body.angvel();
    const omega = new THREE.Vector3(cv.x - pv.x, cv.y - pv.y, cv.z - pv.z);
    const strength = c.part.strength;
    const torque = axis.multiplyScalar(angle * c.kp * strength).addScaledVector(omega, -c.kd * strength);
    const max = c.maxTorque * Math.max(0.15, strength);
    const len = torque.length();
    if (len > max) torque.multiplyScalar(max / len);
    if (len < 1e-5) return;
    c.part.body.applyTorqueImpulse({ x: torque.x * dt, y: torque.y * dt, z: torque.z * dt }, true);
    c.parent.body.applyTorqueImpulse({ x: -torque.x * 0.28 * dt, y: -torque.y * 0.28 * dt, z: -torque.z * 0.28 * dt }, true);
  }

  private quatToAxisAngle(
    q: THREE.Quaternion,
    axisOut: THREE.Vector3,
    angleOut: THREE.Vector3,
  ): { axis: THREE.Vector3; angle: number } {
    let w = q.w;
    let x = q.x;
    let y = q.y;
    let z = q.z;
    if (w < 0) {
      w = -w;
      x = -x;
      y = -y;
      z = -z;
    }
    const angle = 2 * Math.acos(THREE.MathUtils.clamp(w, -1, 1));
    const s = Math.sqrt(Math.max(0, 1 - w * w));
    if (s < 1e-5) {
      axisOut.set(0, 0, 0);
    } else {
      axisOut.set(x / s, y / s, z / s);
    }
    angleOut.set(angle, 0, 0);
    return { axis: axisOut, angle };
  }

  /** Store pre-step transforms and speeds for interpolation and damage gating. */
  capture(): void {
    for (const part of this.parts) {
      const t = part.body.translation();
      const q = part.body.rotation();
      part.prevPos.set(t.x, t.y, t.z);
      part.prevQuat.set(q.x, q.y, q.z, q.w);
      const v = part.body.linvel();
      part.prevSpeed = Math.hypot(v.x, v.y, v.z);
    }
  }

  sync(alpha: number): void {
    const a = THREE.MathUtils.clamp(alpha, 0, 1);
    for (const part of this.parts) {
      const t = part.body.translation();
      const q = part.body.rotation();
      part.group.position.set(
        THREE.MathUtils.lerp(part.prevPos.x, t.x, a),
        THREE.MathUtils.lerp(part.prevPos.y, t.y, a),
        THREE.MathUtils.lerp(part.prevPos.z, t.z, a),
      );
      this.tmpQ.set(q.x, q.y, q.z, q.w);
      part.group.quaternion.copy(part.prevQuat).slerp(this.tmpQ, a);
    }
  }

  getPart(name: string): RagdollPart | undefined {
    return this.byName.get(name);
  }

  getPelvisPosition(target = new THREE.Vector3()): THREE.Vector3 {
    const t = this.byName.get('pelvis')!.body.translation();
    return target.set(t.x, t.y, t.z);
  }

  getPelvisBody(): RAPIER.RigidBody {
    return this.byName.get('pelvis')!.body;
  }

  setActive(active: boolean): void {
    this.active = active;
    for (const part of this.parts) part.body.wakeUp();
    for (const c of this.revolute) {
      c.joint.setMotorMaxForce(active ? c.maxForce * c.part.strength : 0);
    }
    this.applyJointLimits();
  }

  private applyJointLimits(): void {
    for (const c of this.revolute) {
      const limits = this.active ? c.activeLimits : c.passiveLimits;
      c.joint.setLimits(limits[0], limits[1]);
    }
  }

  applyDamage(part: RagdollPart, amount: number): void {
    if (amount <= 0) return;
    part.hp = Math.max(0, part.hp - amount);
    part.strength = part.hp <= 0 ? 0.12 : 0.18 + 0.82 * (part.hp / 100);
    part.lastDamageAt = performance.now();
    const damage = 1 - part.hp / 100;
    part.material.color.copy(part.baseColor).lerp(DAMAGE_TINT, damage * 0.78);
    part.body.wakeUp();
  }

  setLastForce(force: number): void {
    this.lastForce = force;
  }

  getSnapshot(): DamageSnapshot {
    const groups = {} as Record<RagdollGroupName, number>;
    for (const key of Object.keys(GROUP_PARTS) as RagdollGroupName[]) {
      let sum = 0;
      for (const name of GROUP_PARTS[key]) {
        const part = this.byName.get(name)!;
        sum += 100 - part.hp;
      }
      groups[key] = sum / GROUP_PARTS[key].length;
    }
    let total = 0;
    for (const part of this.parts) total += 100 - part.hp;
    total /= this.parts.length;
    const state = total < 8 ? 'НОРМА' : total < 32 ? 'ПОВРЕЖДЕНИЯ' : total < 65 ? 'ТЯЖЕЛО' : 'КРИТИЧЕСКОЕ';
    return { total, groups, lastForce: this.lastForce, state };
  }

  reset(): void {
    for (const part of this.parts) {
      const p = part.def.pos;
      part.body.setTranslation({ x: p[0], y: p[1] + LIFT, z: p[2] }, true);
      part.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
      part.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      part.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      part.hp = 100;
      part.strength = 1;
      part.prevSpeed = 0;
      part.lastDamageAt = 0;
      part.material.color.copy(part.baseColor);
    }
    this.lastForce = 0;
    this.gaitPhase = 0;
    this.gaitBlend = 0;
    this.balanceTarget.set(0, 0.94, 0);
    this.capture();
    this.sync(1);
  }

  /** Reset, lift the whole rig 3 m, and let gravity do the work. */
  dropTest(): void {
    this.reset();
    for (const part of this.parts) {
      const t = part.body.translation();
      part.body.setTranslation({ x: t.x, y: t.y + 3, z: t.z }, true);
      part.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      part.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    }
    this.setActive(false);
    this.capture();
    this.sync(1);
  }

  getBodyCount(): number {
    return this.parts.length;
  }

  dispose(): void {
    for (const joint of this.joints) this.world.removeImpulseJoint(joint, true);
    for (const part of this.parts) {
      this.world.removeRigidBody(part.body);
      this.root.remove(part.group);
    }
    this.scene.remove(this.root);
    this.joints.length = 0;
    this.spherical.length = 0;
    this.revolute.length = 0;
    this.parts.length = 0;
    this.byName.clear();
  }
}
