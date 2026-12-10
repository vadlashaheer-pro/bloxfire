import * as THREE from 'three';
import { OutfitPreset } from './types';

export interface ProceduralTexturePack {
  terrainDetail: THREE.CanvasTexture;
  concreteWall: THREE.CanvasTexture;
  brickWall: THREE.CanvasTexture;
  corrugatedMetal: THREE.CanvasTexture;
  woodPlanks: THREE.CanvasTexture;
  roofTiles: THREE.CanvasTexture;
  glooShield: THREE.CanvasTexture;
  kevlarWeave: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  muzzleFlash: THREE.CanvasTexture;
  dispose: () => void;
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  anisotropy: number,
  repeatX = 1,
  repeatY = 1,
  isColor = true
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

export function createProceduralTexturePack(maxAnisotropy: number): ProceduralTexturePack {
  const aniso = Math.max(1, Math.min(maxAnisotropy, 16));
  const created: THREE.CanvasTexture[] = [];

  // 1. Terrain micro-detail (subtle grass/soil grain blended with vertex colors)
  const terrainCanvas = document.createElement('canvas');
  terrainCanvas.width = 256;
  terrainCanvas.height = 256;
  const tCtx = terrainCanvas.getContext('2d')!;
  tCtx.fillStyle = '#d8d8d0';
  tCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 6500; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const v = 185 + Math.floor(Math.random() * 60);
    tCtx.fillStyle = `rgb(${v},${v},${v - 6})`;
    tCtx.fillRect(x, y, 2, 2);
  }
  for (let i = 0; i < 420; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    tCtx.fillStyle = 'rgba(70,80,55,0.12)';
    tCtx.fillRect(x, y, 3, 5);
  }
  const terrainDetail = finalizeTexture(terrainCanvas, aniso, 28, 28, true);
  created.push(terrainDetail);

  // 2. Weathered tropical concrete / plaster wall
  const concCanvas = document.createElement('canvas');
  concCanvas.width = 256;
  concCanvas.height = 256;
  const cCtx = concCanvas.getContext('2d')!;
  cCtx.fillStyle = '#c8c3b8';
  cCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4000; i++) {
    const shade = 180 + Math.floor(Math.random() * 35);
    cCtx.fillStyle = `rgba(${shade},${shade - 4},${shade - 10},0.28)`;
    cCtx.fillRect(Math.random() * 256, Math.random() * 256, 3, 3);
  }
  // Panel seam lines & subtle weathering streaks
  cCtx.strokeStyle = 'rgba(72,68,62,0.28)';
  cCtx.lineWidth = 2;
  for (let y = 64; y < 256; y += 64) {
    cCtx.beginPath();
    cCtx.moveTo(0, y);
    cCtx.lineTo(256, y);
    cCtx.stroke();
  }
  const grad = cCtx.createLinearGradient(0, 180, 0, 256);
  grad.addColorStop(0, 'rgba(60,54,46,0)');
  grad.addColorStop(1, 'rgba(60,54,46,0.22)');
  cCtx.fillStyle = grad;
  cCtx.fillRect(0, 180, 256, 76);
  const concreteWall = finalizeTexture(concCanvas, aniso, 2, 2, true);
  created.push(concreteWall);

  // 3. Weathered Brick (Clock Tower)
  const brickCanvas = document.createElement('canvas');
  brickCanvas.width = 256;
  brickCanvas.height = 256;
  const bCtx = brickCanvas.getContext('2d')!;
  bCtx.fillStyle = '#756b63';
  bCtx.fillRect(0, 0, 256, 256);
  const rows = 16;
  const cols = 8;
  const bh = 256 / rows;
  const bw = 256 / cols;
  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * (bw * 0.5);
    for (let c = -1; c <= cols; c++) {
      const red = 132 + Math.floor(Math.random() * 34);
      const grn = 68 + Math.floor(Math.random() * 22);
      const blu = 52 + Math.floor(Math.random() * 16);
      bCtx.fillStyle = `rgb(${red},${grn},${blu})`;
      bCtx.fillRect(c * bw + offset + 1.5, r * bh + 1.5, bw - 3, bh - 3);
    }
  }
  const brickWall = finalizeTexture(brickCanvas, aniso, 2, 2, true);
  created.push(brickWall);

  // 4. Corrugated steel (Factory & Shipping Containers)
  const metalCanvas = document.createElement('canvas');
  metalCanvas.width = 256;
  metalCanvas.height = 256;
  const mCtx = metalCanvas.getContext('2d')!;
  for (let x = 0; x < 256; x++) {
    const wave = Math.sin((x / 256) * Math.PI * 24) * 0.5 + 0.5;
    const v = Math.floor(165 + wave * 65);
    mCtx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    mCtx.fillRect(x, 0, 1, 256);
  }
  // Subtle rust flecks
  for (let i = 0; i < 180; i++) {
    mCtx.fillStyle = 'rgba(130,68,35,0.2)';
    mCtx.fillRect(Math.random() * 256, Math.random() * 256, 4, 8);
  }
  const corrugatedMetal = finalizeTexture(metalCanvas, aniso, 2, 1, true);
  created.push(corrugatedMetal);

  // 5. Timber planks (Mill & Crates)
  const woodCanvas = document.createElement('canvas');
  woodCanvas.width = 256;
  woodCanvas.height = 256;
  const wCtx = woodCanvas.getContext('2d')!;
  wCtx.fillStyle = '#9b7349';
  wCtx.fillRect(0, 0, 256, 256);
  for (let p = 0; p < 8; p++) {
    const y = p * 32;
    const shade = (Math.random() - 0.5) * 20;
    wCtx.fillStyle = `rgb(${155 + shade},${112 + shade},${72 + shade})`;
    wCtx.fillRect(0, y + 1, 256, 30);
    wCtx.strokeStyle = 'rgba(58,38,20,0.45)';
    wCtx.lineWidth = 2;
    wCtx.beginPath();
    wCtx.moveTo(0, y);
    wCtx.lineTo(256, y);
    wCtx.stroke();
    // Wood grain streaks
    for (let g = 0; g < 18; g++) {
      wCtx.fillStyle = 'rgba(70,45,22,0.12)';
      wCtx.fillRect(0, y + 3 + Math.random() * 24, 256, 1.5);
    }
  }
  const woodPlanks = finalizeTexture(woodCanvas, aniso, 1, 1, true);
  created.push(woodPlanks);

  // 6. Terracotta Roof Tiles
  const roofCanvas = document.createElement('canvas');
  roofCanvas.width = 256;
  roofCanvas.height = 256;
  const rCtx = roofCanvas.getContext('2d')!;
  rCtx.fillStyle = '#8b3e28';
  rCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 24) {
    for (let x = 0; x < 256; x += 24) {
      const shade = Math.floor((Math.random() - 0.5) * 22);
      rCtx.fillStyle = `rgb(${155 + shade},${72 + shade},${48 + shade})`;
      rCtx.fillRect(x + 1, y + 1, 22, 22);
      rCtx.fillStyle = 'rgba(40,16,8,0.28)';
      rCtx.fillRect(x, y + 20, 24, 4);
    }
  }
  const roofTiles = finalizeTexture(roofCanvas, aniso, 2, 2, true);
  created.push(roofTiles);

  // 7. Gloo Wall Hexagonal Reinforced Shield Texture
  const glooCanvas = document.createElement('canvas');
  glooCanvas.width = 256;
  glooCanvas.height = 256;
  const gCtx = glooCanvas.getContext('2d')!;
  const glooGrad = gCtx.createLinearGradient(0, 0, 0, 256);
  glooGrad.addColorStop(0, '#bae6fd');
  glooGrad.addColorStop(0.5, '#38bdf8');
  glooGrad.addColorStop(1, '#0284c7');
  gCtx.fillStyle = glooGrad;
  gCtx.fillRect(0, 0, 256, 256);
  gCtx.strokeStyle = 'rgba(255,255,255,0.42)';
  gCtx.lineWidth = 2;
  const hexR = 22;
  const hexH = Math.sqrt(3) * hexR;
  for (let row = -1; row < 12; row++) {
    for (let col = -1; col < 10; col++) {
      const cx = col * hexR * 1.5;
      const cy = row * hexH + (col % 2 === 0 ? 0 : hexH / 2);
      gCtx.beginPath();
      for (let k = 0; k < 6; k++) {
        const a = (Math.PI / 3) * k;
        const px = cx + hexR * Math.cos(a);
        const py = cy + hexR * Math.sin(a);
        if (k === 0) gCtx.moveTo(px, py);
        else gCtx.lineTo(px, py);
      }
      gCtx.closePath();
      gCtx.stroke();
    }
  }
  // Caution bottom stripe
  gCtx.fillStyle = 'rgba(15,23,42,0.55)';
  gCtx.fillRect(0, 224, 256, 32);
  gCtx.fillStyle = '#f8fafc';
  gCtx.fillRect(14, 236, 228, 6);
  const glooShield = finalizeTexture(glooCanvas, aniso, 1, 1, true);
  created.push(glooShield);

  // 8. Kevlar / Tactical Vest Weave
  const kevCanvas = document.createElement('canvas');
  kevCanvas.width = 128;
  kevCanvas.height = 128;
  const kCtx = kevCanvas.getContext('2d')!;
  kCtx.fillStyle = '#a1a1aa';
  kCtx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 8) {
    for (let x = 0; x < 128; x += 8) {
      const bright = ((x + y) / 8) % 2 === 0;
      kCtx.fillStyle = bright ? '#c4c4cc' : '#82828b';
      kCtx.fillRect(x, y, 7, 7);
    }
  }
  const kevlarWeave = finalizeTexture(kevCanvas, aniso, 2, 2, true);
  created.push(kevlarWeave);

  // 9. Soft radial contact shadow
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 128;
  shadowCanvas.height = 128;
  const sCtx = shadowCanvas.getContext('2d')!;
  const sGrad = sCtx.createRadialGradient(64, 64, 8, 64, 64, 60);
  sGrad.addColorStop(0, 'rgba(0,0,0,0.55)');
  sGrad.addColorStop(0.55, 'rgba(0,0,0,0.22)');
  sGrad.addColorStop(1, 'rgba(0,0,0,0)');
  sCtx.fillStyle = sGrad;
  sCtx.fillRect(0, 0, 128, 128);
  const contactShadow = new THREE.CanvasTexture(shadowCanvas);
  contactShadow.colorSpace = THREE.SRGBColorSpace;
  created.push(contactShadow);

  // 10. Muzzle flash starburst
  const flashCanvas = document.createElement('canvas');
  flashCanvas.width = 128;
  flashCanvas.height = 128;
  const fCtx = flashCanvas.getContext('2d')!;
  const fGrad = fCtx.createRadialGradient(64, 64, 2, 64, 64, 58);
  fGrad.addColorStop(0, 'rgba(255,255,240,1)');
  fGrad.addColorStop(0.25, 'rgba(255,215,90,0.92)');
  fGrad.addColorStop(0.6, 'rgba(255,120,20,0.45)');
  fGrad.addColorStop(1, 'rgba(255,90,0,0)');
  fCtx.fillStyle = fGrad;
  fCtx.fillRect(0, 0, 128, 128);
  const muzzleFlash = new THREE.CanvasTexture(flashCanvas);
  muzzleFlash.colorSpace = THREE.SRGBColorSpace;
  created.push(muzzleFlash);

  return {
    terrainDetail,
    concreteWall,
    brickWall,
    corrugatedMetal,
    woodPlanks,
    roofTiles,
    glooShield,
    kevlarWeave,
    contactShadow,
    muzzleFlash,
    dispose: () => {
      created.forEach((t) => t.dispose());
    },
  };
}

export function createRobloxFaceTexture(
  skinHex: number,
  faceStyle: OutfitPreset['faceStyle']
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  const c = new THREE.Color(skinHex);
  ctx.fillStyle = `#${c.getHexString()}`;
  ctx.fillRect(0, 0, 256, 256);

  // Subtle cheek shading
  ctx.fillStyle = 'rgba(180,95,70,0.12)';
  ctx.beginPath();
  ctx.arc(68, 152, 22, 0, Math.PI * 2);
  ctx.arc(188, 152, 22, 0, Math.PI * 2);
  ctx.fill();

  if (faceStyle === 'cool') {
    // Tactical dark shades + confident smirk
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.roundRect(42, 86, 78, 46, 10);
    ctx.roundRect(136, 86, 78, 46, 10);
    ctx.fill();
    ctx.fillRect(114, 98, 28, 10);
    // Lens reflection glint
    ctx.strokeStyle = 'rgba(148,210,255,0.65)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(56, 98);
    ctx.lineTo(78, 118);
    ctx.moveTo(150, 98);
    ctx.lineTo(172, 118);
    ctx.stroke();

    // Confident smirk
    ctx.strokeStyle = '#18181b';
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(96, 174);
    ctx.quadraticCurveTo(132, 186, 166, 166);
    ctx.stroke();
  } else {
    // Crisp Roblox-style expressive eyes
    ctx.fillStyle = '#111827';
    const eyeH = faceStyle === 'fierce' ? 24 : 30;
    ctx.beginPath();
    ctx.ellipse(84, 110, 14, eyeH * 0.5, 0, 0, Math.PI * 2);
    ctx.ellipse(172, 110, 14, eyeH * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Eye catchlight
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(89, 103, 4.5, 0, Math.PI * 2);
    ctx.arc(177, 103, 4.5, 0, Math.PI * 2);
    ctx.fill();

    // Eyebrows
    ctx.strokeStyle = '#18181b';
    ctx.lineWidth = 9;
    ctx.lineCap = 'round';
    if (faceStyle === 'fierce' || faceStyle === 'focused') {
      ctx.beginPath();
      ctx.moveTo(58, 76);
      ctx.lineTo(108, 88);
      ctx.moveTo(198, 76);
      ctx.lineTo(148, 88);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(64, 80);
      ctx.lineTo(104, 82);
      ctx.moveTo(152, 82);
      ctx.lineTo(192, 80);
      ctx.stroke();
    }

    // Mouth
    ctx.strokeStyle = '#18181b';
    ctx.lineWidth = 8;
    ctx.beginPath();
    if (faceStyle === 'classic') {
      // Classic iconic Roblox cheerful grin
      ctx.arc(128, 152, 34, 0.18 * Math.PI, 0.82 * Math.PI);
    } else if (faceStyle === 'fierce') {
      // Determined grit
      ctx.moveTo(96, 174);
      ctx.lineTo(160, 170);
    } else {
      // Focused tactical smile
      ctx.moveTo(94, 168);
      ctx.quadraticCurveTo(128, 184, 162, 168);
    }
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
