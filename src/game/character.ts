import * as THREE from 'three';
import { OutfitPreset, WeaponId } from './types';
import { createRobloxFaceTexture, ProceduralTexturePack } from './textures';

export interface CharacterAnimInput {
  speedRatio: number; // 0..1.4
  isCrouching: boolean;
  isAirborne: boolean;
  isSkydiving: boolean;
  isParachuting: boolean;
  isAiming: boolean;
  isReloading: boolean;
  reloadProgress: number;
  isHealing: boolean;
  isDead: boolean;
  isVictory: boolean;
  aimPitch: number; // radians
  onFootstep?: () => void;
}

/**
 * Articulated Roblox-style blocky 3D tactical operative with:
 * - Expressive procedural face + headgear + upgradeable helmet & vest
 * - Hierarchical limb pivots (legs, torso, arms, head, backpack, parachute)
 * - 6 multi-part 3D PBR weapons with muzzle flash & recoil kinematics
 * - Bottom-center ground pivot (y = 0 at boot soles)
 */
export class RobloxCharacter {
  public readonly root = new THREE.Group();
  public readonly hipsGroup = new THREE.Group();
  public readonly torsoGroup = new THREE.Group();
  public readonly headPivot = new THREE.Group();
  public readonly leftArmPivot = new THREE.Group();
  public readonly rightArmPivot = new THREE.Group();
  public readonly leftLegPivot = new THREE.Group();
  public readonly rightLegPivot = new THREE.Group();
  public readonly weaponMount = new THREE.Group();
  public readonly parachuteGroup = new THREE.Group();
  public readonly muzzleAnchor = new THREE.Object3D();

  public readonly hitMeshes: THREE.Mesh[] = [];
  private readonly disposablesGeo: THREE.BufferGeometry[] = [];
  private readonly disposablesMat: THREE.Material[] = [];
  private readonly disposablesTex: THREE.Texture[] = [];

  private weaponModels = new Map<WeaponId, THREE.Group>();
  private currentWeaponId: WeaponId = 'usp';
  private muzzleFlashMesh: THREE.Mesh;
  private muzzleFlashTimer = 0;
  private recoilAmount = 0;

  private helmetMesh: THREE.Group;
  private vestMesh: THREE.Group;
  private medkitHoldMesh: THREE.Group;
  private contactShadowMesh: THREE.Mesh;

  private runPhase = 0;
  private lastStepHalfCycle = 0;
  private idleTime = Math.random() * 10;
  private deathProgress = 0;
  private hitFlashTimer = 0;
  private torsoMat: THREE.MeshStandardMaterial;

  constructor(
    public readonly entityId: string,
    outfit: OutfitPreset,
    textures: ProceduralTexturePack
  ) {
    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      this.disposablesGeo.push(g);
      return g;
    };
    const trackMat = <T extends THREE.Material>(m: T): T => {
      this.disposablesMat.push(m);
      return m;
    };

    // --- Materials (varied roughness/metalness between cloth, skin, plastic, kevlar, metal) ---
    const skinMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: outfit.skinColor,
        roughness: 0.52,
        metalness: 0.02,
      })
    );
    const faceTex = createRobloxFaceTexture(outfit.skinColor, outfit.faceStyle);
    this.disposablesTex.push(faceTex);
    const faceMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: faceTex,
        roughness: 0.48,
        metalness: 0.02,
      })
    );

    this.torsoMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: outfit.shirtColor,
        roughness: 0.78,
        metalness: 0.05,
      })
    );
    const pantsMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: outfit.pantsColor,
        roughness: 0.84,
        metalness: 0.04,
      })
    );
    const bootMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x18181b,
        roughness: 0.6,
        metalness: 0.14,
      })
    );
    const vestMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: textures.kevlarWeave,
        color: outfit.vestColor,
        roughness: 0.72,
        metalness: 0.18,
      })
    );
    const accentMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: outfit.accentColor,
        roughness: 0.34,
        metalness: 0.35,
      })
    );
    const hairMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: outfit.hairColor,
        roughness: 0.74,
        metalness: 0.04,
      })
    );
    const gloveMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x27272a,
        roughness: 0.65,
        metalness: 0.12,
      })
    );

    const registerHitMesh = (mesh: THREE.Mesh, hitPart: 'head' | 'body') => {
      mesh.userData = { entityId, hitPart };
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.hitMeshes.push(mesh);
      return mesh;
    };

    // --- Soft Ground Contact Shadow ---
    const shadowMat = trackMat(
      new THREE.MeshBasicMaterial({
        map: textures.contactShadow,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      })
    );
    this.contactShadowMesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(1.35, 1.35)), shadowMat);
    this.contactShadowMesh.rotation.x = -Math.PI / 2;
    this.contactShadowMesh.position.y = 0.03;
    this.root.add(this.contactShadowMesh);

    // --- Hips Hierarchy (y = 0.82 above boots) ---
    this.hipsGroup.position.set(0, 0.82, 0);
    this.root.add(this.hipsGroup);

    // --- Blocky Roblox Legs (Left & Right) ---
    const buildLeg = (side: -1 | 1, pivot: THREE.Group) => {
      pivot.position.set(side * 0.19, 0, 0);
      const legGeo = trackGeo(new THREE.BoxGeometry(0.34, 0.62, 0.36));
      const leg = registerHitMesh(new THREE.Mesh(legGeo, pantsMat), 'body');
      leg.position.y = -0.31;
      pivot.add(leg);

      // Tactical knee pad
      const knee = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.36, 0.16, 0.08)), bootMat);
      knee.position.set(0, -0.38, 0.17);
      pivot.add(knee);

      // Combat boot
      const boot = registerHitMesh(new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.36, 0.22, 0.42)), bootMat), 'body');
      boot.position.set(0, -0.71, 0.03);
      pivot.add(boot);

      this.hipsGroup.add(pivot);
    };
    buildLeg(-1, this.leftLegPivot);
    buildLeg(1, this.rightLegPivot);

    // --- Blocky Roblox Torso ---
    this.torsoGroup.position.set(0, 0.02, 0);
    this.hipsGroup.add(this.torsoGroup);

    const torsoMesh = registerHitMesh(new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.76, 0.78, 0.42)), this.torsoMat), 'body');
    torsoMesh.position.y = 0.39;
    this.torsoGroup.add(torsoMesh);

    // Utility Belt
    const belt = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.8, 0.12, 0.46)), bootMat);
    belt.position.y = 0.06;
    this.torsoGroup.add(belt);
    const buckle = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.16, 0.1, 0.06)), accentMat);
    buckle.position.set(0, 0.06, 0.23);
    this.torsoGroup.add(buckle);

    // Upgradeable Tactical Vest (Plate Carrier + Pouches)
    this.vestMesh = new THREE.Group();
    const plate = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.8, 0.56, 0.48)), vestMat);
    plate.position.y = 0.42;
    plate.castShadow = true;
    this.vestMesh.add(plate);
    for (const px of [-0.2, 0, 0.2]) {
      const pouch = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.14, 0.2, 0.1)), bootMat);
      pouch.position.set(px, 0.28, 0.26);
      this.vestMesh.add(pouch);
    }
    const accentStripe = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.76, 0.07, 0.5)), accentMat);
    accentStripe.position.y = 0.62;
    this.vestMesh.add(accentStripe);
    this.torsoGroup.add(this.vestMesh);

    // Tactical Backpack
    const pack = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.54, 0.56, 0.26)), vestMat);
    pack.position.set(0, 0.44, -0.32);
    pack.castShadow = true;
    this.torsoGroup.add(pack);
    const packFlap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.56, 0.16, 0.28)), accentMat);
    packFlap.position.set(0, 0.66, -0.32);
    this.torsoGroup.add(packFlap);

    // --- Roblox Head (Rounded Blocky Head with Procedural Face!) ---
    this.headPivot.position.set(0, 0.8, 0);
    this.torsoGroup.add(this.headPivot);

    const neck = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.14, 0.16, 0.14, 10)), skinMat);
    neck.position.y = 0.05;
    this.headPivot.add(neck);

    // Classic blocky-slightly-beveled Roblox head box with face on +Z
    const headMats = [skinMat, skinMat, skinMat, skinMat, faceMat, skinMat];
    const headBox = registerHitMesh(new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.52, 0.52, 0.52)), headMats), 'head');
    headBox.position.y = 0.32;
    this.headPivot.add(headBox);

    // Hair / Outfit Headgear
    if (outfit.headgear === 'headband') {
      const hair = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.56, 0.18, 0.56)), hairMat);
      hair.position.y = 0.56;
      this.headPivot.add(hair);
      const band = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.55, 0.1, 0.55)), accentMat);
      band.position.y = 0.49;
      this.headPivot.add(band);
    } else if (outfit.headgear === 'cap') {
      const capCrown = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.56, 0.2, 0.56)), accentMat);
      capCrown.position.y = 0.57;
      this.headPivot.add(capCrown);
      const capBrim = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.52, 0.06, 0.26)), bootMat);
      capBrim.position.set(0, 0.49, 0.36);
      this.headPivot.add(capBrim);
    } else if (outfit.headgear === 'visor') {
      const hair = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.55, 0.16, 0.56)), hairMat);
      hair.position.y = 0.56;
      this.headPivot.add(hair);
      const earL = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.08, 0.22, 0.22)), accentMat);
      earL.position.set(-0.29, 0.33, 0);
      const earR = earL.clone();
      earR.position.x = 0.29;
      this.headPivot.add(earL, earR);
    } else {
      const hood = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.57, 0.22, 0.57)), hairMat);
      hood.position.y = 0.56;
      this.headPivot.add(hood);
    }

    // Upgradeable Level 1-3 Combat Helmet (hidden until looted)
    this.helmetMesh = new THREE.Group();
    const helmShell = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.6, 0.3, 0.6)), bootMat);
    helmShell.position.y = 0.54;
    const helmVisor = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.56, 0.12, 0.1)),
      trackMat(new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.12, metalness: 0.85 }))
    );
    helmVisor.position.set(0, 0.44, 0.29);
    this.helmetMesh.add(helmShell, helmVisor);
    this.helmetMesh.visible = false;
    this.headPivot.add(this.helmetMesh);

    // --- Blocky Roblox Arms ---
    const buildArm = (side: -1 | 1, pivot: THREE.Group) => {
      pivot.position.set(side * 0.54, 0.72, 0);
      const sleeve = registerHitMesh(new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.28, 0.46, 0.3)), this.torsoMat), 'body');
      sleeve.position.y = -0.18;
      pivot.add(sleeve);

      const forearm = registerHitMesh(new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.26, 0.22, 0.28)), skinMat), 'body');
      forearm.position.y = -0.5;
      pivot.add(forearm);

      const glove = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.27, 0.16, 0.29)), gloveMat);
      glove.position.y = -0.66;
      pivot.add(glove);

      // Shoulder armor pad
      const pad = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.32, 0.18, 0.34)), vestMat);
      pad.position.set(side * 0.02, -0.02, 0);
      pivot.add(pad);

      this.torsoGroup.add(pivot);
    };
    buildArm(-1, this.leftArmPivot);
    buildArm(1, this.rightArmPivot);

    // --- Weapon Mount Socket in Right Hand ---
    this.weaponMount.position.set(0, -0.66, 0.14);
    this.rightArmPivot.add(this.weaponMount);

    // --- Build All 6 Multi-Part 3D Weapons ---
    this.buildAllWeapons(trackGeo, trackMat);

    // --- Muzzle Flash Star ---
    const flashMat = trackMat(
      new THREE.MeshBasicMaterial({
        map: textures.muzzleFlash,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      })
    );
    const fGeo = trackGeo(new THREE.PlaneGeometry(0.62, 0.62));
    this.muzzleFlashMesh = new THREE.Mesh(fGeo, flashMat);
    const fCross = new THREE.Mesh(fGeo, flashMat);
    fCross.rotation.y = Math.PI / 2;
    this.muzzleFlashMesh.add(fCross);
    this.muzzleFlashMesh.visible = false;
    this.muzzleAnchor.add(this.muzzleFlashMesh);
    this.weaponMount.add(this.muzzleAnchor);

    // --- Medkit Hold Prop (shown when healing) ---
    this.medkitHoldMesh = new THREE.Group();
    const mkBox = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.34, 0.24, 0.16)),
      trackMat(new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4, metalness: 0.1 }))
    );
    const mkCrossMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x10b981, emissive: 0x059669, emissiveIntensity: 0.5 }));
    const mkC1 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.16, 0.05, 0.18)), mkCrossMat);
    const mkC2 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.05, 0.16, 0.18)), mkCrossMat);
    this.medkitHoldMesh.add(mkBox, mkC1, mkC2);
    this.medkitHoldMesh.position.set(0, 0.42, 0.42);
    this.medkitHoldMesh.visible = false;
    this.torsoGroup.add(this.medkitHoldMesh);

    // --- Parachute Rig (Canopy + Suspension Lines) ---
    this.buildParachute(outfit.accentColor, trackGeo, trackMat);
    this.parachuteGroup.position.set(0, 0.8, -0.15);
    this.parachuteGroup.visible = false;
    this.torsoGroup.add(this.parachuteGroup);

    this.setWeapon('usp');
  }

  private buildParachute(
    accentHex: number,
    trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
    trackMat: <T extends THREE.Material>(m: T) => T
  ): void {
    const canopyMat1 = trackMat(new THREE.MeshStandardMaterial({ color: accentHex, roughness: 0.65, side: THREE.DoubleSide }));
    const canopyMat2 = trackMat(new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.65, side: THREE.DoubleSide }));
    const cordMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xe2e8f0 }));

    // 5-cell curved ram-air parachute wing
    for (let i = -2; i <= 2; i++) {
      const cell = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.92, 0.14, 1.85)), i % 2 === 0 ? canopyMat1 : canopyMat2);
      cell.position.set(i * 0.88, 3.4 - Math.abs(i) * 0.16, 0);
      cell.rotation.z = -i * 0.16;
      cell.castShadow = true;
      this.parachuteGroup.add(cell);
    }

    // 4 suspension cords
    const cordGeo = trackGeo(new THREE.CylinderGeometry(0.015, 0.015, 3.4, 4));
    for (const [cx, cz] of [
      [-1.5, -0.55],
      [1.5, -0.55],
      [-1.5, 0.55],
      [1.5, 0.55],
    ]) {
      const cord = new THREE.Mesh(cordGeo, cordMat);
      cord.position.set(cx * 0.55, 1.65, cz * 0.45);
      cord.rotation.z = -cx * 0.25;
      cord.rotation.x = cz * 0.2;
      this.parachuteGroup.add(cord);
    }
  }

  private buildAllWeapons(
    trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
    trackMat: <T extends THREE.Material>(m: T) => T
  ): void {
    const gunMetal = trackMat(new THREE.MeshStandardMaterial({ color: 0x262930, roughness: 0.3, metalness: 0.84 }));
    const steelBarrel = trackMat(new THREE.MeshStandardMaterial({ color: 0x525866, roughness: 0.24, metalness: 0.9 }));
    const polymer = trackMat(new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.72, metalness: 0.15 }));
    const wood = trackMat(new THREE.MeshStandardMaterial({ color: 0x854d27, roughness: 0.74, metalness: 0.06 }));
    const olive = trackMat(new THREE.MeshStandardMaterial({ color: 0x3f6212, roughness: 0.58, metalness: 0.25 }));
    const opticLens = trackMat(new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.1, metalness: 0.92 }));

    const addPart = (g: THREE.Group, w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material) => {
      const mesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w, h, d)), m);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      g.add(mesh);
      return mesh;
    };

    // 1. AK-47 (classic wooden stock + curved mag + long barrel)
    const ak = new THREE.Group();
    addPart(ak, 0.1, 0.14, 0.54, 0, 0.04, 0.14, gunMetal); // receiver
    addPart(ak, 0.08, 0.12, 0.34, 0, 0.02, -0.26, wood); // stock
    addPart(ak, 0.09, 0.11, 0.28, 0, 0.04, 0.5, wood); // handguard
    addPart(ak, 0.045, 0.045, 0.42, 0, 0.06, 0.78, steelBarrel); // barrel
    const akMag = addPart(ak, 0.065, 0.28, 0.11, 0, -0.14, 0.28, gunMetal);
    akMag.rotation.x = 0.24;
    addPart(ak, 0.06, 0.16, 0.08, 0, -0.08, -0.02, wood); // grip
    ak.userData.muzzleZ = 1.02;
    this.weaponModels.set('ak47', ak);

    // 2. M4A1 (tactical polymer rail + red dot sight + collapsible stock)
    const m4 = new THREE.Group();
    addPart(m4, 0.1, 0.14, 0.52, 0, 0.04, 0.15, polymer);
    addPart(m4, 0.08, 0.14, 0.3, 0, 0.03, -0.24, polymer);
    addPart(m4, 0.09, 0.1, 0.34, 0, 0.05, 0.52, gunMetal);
    addPart(m4, 0.045, 0.045, 0.32, 0, 0.06, 0.78, steelBarrel);
    addPart(m4, 0.065, 0.25, 0.1, 0, -0.13, 0.26, gunMetal);
    addPart(m4, 0.07, 0.08, 0.16, 0, 0.15, 0.16, gunMetal); // holo optic
    addPart(m4, 0.05, 0.05, 0.02, 0, 0.15, 0.24, opticLens);
    m4.userData.muzzleZ = 0.98;
    this.weaponModels.set('m4a1', m4);

    // 3. MP40 (compact SMG + vertical slim mag + wireframe stock)
    const mp40 = new THREE.Group();
    addPart(mp40, 0.09, 0.12, 0.44, 0, 0.04, 0.16, gunMetal);
    addPart(mp40, 0.05, 0.05, 0.28, 0, 0.05, 0.48, steelBarrel);
    addPart(mp40, 0.055, 0.32, 0.075, 0, -0.14, 0.3, polymer); // long SMG mag
    addPart(mp40, 0.06, 0.15, 0.08, 0, -0.08, 0.0, polymer);
    addPart(mp40, 0.06, 0.06, 0.24, 0, 0.02, -0.16, steelBarrel);
    mp40.userData.muzzleZ = 0.66;
    this.weaponModels.set('mp40', mp40);

    // 4. M1887 (iconic double-barrel wood-and-steel shotgun)
    const sg = new THREE.Group();
    addPart(sg, 0.11, 0.13, 0.4, 0, 0.03, 0.12, wood);
    addPart(sg, 0.09, 0.12, 0.32, 0, 0.0, -0.22, wood);
    addPart(sg, 0.055, 0.055, 0.66, -0.03, 0.08, 0.56, steelBarrel); // twin barrel L
    addPart(sg, 0.055, 0.055, 0.66, 0.03, 0.08, 0.56, steelBarrel); // twin barrel R
    addPart(sg, 0.08, 0.08, 0.34, 0, 0.02, 0.44, wood); // pump grip
    sg.userData.muzzleZ = 0.94;
    this.weaponModels.set('m1887', sg);

    // 5. AWM (olive-drab long bolt-action sniper + large telescopic scope + muzzle brake)
    const awm = new THREE.Group();
    addPart(awm, 0.1, 0.15, 0.72, 0, 0.03, 0.18, olive);
    addPart(awm, 0.08, 0.14, 0.38, 0, 0.01, -0.32, olive);
    addPart(awm, 0.05, 0.05, 0.68, 0, 0.07, 0.84, steelBarrel);
    addPart(awm, 0.08, 0.07, 0.12, 0, 0.07, 1.2, gunMetal); // muzzle brake
    // Telescopic scope
    const scope = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.05, 0.045, 0.42, 10)), gunMetal);
    scope.rotation.x = Math.PI / 2;
    scope.position.set(0, 0.18, 0.22);
    awm.add(scope);
    addPart(awm, 0.08, 0.08, 0.02, 0, 0.18, 0.43, opticLens);
    addPart(awm, 0.07, 0.16, 0.14, 0, -0.1, 0.24, polymer);
    awm.userData.muzzleZ = 1.28;
    this.weaponModels.set('awm', awm);

    // 6. USP Pistol
    const usp = new THREE.Group();
    addPart(usp, 0.075, 0.1, 0.32, 0, 0.05, 0.14, gunMetal);
    addPart(usp, 0.06, 0.18, 0.09, 0, -0.06, 0.02, polymer);
    addPart(usp, 0.045, 0.045, 0.1, 0, 0.06, 0.33, steelBarrel);
    usp.userData.muzzleZ = 0.4;
    this.weaponModels.set('usp', usp);

    this.weaponModels.forEach((model) => {
      model.visible = false;
      this.weaponMount.add(model);
    });
  }

  public setWeapon(id: WeaponId): void {
    this.currentWeaponId = id;
    this.weaponModels.forEach((m, key) => {
      m.visible = key === id;
    });
    const active = this.weaponModels.get(id);
    const mz = (active?.userData.muzzleZ as number) ?? 0.6;
    this.muzzleAnchor.position.set(0, 0.06, mz);
  }

  public setArmorVisuals(helmetLevel: number, vestLevel: number): void {
    this.helmetMesh.visible = helmetLevel > 0;
    this.vestMesh.visible = vestLevel >= 0;
    const scale = 1 + vestLevel * 0.03;
    this.vestMesh.scale.set(scale, 1, scale);
  }

  public triggerFireVisual(): void {
    this.recoilAmount = Math.min(0.45, this.recoilAmount + 0.26);
    this.muzzleFlashTimer = 0.055;
    this.muzzleFlashMesh.visible = true;
    this.muzzleFlashMesh.rotation.z = Math.random() * Math.PI * 2;
    const s = 0.8 + Math.random() * 0.5;
    this.muzzleFlashMesh.scale.set(s, s, s);
  }

  public triggerHitFlash(): void {
    this.hitFlashTimer = 0.12;
  }

  public getMuzzleWorldPosition(target: THREE.Vector3): THREE.Vector3 {
    this.muzzleAnchor.getWorldPosition(target);
    return target;
  }

  public updateAnimation(dt: number, input: CharacterAnimInput): void {
    this.idleTime += dt;
    const damp = (cur: number, tgt: number, lambda: number) => THREE.MathUtils.damp(cur, tgt, lambda, dt);

    // Hit flash recovery
    if (this.hitFlashTimer > 0) {
      this.hitFlashTimer -= dt;
      this.torsoMat.emissive.setHex(0x991b1b);
      this.torsoMat.emissiveIntensity = 0.65;
    } else {
      this.torsoMat.emissiveIntensity = 0;
    }

    // Muzzle flash timer
    if (this.muzzleFlashTimer > 0) {
      this.muzzleFlashTimer -= dt;
      if (this.muzzleFlashTimer <= 0) {
        this.muzzleFlashMesh.visible = false;
      }
    }
    this.recoilAmount = damp(this.recoilAmount, 0, 14);

    // Parachute visibility & ground contact shadow
    this.parachuteGroup.visible = input.isParachuting;
    this.contactShadowMesh.visible = !input.isSkydiving && !input.isParachuting && !input.isDead;
    this.medkitHoldMesh.visible = input.isHealing && !input.isDead;

    // --- Death Tumble Animation ---
    if (input.isDead) {
      this.deathProgress = Math.min(1, this.deathProgress + dt * 3.4);
      const ease = 1 - Math.pow(1 - this.deathProgress, 3);
      this.hipsGroup.rotation.x = -ease * (Math.PI * 0.48);
      this.hipsGroup.position.y = THREE.MathUtils.lerp(0.82, 0.24, ease);
      this.leftArmPivot.rotation.set(-0.6 * ease, 0, -0.8 * ease);
      this.rightArmPivot.rotation.set(-0.5 * ease, 0, 0.7 * ease);
      this.leftLegPivot.rotation.x = 0.25 * ease;
      this.rightLegPivot.rotation.x = -0.15 * ease;
      return;
    }
    this.deathProgress = 0;

    // --- Victory BOOYAH! Celebration ---
    if (input.isVictory) {
      const bounce = Math.abs(Math.sin(this.idleTime * 6.5));
      this.hipsGroup.position.y = damp(this.hipsGroup.position.y, 0.82 + bounce * 0.22, 14);
      this.hipsGroup.rotation.x = damp(this.hipsGroup.rotation.x, 0, 10);
      this.leftLegPivot.rotation.x = damp(this.leftLegPivot.rotation.x, Math.sin(this.idleTime * 6.5) * 0.35, 14);
      this.rightLegPivot.rotation.x = damp(this.rightLegPivot.rotation.x, -Math.sin(this.idleTime * 6.5) * 0.35, 14);
      this.leftArmPivot.rotation.x = damp(this.leftArmPivot.rotation.x, -2.6 + Math.sin(this.idleTime * 10) * 0.25, 14);
      this.leftArmPivot.rotation.z = damp(this.leftArmPivot.rotation.z, -0.35, 10);
      this.rightArmPivot.rotation.x = damp(this.rightArmPivot.rotation.x, -2.5 + Math.cos(this.idleTime * 10) * 0.25, 14);
      this.rightArmPivot.rotation.z = damp(this.rightArmPivot.rotation.z, 0.35, 10);
      this.torsoGroup.rotation.x = damp(this.torsoGroup.rotation.x, -0.08, 8);
      this.headPivot.rotation.x = damp(this.headPivot.rotation.x, -0.1, 8);
      return;
    }

    // --- Skydiving & Parachute Drop Animations ---
    if (input.isSkydiving) {
      this.hipsGroup.rotation.x = damp(this.hipsGroup.rotation.x, 1.32, 7);
      this.hipsGroup.position.y = damp(this.hipsGroup.position.y, 0.82, 8);
      this.leftArmPivot.rotation.x = damp(this.leftArmPivot.rotation.x, -0.4, 8);
      this.leftArmPivot.rotation.z = damp(this.leftArmPivot.rotation.z, -1.15 + Math.sin(this.idleTime * 12) * 0.08, 12);
      this.rightArmPivot.rotation.x = damp(this.rightArmPivot.rotation.x, -0.4, 8);
      this.rightArmPivot.rotation.z = damp(this.rightArmPivot.rotation.z, 1.15 - Math.sin(this.idleTime * 12) * 0.08, 12);
      this.leftLegPivot.rotation.x = damp(this.leftLegPivot.rotation.x, 0.25, 8);
      this.rightLegPivot.rotation.x = damp(this.rightLegPivot.rotation.x, -0.25, 8);
      this.headPivot.rotation.x = damp(this.headPivot.rotation.x, -0.65, 8);
      return;
    }

    if (input.isParachuting) {
      this.hipsGroup.rotation.x = damp(this.hipsGroup.rotation.x, 0.08, 7);
      this.hipsGroup.position.y = damp(this.hipsGroup.position.y, 0.82, 8);
      this.leftArmPivot.rotation.x = damp(this.leftArmPivot.rotation.x, -2.3, 8);
      this.leftArmPivot.rotation.z = damp(this.leftArmPivot.rotation.z, -0.45, 8);
      this.rightArmPivot.rotation.x = damp(this.rightArmPivot.rotation.x, -2.3, 8);
      this.rightArmPivot.rotation.z = damp(this.rightArmPivot.rotation.z, 0.45, 8);
      const sway = Math.sin(this.idleTime * 3.2) * 0.16;
      this.leftLegPivot.rotation.x = damp(this.leftLegPivot.rotation.x, 0.18 + sway, 8);
      this.rightLegPivot.rotation.x = damp(this.rightLegPivot.rotation.x, 0.18 - sway, 8);
      this.headPivot.rotation.x = damp(this.headPivot.rotation.x, 0.15, 8);
      return;
    }

    // --- Grounded / Combat Movement Kinematics ---
    this.hipsGroup.rotation.x = damp(this.hipsGroup.rotation.x, 0, 12);

    const moving = input.speedRatio > 0.06;
    if (moving && !input.isAirborne) {
      const freq = input.isCrouching ? 6.2 : 8.5 + input.speedRatio * 3.6;
      this.runPhase += dt * freq;
      const halfCycle = Math.floor(this.runPhase / Math.PI);
      if (halfCycle !== this.lastStepHalfCycle) {
        this.lastStepHalfCycle = halfCycle;
        input.onFootstep?.();
      }
    }

    const legAmp = moving && !input.isAirborne ? Math.min(0.85, input.speedRatio * 0.68) * (input.isCrouching ? 0.65 : 1) : 0;
    const targetLeftLeg = input.isAirborne ? -0.45 : Math.sin(this.runPhase) * legAmp;
    const targetRightLeg = input.isAirborne ? 0.35 : -Math.sin(this.runPhase) * legAmp;

    this.leftLegPivot.rotation.x = damp(this.leftLegPivot.rotation.x, targetLeftLeg, 15);
    this.rightLegPivot.rotation.x = damp(this.rightLegPivot.rotation.x, targetRightLeg, 15);

    // Hip bob & crouch height
    const baseHipY = input.isCrouching ? 0.56 : 0.82;
    const bob = moving && !input.isAirborne ? Math.abs(Math.cos(this.runPhase)) * 0.065 * Math.min(1, input.speedRatio) : Math.sin(this.idleTime * 2.4) * 0.014;
    this.hipsGroup.position.y = damp(this.hipsGroup.position.y, baseHipY + bob, 14);

    // Forward torso lean on sprint or crouch
    const targetTorsoPitch = input.isCrouching ? 0.24 : moving ? 0.09 * Math.min(1.2, input.speedRatio) : 0;
    this.torsoGroup.rotation.x = damp(this.torsoGroup.rotation.x, targetTorsoPitch, 12);

    // Head tracks pitch smoothly
    this.headPivot.rotation.x = damp(this.headPivot.rotation.x, THREE.MathUtils.clamp(-input.aimPitch * 0.55, -0.5, 0.5), 14);

    // Arms & Weapon Pose
    const isTwoHanded = this.currentWeaponId !== 'usp';
    if (input.isHealing) {
      this.rightArmPivot.rotation.x = damp(this.rightArmPivot.rotation.x, -1.05, 12);
      this.rightArmPivot.rotation.y = damp(this.rightArmPivot.rotation.y, -0.45, 12);
      this.rightArmPivot.rotation.z = damp(this.rightArmPivot.rotation.z, 0.15, 12);
      this.leftArmPivot.rotation.x = damp(this.leftArmPivot.rotation.x, -1.05, 12);
      this.leftArmPivot.rotation.y = damp(this.leftArmPivot.rotation.y, 0.45, 12);
      this.leftArmPivot.rotation.z = damp(this.leftArmPivot.rotation.z, -0.15, 12);
    } else if (input.isReloading) {
      const cycle = Math.sin(input.reloadProgress * Math.PI * 2);
      this.rightArmPivot.rotation.x = damp(this.rightArmPivot.rotation.x, -1.15, 14);
      this.rightArmPivot.rotation.y = damp(this.rightArmPivot.rotation.y, -0.32, 14);
      this.rightArmPivot.rotation.z = damp(this.rightArmPivot.rotation.z, 0.25, 14);
      this.leftArmPivot.rotation.x = damp(this.leftArmPivot.rotation.x, -0.85 + cycle * 0.48, 16);
      this.leftArmPivot.rotation.y = damp(this.leftArmPivot.rotation.y, 0.55, 14);
      this.leftArmPivot.rotation.z = damp(this.leftArmPivot.rotation.z, -0.15, 14);
    } else {
      const aimRaise = input.isAiming ? -1.52 : -1.28;
      const pitchOff = THREE.MathUtils.clamp(-input.aimPitch * 0.72, -0.65, 0.65);
      const swayX = moving ? Math.sin(this.runPhase) * 0.06 : Math.sin(this.idleTime * 2.1) * 0.02;

      this.rightArmPivot.rotation.x = damp(this.rightArmPivot.rotation.x, aimRaise + pitchOff - this.recoilAmount, 18);
      this.rightArmPivot.rotation.y = damp(this.rightArmPivot.rotation.y, isTwoHanded ? -0.18 : 0, 14);
      this.rightArmPivot.rotation.z = damp(this.rightArmPivot.rotation.z, swayX, 14);

      if (isTwoHanded || input.isAiming) {
        // Left hand grips weapon forend
        this.leftArmPivot.rotation.x = damp(this.leftArmPivot.rotation.x, aimRaise + 0.08 + pitchOff - this.recoilAmount * 0.75, 18);
        this.leftArmPivot.rotation.y = damp(this.leftArmPivot.rotation.y, 0.62, 14);
        this.leftArmPivot.rotation.z = damp(this.leftArmPivot.rotation.z, -0.12 - swayX, 14);
      } else {
        // Pistol off-hand swing while running
        this.leftArmPivot.rotation.x = damp(this.leftArmPivot.rotation.x, moving ? -Math.sin(this.runPhase) * 0.55 : -0.12, 14);
        this.leftArmPivot.rotation.y = damp(this.leftArmPivot.rotation.y, 0, 12);
        this.leftArmPivot.rotation.z = damp(this.leftArmPivot.rotation.z, -0.08, 12);
      }
    }

    // Weapon kickback offset
    this.weaponMount.position.z = damp(this.weaponMount.position.z, 0.14 - this.recoilAmount * 0.22, 20);
  }

  public dispose(): void {
    this.disposablesGeo.forEach((g) => g.dispose());
    this.disposablesMat.forEach((m) => m.dispose());
    this.disposablesTex.forEach((t) => t.dispose());
  }
}
