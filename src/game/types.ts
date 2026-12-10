export type WeaponId = 'ak47' | 'm4a1' | 'mp40' | 'm1887' | 'awm' | 'usp';

export type GamePhase = 'lobby' | 'plane' | 'skydive' | 'playing' | 'paused' | 'victory' | 'eliminated';

export type SurfaceType = 'grass' | 'sand' | 'road' | 'concrete';

export interface WeaponSpec {
  id: WeaponId;
  name: string;
  category: 'AR' | 'SMG' | 'SG' | 'SR' | 'PISTOL';
  slotType: 'primary' | 'sidearm';
  damage: number;
  headshotMult: number;
  fireRate: number; // shots per second
  magSize: number;
  reloadTime: number; // seconds
  range: number;
  spreadHip: number; // radians
  spreadAds: number; // radians
  recoilPitch: number;
  pellets: number;
  auto: boolean;
  adsFov: number;
  isSniperScope?: boolean;
  accentColor: string;
  ammoType: 'AR' | 'SMG' | 'SG' | 'SR' | 'HG';
}

export interface WeaponSlotState {
  weaponId: WeaponId;
  ammoInMag: number;
  reserveAmmo: number;
}

export interface OutfitPreset {
  id: string;
  name: string;
  role: string;
  skinColor: number;
  shirtColor: number;
  pantsColor: number;
  vestColor: number;
  accentColor: number;
  hairColor: number;
  headgear: 'visor' | 'headband' | 'cap' | 'tactical';
  faceStyle: 'focused' | 'cool' | 'fierce' | 'classic';
}

export interface LandmarkInfo {
  id: string;
  name: string;
  x: number;
  z: number;
  radius: number;
}

export interface KillFeedItem {
  id: number;
  killer: string;
  victim: string;
  weapon: string;
  headshot: boolean;
  isPlayerInvolved: boolean;
  timestamp: number;
}

export interface DamagePopup {
  id: number;
  amount: number;
  headshot: boolean;
  screenX: number; // 0..1
  screenY: number; // 0..1
  createdAt: number;
}

export interface MinimapBlip {
  x: number;
  z: number;
  type: 'enemy_fire' | 'airdrop' | 'gloo';
}

export interface HudSnapshot {
  phase: GamePhase;
  pointerLocked: boolean;
  hp: number;
  maxHp: number;
  armor: number;
  maxArmor: number;
  helmetLevel: number;
  vestLevel: number;
  aliveCount: number;
  totalFighters: number;
  kills: number;
  damageDealt: number;
  headshots: number;
  survivalTime: number;
  placement: number;
  eliminatedBy: string;

  // Player state
  altitude: number;
  parachuteOpen: boolean;
  isCrouching: boolean;
  isSprinting: boolean;
  isAiming: boolean;
  isReloading: boolean;
  reloadProgress: number; // 0..1
  isHealing: boolean;
  healProgress: number; // 0..1
  crosshairSpread: number; // pixels
  hitmarkerType: 'none' | 'body' | 'head' | 'kill';
  hitmarkerAlpha: number;
  takingDamageAlpha: number;
  inStorm: boolean;
  canEject: boolean;
  nearestLootLabel: string | null;

  // Inventory
  activeSlot: number; // 0, 1, 2
  slots: (WeaponSlotState | null)[];
  medkits: number;
  glooWalls: number;

  // World & Zone
  playerX: number;
  playerZ: number;
  playerYaw: number;
  zonePhase: number;
  zoneTimer: number;
  zoneShrinking: boolean;
  currentZoneX: number;
  currentZoneZ: number;
  currentZoneRadius: number;
  nextZoneX: number;
  nextZoneZ: number;
  nextZoneRadius: number;

  // Feed & UI
  killFeed: KillFeedItem[];
  damagePopups: DamagePopup[];
  minimapBlips: MinimapBlip[];
  announcement: string | null;
  muted: boolean;
  selectedOutfitId: string;
  fighterCount: 12 | 20;
}
