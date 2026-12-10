import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { SoundEngine } from './audio';
import { RobloxCharacter } from './character';
import {
  BOT_NAMES,
  LANDMARKS,
  OUTFIT_PRESETS,
  WEAPONS,
  WORLD_PLAYABLE_RADIUS,
  ZONE_STAGES,
} from './constants';
import { buildIslandWorld, ColliderBox, groundHeightAt, IslandWorld, surfaceTypeAt } from './terrain';
import { createProceduralTexturePack, ProceduralTexturePack } from './textures';
import {
  DamagePopup,
  GamePhase,
  HudSnapshot,
  KillFeedItem,
  MinimapBlip,
  OutfitPreset,
  WeaponId,
  WeaponSlotState,
} from './types';

// Reusable scratch math objects (Zero GC inside render loop)
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _camPos = new THREE.Vector3();
const _camLook = new THREE.Vector3();
const _raycaster = new THREE.Raycaster();
const _ndcCenter = new THREE.Vector2(0, 0);

interface TracerEffect {
  line: THREE.Line;
  life: number;
  maxLife: number;
}

interface ParticleEffect {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

interface GlooWallEntity {
  id: string;
  mesh: THREE.Mesh;
  collider: ColliderBox;
  hp: number;
  maxHp: number;
  x: number;
  z: number;
}

type LootKind = 'weapon' | 'medkit' | 'gloo' | 'armor' | 'helmet' | 'airdrop' | 'deathbox';

interface LootEntity {
  id: string;
  kind: LootKind;
  weaponId?: WeaponId;
  level?: number;
  label: string;
  x: number;
  y: number;
  z: number;
  group: THREE.Group;
  falling?: boolean;
  smokeMesh?: THREE.Mesh;
  collected: boolean;
}

interface BotEntity {
  id: string;
  name: string;
  character: RobloxCharacter;
  x: number;
  y: number;
  z: number;
  vy: number;
  yaw: number;
  pitch: number;
  hp: number;
  maxHp: number;
  armor: number;
  helmetLevel: number;
  vestLevel: number;
  weaponId: WeaponId;
  ammoInMag: number;
  reloadingTimer: number;
  fireCooldown: number;
  alive: boolean;
  skydiving: boolean;
  parachuting: boolean;
  glooWalls: number;
  glooCooldown: number;
  medkits: number;
  healingTimer: number;
  targetX: number;
  targetZ: number;
  aiThinkTimer: number;
  strafeDir: number;
  lastFireBlipTime: number;
  deathTimer: number;
}

export class BloxFireEngine {
  private container: HTMLElement;
  private onHudUpdate: (snapshot: HudSnapshot) => void;

  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private sunLight: THREE.DirectionalLight;
  private textures: ProceduralTexturePack;
  private world: IslandWorld;
  public readonly audio = new SoundEngine();

  // Dynamic Scene Objects
  private dynamicGroup = new THREE.Group();
  private planeGroup = new THREE.Group();
  private planeProps: THREE.Mesh[] = [];
  private zoneWallMesh: THREE.Mesh;
  private sharedParticleGeo = new THREE.BoxGeometry(0.14, 0.14, 0.14);
  private sharedTracerMat = new THREE.LineBasicMaterial({ color: 0xffe599, transparent: true, opacity: 0.9 });

  // Entities
  private playerChar!: RobloxCharacter;
  private selectedOutfitId = OUTFIT_PRESETS[0].id;
  private fighterCount: 12 | 20 = 20;

  private bots: BotEntity[] = [];
  private lootItems: LootEntity[] = [];
  private glooWalls: GlooWallEntity[] = [];
  private tracers: TracerEffect[] = [];
  private particles: ParticleEffect[] = [];

  // Game State
  private phase: GamePhase = 'lobby';
  private pointerLocked = false;
  private lobbyAngle = 0.6;
  private matchTime = 0;
  private nextId = 1;
  private announcement: string | null = null;
  private announcementTimer = 0;

  // Player State
  private playerX = 0;
  private playerY = 6.2;
  private playerZ = 8;
  private playerVy = 0;
  private playerYaw = 0;
  private playerPitch = 0.06;
  private playerHp = 100;
  private playerMaxHp = 100;
  private playerArmor = 50;
  private playerMaxArmor = 100;
  private helmetLevel = 0;
  private vestLevel = 1;
  private isGrounded = true;
  private isCrouching = false;
  private isSprinting = false;
  private isAiming = false;
  private parachuteOpen = false;
  private currentFov = 65;

  // Player Weapons & Items
  private activeSlot = 2; // Start on USP until weapon picked up
  private slots: (WeaponSlotState | null)[] = [null, null, { weaponId: 'usp', ammoInMag: 12, reserveAmmo: 48 }];
  private fireCooldown = 0;
  private reloadTimer = 0;
  private reloadDuration = 0;
  private healTimer = 0;
  private healDuration = 2.4;
  private medkits = 1;
  private glooCount = 2;
  private spreadBloom = 0;
  private kills = 0;
  private damageDealt = 0;
  private headshots = 0;
  private placement = 20;
  private eliminatedBy = '';

  // Feedback
  private hitmarkerType: 'none' | 'body' | 'head' | 'kill' = 'none';
  private hitmarkerAlpha = 0;
  private takingDamageAlpha = 0;
  private screenShake = 0;
  private killFeed: KillFeedItem[] = [];
  private damagePopups: Array<DamagePopup & { worldPos: THREE.Vector3 }> = [];

  // Plane Trajectory
  private planeProgress = 0;
  private planeStart = new THREE.Vector3(-155, 84, -45);
  private planeEnd = new THREE.Vector3(155, 84, 45);

  // Safe Zone State
  private zoneStageIndex = 0;
  private zoneTimer = ZONE_STAGES[0].waitTime;
  private zoneShrinking = false;
  private currentZoneX = 0;
  private currentZoneZ = 0;
  private currentZoneRadius = 152;
  private startZoneX = 0;
  private startZoneZ = 0;
  private startZoneRadius = 152;
  private nextZoneX = 0;
  private nextZoneZ = 0;
  private nextZoneRadius = ZONE_STAGES[0].radius;
  private stormDamageAccum = 0;
  private airdropTimer = 32;

  // Input State
  private keys = new Set<string>();
  private mouseDownLeft = false;
  private mouseDownRight = false;
  private touchDragActive = false;
  private lastTouchX = 0;
  private lastTouchY = 0;

  // Loop & Lifecycle
  private clock = new THREE.Clock();
  private frameId = 0;
  private disposed = false;
  private hudEmitAccum = 0;

  constructor(container: HTMLElement, onHudUpdate: (snapshot: HudSnapshot) => void) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;

    // 1. Software WebGL detection (strictly via renderer string)
    this.isSoftwareGl = (() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    // 2. Renderer
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);

    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    // 3. Scene, Sky & Horizon-Matched Fog
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x8bc5e6);
    this.scene.fog = new THREE.FogExp2(0x8ec5e4, 0.0034);

    // Mandatory studio environment reflection for PBR metals & optics
    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();

    // 4. Camera
    const aspect = (container.clientWidth || window.innerWidth) / Math.max(1, container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(65, aspect, 0.15, 520);

    // 5. Three-Point Outdoor Daylight Rig (Warm Sun Key + Cool Sky Hemi + Subtle Rim)
    const hemi = new THREE.HemisphereLight(0x9bd3f5, 0x566942, 0.9);
    this.scene.add(hemi);

    this.sunLight = new THREE.DirectionalLight(0xfff1d0, 2.35);
    this.sunLight.position.set(60, 105, 48);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    const d = 58;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 230;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.02;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.48);
    rimLight.position.set(-65, 45, -55);
    this.scene.add(rimLight);

    // 6. Procedural Textures & Island World
    this.textures = createProceduralTexturePack(this.renderer.capabilities.getMaxAnisotropy());
    this.world = buildIslandWorld(this.textures);
    this.scene.add(this.world.root);
    this.scene.add(this.dynamicGroup);

    // 7. Clouds, Cargo Plane, Blue Safe Zone Wall
    this.buildSkyClouds();
    this.buildCargoPlane();
    this.zoneWallMesh = this.buildSafeZoneWall();
    this.scene.add(this.zoneWallMesh);

    // 8. Spawn Player Character in Lobby Showcase Pose
    this.rebuildPlayerCharacter(this.selectedOutfitId);
    this.setupLobbyPose();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.bindEvents();
    this.emitHud();
    this.clock.start();
    this.tick();
  }

  private buildSkyClouds(): void {
    const cloudMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.95,
      metalness: 0,
      transparent: true,
      opacity: 0.85,
    });
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const cloudGroup = new THREE.Group();
    const spots: Array<[number, number, number, number]> = [
      [-95, 96, -80, 1.4],
      [80, 102, -95, 1.6],
      [110, 94, 65, 1.3],
      [-105, 98, 72, 1.5],
      [12, 108, -110, 1.8],
      [-15, 104, 110, 1.4],
    ];
    for (const [cx, cy, cz, s] of spots) {
      const c = new THREE.Group();
      c.position.set(cx, cy, cz);
      const b1 = new THREE.Mesh(geo, cloudMat);
      b1.scale.set(24 * s, 4.5 * s, 12 * s);
      const b2 = new THREE.Mesh(geo, cloudMat);
      b2.scale.set(14 * s, 5.2 * s, 10 * s);
      b2.position.set(5 * s, 2.2 * s, 1.5 * s);
      c.add(b1, b2);
      cloudGroup.add(c);
    }
    this.scene.add(cloudGroup);
  }

  private buildCargoPlane(): void {
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.45, metalness: 0.65 });
    const stripeMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.4, metalness: 0.3 });
    const cockpitMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.12, metalness: 0.9 });
    const propMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.5, metalness: 0.5 });

    const fuselage = new THREE.Mesh(new THREE.BoxGeometry(3.8, 3.4, 17), bodyMat);
    const nose = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.6, 3.4), bodyMat);
    nose.position.set(0, -0.2, 9.8);
    const cockpit = new THREE.Mesh(new THREE.BoxGeometry(2.8, 1.1, 1.8), cockpitMat);
    cockpit.position.set(0, 0.85, 8.9);
    const wing = new THREE.Mesh(new THREE.BoxGeometry(23, 0.45, 3.8), bodyMat);
    wing.position.set(0, 1.2, 1.2);
    const wingStripe = new THREE.Mesh(new THREE.BoxGeometry(23.1, 0.48, 0.8), stripeMat);
    wingStripe.position.set(0, 1.2, 1.8);
    const tailV = new THREE.Mesh(new THREE.BoxGeometry(0.55, 4.8, 3.4), stripeMat);
    tailV.position.set(0, 3.2, -7.2);
    const tailH = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.4, 2.2), bodyMat);
    tailH.position.set(0, 1.2, -7.4);

    this.planeGroup.add(fuselage, nose, cockpit, wing, wingStripe, tailV, tailH);

    // Twin engine pods & spinning propellers
    for (const ex of [-5.2, 5.2]) {
      const pod = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.2, 3.4), bodyMat);
      pod.position.set(ex, 0.7, 2.8);
      const blade = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.28, 0.14), propMat);
      blade.position.set(ex, 0.7, 4.65);
      this.planeProps.push(blade);
      this.planeGroup.add(pod, blade);
    }

    this.planeGroup.visible = false;
    this.scene.add(this.planeGroup);
  }

  private buildSafeZoneWall(): THREE.Mesh {
    const geo = new THREE.CylinderGeometry(1, 1, 140, 48, 1, true);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = 60;
    mesh.visible = false;
    return mesh;
  }

  private rebuildPlayerCharacter(outfitId: string): void {
    this.selectedOutfitId = outfitId;
    const preset = OUTFIT_PRESETS.find((o) => o.id === outfitId) ?? OUTFIT_PRESETS[0];
    if (this.playerChar) {
      this.scene.remove(this.playerChar.root);
      this.playerChar.dispose();
    }
    this.playerChar = new RobloxCharacter('player', preset, this.textures);
    this.playerChar.setWeapon(this.getActiveWeaponId());
    this.playerChar.setArmorVisuals(this.helmetLevel, this.vestLevel);
    this.playerChar.root.position.set(this.playerX, this.playerY, this.playerZ);
    this.scene.add(this.playerChar.root);
  }

  private setupLobbyPose(): void {
    this.phase = 'lobby';
    this.zoneWallMesh.visible = false;
    this.planeGroup.visible = false;
    this.audio.setSkydivingWind(false);
    this.playerX = 7.5;
    this.playerZ = 9.5;
    this.playerY = groundHeightAt(this.playerX, this.playerZ);
    this.playerYaw = 0.45;
    this.playerChar.root.visible = true;
    this.playerChar.root.position.set(this.playerX, this.playerY, this.playerZ);
    this.playerChar.root.rotation.y = this.playerYaw;
    this.playerChar.setWeapon('ak47');
    this.playerChar.setArmorVisuals(0, 1);
  }

  // --- Public UI Controls ---

  public selectOutfit(outfitId: string): void {
    this.audio.unlock();
    this.audio.playPickup();
    this.rebuildPlayerCharacter(outfitId);
    if (this.phase === 'lobby') {
      this.playerChar.setWeapon('ak47');
      this.playerChar.root.rotation.y = this.playerYaw;
    }
    this.emitHud();
  }

  public setFighterCount(count: 12 | 20): void {
    this.fighterCount = count;
    this.emitHud();
  }

  public toggleMute(): void {
    this.audio.unlock();
    this.audio.toggleMute();
    this.emitHud();
  }

  public startMatch(): void {
    this.audio.unlock();
    this.clearDynamicEntities();

    this.matchTime = 0;
    this.playerHp = 100;
    this.playerMaxHp = 100;
    this.playerArmor = 40;
    this.helmetLevel = 0;
    this.vestLevel = 1;
    this.isCrouching = false;
    this.isSprinting = false;
    this.isAiming = false;
    this.parachuteOpen = false;
    this.reloadTimer = 0;
    this.healTimer = 0;
    this.fireCooldown = 0;
    this.medkits = 2;
    this.glooCount = 3;
    this.kills = 0;
    this.damageDealt = 0;
    this.headshots = 0;
    this.placement = this.fighterCount;
    this.eliminatedBy = '';
    this.killFeed = [];
    this.damagePopups = [];
    this.hitmarkerAlpha = 0;
    this.takingDamageAlpha = 0;

    // Starting loadout: USP pistol + empty slots ready to loot (plus auto-loot!)
    this.slots = [null, null, { weaponId: 'usp', ammoInMag: 12, reserveAmmo: 48 }];
    this.activeSlot = 2;
    this.playerChar.setWeapon('usp');
    this.playerChar.setArmorVisuals(this.helmetLevel, this.vestLevel);

    // Randomize Cargo Plane flight path across the island
    const angle = Math.random() * Math.PI * 2;
    const perpOffset = (Math.random() - 0.5) * 32;
    const dx = Math.cos(angle);
    const dz = Math.sin(angle);
    this.planeStart.set(-dx * 150 - dz * perpOffset, 84, -dz * 150 + dx * perpOffset);
    this.planeEnd.set(dx * 150 - dz * perpOffset, 84, dz * 150 + dx * perpOffset);
    this.planeProgress = 0.08;
    this.planeGroup.visible = true;
    this.playerChar.root.visible = false;

    // Initialize Safe Zone
    this.zoneStageIndex = 0;
    this.zoneShrinking = false;
    this.zoneTimer = ZONE_STAGES[0].waitTime;
    this.currentZoneX = 0;
    this.currentZoneZ = 0;
    this.currentZoneRadius = 152;
    this.startZoneX = 0;
    this.startZoneZ = 0;
    this.startZoneRadius = 152;
    const zAngle = Math.random() * Math.PI * 2;
    const zDist = Math.random() * 28;
    this.nextZoneX = Math.cos(zAngle) * zDist;
    this.nextZoneZ = Math.sin(zAngle) * zDist;
    this.nextZoneRadius = ZONE_STAGES[0].radius;
    this.zoneWallMesh.visible = true;
    this.airdropTimer = 34;

    // Spawn island loot & AI bots
    this.spawnInitialLoot();
    this.spawnBots(this.fighterCount - 1);

    this.phase = 'plane';
    this.showAnnouncement('CARGO PLANE OVER BERMUDA — PRESS SPACE TO EJECT', 4.5);
    this.audio.setSkydivingWind(true, 0.14);
    this.requestPointerLock();
    this.emitHud();
  }

  public ejectFromPlane(): void {
    if (this.phase !== 'plane') return;
    this.audio.unlock();
    this.phase = 'skydive';
    this.parachuteOpen = false;
    this.playerX = this.planeGroup.position.x;
    this.playerY = this.planeGroup.position.y - 3.5;
    this.playerZ = this.planeGroup.position.z;
    this.playerVy = -14;
    this.playerChar.root.visible = true;
    this.playerChar.root.position.set(this.playerX, this.playerY, this.playerZ);
    this.audio.setSkydivingWind(true, 0.26);
    this.showAnnouncement('STEER WITH WASD — PARACHUTE AUTO-DEPLOYS', 3.0);
    this.emitHud();
  }

  public resumeGame(): void {
    this.audio.unlock();
    if (this.phase === 'paused') {
      this.phase = 'playing';
      this.requestPointerLock();
      this.emitHud();
    }
  }

  public returnToLobby(): void {
    this.exitPointerLock();
    this.clearDynamicEntities();
    this.setupLobbyPose();
    this.emitHud();
  }

  public requestPointerLock(): void {
    if (document.pointerLockElement !== this.renderer.domElement) {
      this.renderer.domElement.requestPointerLock?.();
    }
  }

  private exitPointerLock(): void {
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
  }

  private showAnnouncement(text: string, duration = 3.0): void {
    this.announcement = text;
    this.announcementTimer = duration;
  }

  private clearDynamicEntities(): void {
    this.bots.forEach((b) => {
      this.dynamicGroup.remove(b.character.root);
      b.character.dispose();
    });
    this.bots = [];

    this.lootItems.forEach((l) => this.dynamicGroup.remove(l.group));
    this.lootItems = [];

    this.glooWalls.forEach((g) => {
      this.dynamicGroup.remove(g.mesh);
      g.mesh.geometry.dispose();
      const idx = this.world.colliders.indexOf(g.collider);
      if (idx >= 0) this.world.colliders.splice(idx, 1);
      const sIdx = this.world.shootableMeshes.indexOf(g.mesh);
      if (sIdx >= 0) this.world.shootableMeshes.splice(sIdx, 1);
    });
    this.glooWalls = [];

    this.tracers.forEach((t) => {
      this.dynamicGroup.remove(t.line);
      t.line.geometry.dispose();
    });
    this.tracers = [];

    this.particles.forEach((p) => {
      this.dynamicGroup.remove(p.mesh);
      (p.mesh.material as THREE.Material).dispose();
    });
    this.particles = [];
  }

  // --- Loot Spawning ---

  private spawnInitialLoot(): void {
    const weaponPool: WeaponId[] = ['ak47', 'm4a1', 'mp40', 'm1887', 'ak47', 'm4a1', 'mp40', 'awm'];
    // Spawn at all landmark loot points + extra scattered outdoor spots
    const points = [...this.world.lootSpawnPoints];
    for (let i = 0; i < 24; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 14 + Math.random() * 105;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const y = groundHeightAt(x, z);
      if (y > 0.8) {
        points.push(new THREE.Vector3(x, y, z));
      }
    }

    points.forEach((pt, idx) => {
      const roll = idx % 10;
      if (roll < 5) {
        const w = weaponPool[idx % weaponPool.length];
        this.createLootItem('weapon', pt.x, pt.z, w);
      } else if (roll === 5 || roll === 6) {
        this.createLootItem('medkit', pt.x, pt.z);
      } else if (roll === 7) {
        this.createLootItem('gloo', pt.x, pt.z);
      } else if (roll === 8) {
        this.createLootItem('armor', pt.x, pt.z, undefined, (idx % 3) + 1);
      } else {
        this.createLootItem('helmet', pt.x, pt.z, undefined, (idx % 3) + 1);
      }
    });
  }

  private createLootItem(
    kind: LootKind,
    x: number,
    z: number,
    weaponId?: WeaponId,
    level = 1,
    fromSky = false
  ): LootEntity {
    const gy = groundHeightAt(x, z);
    const y = fromSky ? gy + 58 : gy;
    const group = new THREE.Group();
    group.position.set(x, y, z);

    let ringColor = 0xf59e0b;
    let label = 'Loot';

    if (kind === 'weapon' && weaponId) {
      const spec = WEAPONS[weaponId];
      ringColor = new THREE.Color(spec.accentColor).getHex();
      label = `${spec.name} (${spec.category})`;
      const gunCrate = new THREE.Mesh(
        new THREE.BoxGeometry(0.95, 0.28, 0.34),
        new THREE.MeshStandardMaterial({ color: 0x27272a, roughness: 0.4, metalness: 0.75 })
      );
      gunCrate.position.y = 0.42;
      const stripe = new THREE.Mesh(
        new THREE.BoxGeometry(0.98, 0.08, 0.36),
        new THREE.MeshStandardMaterial({ color: ringColor, emissive: ringColor, emissiveIntensity: 0.45 })
      );
      stripe.position.y = 0.45;
      group.add(gunCrate, stripe);
    } else if (kind === 'medkit') {
      ringColor = 0x10b981;
      label = 'Medkit (+75 HP)';
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(0.55, 0.38, 0.4),
        new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 })
      );
      box.position.y = 0.38;
      const cross = new THREE.Mesh(
        new THREE.BoxGeometry(0.24, 0.08, 0.42),
        new THREE.MeshStandardMaterial({ color: 0x10b981, emissive: 0x10b981, emissiveIntensity: 0.4 })
      );
      cross.position.y = 0.38;
      group.add(box, cross);
    } else if (kind === 'gloo') {
      ringColor = 0x38bdf8;
      label = 'Gloo Wall x2';
      const cyl = new THREE.Mesh(
        new THREE.CylinderGeometry(0.22, 0.24, 0.52, 10),
        new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.25, metalness: 0.65 })
      );
      cyl.position.y = 0.42;
      group.add(cyl);
    } else if (kind === 'armor' || kind === 'helmet') {
      ringColor = 0xa855f7;
      label = kind === 'armor' ? `Tactical Vest Lv.${level}` : `Combat Helmet Lv.${level}`;
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.52, 0.46, 0.42),
        new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.5, metalness: 0.45 })
      );
      mesh.position.y = 0.42;
      group.add(mesh);
    } else if (kind === 'airdrop') {
      ringColor = 0xef4444;
      label = 'SUPPLY AIRDROP (AWM + LV.3 GEAR)';
      const crate = new THREE.Mesh(
        new THREE.BoxGeometry(1.65, 1.5, 1.65),
        new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.45, metalness: 0.4 })
      );
      crate.position.y = 0.78;
      crate.castShadow = true;
      const cap = new THREE.Mesh(
        new THREE.BoxGeometry(1.72, 0.35, 1.72),
        new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.4, metalness: 0.5 })
      );
      cap.position.y = 1.5;
      group.add(crate, cap);

      // Tall red smoke beacon
      const smoke = new THREE.Mesh(
        new THREE.CylinderGeometry(0.32, 0.75, 42, 10, 1, true),
        new THREE.MeshBasicMaterial({
          color: 0xef4444,
          transparent: true,
          opacity: 0.26,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      smoke.position.y = 22;
      group.add(smoke);
      const item: LootEntity = {
        id: `loot_${this.nextId++}`,
        kind,
        weaponId: 'awm',
        level: 3,
        label,
        x,
        y,
        z,
        group,
        falling: fromSky,
        smokeMesh: smoke,
        collected: false,
      };
      this.dynamicGroup.add(group);
      this.lootItems.push(item);
      return item;
    } else if (kind === 'deathbox') {
      ringColor = 0xfbbf24;
      label = `Loot Box (${weaponId ? WEAPONS[weaponId].name : 'Supplies'})`;
      const crate = new THREE.Mesh(
        new THREE.BoxGeometry(0.9, 0.6, 0.7),
        new THREE.MeshStandardMaterial({ color: 0x78350f, map: this.textures.woodPlanks, roughness: 0.75 })
      );
      crate.position.y = 0.32;
      crate.castShadow = true;
      group.add(crate);
    }

    // Subtle ground highlight ring
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.48, 0.62, 18),
      new THREE.MeshBasicMaterial({
        color: ringColor,
        transparent: true,
        opacity: 0.68,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.06;
    group.add(ring);

    this.dynamicGroup.add(group);
    const entity: LootEntity = {
      id: `loot_${this.nextId++}`,
      kind,
      weaponId,
      level,
      label,
      x,
      y,
      z,
      group,
      falling: fromSky,
      collected: false,
    };
    this.lootItems.push(entity);
    return entity;
  }

  // --- Bot Spawning ---

  private spawnBots(count: number): void {
    const botWeapons: WeaponId[] = ['ak47', 'm4a1', 'mp40', 'm1887', 'ak47', 'm4a1'];
    const skinTones = [0xf1c27d, 0xe0ac69, 0x8d5524, 0xf5d0a9, 0xfacc15];
    const shirtColors = [0x991b1b, 0x1e3a8a, 0x166534, 0x3f3f46, 0x9a3412, 0x4c1d95, 0x0f766e];
    const headgearPool: OutfitPreset['headgear'][] = ['visor', 'headband', 'cap', 'tactical'];
    const facePool: OutfitPreset['faceStyle'][] = ['focused', 'cool', 'fierce', 'classic'];

    for (let i = 0; i < count; i++) {
      const lm = LANDMARKS[i % LANDMARKS.length];
      const ang = Math.random() * Math.PI * 2;
      const dist = 10 + Math.random() * 44;
      const bx = THREE.MathUtils.clamp(lm.x + Math.cos(ang) * dist, -110, 110);
      const bz = THREE.MathUtils.clamp(lm.z + Math.sin(ang) * dist, -110, 110);
      const gy = groundHeightAt(bx, bz);
      const startY = Math.max(gy + 12, gy + 22 + Math.random() * 42);

      const outfit: OutfitPreset = {
        id: `bot_outfit_${i}`,
        name: BOT_NAMES[i % BOT_NAMES.length],
        role: 'Bot',
        skinColor: skinTones[i % skinTones.length],
        shirtColor: shirtColors[i % shirtColors.length],
        pantsColor: 0x1e293b,
        vestColor: 0x334155,
        accentColor: 0xf59e0b,
        hairColor: 0x18181b,
        headgear: headgearPool[i % headgearPool.length],
        faceStyle: facePool[i % facePool.length],
      };

      const id = `bot_${this.nextId++}`;
      const char = new RobloxCharacter(id, outfit, this.textures);
      const wId = botWeapons[i % botWeapons.length];
      char.setWeapon(wId);
      char.setArmorVisuals(i % 3 === 0 ? 1 : 0, 1);
      char.root.position.set(bx, startY, bz);
      this.dynamicGroup.add(char.root);

      this.bots.push({
        id,
        name: BOT_NAMES[i % BOT_NAMES.length],
        character: char,
        x: bx,
        y: startY,
        z: bz,
        vy: -8,
        yaw: Math.random() * Math.PI * 2,
        pitch: 0,
        hp: 100,
        maxHp: 100,
        armor: 35 + (i % 3) * 15,
        helmetLevel: i % 3 === 0 ? 1 : 0,
        vestLevel: 1,
        weaponId: wId,
        ammoInMag: WEAPONS[wId].magSize,
        reloadingTimer: 0,
        fireCooldown: 0.5 + Math.random() * 1.2,
        alive: true,
        skydiving: false,
        parachuting: true,
        glooWalls: 1 + (i % 2),
        glooCooldown: 0,
        medkits: 1,
        healingTimer: 0,
        targetX: bx,
        targetZ: bz,
        aiThinkTimer: 1 + Math.random() * 2,
        strafeDir: Math.random() < 0.5 ? -1 : 1,
        lastFireBlipTime: -10,
        deathTimer: 0,
      });
    }
  }

  // --- Input Handling ---

  private bindEvents(): void {
    window.addEventListener('resize', this.onResize);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('wheel', this.onWheel, { passive: true });
    window.addEventListener('contextmenu', this.onContextMenu);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLost);
    this.renderer.domElement.addEventListener('touchstart', this.onTouchStart, { passive: true });
    this.renderer.domElement.addEventListener('touchmove', this.onTouchMove, { passive: true });
    this.renderer.domElement.addEventListener('touchend', this.onTouchEnd, { passive: true });
  }

  private unbindEvents(): void {
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('contextmenu', this.onContextMenu);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLost);
    this.renderer.domElement.removeEventListener('touchstart', this.onTouchStart);
    this.renderer.domElement.removeEventListener('touchmove', this.onTouchMove);
    this.renderer.domElement.removeEventListener('touchend', this.onTouchEnd);
  }

  private onContextLost = (e: Event) => {
    e.preventDefault();
  };

  private onContextMenu = (e: MouseEvent) => {
    if (this.phase === 'playing' || this.phase === 'skydive' || this.phase === 'plane') {
      e.preventDefault();
    }
  };

  private onPointerLockChange = () => {
    this.pointerLocked = document.pointerLockElement === this.renderer.domElement;
    if (!this.pointerLocked && this.phase === 'playing') {
      this.mouseDownLeft = false;
      this.mouseDownRight = false;
      this.isAiming = false;
    }
    this.emitHud();
  };

  private onResize = () => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
  };

  private onKeyDown = (e: KeyboardEvent) => {
    const code = e.code;
    this.audio.unlock();

    if (
      this.phase === 'playing' ||
      this.phase === 'skydive' ||
      this.phase === 'plane'
    ) {
      if (
        code === 'Space' ||
        code === 'ArrowUp' ||
        code === 'ArrowDown' ||
        code === 'ArrowLeft' ||
        code === 'ArrowRight'
      ) {
        e.preventDefault();
      }
    }

    this.keys.add(code);

    if (code === 'KeyM') {
      this.toggleMute();
      return;
    }

    if (this.phase === 'lobby' && code === 'Enter') {
      this.startMatch();
      return;
    }

    if (this.phase === 'plane' && (code === 'Space' || code === 'Enter')) {
      this.ejectFromPlane();
      return;
    }

    if (this.phase === 'skydive' && code === 'Space' && !this.parachuteOpen) {
      this.openPlayerParachute();
      return;
    }

    if (code === 'KeyP') {
      if (this.phase === 'playing') {
        this.phase = 'paused';
        this.exitPointerLock();
        this.emitHud();
      } else if (this.phase === 'paused') {
        this.resumeGame();
      }
      return;
    }

    if (this.phase !== 'playing') return;

    if (code === 'KeyF' || code === 'KeyJ' || code === 'Enter') {
      this.tryPlayerShoot();
    } else if (code === 'KeyC') {
      this.isCrouching = !this.isCrouching;
    } else if (code === 'Space' && this.isGrounded) {
      this.playerVy = 8.4;
      this.isGrounded = false;
      this.isCrouching = false;
      this.healTimer = 0;
      this.audio.playJump(false);
    } else if (code === 'Digit1') {
      this.switchWeaponSlot(0);
    } else if (code === 'Digit2') {
      this.switchWeaponSlot(1);
    } else if (code === 'Digit3') {
      this.switchWeaponSlot(2);
    } else if (code === 'KeyR') {
      this.startReload();
    } else if (code === 'KeyG' || code === 'Digit5') {
      this.deployPlayerGlooWall();
    } else if (code === 'KeyH' || code === 'Digit4') {
      this.startHeal();
    } else if (code === 'KeyE') {
      this.tryPickupNearestLoot(true);
    } else if (code === 'KeyV' || code === 'KeyK') {
      this.isAiming = !this.isAiming;
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private onMouseMove = (e: MouseEvent) => {
    if (this.phase !== 'playing' && this.phase !== 'skydive' && this.phase !== 'plane') return;
    if (!this.pointerLocked) return;
    const sens = this.isAiming && WEAPONS[this.getActiveWeaponId()].isSniperScope ? 0.00095 : this.isAiming ? 0.0016 : 0.0023;
    this.playerYaw -= e.movementX * sens;
    this.playerPitch = THREE.MathUtils.clamp(this.playerPitch - e.movementY * sens, -0.95, 0.85);
  };

  private onMouseDown = (e: MouseEvent) => {
    if (this.phase !== 'playing' && this.phase !== 'skydive' && this.phase !== 'plane') return;
    // Ignore clicks on UI buttons
    if ((e.target as HTMLElement)?.closest('button')) return;

    this.audio.unlock();
    if (!this.pointerLocked) {
      this.requestPointerLock();
      return;
    }
    if (e.button === 0) {
      this.mouseDownLeft = true;
      if (this.phase === 'playing') {
        this.tryPlayerShoot();
      }
    } else if (e.button === 2) {
      this.mouseDownRight = true;
      this.isAiming = true;
    }
  };

  private onMouseUp = (e: MouseEvent) => {
    if (e.button === 0) this.mouseDownLeft = false;
    if (e.button === 2) {
      this.mouseDownRight = false;
      this.isAiming = false;
    }
  };

  private onWheel = (e: WheelEvent) => {
    if (this.phase !== 'playing') return;
    const dir = e.deltaY > 0 ? 1 : -1;
    for (let step = 1; step <= 3; step++) {
      const next = (this.activeSlot + dir * step + 3) % 3;
      if (this.slots[next]) {
        this.switchWeaponSlot(next);
        break;
      }
    }
  };

  private onTouchStart = (e: TouchEvent) => {
    if (this.phase !== 'playing' && this.phase !== 'skydive') return;
    if (e.touches.length === 1) {
      this.touchDragActive = true;
      this.lastTouchX = e.touches[0].clientX;
      this.lastTouchY = e.touches[0].clientY;
    }
  };

  private onTouchMove = (e: TouchEvent) => {
    if (!this.touchDragActive || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - this.lastTouchX;
    const dy = e.touches[0].clientY - this.lastTouchY;
    this.lastTouchX = e.touches[0].clientX;
    this.lastTouchY = e.touches[0].clientY;
    this.playerYaw -= dx * 0.0045;
    this.playerPitch = THREE.MathUtils.clamp(this.playerPitch - dy * 0.004, -0.9, 0.8);
  };

  private onTouchEnd = () => {
    this.touchDragActive = false;
  };

  // --- Player Weapons, Gloo Walls, Healing, Looting ---

  private getActiveSlotState(): WeaponSlotState {
    return this.slots[this.activeSlot] ?? this.slots[2]!;
  }

  private getActiveWeaponId(): WeaponId {
    return this.getActiveSlotState().weaponId;
  }

  public switchWeaponSlot(slotIdx: number): void {
    if (slotIdx < 0 || slotIdx > 2 || !this.slots[slotIdx] || slotIdx === this.activeSlot) return;
    this.activeSlot = slotIdx;
    this.reloadTimer = 0;
    this.healTimer = 0;
    this.isAiming = false;
    this.playerChar.setWeapon(this.slots[slotIdx]!.weaponId);
    this.audio.playPickup();
    this.emitHud();
  }

  public startReload(): void {
    if (this.phase !== 'playing' || this.reloadTimer > 0) return;
    const slot = this.getActiveSlotState();
    const spec = WEAPONS[slot.weaponId];
    if (slot.ammoInMag >= spec.magSize || slot.reserveAmmo <= 0) return;
    this.reloadDuration = spec.reloadTime;
    this.reloadTimer = spec.reloadTime;
    this.healTimer = 0;
    this.isAiming = false;
    this.audio.playReload('start');
  }

  public startHeal(): void {
    if (this.phase !== 'playing' || this.healTimer > 0 || this.medkits <= 0 || this.playerHp >= this.playerMaxHp) return;
    this.healTimer = this.healDuration;
    this.reloadTimer = 0;
    this.isAiming = false;
    this.showAnnouncement('USING MEDKIT...', 2.2);
  }

  public deployPlayerGlooWall(): void {
    if (this.phase !== 'playing' || this.glooCount <= 0) return;
    const dist = 3.2;
    const gx = this.playerX - Math.sin(this.playerYaw) * dist;
    const gz = this.playerZ - Math.cos(this.playerYaw) * dist;
    this.spawnGlooWall(gx, gz, this.playerYaw);
    this.glooCount -= 1;
    this.audio.playGlooWall(false);
    this.emitHud();
  }

  private spawnGlooWall(x: number, z: number, yaw: number): void {
    const gy = groundHeightAt(x, z);
    // Curved segmented Free Fire gloo wall barrier
    const geo = new THREE.BoxGeometry(3.8, 2.55, 0.42);
    const mat = new THREE.MeshStandardMaterial({
      map: this.textures.glooShield,
      roughness: 0.25,
      metalness: 0.35,
      emissive: 0x0284c7,
      emissiveIntensity: 0.18,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, gy + 1.25, z);
    mesh.rotation.y = yaw;
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    const id = `gloo_${this.nextId++}`;
    mesh.userData = { glooId: id };
    this.dynamicGroup.add(mesh);
    this.world.shootableMeshes.push(mesh);

    // Axis-aligned bounding footprint for collision sliding
    const cos = Math.abs(Math.cos(yaw));
    const sin = Math.abs(Math.sin(yaw));
    const halfX = cos * 1.9 + sin * 0.28;
    const halfZ = sin * 1.9 + cos * 0.28;
    const collider: ColliderBox = {
      id,
      minX: x - halfX,
      maxX: x + halfX,
      minY: gy,
      maxY: gy + 2.6,
      minZ: z - halfZ,
      maxZ: z + halfZ,
      isGloo: true,
    };
    this.world.colliders.push(collider);

    this.glooWalls.push({
      id,
      mesh,
      collider,
      hp: 260,
      maxHp: 260,
      x,
      z,
    });
  }

  private damageGlooWall(glooId: string, damage: number): void {
    const idx = this.glooWalls.findIndex((g) => g.id === glooId);
    if (idx < 0) return;
    const wall = this.glooWalls[idx];
    wall.hp -= damage;
    if (wall.hp <= 0) {
      this.spawnBlockBurst(wall.mesh.position, 0x38bdf8, 12);
      this.audio.playGlooWall(true);
      this.dynamicGroup.remove(wall.mesh);
      wall.mesh.geometry.dispose();
      (wall.mesh.material as THREE.Material).dispose();
      const cIdx = this.world.colliders.indexOf(wall.collider);
      if (cIdx >= 0) this.world.colliders.splice(cIdx, 1);
      const sIdx = this.world.shootableMeshes.indexOf(wall.mesh);
      if (sIdx >= 0) this.world.shootableMeshes.splice(sIdx, 1);
      this.glooWalls.splice(idx, 1);
    } else {
      const ratio = wall.hp / wall.maxHp;
      (wall.mesh.material as THREE.MeshStandardMaterial).opacity = 0.55 + ratio * 0.45;
      (wall.mesh.material as THREE.MeshStandardMaterial).transparent = ratio < 0.7;
    }
  }

  private tryPickupNearestLoot(manual: boolean): string | null {
    let nearest: LootEntity | null = null;
    let bestDist = 3.2;

    for (const item of this.lootItems) {
      if (item.collected || item.falling) continue;
      const d = Math.hypot(item.x - this.playerX, item.z - this.playerZ);
      if (d < bestDist) {
        bestDist = d;
        nearest = item;
      }
    }

    if (!nearest) return null;

    // Free Fire smart auto-loot for supplies, upgrades, and empty weapon slots
    const shouldAutoGrab =
      !manual &&
      bestDist < 2.25 &&
      (nearest.kind === 'medkit' ||
        nearest.kind === 'gloo' ||
        nearest.kind === 'airdrop' ||
        nearest.kind === 'deathbox' ||
        (nearest.kind === 'armor' && (nearest.level ?? 1) > this.vestLevel) ||
        (nearest.kind === 'helmet' && (nearest.level ?? 1) > this.helmetLevel) ||
        (nearest.kind === 'weapon' && (!this.slots[0] || !this.slots[1])));

    if (manual || shouldAutoGrab) {
      this.collectLoot(nearest);
      return null;
    }
    return `[E] Pick up ${nearest.label}`;
  }

  private collectLoot(item: LootEntity): void {
    item.collected = true;
    this.dynamicGroup.remove(item.group);
    this.audio.playPickup();

    if (item.kind === 'medkit') {
      this.medkits = Math.min(6, this.medkits + 1);
    } else if (item.kind === 'gloo') {
      this.glooCount = Math.min(8, this.glooCount + 2);
    } else if (item.kind === 'armor') {
      const lv = item.level ?? 1;
      this.vestLevel = Math.max(this.vestLevel, lv);
      this.playerArmor = Math.min(this.playerMaxArmor, Math.max(this.playerArmor, 40 + lv * 20));
      this.playerChar.setArmorVisuals(this.helmetLevel, this.vestLevel);
    } else if (item.kind === 'helmet') {
      this.helmetLevel = Math.max(this.helmetLevel, item.level ?? 1);
      this.playerChar.setArmorVisuals(this.helmetLevel, this.vestLevel);
    } else if (item.kind === 'weapon' && item.weaponId) {
      this.equipLootWeapon(item.weaponId);
    } else if (item.kind === 'airdrop') {
      this.equipLootWeapon('awm');
      this.vestLevel = 3;
      this.helmetLevel = 3;
      this.playerArmor = 100;
      this.medkits = Math.min(6, this.medkits + 2);
      this.glooCount = Math.min(8, this.glooCount + 3);
      this.playerChar.setArmorVisuals(3, 3);
      this.showAnnouncement('AIRDROP LOOTED — AWM & LV.3 ARMOR EQUIPPED!', 3.2);
    } else if (item.kind === 'deathbox') {
      if (item.weaponId && (!this.slots[0] || !this.slots[1])) {
        this.equipLootWeapon(item.weaponId);
      } else {
        // Refill reserve ammo on current weapon
        const slot = this.getActiveSlotState();
        slot.reserveAmmo += WEAPONS[slot.weaponId].magSize * 2;
      }
      this.medkits = Math.min(6, this.medkits + 1);
      this.glooCount = Math.min(8, this.glooCount + 1);
      this.playerArmor = Math.min(this.playerMaxArmor, this.playerArmor + 25);
    }
  }

  private equipLootWeapon(weaponId: WeaponId): void {
    const spec = WEAPONS[weaponId];
    // If already carrying this weapon, top off ammo
    for (let i = 0; i < 2; i++) {
      if (this.slots[i]?.weaponId === weaponId) {
        this.slots[i]!.reserveAmmo += spec.magSize * 2;
        return;
      }
    }
    const newSlot: WeaponSlotState = {
      weaponId,
      ammoInMag: spec.magSize,
      reserveAmmo: spec.magSize * 3,
    };
    if (!this.slots[0]) {
      this.slots[0] = newSlot;
      this.activeSlot = 0;
    } else if (!this.slots[1]) {
      this.slots[1] = newSlot;
      this.activeSlot = 1;
    } else {
      const replaceIdx = this.activeSlot < 2 ? this.activeSlot : 0;
      this.slots[replaceIdx] = newSlot;
      this.activeSlot = replaceIdx;
    }
    this.reloadTimer = 0;
    this.playerChar.setWeapon(weaponId);
  }

  // --- Shooting & Ballistics ---

  private tryPlayerShoot(): void {
    if (this.fireCooldown > 0 || this.reloadTimer > 0) return;
    const slot = this.getActiveSlotState();
    const spec = WEAPONS[slot.weaponId];

    if (slot.ammoInMag <= 0) {
      this.startReload();
      return;
    }

    this.healTimer = 0;
    slot.ammoInMag -= 1;
    this.fireCooldown = 1 / spec.fireRate;
    this.playerChar.triggerFireVisual();
    this.audio.playGunshot(spec.id, 0);

    // Recoil kick & crosshair bloom
    this.playerPitch = THREE.MathUtils.clamp(this.playerPitch + spec.recoilPitch * (this.isAiming ? 0.65 : 1.0), -0.95, 0.85);
    this.spreadBloom = Math.min(0.06, this.spreadBloom + spec.recoilPitch * 0.9);
    this.screenShake = Math.min(0.18, this.screenShake + spec.recoilPitch * 2.2);

    // Collect shootable bot hit meshes + world meshes
    const targets: THREE.Object3D[] = [...this.world.shootableMeshes];
    for (const b of this.bots) {
      if (b.alive) {
        for (const hm of b.character.hitMeshes) targets.push(hm);
      }
    }

    const muzzlePos = this.playerChar.getMuzzleWorldPosition(_v3).clone();

    for (let p = 0; p < spec.pellets; p++) {
      // Aim through screen center with weapon spread
      const baseSpread = this.isAiming ? spec.spreadAds : spec.spreadHip + this.spreadBloom;
      const sx = (Math.random() - 0.5) * 2 * baseSpread;
      const sy = (Math.random() - 0.5) * 2 * baseSpread;

      _raycaster.setFromCamera(_ndcCenter, this.camera);
      _raycaster.ray.direction.x += sx;
      _raycaster.ray.direction.y += sy;
      _raycaster.ray.direction.z += (Math.random() - 0.5) * baseSpread * 0.5;
      _raycaster.ray.direction.normalize();
      _raycaster.far = spec.range;

      // Ignore hits behind the player (between camera and character)
      const hits = _raycaster.intersectObjects(targets, false);
      const camToPlayerDist = _camPos.distanceTo(this.playerChar.root.position) - 0.5;
      const validHit = hits.find((h) => h.distance > Math.max(0.6, camToPlayerDist));

      const endPoint = validHit
        ? validHit.point.clone()
        : _raycaster.ray.origin.clone().addScaledVector(_raycaster.ray.direction, spec.range);

      this.spawnTracer(muzzlePos, endPoint);

      if (validHit) {
        const obj = validHit.object;
        if (obj.userData.glooId) {
          this.damageGlooWall(obj.userData.glooId, spec.damage);
          this.spawnBlockBurst(validHit.point, 0x7dd3fc, 4);
        } else if (obj.userData.entityId && obj.userData.entityId !== 'player') {
          const isHead = obj.userData.hitPart === 'head';
          this.applyDamageToBot(obj.userData.entityId, spec.damage, isHead, 'YOU', spec.name, validHit.point);
        } else {
          // Environment spark
          this.spawnBlockBurst(validHit.point, 0xfef08a, 3);
        }
      }
    }

    if (slot.ammoInMag === 0 && slot.reserveAmmo > 0) {
      this.startReload();
    }
  }

  private applyDamageToBot(
    botId: string,
    baseDamage: number,
    isHeadshot: boolean,
    killerName: string,
    weaponName: string,
    hitPoint: THREE.Vector3
  ): void {
    const bot = this.bots.find((b) => b.id === botId);
    if (!bot || !bot.alive) return;

    const spec = Object.values(WEAPONS).find((w) => w.name === weaponName);
    let dmg = baseDamage;
    if (isHeadshot) {
      const helmReduction = bot.helmetLevel * 0.12;
      dmg = Math.round(baseDamage * (spec?.headshotMult ?? 2.2) * (1 - helmReduction));
    } else if (bot.armor > 0) {
      const absorb = Math.min(bot.armor, Math.round(dmg * 0.35));
      bot.armor -= absorb;
      dmg -= absorb;
    }

    bot.hp -= dmg;
    bot.character.triggerHitFlash();
    this.spawnBlockBurst(hitPoint, isHeadshot ? 0xef4444 : 0xfbbf24, isHeadshot ? 8 : 4);

    const killed = bot.hp <= 0;

    if (killerName === 'YOU') {
      this.damageDealt += dmg;
      if (isHeadshot) this.headshots += 1;
      this.hitmarkerType = killed ? 'kill' : isHeadshot ? 'head' : 'body';
      this.hitmarkerAlpha = 1.0;
      this.audio.playHitmarker(isHeadshot, killed);

      // Floating 3D-projected damage popup
      this.damagePopups.push({
        id: this.nextId++,
        amount: dmg,
        headshot: isHeadshot,
        screenX: 0.5,
        screenY: 0.5,
        createdAt: performance.now(),
        worldPos: hitPoint.clone().add(new THREE.Vector3(0, 0.35, 0)),
      });
    }

    // Reactive bot gloo wall defense when hurt!
    if (!killed && bot.glooWalls > 0 && bot.glooCooldown <= 0 && bot.hp < 65) {
      const awayYaw = Math.atan2(bot.x - this.playerX, bot.z - this.playerZ);
      const gx = bot.x - Math.sin(awayYaw) * 2.6;
      const gz = bot.z - Math.cos(awayYaw) * 2.6;
      this.spawnGlooWall(gx, gz, awayYaw);
      bot.glooWalls -= 1;
      bot.glooCooldown = 8;
    }

    if (killed) {
      bot.alive = false;
      bot.hp = 0;
      bot.deathTimer = 4.5;
      // Classic Roblox-style block scatter + Free Fire Death Loot Box!
      this.spawnBlockBurst(new THREE.Vector3(bot.x, bot.y + 1.0, bot.z), 0xf59e0b, 14);
      this.createLootItem('deathbox', bot.x, bot.z, bot.weaponId);

      if (killerName === 'YOU') {
        this.kills += 1;
      }

      this.pushKillFeed(killerName, bot.name, weaponName, isHeadshot);
      this.checkVictoryCondition();
    }
  }

  private applyDamageToPlayer(damage: number, sourceName: string, weaponName: string, isStorm = false): void {
    if (this.phase !== 'playing') return;
    let dmg = damage;
    if (!isStorm && this.playerArmor > 0) {
      const absorb = Math.min(this.playerArmor, Math.round(dmg * 0.42));
      this.playerArmor -= absorb;
      dmg -= absorb;
    }
    this.playerHp = Math.max(0, this.playerHp - dmg);
    this.takingDamageAlpha = Math.min(1, this.takingDamageAlpha + (isStorm ? 0.35 : 0.72));
    if (!isStorm) {
      this.screenShake = Math.min(0.18, this.screenShake + 0.08);
      this.audio.playDamageTaken();
    }

    if (this.playerHp <= 0) {
      this.phase = 'eliminated';
      this.eliminatedBy = sourceName;
      this.placement = this.getAliveCount();
      this.pushKillFeed(sourceName, 'YOU', weaponName, false);
      this.exitPointerLock();
      this.audio.setSkydivingWind(false);
      this.emitHud();
    }
  }

  private pushKillFeed(killer: string, victim: string, weapon: string, headshot: boolean): void {
    this.killFeed.unshift({
      id: this.nextId++,
      killer,
      victim,
      weapon,
      headshot,
      isPlayerInvolved: killer === 'YOU' || victim === 'YOU',
      timestamp: performance.now(),
    });
    if (this.killFeed.length > 4) {
      this.killFeed.pop();
    }
  }

  private getAliveCount(): number {
    let alive = this.phase === 'eliminated' ? 0 : 1;
    for (const b of this.bots) {
      if (b.alive) alive++;
    }
    return alive;
  }

  private checkVictoryCondition(): void {
    if (this.phase !== 'playing') return;
    const botsAlive = this.bots.filter((b) => b.alive).length;
    if (botsAlive === 0) {
      this.phase = 'victory';
      this.placement = 1;
      this.exitPointerLock();
      this.audio.playBooyahFanfare();
      this.showAnnouncement('BOOYAH! LAST OPERATIVE STANDING', 6.0);
      this.emitHud();
    }
  }

  // --- Visual FX: Tracers & Block Particles ---

  private spawnTracer(start: THREE.Vector3, end: THREE.Vector3): void {
    const geo = new THREE.BufferGeometry().setFromPoints([start, end]);
    const line = new THREE.Line(geo, this.sharedTracerMat);
    this.dynamicGroup.add(line);
    this.tracers.push({ line, life: 0.065, maxLife: 0.065 });
  }

  private spawnBlockBurst(origin: THREE.Vector3, colorHex: number, count: number): void {
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.5, metalness: 0.2 });
      const mesh = new THREE.Mesh(this.sharedParticleGeo, mat);
      mesh.position.copy(origin);
      const scale = 0.65 + Math.random() * 0.9;
      mesh.scale.set(scale, scale, scale);
      this.dynamicGroup.add(mesh);
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * 6.5,
          2.2 + Math.random() * 4.5,
          (Math.random() - 0.5) * 6.5
        ),
        life: 0.45 + Math.random() * 0.35,
        maxLife: 0.8,
      });
    }
  }

  // --- Collision Resolution ---

  private resolveHorizontalCollisions(x: number, y: number, z: number, radius: number): { x: number; z: number } {
    let rx = x;
    let rz = z;

    // Keep within island coast boundary
    const dist = Math.hypot(rx, rz);
    if (dist > WORLD_PLAYABLE_RADIUS) {
      const s = WORLD_PLAYABLE_RADIUS / dist;
      rx *= s;
      rz *= s;
    }

    for (const box of this.world.colliders) {
      if (y + 1.8 < box.minY || y + 0.25 > box.maxY) continue;
      const closestX = Math.max(box.minX, Math.min(rx, box.maxX));
      const closestZ = Math.max(box.minZ, Math.min(rz, box.maxZ));
      const dx = rx - closestX;
      const dz = rz - closestZ;
      const distSq = dx * dx + dz * dz;
      if (distSq < radius * radius) {
        if (distSq > 0.00001) {
          const d = Math.sqrt(distSq);
          const push = radius - d;
          rx += (dx / d) * push;
          rz += (dz / d) * push;
        } else {
          // Inside box fallback: push out along nearest edge
          const penLeft = Math.abs(rx - box.minX);
          const penRight = Math.abs(box.maxX - rx);
          const penTop = Math.abs(rz - box.minZ);
          const penBot = Math.abs(box.maxZ - rz);
          const minPen = Math.min(penLeft, penRight, penTop, penBot);
          if (minPen === penLeft) rx = box.minX - radius;
          else if (minPen === penRight) rx = box.maxX + radius;
          else if (minPen === penTop) rz = box.minZ - radius;
          else rz = box.maxZ + radius;
        }
      }
    }
    return { x: rx, z: rz };
  }

  private openPlayerParachute(): void {
    this.parachuteOpen = true;
    this.audio.playParachuteOpen();
    this.audio.setSkydivingWind(true, 0.12);
  }

  // --- Main Per-Frame Simulation ---

  private update(dt: number): void {
    // Announcement decay
    if (this.announcementTimer > 0) {
      this.announcementTimer -= dt;
      if (this.announcementTimer <= 0) this.announcement = null;
    }

    // Gentle ocean wave shimmer
    this.world.waterMesh.position.y = -0.35 + Math.sin(performance.now() * 0.0012) * 0.05;

    // Lobby rotating hero camera
    if (this.phase === 'lobby') {
      this.lobbyAngle += dt * 0.26;
      const camR = 5.0;
      const targetX = this.playerX + Math.sin(this.lobbyAngle) * camR;
      const targetZ = this.playerZ + Math.cos(this.lobbyAngle) * camR;
      this.camera.position.set(targetX, this.playerY + 2.15, targetZ);
      this.camera.lookAt(this.playerX, this.playerY + 1.15, this.playerZ);
      this.playerChar.updateAnimation(dt, {
        speedRatio: 0,
        isCrouching: false,
        isAirborne: false,
        isSkydiving: false,
        isParachuting: false,
        isAiming: false,
        isReloading: false,
        reloadProgress: 0,
        isHealing: false,
        isDead: false,
        isVictory: false,
        aimPitch: 0,
      });
      this.updateSunShadowAnchor(this.playerX, this.playerZ);
      return;
    }

    if (this.phase === 'paused') return;

    this.matchTime += dt;

    // Update FX
    this.updateTracersAndParticles(dt);
    this.updateLootMeshes(dt);
    this.updateSafeZone(dt);

    // Mid-match Supply Airdrop
    if (this.phase === 'playing') {
      this.airdropTimer -= dt;
      if (this.airdropTimer <= 0) {
        this.airdropTimer = 42;
        const a = Math.random() * Math.PI * 2;
        const r = Math.random() * Math.max(8, this.nextZoneRadius * 0.65);
        const ax = this.nextZoneX + Math.cos(a) * r;
        const az = this.nextZoneZ + Math.sin(a) * r;
        this.createLootItem('airdrop', ax, az, 'awm', 3, true);
        this.showAnnouncement('SUPPLY AIRDROP INCOMING — FOLLOW THE RED SMOKE!', 4.0);
      }
    }

    // Update Plane Flight
    if (this.planeGroup.visible) {
      this.planeProgress += dt * 0.048;
      this.planeGroup.position.lerpVectors(this.planeStart, this.planeEnd, Math.min(1, this.planeProgress));
      this.planeGroup.lookAt(this.planeEnd);
      for (const prop of this.planeProps) {
        prop.rotation.z += dt * 28;
      }

      if (this.phase === 'plane') {
        this.playerX = this.planeGroup.position.x;
        this.playerY = this.planeGroup.position.y;
        this.playerZ = this.planeGroup.position.z;
        // Chase cam behind cargo plane
        _v1.subVectors(this.planeStart, this.planeEnd).normalize();
        _camPos.copy(this.planeGroup.position).addScaledVector(_v1, 24).add(new THREE.Vector3(0, 8, 0));
        this.camera.position.lerp(_camPos, 1 - Math.exp(-5 * dt));
        this.camera.lookAt(this.planeGroup.position);

        if (this.planeProgress >= 0.86) {
          this.ejectFromPlane();
        }
      } else if (this.planeProgress >= 1.0) {
        this.planeGroup.visible = false;
      }
    }

    // Update Skydiving / Parachute Drop
    if (this.phase === 'skydive') {
      this.updatePlayerSkydive(dt);
    } else if (this.phase === 'playing') {
      this.updatePlayerCombat(dt);
    } else if (this.phase === 'victory' || this.phase === 'eliminated') {
      this.lobbyAngle += dt * 0.55;
      const r = 4.6;
      this.camera.position.set(
        this.playerX + Math.sin(this.lobbyAngle) * r,
        this.playerY + 2.2,
        this.playerZ + Math.cos(this.lobbyAngle) * r
      );
      this.camera.lookAt(this.playerX, this.playerY + 1.0, this.playerZ);
      this.playerChar.updateAnimation(dt, {
        speedRatio: 0,
        isCrouching: false,
        isAirborne: false,
        isSkydiving: false,
        isParachuting: false,
        isAiming: false,
        isReloading: false,
        reloadProgress: 0,
        isHealing: false,
        isDead: this.phase === 'eliminated',
        isVictory: this.phase === 'victory',
        aimPitch: 0,
      });
    }

    // Update AI Bots
    this.updateBots(dt);

    // Update projected 2D damage popups & decay feedback
    this.updateDamagePopups();
    this.hitmarkerAlpha = Math.max(0, this.hitmarkerAlpha - dt * 3.8);
    this.takingDamageAlpha = Math.max(0, this.takingDamageAlpha - dt * 2.1);
    this.screenShake = Math.max(0, this.screenShake - dt * 1.4);
    this.spreadBloom = Math.max(0, this.spreadBloom - dt * 0.14);

    // Keep Directional Sun Shadow Box centered on Player
    this.updateSunShadowAnchor(this.playerX, this.playerZ);
  }

  private updateSunShadowAnchor(cx: number, cz: number): void {
    this.sunLight.position.set(cx + 55, 102, cz + 44);
    this.sunLight.target.position.set(cx, 0, cz);
    this.sunLight.target.updateMatrixWorld();
  }

  private updatePlayerSkydive(dt: number): void {
    // Arrow keys also rotate camera smoothly while skydiving
    const turnInput = (this.keys.has('ArrowLeft') ? 1 : 0) - (this.keys.has('ArrowRight') ? 1 : 0);
    if (turnInput !== 0) {
      this.playerYaw += turnInput * 2.1 * dt;
    }

    const moveFwd = (this.keys.has('KeyW') ? 1 : 0) - (this.keys.has('KeyS') ? 1 : 0);
    const moveRight = (this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0);

    const speed = this.parachuteOpen ? 14 : 21;
    const sinY = Math.sin(this.playerYaw);
    const cosY = Math.cos(this.playerYaw);
    const vx = (-sinY * moveFwd + cosY * moveRight) * speed;
    const vz = (-cosY * moveFwd - sinY * moveRight) * speed;

    this.playerX = THREE.MathUtils.clamp(this.playerX + vx * dt, -125, 125);
    this.playerZ = THREE.MathUtils.clamp(this.playerZ + vz * dt, -125, 125);

    const groundY = groundHeightAt(this.playerX, this.playerZ);
    const altitude = this.playerY - groundY;

    if (!this.parachuteOpen && altitude < 28) {
      this.openPlayerParachute();
    }

    const fallSpeed = this.parachuteOpen ? 9.5 : 24.5;
    this.playerY -= fallSpeed * dt;

    if (this.playerY <= groundY) {
      this.playerY = groundY;
      this.playerVy = 0;
      this.isGrounded = true;
      this.parachuteOpen = false;
      this.phase = 'playing';
      this.audio.setSkydivingWind(false);
      this.audio.playJump(true);
      this.showAnnouncement('TOUCHDOWN — LOOT WEAPONS & SURVIVE!', 3.2);
    }

    this.playerChar.root.position.set(this.playerX, this.playerY, this.playerZ);
    this.playerChar.root.rotation.y = this.playerYaw + Math.PI;
    this.playerChar.updateAnimation(dt, {
      speedRatio: 0,
      isCrouching: false,
      isAirborne: true,
      isSkydiving: !this.parachuteOpen,
      isParachuting: this.parachuteOpen,
      isAiming: false,
      isReloading: false,
      reloadProgress: 0,
      isHealing: false,
      isDead: false,
      isVictory: false,
      aimPitch: 0,
    });

    // Smooth skydiving camera
    const backDist = this.parachuteOpen ? 8.0 : 6.8;
    _camPos.set(
      this.playerX + Math.sin(this.playerYaw) * backDist,
      this.playerY + (this.parachuteOpen ? 4.4 : 5.2),
      this.playerZ + Math.cos(this.playerYaw) * backDist
    );
    this.camera.position.lerp(_camPos, 1 - Math.exp(-8 * dt));
    this.camera.lookAt(this.playerX, this.playerY + 0.8, this.playerZ);
  }

  private updatePlayerCombat(dt: number): void {
    // Keyboard Arrow-Key Camera Aiming (for playing without a mouse)
    const activeSlot = this.getActiveSlotState();
    const spec = WEAPONS[activeSlot.weaponId];
    const yawInput = (this.keys.has('ArrowLeft') ? 1 : 0) - (this.keys.has('ArrowRight') ? 1 : 0);
    const pitchInput = (this.keys.has('ArrowUp') ? 1 : 0) - (this.keys.has('ArrowDown') ? 1 : 0);
    if (yawInput !== 0 || pitchInput !== 0) {
      const yawSpeed = this.isAiming && spec.isSniperScope ? 0.95 : this.isAiming ? 1.55 : 2.35;
      const pitchSpeed = this.isAiming && spec.isSniperScope ? 0.65 : this.isAiming ? 1.05 : 1.55;
      this.playerYaw += yawInput * yawSpeed * dt;
      this.playerPitch = THREE.MathUtils.clamp(this.playerPitch + pitchInput * pitchSpeed * dt, -0.95, 0.85);
    }

    // Fire cooldown & automatic weapon firing (supports both Mouse LMB and Keyboard F / J / Enter)
    if (this.fireCooldown > 0) this.fireCooldown -= dt;
    const keyFireHeld = this.keys.has('KeyF') || this.keys.has('KeyJ') || this.keys.has('Enter');
    if (spec.auto && ((this.mouseDownLeft && this.pointerLocked) || keyFireHeld)) {
      this.tryPlayerShoot();
    }

    // Reload timer
    if (this.reloadTimer > 0) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        this.reloadTimer = 0;
        const needed = spec.magSize - activeSlot.ammoInMag;
        const take = Math.min(needed, activeSlot.reserveAmmo);
        activeSlot.ammoInMag += take;
        activeSlot.reserveAmmo -= take;
        this.audio.playReload('end');
      }
    }

    // Medkit heal timer
    if (this.healTimer > 0) {
      this.healTimer -= dt;
      if (this.healTimer <= 0) {
        this.healTimer = 0;
        this.medkits = Math.max(0, this.medkits - 1);
        this.playerHp = Math.min(this.playerMaxHp, this.playerHp + 75);
        this.audio.playHealComplete();
        this.showAnnouncement('+75 HP RESTORED', 1.6);
      }
    }

    // Movement Input
    const fwd = (this.keys.has('KeyW') ? 1 : 0) - (this.keys.has('KeyS') ? 1 : 0);
    const strafe = (this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0);
    const hasInput = fwd !== 0 || strafe !== 0;

    this.isSprinting = this.keys.has('ShiftLeft') && fwd > 0 && !this.isCrouching && !this.isAiming && this.healTimer <= 0;
    const baseSpeed = this.healTimer > 0 ? 2.4 : this.isCrouching ? 3.9 : this.isAiming ? 4.3 : this.isSprinting ? 9.8 : 6.9;

    let vx = 0;
    let vz = 0;
    if (hasInput) {
      const len = Math.hypot(fwd, strafe);
      const nf = fwd / len;
      const ns = strafe / len;
      const sinY = Math.sin(this.playerYaw);
      const cosY = Math.cos(this.playerYaw);
      vx = (-sinY * nf + cosY * ns) * baseSpeed;
      vz = (-cosY * nf - sinY * ns) * baseSpeed;
    }

    const nextPos = this.resolveHorizontalCollisions(this.playerX + vx * dt, this.playerY, this.playerZ + vz * dt, 0.56);
    this.playerX = nextPos.x;
    this.playerZ = nextPos.z;

    // Gravity & Ground clamping
    const groundY = Math.max(-0.25, groundHeightAt(this.playerX, this.playerZ));
    if (!this.isGrounded || this.playerY > groundY + 0.05) {
      this.playerVy -= 22.5 * dt;
      this.playerY += this.playerVy * dt;
      if (this.playerY <= groundY) {
        this.playerY = groundY;
        this.playerVy = 0;
        if (!this.isGrounded) {
          this.audio.playJump(true);
        }
        this.isGrounded = true;
      }
    } else {
      this.playerY = groundY;
    }

    // Auto-loot check
    this.tryPickupNearestLoot(false);

    // Character transform & procedural animations
    this.playerChar.root.position.set(this.playerX, this.playerY, this.playerZ);
    // Face aim direction (character model faces +Z, camera looks along -Z rotated by yaw)
    this.playerChar.root.rotation.y = this.playerYaw + Math.PI;
    // Hide player character mesh when looking through AWM sniper scope
    this.playerChar.root.visible = !(this.isAiming && spec.isSniperScope);

    const speedRatio = hasInput ? baseSpeed / 7.0 : 0;
    this.playerChar.updateAnimation(dt, {
      speedRatio,
      isCrouching: this.isCrouching,
      isAirborne: !this.isGrounded,
      isSkydiving: false,
      isParachuting: false,
      isAiming: this.isAiming,
      isReloading: this.reloadTimer > 0,
      reloadProgress: this.reloadDuration > 0 ? 1 - this.reloadTimer / this.reloadDuration : 0,
      isHealing: this.healTimer > 0,
      isDead: false,
      isVictory: false,
      aimPitch: this.playerPitch,
      onFootstep: () => {
        const surf = surfaceTypeAt(this.playerX, this.playerZ);
        this.audio.playFootstep(surf, this.isSprinting);
      },
    });

    // Smooth Free Fire Over-The-Shoulder Camera with Wall Clip Avoidance
    const targetFov = this.isAiming ? spec.adsFov : this.isSprinting ? 71 : 65;
    this.currentFov = THREE.MathUtils.damp(this.currentFov, targetFov, 12, dt);
    if (Math.abs(this.camera.fov - this.currentFov) > 0.05) {
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }

    const shoulderRight = this.isAiming && spec.isSniperScope ? 0 : this.isAiming ? 0.56 : 0.72;
    const camHeight = (this.isCrouching ? 1.42 : 1.78) + (this.isAiming ? 0.02 : 0.14);
    const camDist = this.isAiming && spec.isSniperScope ? 0.2 : this.isAiming ? 1.75 : 3.65;

    const sinY = Math.sin(this.playerYaw);
    const cosY = Math.cos(this.playerYaw);
    const cosP = Math.cos(this.playerPitch);
    const sinP = Math.sin(this.playerPitch);

    // Pivot at character's right shoulder
    _v1.set(this.playerX + cosY * shoulderRight, this.playerY + camHeight, this.playerZ - sinY * shoulderRight);
    // Direction backward from aim line
    _v2.set(sinY * cosP, -sinP, cosY * cosP).normalize();

    let safeDist = camDist;
    if (camDist > 0.4) {
      _raycaster.set(_v1, _v2);
      _raycaster.far = camDist + 0.35;
      const camHits = _raycaster.intersectObjects(this.world.shootableMeshes, false);
      if (camHits.length > 0) {
        safeDist = Math.max(0.55, camHits[0].distance - 0.32);
      }
    }

    _camPos.copy(_v1).addScaledVector(_v2, safeDist);
    // Prevent camera going under terrain
    const camGround = groundHeightAt(_camPos.x, _camPos.z) + 0.4;
    if (_camPos.y < camGround) _camPos.y = camGround;

    // Subtle recoil / hit camera shake
    if (this.screenShake > 0.002) {
      _camPos.x += (Math.random() - 0.5) * this.screenShake;
      _camPos.y += (Math.random() - 0.5) * this.screenShake;
    }

    this.camera.position.lerp(_camPos, 1 - Math.exp(-22 * dt));
    _camLook.copy(_v1).addScaledVector(_v2, -32);
    this.camera.lookAt(_camLook);
  }

  // --- AI Bots Simulation ---

  private updateBots(dt: number): void {
    const playerAlive = this.phase === 'playing';

    for (const bot of this.bots) {
      if (!bot.alive) {
        if (bot.deathTimer > 0) {
          bot.deathTimer -= dt;
          bot.character.updateAnimation(dt, {
            speedRatio: 0,
            isCrouching: false,
            isAirborne: false,
            isSkydiving: false,
            isParachuting: false,
            isAiming: false,
            isReloading: false,
            reloadProgress: 0,
            isHealing: false,
            isDead: true,
            isVictory: false,
            aimPitch: 0,
          });
          if (bot.deathTimer <= 0) {
            bot.character.root.visible = false;
          }
        }
        continue;
      }

      // Parachute Landing for Bots
      if (bot.parachuting) {
        const gy = groundHeightAt(bot.x, bot.z);
        bot.y -= 8.5 * dt;
        if (bot.y <= gy) {
          bot.y = gy;
          bot.parachuting = false;
        }
        bot.character.root.position.set(bot.x, bot.y, bot.z);
        bot.character.root.rotation.y = bot.yaw;
        bot.character.updateAnimation(dt, {
          speedRatio: 0,
          isCrouching: false,
          isAirborne: true,
          isSkydiving: false,
          isParachuting: true,
          isAiming: false,
          isReloading: false,
          reloadProgress: 0,
          isHealing: false,
          isDead: false,
          isVictory: false,
          aimPitch: 0,
        });
        continue;
      }

      if (bot.fireCooldown > 0) bot.fireCooldown -= dt;
      if (bot.glooCooldown > 0) bot.glooCooldown -= dt;

      // Reloading
      if (bot.reloadingTimer > 0) {
        bot.reloadingTimer -= dt;
        if (bot.reloadingTimer <= 0) {
          bot.ammoInMag = WEAPONS[bot.weaponId].magSize;
        }
      }

      // Storm Damage on Bots
      const distFromZone = Math.hypot(bot.x - this.currentZoneX, bot.z - this.currentZoneZ);
      if (distFromZone > this.currentZoneRadius) {
        const stage = ZONE_STAGES[Math.min(this.zoneStageIndex, ZONE_STAGES.length - 1)];
        bot.hp -= stage.dps * dt;
        if (bot.hp <= 0) {
          bot.alive = false;
          bot.deathTimer = 4.0;
          this.createLootItem('deathbox', bot.x, bot.z, bot.weaponId);
          this.pushKillFeed('Blue Zone', bot.name, 'STORM', false);
          this.checkVictoryCondition();
          continue;
        }
      }

      // Find Nearest Visible Enemy (Player or Another Bot)
      let targetType: 'none' | 'player' | 'bot' = 'none';
      let targetBot: BotEntity | null = null;
      let targetPosX = 0;
      let targetPosY = 0;
      let targetPosZ = 0;
      let bestDist = 58;

      if (playerAlive) {
        const dp = Math.hypot(this.playerX - bot.x, this.playerZ - bot.z);
        if (dp < bestDist) {
          bestDist = dp;
          targetType = 'player';
          targetPosX = this.playerX;
          targetPosY = this.playerY + 1.25;
          targetPosZ = this.playerZ;
        }
      }

      for (const other of this.bots) {
        if (!other.alive || other.id === bot.id || other.parachuting) continue;
        const db = Math.hypot(other.x - bot.x, other.z - bot.z);
        if (db < bestDist * 0.92) {
          bestDist = db;
          targetType = 'bot';
          targetBot = other;
          targetPosX = other.x;
          targetPosY = other.y + 1.25;
          targetPosZ = other.z;
        }
      }

      // AI Decision & Movement
      bot.aiThinkTimer -= dt;
      if (bot.aiThinkTimer <= 0) {
        bot.aiThinkTimer = 1.6 + Math.random() * 2.2;
        bot.strafeDir = Math.random() < 0.5 ? -1 : 1;

        if (distFromZone > this.currentZoneRadius * 0.78) {
          // Run inward to safe zone
          const a = Math.random() * Math.PI * 2;
          const r = Math.random() * Math.max(6, this.nextZoneRadius * 0.55);
          bot.targetX = this.nextZoneX + Math.cos(a) * r;
          bot.targetZ = this.nextZoneZ + Math.sin(a) * r;
        } else {
          // Roam toward landmarks or nearby tactical spots
          const lm = LANDMARKS[Math.floor(Math.random() * LANDMARKS.length)];
          bot.targetX = lm.x + (Math.random() - 0.5) * 38;
          bot.targetZ = lm.z + (Math.random() - 0.5) * 38;
        }
      }

      let moveSpeed = 5.4;
      let desiredMoveX = bot.targetX - bot.x;
      let desiredMoveZ = bot.targetZ - bot.z;
      let isAimingTarget = false;

      if (targetType !== 'none' && distFromZone < this.currentZoneRadius + 10) {
        const dx = targetPosX - bot.x;
        const dz = targetPosZ - bot.z;
        const dist = Math.max(0.1, Math.hypot(dx, dz));
        const aimYaw = Math.atan2(dx, dz);
        bot.yaw = THREE.MathUtils.damp(bot.yaw, aimYaw, 9, dt);
        isAimingTarget = true;

        // Strafe during combat, approach if far, back off slightly if too close
        const fwdFactor = dist > 26 ? 0.85 : dist < 9 ? -0.4 : 0.15;
        desiredMoveX = (dx / dist) * fwdFactor + (-dz / dist) * bot.strafeDir * 0.75;
        desiredMoveZ = (dz / dist) * fwdFactor + (dx / dist) * bot.strafeDir * 0.75;
        moveSpeed = 4.6;

        // Line-of-sight shoot check
        if (bot.fireCooldown <= 0 && bot.reloadingTimer <= 0) {
          const origin = _v1.set(bot.x, bot.y + 1.45, bot.z);
          const dir = _v2.set(targetPosX - origin.x, targetPosY - origin.y, targetPosZ - origin.z).normalize();
          _raycaster.set(origin, dir);
          _raycaster.far = dist - 0.6;
          const wallBlocked = _raycaster.intersectObjects(this.world.shootableMeshes, false).length > 0;

          if (!wallBlocked) {
            const spec = WEAPONS[bot.weaponId];
            bot.fireCooldown = (1 / spec.fireRate) * (1.8 + Math.random() * 1.4);
            bot.ammoInMag -= 1;
            bot.lastFireBlipTime = this.matchTime;
            bot.character.triggerFireVisual();

            const distToPlayer = Math.hypot(bot.x - this.playerX, bot.z - this.playerZ);
            this.audio.playGunshot(bot.weaponId, distToPlayer);

            // Tracer & hit roll (fair arcade-realistic bot accuracy)
            const muzzle = bot.character.getMuzzleWorldPosition(_v3).clone();
            const accuracy = THREE.MathUtils.clamp(0.46 - dist * 0.0055, 0.12, 0.42);
            const hit = Math.random() < accuracy;

            const endPt = new THREE.Vector3(targetPosX, targetPosY, targetPosZ);
            if (!hit) {
              endPt.x += (Math.random() - 0.5) * 2.8;
              endPt.y += (Math.random() - 0.5) * 1.6;
              endPt.z += (Math.random() - 0.5) * 2.8;
            }
            this.spawnTracer(muzzle, endPt);

            if (hit) {
              const botDmg = Math.round(spec.damage * 0.42);
              if (targetType === 'player') {
                this.applyDamageToPlayer(botDmg, bot.name, spec.name, false);
              } else if (targetBot) {
                this.applyDamageToBot(targetBot.id, Math.round(spec.damage * 0.85), Math.random() < 0.18, bot.name, spec.name, endPt);
              }
            }

            if (bot.ammoInMag <= 0) {
              bot.reloadingTimer = spec.reloadTime;
            }
          }
        }
      } else {
        const dLen = Math.hypot(desiredMoveX, desiredMoveZ);
        if (dLen > 1.5) {
          const walkYaw = Math.atan2(desiredMoveX, desiredMoveZ);
          bot.yaw = THREE.MathUtils.damp(bot.yaw, walkYaw, 7, dt);
        } else {
          moveSpeed = 0;
        }
      }

      // Move bot & resolve obstacle collisions
      let speedRatio = 0;
      const mLen = Math.hypot(desiredMoveX, desiredMoveZ);
      if (moveSpeed > 0.1 && mLen > 0.05) {
        const nx = (desiredMoveX / mLen) * moveSpeed;
        const nz = (desiredMoveZ / mLen) * moveSpeed;
        const resolved = this.resolveHorizontalCollisions(bot.x + nx * dt, bot.y, bot.z + nz * dt, 0.56);
        bot.x = resolved.x;
        bot.z = resolved.z;
        speedRatio = moveSpeed / 6.2;
      }
      bot.y = Math.max(-0.2, groundHeightAt(bot.x, bot.z));

      bot.character.root.position.set(bot.x, bot.y, bot.z);
      bot.character.root.rotation.y = bot.yaw;
      bot.character.updateAnimation(dt, {
        speedRatio,
        isCrouching: false,
        isAirborne: false,
        isSkydiving: false,
        isParachuting: false,
        isAiming: isAimingTarget,
        isReloading: bot.reloadingTimer > 0,
        reloadProgress: bot.reloadingTimer > 0 ? 1 - bot.reloadingTimer / WEAPONS[bot.weaponId].reloadTime : 0,
        isHealing: false,
        isDead: false,
        isVictory: false,
        aimPitch: 0,
      });
    }
  }

  // --- Safe Zone & Loot & Particle Updates ---

  private updateSafeZone(dt: number): void {
    if (this.phase !== 'playing' && this.phase !== 'skydive' && this.phase !== 'plane') return;

    const stage = ZONE_STAGES[Math.min(this.zoneStageIndex, ZONE_STAGES.length - 1)];
    this.zoneTimer -= dt;

    if (!this.zoneShrinking) {
      if (this.zoneTimer <= 0) {
        this.zoneShrinking = true;
        this.zoneTimer = stage.shrinkTime;
        this.startZoneX = this.currentZoneX;
        this.startZoneZ = this.currentZoneZ;
        this.startZoneRadius = this.currentZoneRadius;
        this.showAnnouncement(`SAFE ZONE ${this.zoneStageIndex + 1} IS SHRINKING!`, 3.5);
      }
    } else {
      const progress = THREE.MathUtils.clamp(1 - this.zoneTimer / stage.shrinkTime, 0, 1);
      this.currentZoneX = THREE.MathUtils.lerp(this.startZoneX, this.nextZoneX, progress);
      this.currentZoneZ = THREE.MathUtils.lerp(this.startZoneZ, this.nextZoneZ, progress);
      this.currentZoneRadius = THREE.MathUtils.lerp(this.startZoneRadius, this.nextZoneRadius, progress);

      if (this.zoneTimer <= 0) {
        this.zoneShrinking = false;
        this.zoneStageIndex = Math.min(this.zoneStageIndex + 1, ZONE_STAGES.length - 1);
        const nextStage = ZONE_STAGES[this.zoneStageIndex];
        this.zoneTimer = nextStage.waitTime;
        const shiftMax = Math.max(0, this.currentZoneRadius - nextStage.radius - 4);
        const ang = Math.random() * Math.PI * 2;
        const shift = Math.random() * shiftMax * 0.55;
        this.nextZoneX = this.currentZoneX + Math.cos(ang) * shift;
        this.nextZoneZ = this.currentZoneZ + Math.sin(ang) * shift;
        this.nextZoneRadius = nextStage.radius;
      }
    }

    // Update 3D Blue Wall cylinder
    const r = Math.max(0.5, this.currentZoneRadius);
    this.zoneWallMesh.position.set(this.currentZoneX, 55, this.currentZoneZ);
    this.zoneWallMesh.scale.set(r, 1, r);

    // Storm Damage on Player
    if (this.phase === 'playing') {
      const dist = Math.hypot(this.playerX - this.currentZoneX, this.playerZ - this.currentZoneZ);
      if (dist > this.currentZoneRadius) {
        this.stormDamageAccum += stage.dps * dt;
        if (this.stormDamageAccum >= 1) {
          const tickDmg = Math.floor(this.stormDamageAccum);
          this.stormDamageAccum -= tickDmg;
          this.applyDamageToPlayer(tickDmg, 'Blue Zone', 'STORM', true);
        }
      }
    }
  }

  private updateLootMeshes(dt: number): void {
    const t = performance.now() * 0.0024;
    for (const item of this.lootItems) {
      if (item.collected) continue;
      if (item.falling) {
        const gy = groundHeightAt(item.x, item.z);
        item.y -= 7.5 * dt;
        if (item.y <= gy) {
          item.y = gy;
          item.falling = false;
        }
        item.group.position.y = item.y;
      } else if (item.kind !== 'airdrop' && item.kind !== 'deathbox') {
        item.group.rotation.y = t;
      }
    }
  }

  private updateTracersAndParticles(dt: number): void {
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.life -= dt;
      if (tr.life <= 0) {
        this.dynamicGroup.remove(tr.line);
        tr.line.geometry.dispose();
        this.tracers.splice(i, 1);
      }
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.dynamicGroup.remove(p.mesh);
        (p.mesh.material as THREE.Material).dispose();
        this.particles.splice(i, 1);
      } else {
        p.vel.y -= 14 * dt;
        p.mesh.position.addScaledVector(p.vel, dt);
        p.mesh.rotation.x += dt * 7;
        p.mesh.rotation.y += dt * 5;
        const s = Math.max(0.05, (p.life / p.maxLife) * 1.1);
        p.mesh.scale.setScalar(s);
      }
    }
  }

  private updateDamagePopups(): void {
    const now = performance.now();
    for (let i = this.damagePopups.length - 1; i >= 0; i--) {
      const pop = this.damagePopups[i];
      const age = (now - pop.createdAt) / 1000;
      if (age > 0.78) {
        this.damagePopups.splice(i, 1);
        continue;
      }
      _v1.copy(pop.worldPos);
      _v1.y += age * 0.9;
      _v1.project(this.camera);
      pop.screenX = (_v1.x + 1) * 0.5;
      pop.screenY = (-_v1.y + 1) * 0.5;
    }
  }

  // --- HUD Snapshot Emitter ---

  private emitHud(): void {
    const now = performance.now();
    const freshFeed = this.killFeed.filter((k) => now - k.timestamp < 7500);
    const blips: MinimapBlip[] = [];

    for (const b of this.bots) {
      if (b.alive && this.matchTime - b.lastFireBlipTime < 2.2) {
        blips.push({ x: b.x, z: b.z, type: 'enemy_fire' });
      }
    }
    for (const l of this.lootItems) {
      if (!l.collected && l.kind === 'airdrop') {
        blips.push({ x: l.x, z: l.z, type: 'airdrop' });
      }
    }
    for (const g of this.glooWalls) {
      blips.push({ x: g.x, z: g.z, type: 'gloo' });
    }

    const activeSpec = WEAPONS[this.getActiveWeaponId()];
    const groundY = groundHeightAt(this.playerX, this.playerZ);
    const inStorm =
      this.phase === 'playing' &&
      Math.hypot(this.playerX - this.currentZoneX, this.playerZ - this.currentZoneZ) > this.currentZoneRadius;

    let nearestLootLabel: string | null = null;
    if (this.phase === 'playing') {
      let bestD = 3.2;
      for (const item of this.lootItems) {
        if (item.collected || item.falling) continue;
        const d = Math.hypot(item.x - this.playerX, item.z - this.playerZ);
        if (d < bestD) {
          bestD = d;
          nearestLootLabel = `[E] ${item.label}`;
        }
      }
    }

    const spreadPx = Math.round(
      (this.isAiming ? activeSpec.spreadAds : activeSpec.spreadHip + this.spreadBloom) * 420
    );

    this.onHudUpdate({
      phase: this.phase,
      pointerLocked: this.pointerLocked,
      hp: Math.ceil(this.playerHp),
      maxHp: this.playerMaxHp,
      armor: Math.ceil(this.playerArmor),
      maxArmor: this.playerMaxArmor,
      helmetLevel: this.helmetLevel,
      vestLevel: this.vestLevel,
      aliveCount: this.getAliveCount(),
      totalFighters: this.fighterCount,
      kills: this.kills,
      damageDealt: this.damageDealt,
      headshots: this.headshots,
      survivalTime: this.matchTime,
      placement: this.placement,
      eliminatedBy: this.eliminatedBy,

      altitude: Math.max(0, Math.round(this.playerY - groundY)),
      parachuteOpen: this.parachuteOpen,
      isCrouching: this.isCrouching,
      isSprinting: this.isSprinting,
      isAiming: this.isAiming,
      isReloading: this.reloadTimer > 0,
      reloadProgress: this.reloadDuration > 0 ? Math.min(1, 1 - this.reloadTimer / this.reloadDuration) : 0,
      isHealing: this.healTimer > 0,
      healProgress: this.healDuration > 0 ? Math.min(1, 1 - this.healTimer / this.healDuration) : 0,
      crosshairSpread: spreadPx,
      hitmarkerType: this.hitmarkerType,
      hitmarkerAlpha: this.hitmarkerAlpha,
      takingDamageAlpha: this.takingDamageAlpha,
      inStorm,
      canEject: this.phase === 'plane',
      nearestLootLabel,

      activeSlot: this.activeSlot,
      slots: this.slots.map((s) => (s ? { ...s } : null)),
      medkits: this.medkits,
      glooWalls: this.glooCount,

      playerX: this.playerX,
      playerZ: this.playerZ,
      playerYaw: this.playerYaw,
      zonePhase: this.zoneStageIndex + 1,
      zoneTimer: Math.max(0, Math.ceil(this.zoneTimer)),
      zoneShrinking: this.zoneShrinking,
      currentZoneX: this.currentZoneX,
      currentZoneZ: this.currentZoneZ,
      currentZoneRadius: this.currentZoneRadius,
      nextZoneX: this.nextZoneX,
      nextZoneZ: this.nextZoneZ,
      nextZoneRadius: this.nextZoneRadius,

      killFeed: freshFeed,
      damagePopups: this.damagePopups.map((d) => ({
        id: d.id,
        amount: d.amount,
        headshot: d.headshot,
        screenX: d.screenX,
        screenY: d.screenY,
        createdAt: d.createdAt,
      })),
      minimapBlips: blips,
      announcement: this.announcement,
      muted: this.audio.isMuted(),
      selectedOutfitId: this.selectedOutfitId,
      fighterCount: this.fighterCount,
    });
  }

  // --- Software-WebGL-Safe Render Loop (Three.js Skill Compliance) ---

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = (): void => {
    if (this.disposed) return;
    const dt = Math.min(0.05, this.clock.getDelta());

    this.update(dt);
    this.renderer.render(this.scene, this.camera);

    this.hudEmitAccum += dt;
    if (this.hudEmitAccum >= 0.05) {
      this.hudEmitAccum = 0;
      this.emitHud();
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.unbindEvents();
    this.exitPointerLock();
    this.clearDynamicEntities();
    this.playerChar?.dispose();
    this.world.dispose();
    this.textures.dispose();
    this.audio.dispose();
    this.sharedParticleGeo.dispose();
    this.sharedTracerMat.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
