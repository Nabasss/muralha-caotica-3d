import * as THREE from 'three';
import type { InstancedPart } from './assets';
import { ELEMENTS } from './elements';
import type { ComboId, ElementType } from './types';

interface Particle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  scale: number;
  life: number;
  maxLife: number;
  color: THREE.Color;
}

interface Coin {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  duration: number;
}

interface Shockwave {
  mesh: THREE.Mesh;
  age: number;
  duration: number;
  maxRadius: number;
}

interface FloatingTextItem {
  el: HTMLDivElement;
  active: boolean;
  x: number;
  y: number;
  z: number;
  vy: number;
  age: number;
  duration: number;
}

// Strict readability & performance caps
const MAX_PARTICLES = 420;
const MAX_COINS = 120;
const MAX_FLOATING = 32;
const ARC_POINTS = 28;

export type FloatingVariant = 'normal' | 'weak' | 'crit' | 'combo' | 'gold' | 'resist' | 'immune';

export class VfxManager {
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private particleMesh: THREE.InstancedMesh;
  private particles: Particle[] = [];
  private particleCursor = 0;

  private coinMesh: THREE.InstancedMesh;
  private coins: Coin[] = [];
  private coinCursor = 0;

  private shockwaves: Shockwave[] = [];
  private floatingLayer: HTMLElement;
  private floatingPool: FloatingTextItem[] = [];
  private floatingCursor = 0;

  // Ballistic Aim Indicator: subtle trajectory arc + ground impact circle
  private aimLine: THREE.Line;
  private aimLineMat: THREE.LineBasicMaterial;
  private impactGroup: THREE.Group;
  private impactRing: THREE.Mesh;
  private impactDisc: THREE.Mesh;

  private dummy = new THREE.Object3D();
  private projVec = new THREE.Vector3();

  constructor(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    floatingLayer: HTMLElement,
    coinParts?: InstancedPart[]
  ) {
    this.scene = scene;
    this.camera = camera;
    this.floatingLayer = floatingLayer;

    // Subtle parabolic trajectory arc
    const arcGeo = new THREE.BufferGeometry();
    arcGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ARC_POINTS * 3), 3));
    this.aimLineMat = new THREE.LineBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    });
    this.aimLine = new THREE.Line(arcGeo, this.aimLineMat);
    this.aimLine.frustumCulled = false;
    this.scene.add(this.aimLine);

    // Translucent ground impact ring + center disc
    this.impactGroup = new THREE.Group();
    this.impactRing = new THREE.Mesh(
      new THREE.RingGeometry(0.84, 1.0, 32),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.impactRing.rotation.x = -Math.PI / 2;
    this.impactDisc = new THREE.Mesh(
      new THREE.CircleGeometry(0.84, 32),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.16,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.impactDisc.rotation.x = -Math.PI / 2;
    this.impactGroup.add(this.impactRing, this.impactDisc);
    this.impactGroup.visible = false;
    this.scene.add(this.impactGroup);

    // Stylized soft bubble/spark particle pool
    const pGeo = new THREE.IcosahedronGeometry(0.32, 1);
    const pMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.particleMesh = new THREE.InstancedMesh(pGeo, pMat, MAX_PARTICLES);
    this.particleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.particleMesh.count = MAX_PARTICLES;
    this.particleMesh.frustumCulled = false;

    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    const white = new THREE.Color(0xffffff);
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particleMesh.setMatrixAt(i, zero);
      this.particleMesh.setColorAt(i, white);
      this.particles.push({
        active: false,
        x: 0,
        y: -50,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        gravity: 16,
        scale: 1,
        life: 0,
        maxLife: 1,
        color: new THREE.Color(0xffffff),
      });
    }
    this.scene.add(this.particleMesh);

    // KayKit 3D coin pool (upright spinning shiny gold coins!)
    const rawCoinGeo = coinParts && coinParts[0] ? coinParts[0].geometry.clone() : new THREE.CylinderGeometry(0.36, 0.36, 0.12, 10);
    rawCoinGeo.rotateX(Math.PI / 2);
    const cMat = new THREE.MeshStandardMaterial({
      color: 0xffd43b,
      metalness: 0.85,
      roughness: 0.2,
      emissive: 0xa66a00,
      emissiveIntensity: 0.32,
    });
    this.coinMesh = new THREE.InstancedMesh(rawCoinGeo, cMat, MAX_COINS);
    this.coinMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.coinMesh.count = MAX_COINS;
    this.coinMesh.frustumCulled = false;
    for (let i = 0; i < MAX_COINS; i++) {
      this.coinMesh.setMatrixAt(i, zero);
      this.coins.push({
        active: false,
        x: 0,
        y: -50,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        duration: 0.9,
      });
    }
    this.scene.add(this.coinMesh);

    // Floating damage numbers pool
    for (let i = 0; i < MAX_FLOATING; i++) {
      const el = document.createElement('div');
      el.className = 'float-dmg';
      el.style.display = 'none';
      this.floatingLayer.appendChild(el);
      this.floatingPool.push({
        el,
        active: false,
        x: 0,
        y: 0,
        z: 0,
        vy: 2.5,
        age: 0,
        duration: 0.8,
      });
    }
  }

  public updateAimIndicator(
    points: THREE.Vector3[],
    impactPos: THREE.Vector3 | null,
    element: ElementType,
    radius: number,
    visible: boolean
  ): void {
    this.aimLine.visible = visible && points.length > 1;
    this.impactGroup.visible = visible && impactPos !== null;
    if (!visible) return;

    const col = ELEMENTS[element].color;
    this.aimLineMat.color.setHex(col);
    const attr = this.aimLine.geometry.getAttribute('position') as THREE.BufferAttribute;
    const n = Math.min(ARC_POINTS, points.length);
    const last = points[n - 1];
    for (let i = 0; i < ARC_POINTS; i++) {
      const pt = i < n ? points[i] : last;
      attr.setXYZ(i, pt.x, pt.y, pt.z);
    }
    attr.needsUpdate = true;

    if (impactPos) {
      this.impactGroup.position.set(impactPos.x, impactPos.y + 0.14, impactPos.z);
      const r = Math.max(0.85, radius);
      this.impactGroup.scale.setScalar(r);
      (this.impactRing.material as THREE.MeshBasicMaterial).color.setHex(col);
      (this.impactDisc.material as THREE.MeshBasicMaterial).color.setHex(col);
    }
  }

  public spawnBurst(
    x: number,
    y: number,
    z: number,
    colorHex: number,
    count: number,
    speed = 9,
    gravity = 16,
    scale = 1.0,
    maxLife = 0.65
  ): void {
    for (let i = 0; i < count; i++) {
      const idx = this.particleCursor;
      const p = this.particles[idx];
      this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;

      const angle = Math.random() * Math.PI * 2;
      const spd = speed * (0.35 + Math.random() * 0.85);
      p.active = true;
      p.x = x + (Math.random() - 0.5) * 0.6;
      p.y = y + (Math.random() - 0.5) * 0.6;
      p.z = z + (Math.random() - 0.5) * 0.6;
      p.vx = Math.cos(angle) * spd;
      p.vy = (Math.random() * 0.9 + 0.25) * spd;
      p.vz = Math.sin(angle) * spd;
      p.gravity = gravity;
      p.scale = scale * (0.65 + Math.random() * 0.75);
      p.life = 0;
      p.maxLife = maxLife * (0.65 + Math.random() * 0.55);
      p.color.setHex(colorHex);
      this.particleMesh.setColorAt(idx, p.color);
    }
    if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
  }

  public spawnShockwave(
    x: number,
    y: number,
    z: number,
    colorHex: number,
    maxRadius: number,
    duration = 0.55,
    dome = false
  ): void {
    const geo = dome
      ? new THREE.SphereGeometry(1, 14, 10)
      : new THREE.RingGeometry(0.68, 1.0, 28);
    if (!dome) geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: dome ? 0.55 : 0.88,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y + (dome ? 0.8 : 0.25), z);
    mesh.scale.setScalar(0.5);
    this.scene.add(mesh);
    this.shockwaves.push({ mesh, age: 0, duration, maxRadius });
  }

  public spawnCoinBurst(x: number, y: number, z: number, count: number): void {
    const n = Math.min(12, Math.max(1, count));
    for (let i = 0; i < n; i++) {
      const c = this.coins[this.coinCursor];
      this.coinCursor = (this.coinCursor + 1) % MAX_COINS;
      const a = Math.random() * Math.PI * 2;
      c.active = true;
      c.x = x;
      c.y = y + 1.0;
      c.z = z;
      c.vx = Math.cos(a) * (3 + Math.random() * 5);
      c.vy = 6.5 + Math.random() * 6;
      c.vz = Math.sin(a) * (3 + Math.random() * 5);
      c.age = 0;
      c.duration = 0.8 + Math.random() * 0.28;
    }
  }

  public spawnFloatingText(
    x: number,
    y: number,
    z: number,
    text: string,
    variant: FloatingVariant = 'normal'
  ): void {
    const item = this.floatingPool[this.floatingCursor];
    this.floatingCursor = (this.floatingCursor + 1) % MAX_FLOATING;
    item.active = true;
    item.x = x + (Math.random() - 0.5) * 1.1;
    item.y = y + 2.2;
    item.z = z;
    item.vy = variant === 'combo' ? 4.8 : variant === 'gold' ? 3.5 : 3.6;
    item.age = 0;
    item.duration = variant === 'combo' ? 1.1 : variant === 'gold' ? 0.9 : 0.72;
    item.el.textContent = text;
    item.el.className = `float-dmg float-${variant}`;
    item.el.style.display = 'block';
  }

  public createFieldZoneVisual(
    element: ElementType,
    radius: number,
    comboId?: ComboId
  ): {
    group: THREE.Group;
    ringMesh: THREE.Mesh;
    spinParts: THREE.Object3D[];
  } {
    const group = new THREE.Group();
    const spinParts: THREE.Object3D[] = [];
    const elCfg = ELEMENTS[element];

    let ringColor = elCfg.color;
    if (comboId === 'toxic_blast') ringColor = 0xb8ff1a;
    if (comboId === 'maelstrom') ringColor = 0x20e3ff;
    if (comboId === 'firenado') ringColor = 0xff6f1a;
    if (comboId === 'steam_burst') ringColor = 0xf0f9ff;

    const ringMesh = new THREE.Mesh(
      new THREE.RingGeometry(radius * 0.86, radius, 32),
      new THREE.MeshBasicMaterial({
        color: ringColor,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.82,
        depthWrite: false,
      })
    );
    ringMesh.rotation.x = -Math.PI / 2;
    ringMesh.position.y = 0.22;
    group.add(ringMesh);

    if (comboId === 'maelstrom' || comboId === 'firenado') {
      const colMain = comboId === 'maelstrom' ? 0x1ea8ff : 0xff5a1f;
      const colSub = comboId === 'maelstrom' ? 0xb5f6ff : 0xffd43b;
      for (let i = 0; i < 7; i++) {
        const t = i / 6;
        const r = 1.4 + t * (radius * 0.72);
        const torus = new THREE.Mesh(
          new THREE.TorusGeometry(r, 0.3 + t * 0.14, 6, 18),
          new THREE.MeshBasicMaterial({
            color: i % 2 === 0 ? colMain : colSub,
            transparent: true,
            opacity: 0.65 - t * 0.18,
          })
        );
        torus.rotation.x = Math.PI / 2 + (Math.random() - 0.5) * 0.15;
        torus.position.y = 0.9 + t * 11.2;
        group.add(torus);
        spinParts.push(torus);
      }
      const core = new THREE.Mesh(
        new THREE.CylinderGeometry(radius * 0.45, 0.8, 12.5, 10, 1, true),
        new THREE.MeshBasicMaterial({
          color: colMain,
          transparent: true,
          opacity: 0.26,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      core.position.y = 6.2;
      group.add(core);
      spinParts.push(core);
    } else if (element === 'poison') {
      // Semi-transparent toxic gas clouds for crisp enemy legibility inside gas!
      const puffMat = new THREE.MeshStandardMaterial({
        color: 0x62f538,
        emissive: 0x26a318,
        emissiveIntensity: 0.45,
        roughness: 0.85,
        transparent: true,
        opacity: 0.32,
        depthWrite: false,
      });
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const dist = radius * (0.25 + (i % 2) * 0.25);
        const puff = new THREE.Mesh(new THREE.IcosahedronGeometry(0.95 + (i % 2) * 0.45, 1), puffMat);
        puff.position.set(Math.cos(a) * dist, 0.9 + (i % 3) * 0.35, Math.sin(a) * dist);
        puff.scale.set(1.25, 0.65, 1.25);
        group.add(puff);
        spinParts.push(puff);
      }
    } else if (element === 'water') {
      const puddle = new THREE.Mesh(
        new THREE.CircleGeometry(radius * 0.9, 24),
        new THREE.MeshBasicMaterial({
          color: 0x1e96ff,
          transparent: true,
          opacity: 0.46,
          depthWrite: false,
        })
      );
      puddle.rotation.x = -Math.PI / 2;
      puddle.position.y = 0.16;
      group.add(puddle);
    } else if (element === 'wind') {
      for (let i = 0; i < 3; i++) {
        const r = new THREE.Mesh(
          new THREE.TorusGeometry(radius * (0.4 + i * 0.24), 0.13, 6, 18),
          new THREE.MeshBasicMaterial({ color: 0x9efaff, transparent: true, opacity: 0.56 })
        );
        r.rotation.x = Math.PI / 2;
        r.position.y = 0.9 + i * 1.1;
        group.add(r);
        spinParts.push(r);
      }
    } else if (element === 'fire') {
      const patch = new THREE.Mesh(
        new THREE.CircleGeometry(radius * 0.85, 20),
        new THREE.MeshBasicMaterial({
          color: 0xff5a1f,
          transparent: true,
          opacity: 0.38,
          depthWrite: false,
        })
      );
      patch.rotation.x = -Math.PI / 2;
      patch.position.y = 0.18;
      group.add(patch);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        const cone = new THREE.Mesh(
          new THREE.ConeGeometry(0.42, 1.25, 5),
          new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0xff7b00 : 0xffe066 })
        );
        cone.position.set(Math.cos(a) * radius * 0.45, 0.65, Math.sin(a) * radius * 0.45);
        group.add(cone);
        spinParts.push(cone);
      }
    }

    this.scene.add(group);
    return { group, ringMesh, spinParts };
  }

  public update(
    dt: number,
    elapsed: number,
    playerX: number,
    playerY: number,
    playerZ: number,
    magnetMult = 1.0
  ): void {
    let anyParticle = false;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      anyParticle = true;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        this.dummy.scale.set(0, 0, 0);
        this.dummy.position.set(0, -100, 0);
        this.dummy.updateMatrix();
        this.particleMesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }
      p.vy -= p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const t = 1 - p.life / p.maxLife;
      this.dummy.position.set(p.x, p.y, p.z);
      this.dummy.rotation.set(elapsed * 5 + i, elapsed * 4, 0);
      this.dummy.scale.setScalar(p.scale * t);
      this.dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, this.dummy.matrix);
    }
    if (anyParticle) this.particleMesh.instanceMatrix.needsUpdate = true;

    let anyCoin = false;
    for (let i = 0; i < MAX_COINS; i++) {
      const c = this.coins[i];
      if (!c.active) continue;
      anyCoin = true;
      c.age += dt;
      if (c.age >= c.duration) {
        c.active = false;
        this.dummy.scale.set(0, 0, 0);
        this.dummy.position.set(0, -100, 0);
        this.dummy.updateMatrix();
        this.coinMesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }
      if (c.age < 0.34 / Math.sqrt(magnetMult)) {
        c.vy -= 20 * dt;
        c.x += c.vx * dt;
        c.y += c.vy * dt;
        c.z += c.vz * dt;
        if (c.y < 0.3) {
          c.y = 0.3;
          c.vy = Math.abs(c.vy) * 0.55;
        }
      } else {
        const pull = (c.age - 0.25) * 14 * magnetMult;
        c.x = THREE.MathUtils.lerp(c.x, playerX, Math.min(1, dt * (2.6 + pull)));
        c.y = THREE.MathUtils.lerp(c.y, playerY - 0.4, Math.min(1, dt * (2.6 + pull)));
        c.z = THREE.MathUtils.lerp(c.z, playerZ, Math.min(1, dt * (2.6 + pull)));
      }
      this.dummy.position.set(c.x, c.y, c.z);
      this.dummy.rotation.set(0, elapsed * 10 + i, 0);
      this.dummy.scale.setScalar(1 - Math.max(0, (c.age - 0.72) / 0.28));
      this.dummy.updateMatrix();
      this.coinMesh.setMatrixAt(i, this.dummy.matrix);
    }
    if (anyCoin) this.coinMesh.instanceMatrix.needsUpdate = true;

    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.age += dt;
      if (sw.age >= sw.duration) {
        this.scene.remove(sw.mesh);
        sw.mesh.geometry.dispose();
        (sw.mesh.material as THREE.Material).dispose();
        this.shockwaves.splice(i, 1);
        continue;
      }
      const t = sw.age / sw.duration;
      const eased = 1 - Math.pow(1 - t, 3);
      sw.mesh.scale.setScalar(0.6 + eased * sw.maxRadius);
      (sw.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.72;
    }

    const w = window.innerWidth;
    const h = window.innerHeight;
    for (const item of this.floatingPool) {
      if (!item.active) continue;
      item.age += dt;
      if (item.age >= item.duration) {
        item.active = false;
        item.el.style.display = 'none';
        continue;
      }
      item.y += item.vy * dt;
      item.vy *= 0.94;
      this.projVec.set(item.x, item.y, item.z).project(this.camera);
      if (this.projVec.z > 1) {
        item.el.style.display = 'none';
        continue;
      }
      const sx = (this.projVec.x * 0.5 + 0.5) * w;
      const sy = (-this.projVec.y * 0.5 + 0.5) * h;
      const fade = 1 - Math.pow(item.age / item.duration, 2);
      const pop = item.age < 0.1 ? 0.7 + (item.age / 0.1) * 0.55 : 1.0;
      item.el.style.display = 'block';
      item.el.style.transform = `translate3d(${sx}px, ${sy}px, 0) translate(-50%, -50%) scale(${pop.toFixed(2)})`;
      item.el.style.opacity = fade.toFixed(2);
    }
  }
}
