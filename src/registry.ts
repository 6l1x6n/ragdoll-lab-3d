import type RAPIER from '@dimforge/rapier3d-compat';
import type * as THREE from 'three';
import type { RagdollPart } from './ragdoll';

export type EntityKind = 'ragdoll' | 'world' | 'prop' | 'ball' | 'wrecking';

export interface Entity {
  kind: EntityKind;
  part?: RagdollPart;
  mesh?: THREE.Object3D;
  body?: RAPIER.RigidBody;
  label?: string;
}

export type Registry = Map<number, Entity>;

/** Collision filtering: the ragdoll never collides with itself. */
export const GROUP_WORLD = 0x0001;
export const GROUP_RAGDOLL = 0x0002;
export const GROUP_PROP = 0x0004;
export const GROUP_BALL = 0x0008;

export function groups(membership: number, filter: number): number {
  return ((membership & 0xffff) << 16) | (filter & 0xffff);
}

export const RAGDOLL_GROUPS = groups(GROUP_RAGDOLL, GROUP_WORLD | GROUP_PROP | GROUP_BALL);
export const WORLD_GROUPS = groups(GROUP_WORLD, GROUP_RAGDOLL | GROUP_PROP | GROUP_BALL);
export const PROP_GROUPS = groups(GROUP_PROP, GROUP_WORLD | GROUP_RAGDOLL | GROUP_PROP | GROUP_BALL);
export const BALL_GROUPS = groups(GROUP_BALL, GROUP_WORLD | GROUP_RAGDOLL | GROUP_PROP);
