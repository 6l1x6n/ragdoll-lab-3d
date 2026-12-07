import * as THREE from 'three';

interface Particle {
  life: number;
  maxLife: number;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  drag: number;
  size: number;
}

const BLOOD_COLORS = [0x5d1114, 0x7d1718, 0x9d211d, 0xb62b22, 0x430c10];
const DUST_COLORS = [0xd8c7a8, 0xb9a98f, 0x8e8474];

/**
 * Procedural blood/dust particles and surface decals. No textures are loaded
 * from disk: the splats are drawn into canvas textures at startup.
 */
export class BloodFX {
  private scene: THREE.Scene;
  private maxParticles: number;
  private particles: Particle[] = [];
  private geometry: THREE.BufferGeometry;
  private positions: Float32Array;
  private colors: Float32Array;
  private alphas: Float32Array;
  private sizes: Float32Array;
  private points: THREE.Points;
  private decals: THREE.Mesh[] = [];
  private maxDecals: number;
  private decalTextures: THREE.CanvasTexture[];
  private decalCursor = 0;
  bloodEnabled = true;

  constructor(scene: THREE.Scene, quality: 'high' | 'low' = 'high') {
    this.scene = scene;
    this.maxParticles = quality === 'high' ? 520 : 260;
    this.maxDecals = quality === 'high' ? 110 : 50;
    this.decalTextures = makeSplatTextures(quality === 'high' ? 8 : 4);

    this.positions = new Float32Array(this.maxParticles * 3);
    this.colors = new Float32Array(this.maxParticles * 3);
    this.alphas = new Float32Array(this.maxParticles);
    this.sizes = new Float32Array(this.maxParticles);
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geometry.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));
    this.geometry.setAttribute('alpha', new THREE.BufferAttribute(this.alphas, 1));
    this.geometry.setAttribute('size', new THREE.BufferAttribute(this.sizes, 1));

    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexColors: true,
      uniforms: {},
      vertexShader: `
        attribute float alpha;
        attribute float size;
        varying float vAlpha;
        varying vec3 vColor;
        void main() {
          vAlpha = alpha;
          vColor = color;
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(size * (280.0 / max(0.1, -mvPosition.z)), 1.0, 28.0);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: `
        varying float vAlpha;
        varying vec3 vColor;
        void main() {
          float d = length(gl_PointCoord - vec2(0.5));
          float a = smoothstep(0.5, 0.3, d) * vAlpha;
          if (a < 0.01) discard;
          gl_FragColor = vec4(vColor, a);
        }
      `,
    });

    this.points = new THREE.Points(this.geometry, material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 12;
    scene.add(this.points);

    for (let i = 0; i < this.maxParticles; i++) {
      this.particles.push({
        life: 0,
        maxLife: 1,
        vx: 0,
        vy: 0,
        vz: 0,
        gravity: 9,
        drag: 0,
        size: 0.1,
      });
    }
  }

  setQuality(quality: 'high' | 'low'): void {
    this.maxDecals = quality === 'high' ? 110 : 50;
    while (this.decals.length > this.maxDecals) {
      const mesh = this.decals.shift();
      if (mesh) this.removeDecal(mesh);
    }
  }

  private spawn(
    point: THREE.Vector3,
    velocity: THREE.Vector3,
    color: number,
    size: number,
    life: number,
    gravity: number,
    drag = 0.4,
  ): void {
    let particle: Particle | null = null;
    let index = -1;
    for (let i = 0; i < this.particles.length; i++) {
      if (this.particles[i].life <= 0) {
        particle = this.particles[i];
        index = i;
        break;
      }
    }
    if (!particle) {
      index = 0;
      particle = this.particles[0];
    }
    particle.life = life;
    particle.maxLife = life;
    particle.vx = velocity.x;
    particle.vy = velocity.y;
    particle.vz = velocity.z;
    particle.gravity = gravity;
    particle.drag = drag;
    particle.size = size;

    this.positions[index * 3] = point.x;
    this.positions[index * 3 + 1] = point.y;
    this.positions[index * 3 + 2] = point.z;

    const c = new THREE.Color(color);
    this.colors[index * 3] = c.r;
    this.colors[index * 3 + 1] = c.g;
    this.colors[index * 3 + 2] = c.b;
    this.alphas[index] = 1;
    this.sizes[index] = size;
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.color.needsUpdate = true;
    this.geometry.attributes.alpha.needsUpdate = true;
    this.geometry.attributes.size.needsUpdate = true;
  }

  blood(
    point: THREE.Vector3,
    direction: THREE.Vector3,
    force: number,
    decalPoint?: THREE.Vector3,
    decalNormal?: THREE.Vector3,
  ): void {
    const strength = THREE.MathUtils.clamp(force / 9000, 0.15, 1);
    const count = Math.round(8 + strength * 26);
    for (let i = 0; i < count; i++) {
      const spread = new THREE.Vector3(
        (Math.random() - 0.5) * 2.4,
        Math.random() * 1.6,
        (Math.random() - 0.5) * 2.4,
      );
      const v = direction
        .clone()
        .multiplyScalar(0.8 + Math.random() * 3.4 * strength)
        .add(spread)
        .add(new THREE.Vector3(0, 0.6 + Math.random() * 1.8, 0));
      const size = 0.035 + Math.random() * 0.095;
      this.spawn(point, v, BLOOD_COLORS[(Math.random() * BLOOD_COLORS.length) | 0], size, 0.55 + Math.random() * 1.1, 9.4, 0.7);
    }

    if (decalPoint && decalNormal && this.bloodEnabled) {
      const scale = 0.28 + strength * 0.7 + Math.random() * 0.25;
      this.decal(decalPoint, decalNormal, scale);
    }
  }

  dust(point: THREE.Vector3, normal: THREE.Vector3, force: number): void {
    const count = 5 + Math.round(Math.min(8, force / 3000));
    for (let i = 0; i < count; i++) {
      const v = normal
        .clone()
        .multiplyScalar(0.6 + Math.random() * 1.5)
        .add(new THREE.Vector3((Math.random() - 0.5) * 1.2, Math.random() * 1.2, (Math.random() - 0.5) * 1.2));
      this.spawn(
        point,
        v,
        DUST_COLORS[(Math.random() * DUST_COLORS.length) | 0],
        0.03 + Math.random() * 0.06,
        0.35 + Math.random() * 0.45,
        3.2,
        1.2,
      );
    }
  }

  decal(point: THREE.Vector3, normal: THREE.Vector3, scale: number): void {
    if (this.decalTextures.length === 0) return;
    const texture = this.decalTextures[this.decalCursor % this.decalTextures.length];
    this.decalCursor++;

    const material = new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
    mesh.position.copy(point).addScaledVector(normal, 0.012);
    const look = point.clone().add(normal);
    mesh.lookAt(look);
    mesh.rotateZ(Math.random() * Math.PI * 2);
    mesh.scale.setScalar(scale);
    mesh.renderOrder = 11;
    this.scene.add(mesh);
    this.decals.push(mesh);

    while (this.decals.length > this.maxDecals) {
      const old = this.decals.shift();
      if (old) this.removeDecal(old);
    }
  }

  private removeDecal(mesh: THREE.Mesh): void {
    this.scene.remove(mesh);
    mesh.geometry.dispose();
    const mat = mesh.material as THREE.MeshBasicMaterial;
    mat.dispose();
  }

  update(dt: number): void {
    let changed = false;
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (p.life <= 0) {
        if (this.alphas[i] !== 0) {
          this.alphas[i] = 0;
          this.sizes[i] = 0;
          changed = true;
        }
        continue;
      }
      p.life -= dt;
      if (p.life <= 0) {
        this.alphas[i] = 0;
        this.sizes[i] = 0;
        changed = true;
        continue;
      }
      const damp = Math.max(0, 1 - p.drag * dt);
      p.vx *= damp;
      p.vy = p.vy * damp - p.gravity * dt;
      p.vz *= damp;
      this.positions[i * 3] += p.vx * dt;
      this.positions[i * 3 + 1] += p.vy * dt;
      this.positions[i * 3 + 2] += p.vz * dt;
      this.alphas[i] = Math.min(1, p.life / Math.min(0.25, p.maxLife));
      changed = true;
    }
    if (changed) {
      this.geometry.attributes.position.needsUpdate = true;
      this.geometry.attributes.alpha.needsUpdate = true;
      this.geometry.attributes.size.needsUpdate = true;
    }
  }

  clear(): void {
    for (let i = 0; i < this.particles.length; i++) {
      this.particles[i].life = 0;
      this.alphas[i] = 0;
      this.sizes[i] = 0;
    }
    this.geometry.attributes.alpha.needsUpdate = true;
    this.geometry.attributes.size.needsUpdate = true;
    for (const mesh of this.decals) this.removeDecal(mesh);
    this.decals.length = 0;
  }
}

function makeSplatTextures(count: number): THREE.CanvasTexture[] {
  const textures: THREE.CanvasTexture[] = [];
  for (let n = 0; n < count; n++) {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, size, size);
    const cx = size / 2;
    const cy = size / 2;

    const blobs = 4 + Math.floor(Math.random() * 5);
    for (let i = 0; i < blobs; i++) {
      const angle = Math.random() * Math.PI * 2;
      const dist = Math.random() * 54;
      const x = cx + Math.cos(angle) * dist;
      const y = cy + Math.sin(angle) * dist;
      const r = 18 + Math.random() * 46;
      const gradient = ctx.createRadialGradient(x, y, r * 0.1, x, y, r);
      const dark = Math.random() > 0.5 ? 'rgba(94,17,20,0.96)' : 'rgba(126,23,24,0.96)';
      gradient.addColorStop(0, 'rgba(137,26,24,0.98)');
      gradient.addColorStop(0.55, dark);
      gradient.addColorStop(1, 'rgba(74,12,15,0)');
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.ellipse(x, y, r, r * (0.55 + Math.random() * 0.55), Math.random() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }

    // A few satellite droplets.
    for (let i = 0; i < 12; i++) {
      const angle = Math.random() * Math.PI * 2;
      const dist = 48 + Math.random() * 58;
      const x = cx + Math.cos(angle) * dist;
      const y = cy + Math.sin(angle) * dist;
      const r = 2 + Math.random() * 8;
      ctx.fillStyle = `rgba(${100 + Math.random() * 40 | 0}, ${16 + Math.random() * 18 | 0}, 18, ${0.5 + Math.random() * 0.45})`;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Drips.
    const drips = 1 + Math.floor(Math.random() * 4);
    for (let i = 0; i < drips; i++) {
      const x = cx + (Math.random() - 0.5) * 100;
      const y = cy + (Math.random() - 0.2) * 60;
      const len = 20 + Math.random() * 60;
      ctx.strokeStyle = 'rgba(111,18,20,0.78)';
      ctx.lineWidth = 2 + Math.random() * 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (Math.random() - 0.5) * 10, y + len);
      ctx.stroke();
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    textures.push(texture);
  }
  return textures;
}
