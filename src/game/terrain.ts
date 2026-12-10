import * as THREE from 'three';
import { ISLAND_RADIUS, LANDMARKS } from './constants';
import { ProceduralTexturePack } from './textures';
import { SurfaceType } from './types';

export interface ColliderBox {
  id: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  isGloo?: boolean;
}

export interface IslandWorld {
  root: THREE.Group;
  colliders: ColliderBox[];
  shootableMeshes: THREE.Object3D[];
  lootSpawnPoints: THREE.Vector3[];
  waterMesh: THREE.Mesh;
  dispose: () => void;
}

// Deterministic pseudo-random helper for repeatable island layout
function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Deterministic heightfield for the tropical battle royale island.
 * Landmarks sit on smooth plateaus so all buildings rest flush on the terrain.
 */
export function groundHeightAt(x: number, z: number): number {
  const dist = Math.hypot(x, z);
  const coastFactor = 1 - smoothstep(ISLAND_RADIUS - 26, ISLAND_RADIUS + 14, dist);

  // Base rolling tropical hills
  let h =
    2.4 +
    Math.sin(x * 0.032) * Math.cos(z * 0.028) * 3.1 +
    Math.sin(x * 0.071 + z * 0.054) * 1.15 +
    Math.cos(x * 0.018 - z * 0.022) * 1.6;

  // Central Clock Tower hilltop plateau
  const dClock = Math.hypot(x - 0, z - -8);
  const clockBlend = 1 - smoothstep(14, 34, dClock);
  h = THREE.MathUtils.lerp(h, 6.2, clockBlend);

  // Flatten other landmark plazas slightly so compounds sit cleanly
  const plateaus: Array<[number, number, number, number]> = [
    [64, 32, 3.0, 26], // Factory
    [-62, 42, 2.8, 25], // Pochinok
    [-56, -58, 3.4, 22], // Timber Mill
    [58, -54, 1.8, 25], // Shipyard
  ];

  for (const [px, pz, targetH, rad] of plateaus) {
    const d = Math.hypot(x - px, z - pz);
    const blend = 1 - smoothstep(rad * 0.55, rad * 1.15, d);
    h = THREE.MathUtils.lerp(h, targetH, blend);
  }

  // Coastline drop below ocean level (-0.35)
  const finalH = h * coastFactor - (1 - coastFactor) * 3.2;
  return finalH;
}

/**
 * Distance to the island's dirt road network connecting Clock Tower to outer landmarks.
 */
function roadProximity(x: number, z: number): number {
  const segments: Array<[number, number, number, number]> = [
    [0, -8, 64, 32],
    [0, -8, -62, 42],
    [0, -8, -56, -58],
    [0, -8, 58, -54],
    [-62, 42, 64, 32],
  ];
  let minD = 999;
  for (const [x1, z1, x2, z2] of segments) {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const lenSq = dx * dx + dz * dz;
    const t = Math.max(0, Math.min(1, ((x - x1) * dx + (z - z1) * dz) / lenSq));
    const px = x1 + t * dx;
    const pz = z1 + t * dz;
    const d = Math.hypot(x - px, z - pz);
    if (d < minD) minD = d;
  }
  return minD;
}

export function surfaceTypeAt(x: number, z: number): SurfaceType {
  const h = groundHeightAt(x, z);
  if (h < 0.75) return 'sand';
  // Compound plazas
  for (const lm of LANDMARKS) {
    if (Math.hypot(x - lm.x, z - lm.z) < 15) return 'concrete';
  }
  if (roadProximity(x, z) < 3.6) return 'road';
  return 'grass';
}

export function buildIslandWorld(textures: ProceduralTexturePack): IslandWorld {
  const root = new THREE.Group();
  const colliders: ColliderBox[] = [];
  const shootableMeshes: THREE.Object3D[] = [];
  const lootSpawnPoints: THREE.Vector3[] = [];
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // --- Shared PBR Material Library (varied roughness/metalness) ---
  const matConcrete = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.concreteWall,
      color: 0xe6e0d4,
      roughness: 0.86,
      metalness: 0.04,
    })
  );
  const matDarkConcrete = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.concreteWall,
      color: 0x8a8780,
      roughness: 0.9,
      metalness: 0.06,
    })
  );
  const matBrick = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.brickWall,
      roughness: 0.88,
      metalness: 0.04,
    })
  );
  const matRoof = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.roofTiles,
      roughness: 0.76,
      metalness: 0.08,
    })
  );
  const matSteelDark = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.corrugatedMetal,
      color: 0x52606d,
      roughness: 0.42,
      metalness: 0.72,
    })
  );
  const matWood = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.woodPlanks,
      roughness: 0.82,
      metalness: 0.03,
    })
  );
  const matTrim = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x2f353b,
      roughness: 0.36,
      metalness: 0.78,
    })
  );
  const matWindow = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.16,
      metalness: 0.85,
    })
  );
  const matClockFace = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf8f4e3,
      roughness: 0.55,
      metalness: 0.05,
    })
  );

  // Container color variants
  const containerColors = [0xb91c1c, 0x1d4ed8, 0xd97706, 0x15803d, 0x475569];
  const matContainers = containerColors.map((col) =>
    trackMat(
      new THREE.MeshStandardMaterial({
        map: textures.corrugatedMetal,
        color: col,
        roughness: 0.48,
        metalness: 0.62,
      })
    )
  );

  // --- 1. Terrain Heightfield Mesh ---
  const terrainSize = 360;
  const segments = 128;
  const terrainGeo = trackGeo(new THREE.PlaneGeometry(terrainSize, terrainSize, segments, segments));
  terrainGeo.rotateX(-Math.PI / 2);

  const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(posAttr.count * 3);
  const cGrassLow = new THREE.Color(0x527a3a);
  const cGrassHigh = new THREE.Color(0x6d8c46);
  const cSand = new THREE.Color(0xd8c393);
  const cRoad = new THREE.Color(0x9a886b);
  const cPlaza = new THREE.Color(0xa6a298);
  const cTemp = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const y = groundHeightAt(x, z);
    posAttr.setY(i, y);

    const roadD = roadProximity(x, z);
    const sandBlend = 1 - smoothstep(0.15, 1.35, y);

    // Grass base with height variation
    cTemp.copy(cGrassLow).lerp(cGrassHigh, smoothstep(1.5, 6.5, y));

    // Dirt road blending
    if (roadD < 5.2 && y > 0.6) {
      const rb = 1 - smoothstep(2.4, 5.2, roadD);
      cTemp.lerp(cRoad, rb * 0.82);
    }

    // Compound concrete plaza tint
    for (const lm of LANDMARKS) {
      const ld = Math.hypot(x - lm.x, z - lm.z);
      if (ld < 18) {
        const pb = 1 - smoothstep(11, 18, ld);
        cTemp.lerp(cPlaza, pb * 0.72);
      }
    }

    // Coastal beach sand
    cTemp.lerp(cSand, sandBlend);

    colors[i * 3] = cTemp.r;
    colors[i * 3 + 1] = cTemp.g;
    colors[i * 3 + 2] = cTemp.b;
  }

  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();

  const terrainMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.terrainDetail,
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.02,
    })
  );
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  root.add(terrainMesh);
  shootableMeshes.push(terrainMesh);

  // --- 2. Vast Horizon Ocean Plane (natural island perimeter) ---
  const waterGeo = trackGeo(new THREE.PlaneGeometry(1600, 1600, 1, 1));
  waterGeo.rotateX(-Math.PI / 2);
  const waterMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x0e7490,
      roughness: 0.16,
      metalness: 0.32,
      transparent: true,
      opacity: 0.92,
    })
  );
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.position.y = -0.35;
  waterMesh.receiveShadow = true;
  root.add(waterMesh);

  // --- Helper: Register an Axis-Aligned Box Solid & Mesh ---
  const addSolidBox = (
    parent: THREE.Group,
    w: number,
    h: number,
    d: number,
    lx: number,
    ly: number,
    lz: number,
    mat: THREE.Material,
    registerCollider = true,
    worldOffset = { x: 0, y: 0, z: 0 },
    castShadow = true
  ) => {
    const geo = trackGeo(new THREE.BoxGeometry(w, h, d));
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(lx, ly, lz);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    parent.add(mesh);
    shootableMeshes.push(mesh);

    if (registerCollider) {
      const wx = worldOffset.x + lx;
      const wy = worldOffset.y + ly;
      const wz = worldOffset.z + lz;
      colliders.push({
        id: `box_${colliders.length}`,
        minX: wx - w * 0.5,
        maxX: wx + w * 0.5,
        minY: wy - h * 0.5,
        maxY: wy + h * 0.5,
        minZ: wz - d * 0.5,
        maxZ: wz + d * 0.5,
      });
    }
    return mesh;
  };

  // --- 3. Composite Multi-Part Landmark Builders ---

  // A) CLOCK TOWER (Central Hilltop Landmark at 0, -8)
  const buildClockTower = (cx: number, cz: number) => {
    const cy = groundHeightAt(cx, cz);
    const group = new THREE.Group();
    group.position.set(cx, cy, cz);
    const wo = { x: cx, y: cy, z: cz };

    // Foundation slab (extends slightly underground so zero gaps on slopes)
    addSolidBox(group, 14, 1.4, 14, 0, -0.3, 0, matDarkConcrete, false, wo, false);
    // Corner stone pillars creating open ground-floor archway pass-throughs!
    const pillarPos = [
      [-4.6, -4.6],
      [4.6, -4.6],
      [-4.6, 4.6],
      [4.6, 4.6],
    ];
    for (const [px, pz] of pillarPos) {
      addSolidBox(group, 2.4, 5.2, 2.4, px, 2.6, pz, matBrick, true, wo);
    }
    // Upper tower shaft (above ground-floor archways)
    addSolidBox(group, 10.6, 11.5, 10.6, 0, 10.8, 0, matBrick, true, wo);
    // Decorative cornice trim
    addSolidBox(group, 11.6, 0.7, 11.6, 0, 5.3, 0, matDarkConcrete, false, wo);
    addSolidBox(group, 11.8, 0.8, 11.8, 0, 16.5, 0, matDarkConcrete, false, wo);

    // 4 Clock faces + metallic rims + hands
    const faceGeo = trackGeo(new THREE.CylinderGeometry(2.1, 2.1, 0.25, 20));
    const rimGeo = trackGeo(new THREE.TorusGeometry(2.15, 0.18, 8, 24));
    const handGeo = trackGeo(new THREE.BoxGeometry(0.18, 1.5, 0.12));
    const dirs: Array<[number, number, number]> = [
      [0, 5.35, 0],
      [0, -5.35, Math.PI],
      [5.35, 0, Math.PI / 2],
      [-5.35, 0, -Math.PI / 2],
    ];
    for (const [fx, fz, rotY] of dirs) {
      const clockGroup = new THREE.Group();
      clockGroup.position.set(fx, 12.6, fz);
      clockGroup.rotation.y = rotY;
      const dial = new THREE.Mesh(faceGeo, matClockFace);
      dial.rotation.x = Math.PI / 2;
      clockGroup.add(dial);
      const rim = new THREE.Mesh(rimGeo, matTrim);
      rim.position.z = 0.08;
      clockGroup.add(rim);
      const h1 = new THREE.Mesh(handGeo, matTrim);
      h1.position.set(0, 0.45, 0.18);
      clockGroup.add(h1);
      const h2 = new THREE.Mesh(handGeo, matTrim);
      h2.scale.set(0.85, 0.65, 1);
      h2.rotation.z = -Math.PI / 3;
      h2.position.set(0.35, 0.1, 0.2);
      clockGroup.add(h2);
      group.add(clockGroup);
    }

    // Pitched pyramid roof + antenna spire
    const spireRoof = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(8.6, 5.2, 4)), matRoof);
    spireRoof.position.y = 19.4;
    spireRoof.rotation.y = Math.PI / 4;
    spireRoof.castShadow = true;
    group.add(spireRoof);

    const spireTip = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.12, 0.28, 3.6, 8)), matTrim);
    spireTip.position.y = 23.2;
    group.add(spireTip);

    // Courtyard low tactical walls
    addSolidBox(group, 8, 1.5, 0.9, 0, 0.75, 13.5, matConcrete, true, wo);
    addSolidBox(group, 8, 1.5, 0.9, 0, 0.75, -13.5, matConcrete, true, wo);
    addSolidBox(group, 0.9, 1.5, 7, 13.5, 0.75, 0, matConcrete, true, wo);
    addSolidBox(group, 0.9, 1.5, 7, -13.5, 0.75, 0, matConcrete, true, wo);

    root.add(group);
    lootSpawnPoints.push(
      new THREE.Vector3(cx, cy + 0.4, cz),
      new THREE.Vector3(cx + 8, groundHeightAt(cx + 8, cz + 8), cz + 8),
      new THREE.Vector3(cx - 8, groundHeightAt(cx - 8, cz - 8), cz - 8),
      new THREE.Vector3(cx + 10, groundHeightAt(cx + 10, cz - 6), cz - 6)
    );
  };

  // B) TROPICAL HOUSE (Pochinok & Scatter Compounds — 7+ distinct parts)
  const buildHouse = (hx: number, hz: number, colorTint: number) => {
    const hy = groundHeightAt(hx, hz);
    const group = new THREE.Group();
    group.position.set(hx, hy, hz);
    const wo = { x: hx, y: hy, z: hz };

    const wallMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: textures.concreteWall,
        color: colorTint,
        roughness: 0.84,
        metalness: 0.04,
      })
    );

    // Raised foundation
    addSolidBox(group, 9.6, 1.0, 8.0, 0, -0.25, 0, matDarkConcrete, false, wo, false);
    // Main solid structure (solid cover block with windows & porch details)
    addSolidBox(group, 8.8, 4.4, 7.2, 0, 2.45, 0, wallMat, true, wo);

    // Pitched hip roof (2 angled halves + ridge cap)
    const roofMesh = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(7.2, 2.6, 4)), matRoof);
    roofMesh.scale.set(1.06, 1, 0.88);
    roofMesh.rotation.y = Math.PI / 4;
    roofMesh.position.y = 5.95;
    roofMesh.castShadow = true;
    roofMesh.receiveShadow = true;
    group.add(roofMesh);

    // Front porch awning + two support pillars
    addSolidBox(group, 4.6, 0.28, 2.2, 0, 3.2, 4.5, matSteelDark, false, wo);
    addSolidBox(group, 0.35, 3.2, 0.35, -2.0, 1.6, 5.2, matWood, true, wo);
    addSolidBox(group, 0.35, 3.2, 0.35, 2.0, 1.6, 5.2, matWood, true, wo);

    // Framed dark windows & door details
    addSolidBox(group, 1.4, 2.4, 0.18, 0, 1.45, 3.65, matWood, false, wo, false);
    addSolidBox(group, 1.5, 1.2, 0.16, -2.6, 2.4, 3.65, matWindow, false, wo, false);
    addSolidBox(group, 1.5, 1.2, 0.16, 2.6, 2.4, 3.65, matWindow, false, wo, false);
    addSolidBox(group, 1.5, 1.2, 0.16, -2.4, 2.4, -3.65, matWindow, false, wo, false);
    addSolidBox(group, 1.5, 1.2, 0.16, 2.4, 2.4, -3.65, matWindow, false, wo, false);

    // Rooftop AC unit
    addSolidBox(group, 1.1, 0.75, 0.9, 2.2, 5.05, -1.4, matSteelDark, false, wo);

    root.add(group);
    lootSpawnPoints.push(
      new THREE.Vector3(hx, groundHeightAt(hx, hz + 5.6), hz + 5.6),
      new THREE.Vector3(hx + 5.8, groundHeightAt(hx + 5.8, hz), hz)
    );
  };

  // C) SHIPPING CONTAINER (5 parts: ribbed body, corner posts, double doors, roof rail)
  const buildContainer = (cx: number, cz: number, colorIdx: number, rotate90 = false) => {
    const cy = groundHeightAt(cx, cz);
    const group = new THREE.Group();
    group.position.set(cx, cy, cz);
    const wo = { x: cx, y: cy, z: cz };
    const w = rotate90 ? 2.8 : 7.0;
    const d = rotate90 ? 7.0 : 2.8;
    const h = 2.9;

    const cMat = matContainers[colorIdx % matContainers.length];
    addSolidBox(group, w, h, d, 0, h * 0.5, 0, cMat, true, wo);
    // Corner trim castings
    addSolidBox(group, w + 0.12, 0.24, d + 0.12, 0, h - 0.12, 0, matTrim, false, wo, false);
    addSolidBox(group, w + 0.12, 0.24, d + 0.12, 0, 0.12, 0, matTrim, false, wo, false);
    root.add(group);

    lootSpawnPoints.push(new THREE.Vector3(cx + (rotate90 ? 2.5 : 0), cy, cz + (rotate90 ? 0 : 2.5)));
  };

  // D) FACTORY WAREHOUSE (Open-bay hangar + silos + containers)
  const buildFactory = (fx: number, fz: number) => {
    const fy = groundHeightAt(fx, fz);
    const group = new THREE.Group();
    group.position.set(fx, fy, fz);
    const wo = { x: fx, y: fy, z: fz };

    // Concrete floor pad
    addSolidBox(group, 22, 0.8, 16, 0, -0.1, 0, matDarkConcrete, false, wo, false);
    // Side solid walls with wide front & back openings so players can fight inside!
    addSolidBox(group, 21.6, 6.4, 0.9, 0, 3.4, -7.4, matSteelDark, true, wo);
    addSolidBox(group, 21.6, 6.4, 0.9, 0, 3.4, 7.4, matSteelDark, true, wo);
    // Front/back partial wing walls leaving 8m wide central drive-through doorway
    addSolidBox(group, 0.9, 6.4, 4.4, -10.5, 3.4, -5.2, matConcrete, true, wo);
    addSolidBox(group, 0.9, 6.4, 4.4, -10.5, 3.4, 5.2, matConcrete, true, wo);
    addSolidBox(group, 0.9, 6.4, 4.4, 10.5, 3.4, -5.2, matConcrete, true, wo);
    addSolidBox(group, 0.9, 6.4, 4.4, 10.5, 3.4, 5.2, matConcrete, true, wo);
    // Roof slab + vents
    addSolidBox(group, 22.8, 0.65, 16.8, 0, 6.9, 0, matSteelDark, false, wo);
    addSolidBox(group, 3.2, 1.1, 3.2, -4.5, 7.6, 0, matTrim, false, wo);
    addSolidBox(group, 3.2, 1.1, 3.2, 4.5, 7.6, 0, matTrim, false, wo);

    // Interior crate cover
    addSolidBox(group, 2.2, 1.7, 2.2, -3.5, 1.1, 1.8, matWood, true, wo);
    addSolidBox(group, 2.0, 1.6, 2.0, 4.0, 1.05, -2.0, matWood, true, wo);

    // Twin Industrial Silos next to factory
    for (const sx of [-15.2, -15.2]) {
      const sz = sx === -15.2 && group.children.length % 2 === 0 ? -4 : 4;
      const silo = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(2.4, 2.4, 9.2, 16)), matSteelDark);
      silo.position.set(sx, 4.6, sz);
      silo.castShadow = true;
      silo.receiveShadow = true;
      group.add(silo);
      shootableMeshes.push(silo);
      colliders.push({
        id: `silo_${colliders.length}`,
        minX: fx + sx - 2.3,
        maxX: fx + sx + 2.3,
        minY: fy,
        maxY: fy + 9.2,
        minZ: fz + sz - 2.3,
        maxZ: fz + sz + 2.3,
      });
    }

    root.add(group);
    lootSpawnPoints.push(
      new THREE.Vector3(fx, fy + 0.3, fz),
      new THREE.Vector3(fx - 6, fy + 0.3, fz - 3),
      new THREE.Vector3(fx + 6, fy + 0.3, fz + 3)
    );
  };

  // E) TIMBER MILL (Barn + Lumber Stacks)
  const buildMill = (mx: number, mz: number) => {
    const my = groundHeightAt(mx, mz);
    const group = new THREE.Group();
    group.position.set(mx, my, mz);
    const wo = { x: mx, y: my, z: mz };

    addSolidBox(group, 15, 0.8, 12, 0, -0.1, 0, matDarkConcrete, false, wo, false);
    addSolidBox(group, 14.2, 5.0, 0.8, 0, 2.7, -5.4, matWood, true, wo);
    addSolidBox(group, 14.2, 5.0, 0.8, 0, 2.7, 5.4, matWood, true, wo);
    addSolidBox(group, 0.8, 5.0, 3.6, -6.8, 2.7, -3.6, matWood, true, wo);
    addSolidBox(group, 0.8, 5.0, 3.6, 6.8, 2.7, 3.6, matWood, true, wo);
    addSolidBox(group, 15.8, 0.6, 13.4, 0, 5.5, 0, matRoof, false, wo);

    // Timber log stacks outside
    addSolidBox(group, 5.5, 1.5, 2.2, 0, 0.8, 10.5, matWood, true, wo);
    addSolidBox(group, 4.8, 1.4, 2.2, -10.5, 0.75, 2.0, matWood, true, wo);

    root.add(group);
    lootSpawnPoints.push(
      new THREE.Vector3(mx, my + 0.3, mz),
      new THREE.Vector3(mx + 4, my + 0.3, mz + 8),
      new THREE.Vector3(mx - 4, my + 0.3, mz - 2)
    );
  };

  // F) SHIPYARD GANTRY CRANE & CONTAINERS
  const buildShipyard = (sx: number, sz: number) => {
    const sy = groundHeightAt(sx, sz);
    const group = new THREE.Group();
    group.position.set(sx, sy, sz);
    const wo = { x: sx, y: sy, z: sz };
    const craneMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xeab308,
        roughness: 0.42,
        metalness: 0.68,
      })
    );
    // 4 steel crane legs + overhead boom
    for (const [lx, lz] of [
      [-6, -4],
      [6, -4],
      [-6, 4],
      [6, 4],
    ]) {
      addSolidBox(group, 1.0, 12.5, 1.0, lx, 6.25, lz, craneMat, true, wo);
    }
    addSolidBox(group, 18, 1.4, 9.2, 0, 12.8, 0, craneMat, false, wo);
    addSolidBox(group, 3.2, 2.0, 2.8, 2.5, 11.2, 0, matTrim, false, wo);

    root.add(group);

    buildContainer(sx - 10, sz + 8, 0, false);
    buildContainer(sx + 9, sz + 7, 1, true);
    buildContainer(sx - 2, sz - 9, 2, false);
    buildContainer(sx + 10, sz - 8, 3, false);
    buildContainer(sx - 13, sz - 4, 4, true);

    lootSpawnPoints.push(
      new THREE.Vector3(sx, sy + 0.3, sz),
      new THREE.Vector3(sx + 4, groundHeightAt(sx + 4, sz + 9), sz + 9),
      new THREE.Vector3(sx - 6, groundHeightAt(sx - 6, sz - 6), sz - 6)
    );
  };

  // --- Place All Major Landmarks ---
  buildClockTower(0, -8);

  buildFactory(64, 32);
  buildContainer(64 + 17, 32 + 6, 0, true);
  buildContainer(64 + 10, 32 - 14, 1, false);

  // Pochinok tropical village cluster
  buildHouse(-62, 42, 0xe8dfd1);
  buildHouse(-76, 30, 0xdbe4e0);
  buildHouse(-50, 56, 0xe8d5c4);
  buildHouse(-44, 30, 0xd8dce3);

  buildMill(-56, -58);
  buildHouse(-40, -70, 0xe6dcc8);

  buildShipyard(58, -54);

  // Scatter smaller outpost houses & cover crates around island
  buildHouse(18, 62, 0xe4dccf);
  buildHouse(-18, -74, 0xd9e2dc);
  buildHouse(82, -10, 0xe8d8c8);
  buildHouse(-86, -8, 0xdbe0e6);

  // Road cover crates & jersey barriers
  const coverSpots: Array<[number, number, boolean]> = [
    [28, 12, false],
    [-28, 18, true],
    [-26, -32, false],
    [28, -30, true],
    [4, 38, false],
    [-8, -44, true],
    [42, 54, false],
    [-42, -14, true],
  ];
  for (const [bx, bz, rot] of coverSpots) {
    const by = groundHeightAt(bx, bz);
    const cg = new THREE.Group();
    cg.position.set(bx, by, bz);
    const wo = { x: bx, y: by, z: bz };
    addSolidBox(cg, rot ? 1.1 : 3.8, 1.35, rot ? 3.8 : 1.1, 0, 0.68, 0, matDarkConcrete, true, wo);
    addSolidBox(cg, 1.4, 1.3, 1.4, rot ? 1.4 : 0, 0.65, rot ? 0 : 1.5, matWood, true, wo);
    root.add(cg);
    lootSpawnPoints.push(new THREE.Vector3(bx + 1.8, groundHeightAt(bx + 1.8, bz + 1.8), bz + 1.8));
  }

  // --- 4. Instanced Trees & Mossy Boulders (with ±15% scale & tint variation) ---
  const rng = seededRandom(42077);
  const treeCoords: Array<{ x: number; y: number; z: number; scale: number; rotY: number }> = [];
  const rockCoords: Array<{ x: number; y: number; z: number; scale: number; rotY: number }> = [];

  const isClearOfBuildings = (x: number, z: number, pad: number): boolean => {
    for (const c of colliders) {
      if (x > c.minX - pad && x < c.maxX + pad && z > c.minZ - pad && z < c.maxZ + pad) {
        return false;
      }
    }
    return true;
  };

  for (let i = 0; i < 420 && treeCoords.length < 135; i++) {
    const angle = rng() * Math.PI * 2;
    const rad = 18 + Math.sqrt(rng()) * (ISLAND_RADIUS - 32);
    const x = Math.cos(angle) * rad;
    const z = Math.sin(angle) * rad;
    const y = groundHeightAt(x, z);
    if (y < 0.9) continue;
    if (roadProximity(x, z) < 5.4) continue;
    if (!isClearOfBuildings(x, z, 4.5)) continue;
    // Keep clear of Clock Tower center plaza
    if (Math.hypot(x, z + 8) < 20) continue;

    treeCoords.push({
      x,
      y,
      z,
      scale: 0.85 + rng() * 0.35,
      rotY: rng() * Math.PI * 2,
    });
  }

  for (let i = 0; i < 220 && rockCoords.length < 65; i++) {
    const angle = rng() * Math.PI * 2;
    const rad = 16 + Math.sqrt(rng()) * (ISLAND_RADIUS - 24);
    const x = Math.cos(angle) * rad;
    const z = Math.sin(angle) * rad;
    const y = groundHeightAt(x, z);
    if (y < 0.35) continue;
    if (roadProximity(x, z) < 5.0) continue;
    if (!isClearOfBuildings(x, z, 3.8)) continue;

    rockCoords.push({
      x,
      y,
      z,
      scale: 0.78 + rng() * 0.55,
      rotY: rng() * Math.PI * 2,
    });
  }

  // Multi-part instanced trees: trunk + lower canopy + upper canopy
  const trunkGeo = trackGeo(new THREE.CylinderGeometry(0.32, 0.52, 4.2, 7));
  trunkGeo.translate(0, 2.1, 0);
  const trunkMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x6b4b32, roughness: 0.92, metalness: 0.02 }));
  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCoords.length);
  trunkInst.castShadow = true;
  trunkInst.receiveShadow = true;

  const crown1Geo = trackGeo(new THREE.ConeGeometry(2.6, 4.2, 7));
  crown1Geo.translate(0, 5.2, 0);
  const crown2Geo = trackGeo(new THREE.ConeGeometry(1.9, 3.4, 7));
  crown2Geo.translate(0, 7.4, 0);
  const crownMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82, metalness: 0.02 }));
  const crown1Inst = new THREE.InstancedMesh(crown1Geo, crownMat, treeCoords.length);
  const crown2Inst = new THREE.InstancedMesh(crown2Geo, crownMat, treeCoords.length);
  crown1Inst.castShadow = true;
  crown1Inst.receiveShadow = true;
  crown2Inst.castShadow = true;

  const dummy = new THREE.Object3D();
  const foliagePalette = [0x356932, 0x3f7a38, 0x2f5e2e, 0x4b8039, 0x3b6e3c];
  const colorTmp = new THREE.Color();

  treeCoords.forEach((t, idx) => {
    dummy.position.set(t.x, t.y - 0.15, t.z);
    dummy.rotation.set(0, t.rotY, 0);
    dummy.scale.set(t.scale, t.scale * (0.92 + (idx % 5) * 0.05), t.scale);
    dummy.updateMatrix();
    trunkInst.setMatrixAt(idx, dummy.matrix);
    crown1Inst.setMatrixAt(idx, dummy.matrix);
    crown2Inst.setMatrixAt(idx, dummy.matrix);

    colorTmp.setHex(foliagePalette[idx % foliagePalette.length]);
    crown1Inst.setColorAt(idx, colorTmp);
    colorTmp.offsetHSL(0, 0.03, 0.05);
    crown2Inst.setColorAt(idx, colorTmp);

    // Trunk collider
    const r = 0.55 * t.scale;
    colliders.push({
      id: `tree_${idx}`,
      minX: t.x - r,
      maxX: t.x + r,
      minY: t.y,
      maxY: t.y + 4.2 * t.scale,
      minZ: t.z - r,
      maxZ: t.z + r,
    });
  });

  trunkInst.instanceMatrix.needsUpdate = true;
  crown1Inst.instanceMatrix.needsUpdate = true;
  crown2Inst.instanceMatrix.needsUpdate = true;
  if (crown1Inst.instanceColor) crown1Inst.instanceColor.needsUpdate = true;
  if (crown2Inst.instanceColor) crown2Inst.instanceColor.needsUpdate = true;
  trunkInst.computeBoundingSphere();
  crown1Inst.computeBoundingSphere();
  crown2Inst.computeBoundingSphere();
  root.add(trunkInst, crown1Inst, crown2Inst);
  shootableMeshes.push(trunkInst);

  // Instanced Boulders (cover rocks)
  const rockGeo = trackGeo(new THREE.DodecahedronGeometry(1.55, 1));
  const rockMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.9,
      metalness: 0.05,
      flatShading: true,
    })
  );
  const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, rockCoords.length);
  rockInst.castShadow = true;
  rockInst.receiveShadow = true;
  const rockTints = [0x787670, 0x8a877d, 0x6b6d6b, 0x918c80];

  rockCoords.forEach((rk, idx) => {
    dummy.position.set(rk.x, rk.y + 0.65 * rk.scale, rk.z);
    dummy.rotation.set((idx % 3) * 0.4, rk.rotY, (idx % 4) * 0.3);
    dummy.scale.set(rk.scale * 1.15, rk.scale * 0.78, rk.scale);
    dummy.updateMatrix();
    rockInst.setMatrixAt(idx, dummy.matrix);
    colorTmp.setHex(rockTints[idx % rockTints.length]);
    rockInst.setColorAt(idx, colorTmp);

    const rr = 1.45 * rk.scale;
    colliders.push({
      id: `rock_${idx}`,
      minX: rk.x - rr,
      maxX: rk.x + rr,
      minY: rk.y,
      maxY: rk.y + 1.8 * rk.scale,
      minZ: rk.z - rr,
      maxZ: rk.z + rr,
    });
  });

  rockInst.instanceMatrix.needsUpdate = true;
  if (rockInst.instanceColor) rockInst.instanceColor.needsUpdate = true;
  rockInst.computeBoundingSphere();
  root.add(rockInst);
  shootableMeshes.push(rockInst);

  return {
    root,
    colliders,
    shootableMeshes,
    lootSpawnPoints,
    waterMesh,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
