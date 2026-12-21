import * as THREE from 'three';

function createCanvas(size = 512): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function toTexture(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
  isColor = true
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.anisotropy = 8;
  return tex;
}

/**
 * Converts a grayscale height canvas into a proper tangent-space RGB Normal Map.
 */
function heightCanvasToNormalMap(
  heightCanvas: HTMLCanvasElement,
  strength = 2.4,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const srcCtx = heightCanvas.getContext('2d')!;
  const src = srcCtx.getImageData(0, 0, w, h).data;

  const [nCanvas, nCtx] = createCanvas(w);
  const dstImg = nCtx.createImageData(w, h);
  const dst = dstImg.data;

  const sample = (x: number, y: number) => {
    const wx = ((x % w) + w) % w;
    const wy = ((y % h) + h) % h;
    return src[(wy * w + wx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const u = sample(x, y - 1);
      const d = sample(x, y + 1);

      const dx = (l - r) * strength;
      const dy = (u - d) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.hypot(dx, dy, dz);

      const idx = (y * w + x) * 4;
      dst[idx] = Math.floor((dx * invLen * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.floor((dy * invLen * 0.5 + 0.5) * 255);
      dst[idx + 2] = Math.floor((dz * invLen * 0.5 + 0.5) * 255);
      dst[idx + 3] = 255;
    }
  }
  nCtx.putImageData(dstImg, 0, 0);
  return toTexture(nCanvas, repeatX, repeatY, false);
}

/**
 * High-detail natural terrain PBR set (albedo + tangent normal + roughness).
 * Designed to pair with vertex colors for seamless grass / dirt / alpine rock splatting.
 */
export function createTerrainPBRMaps(repeat = 26): {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const size = 512;
  const [cCanvas, cCtx] = createCanvas(size);
  const [hCanvas, hCtx] = createCanvas(size);
  const [rCanvas, rCtx] = createCanvas(size);

  // Neutral-warm base so vertex colors tint cleanly without muddying
  cCtx.fillStyle = '#c8cbb8';
  cCtx.fillRect(0, 0, size, size);
  hCtx.fillStyle = '#808080';
  hCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#d8d8d8';
  rCtx.fillRect(0, 0, size, size);

  // Organic soil/turf patches
  for (let i = 0; i < 160; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const rad = 14 + Math.random() * 44;
    const shade = Math.random() > 0.5 ? 218 : 165;
    const grad = cCtx.createRadialGradient(x, y, 2, x, y, rad);
    grad.addColorStop(0, `rgba(${shade},${shade + 4},${shade - 10},0.34)`);
    grad.addColorStop(1, 'rgba(180,180,170,0)');
    cCtx.fillStyle = grad;
    cCtx.beginPath();
    cCtx.arc(x, y, rad, 0, Math.PI * 2);
    cCtx.fill();

    const hVal = Math.random() > 0.5 ? 195 : 75;
    const hGrad = hCtx.createRadialGradient(x, y, 2, x, y, rad);
    hGrad.addColorStop(0, `rgba(${hVal},${hVal},${hVal},0.45)`);
    hGrad.addColorStop(1, 'rgba(128,128,128,0)');
    hCtx.fillStyle = hGrad;
    hCtx.beginPath();
    hCtx.arc(x, y, rad, 0, Math.PI * 2);
    hCtx.fill();
  }

  // Fine micro-pebbles, pine needles, and earth grit
  for (let i = 0; i < 24000; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const w = 1 + Math.random() * 2.5;
    const h = 1 + Math.random() * 2.5;
    const v = 135 + Math.floor(Math.random() * 90);
    cCtx.fillStyle = `rgba(${v},${v + 2},${v - 8},0.42)`;
    cCtx.fillRect(x, y, w, h);

    const hv = 70 + Math.floor(Math.random() * 145);
    hCtx.fillStyle = `rgba(${hv},${hv},${hv},0.55)`;
    hCtx.fillRect(x, y, w, h);

    const rv = 175 + Math.floor(Math.random() * 75);
    rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
    rCtx.fillRect(x, y, w, h);
  }

  // Small crisp pebbles / rock chips
  for (let i = 0; i < 420; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 1.5 + Math.random() * 3.5;
    cCtx.fillStyle = `rgba(170,174,178,0.55)`;
    cCtx.beginPath();
    cCtx.arc(x, y, r, 0, Math.PI * 2);
    cCtx.fill();

    hCtx.fillStyle = '#e8e8e8';
    hCtx.beginPath();
    hCtx.arc(x, y, r, 0, Math.PI * 2);
    hCtx.fill();

    rCtx.fillStyle = '#999999';
    rCtx.beginPath();
    rCtx.arc(x, y, r, 0, Math.PI * 2);
    rCtx.fill();
  }

  return {
    map: toTexture(cCanvas, repeat, repeat, true),
    normalMap: heightCanvasToNormalMap(hCanvas, 2.8, repeat, repeat),
    roughnessMap: toTexture(rCanvas, repeat, repeat, false),
  };
}

/**
 * Weathered rock PBR maps for boulders & outcrops.
 */
export function createRockPBRMaps(): {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
} {
  const [cCanvas, cCtx] = createCanvas(256);
  const [hCanvas, hCtx] = createCanvas(256);

  cCtx.fillStyle = '#6c7275';
  cCtx.fillRect(0, 0, 256, 256);
  hCtx.fillStyle = '#808080';
  hCtx.fillRect(0, 0, 256, 256);

  // Mineral strata & lichen patches
  for (let i = 0; i < 80; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const r = 8 + Math.random() * 28;
    const lichen = Math.random() > 0.78;
    cCtx.fillStyle = lichen
      ? 'rgba(92, 112, 74, 0.35)'
      : `rgba(${85 + Math.floor(Math.random() * 55)},${88 + Math.floor(Math.random() * 55)},${90 + Math.floor(Math.random() * 55)},0.45)`;
    cCtx.beginPath();
    cCtx.arc(x, y, r, 0, Math.PI * 2);
    cCtx.fill();

    const hv = 50 + Math.floor(Math.random() * 170);
    hCtx.fillStyle = `rgba(${hv},${hv},${hv},0.5)`;
    hCtx.beginPath();
    hCtx.arc(x, y, r, 0, Math.PI * 2);
    hCtx.fill();
  }

  // Cracks
  cCtx.strokeStyle = 'rgba(28,31,34,0.65)';
  hCtx.strokeStyle = '#151515';
  for (let i = 0; i < 24; i++) {
    const x1 = Math.random() * 256;
    const y1 = Math.random() * 256;
    const x2 = x1 + (Math.random() - 0.5) * 90;
    const y2 = y1 + (Math.random() - 0.5) * 90;
    cCtx.lineWidth = 1 + Math.random() * 1.5;
    hCtx.lineWidth = 2;
    cCtx.beginPath();
    cCtx.moveTo(x1, y1);
    cCtx.lineTo(x2, y2);
    cCtx.stroke();
    hCtx.beginPath();
    hCtx.moveTo(x1, y1);
    hCtx.lineTo(x2, y2);
    hCtx.stroke();
  }

  return {
    map: toTexture(cCanvas, 2, 2, true),
    normalMap: heightCanvasToNormalMap(hCanvas, 3.2, 2, 2),
  };
}

/**
 * Pine bark texture + normal map for realistic conifer trunks.
 */
export function createBarkPBRMaps(): {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
} {
  const [cCanvas, cCtx] = createCanvas(256);
  const [hCanvas, hCtx] = createCanvas(256);

  cCtx.fillStyle = '#4a3425';
  cCtx.fillRect(0, 0, 256, 256);
  hCtx.fillStyle = '#707070';
  hCtx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 360; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const w = 2 + Math.random() * 5;
    const h = 18 + Math.random() * 55;
    const dark = Math.random() > 0.5;
    cCtx.fillStyle = dark ? 'rgba(35,22,14,0.6)' : 'rgba(98,74,55,0.45)';
    cCtx.fillRect(x, y, w, h);

    hCtx.fillStyle = dark ? '#2a2a2a' : '#d0d0d0';
    hCtx.fillRect(x, y, w, h);
  }

  return {
    map: toTexture(cCanvas, 1, 3, true),
    normalMap: heightCanvasToNormalMap(hCanvas, 2.5, 1, 3),
  };
}

/**
 * Wet/weathered urban asphalt with micro-aggregate, cracks, and subtle damp puddle roughness.
 */
export function createAsphaltPBRMaps(repeat = 18): {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const [canvas, ctx] = createCanvas(512);
  const [hCanvas, hCtx] = createCanvas(512);
  const [rCanvas, rCtx] = createCanvas(512);

  ctx.fillStyle = '#252930';
  ctx.fillRect(0, 0, 512, 512);
  hCtx.fillStyle = '#808080';
  hCtx.fillRect(0, 0, 512, 512);
  rCtx.fillStyle = '#d2d2d2';
  rCtx.fillRect(0, 0, 512, 512);

  // Fine aggregate grain
  for (let i = 0; i < 20000; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const v = 26 + Math.floor(Math.random() * 38);
    ctx.fillStyle = `rgb(${v},${v + 1},${v + 4})`;
    ctx.fillRect(x, y, 2, 2);

    const hv = 85 + Math.floor(Math.random() * 90);
    hCtx.fillStyle = `rgb(${hv},${hv},${hv})`;
    hCtx.fillRect(x, y, 2, 2);
  }

  // Subtle damp asphalt puddles (dark albedo + low roughness for realistic golden-hour reflections!)
  for (let i = 0; i < 14; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const r = 24 + Math.random() * 58;
    const g = ctx.createRadialGradient(x, y, 3, x, y, r);
    g.addColorStop(0, 'rgba(12,15,20,0.45)');
    g.addColorStop(1, 'rgba(12,15,20,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();

    const rg = rCtx.createRadialGradient(x, y, 3, x, y, r);
    rg.addColorStop(0, 'rgba(28,28,28,0.85)');
    rg.addColorStop(1, 'rgba(210,210,210,0)');
    rCtx.fillStyle = rg;
    rCtx.beginPath();
    rCtx.arc(x, y, r, 0, Math.PI * 2);
    rCtx.fill();
  }

  // Hairline tar cracks
  ctx.strokeStyle = 'rgba(12,14,18,0.75)';
  hCtx.strokeStyle = '#202020';
  for (let i = 0; i < 12; i++) {
    let cx = Math.random() * 512;
    let cy = Math.random() * 512;
    ctx.beginPath();
    hCtx.beginPath();
    ctx.moveTo(cx, cy);
    hCtx.moveTo(cx, cy);
    for (let s = 0; s < 5; s++) {
      cx += (Math.random() - 0.5) * 45;
      cy += (Math.random() - 0.5) * 45;
      ctx.lineTo(cx, cy);
      hCtx.lineTo(cx, cy);
    }
    ctx.lineWidth = 1.4;
    hCtx.lineWidth = 2;
    ctx.stroke();
    hCtx.stroke();
  }

  return {
    map: toTexture(canvas, repeat, repeat, true),
    normalMap: heightCanvasToNormalMap(hCanvas, 2.2, repeat, repeat),
    roughnessMap: toTexture(rCanvas, repeat, repeat, false),
  };
}

export function createGlassFacadeTexture(tint = '#1b3146'): {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const [canvas, ctx] = createCanvas(512);
  const [hCanvas, hCtx] = createCanvas(512);
  const [rCanvas, rCtx] = createCanvas(512);

  // Dark anodized aluminum curtain-wall frame (raised in heightmap)
  ctx.fillStyle = '#1b212a';
  ctx.fillRect(0, 0, 512, 512);
  hCtx.fillStyle = '#e0e0e0';
  hCtx.fillRect(0, 0, 512, 512);
  rCtx.fillStyle = '#7c7c7c';
  rCtx.fillRect(0, 0, 512, 512);

  const cols = 8;
  const rows = 10;
  const cw = 512 / cols;
  const ch = 512 / rows;

  for (let r = 0; r < rows; r++) {
    // Horizontal spandrel slab band between floors
    ctx.fillStyle = '#242c38';
    ctx.fillRect(0, r * ch, 512, 10);
    hCtx.fillStyle = '#ffffff';
    hCtx.fillRect(0, r * ch, 512, 10);

    for (let c = 0; c < cols; c++) {
      const lit = Math.random();
      const x = c * cw + 4;
      const y = r * ch + 11;
      const w = cw - 8;
      const h = ch - 15;

      if (lit > 0.8) {
        // Warm lit interior office with subtle ceiling light gradient
        const g = ctx.createLinearGradient(x, y, x, y + h);
        g.addColorStop(0, 'rgba(255, 224, 165, 0.72)');
        g.addColorStop(0.55, 'rgba(235, 182, 115, 0.42)');
        g.addColorStop(1, 'rgba(65, 58, 52, 0.55)');
        ctx.fillStyle = g;
      } else if (lit > 0.64) {
        // Cool fluorescent / monitor office glow
        const g = ctx.createLinearGradient(x, y, x, y + h);
        g.addColorStop(0, 'rgba(165, 218, 255, 0.52)');
        g.addColorStop(1, 'rgba(24, 48, 72, 0.65)');
        ctx.fillStyle = g;
      } else {
        ctx.fillStyle = tint;
      }
      ctx.fillRect(x, y, w, h);

      // Venetian blinds / interior depth hint on some windows
      if (Math.random() > 0.55) {
        ctx.fillStyle = 'rgba(10, 16, 24, 0.25)';
        ctx.fillRect(x, y, w, h * (0.25 + Math.random() * 0.35));
      }

      // Diagonal glass sky reflection streak
      const grad = ctx.createLinearGradient(x, y, x + w, y + h);
      grad.addColorStop(0, 'rgba(205, 232, 255, 0.24)');
      grad.addColorStop(0.45, 'rgba(255, 255, 255, 0.04)');
      grad.addColorStop(1, 'rgba(10, 18, 32, 0.35)');
      ctx.fillStyle = grad;
      ctx.fillRect(x, y, w, h);

      // Glass sits recessed in heightmap and is mirror-smooth in roughnessMap
      hCtx.fillStyle = '#383838';
      hCtx.fillRect(x, y, w, h);
      rCtx.fillStyle = '#181818';
      rCtx.fillRect(x, y, w, h);
    }
  }

  return {
    map: toTexture(canvas, 1, 2, true),
    normalMap: heightCanvasToNormalMap(hCanvas, 2.6, 1, 2),
    roughnessMap: toTexture(rCanvas, 1, 2, false),
  };
}

/**
 * Architectural precast limestone / brick office facade with recessed punched windows.
 */
export function createMasonryOfficePBRMaps(
  wallHex = '#7c766e',
  isBrick = false
): {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const [canvas, ctx] = createCanvas(512);
  const [hCanvas, hCtx] = createCanvas(512);
  const [rCanvas, rCtx] = createCanvas(512);

  ctx.fillStyle = wallHex;
  ctx.fillRect(0, 0, 512, 512);
  hCtx.fillStyle = '#d8d8d8';
  hCtx.fillRect(0, 0, 512, 512);
  rCtx.fillStyle = '#e0e0e0';
  rCtx.fillRect(0, 0, 512, 512);

  if (isBrick) {
    // Running-bond brick courses
    const bh = 12;
    const bw = 28;
    for (let row = 0; row < 512 / bh; row++) {
      const offset = (row % 2) * (bw / 2);
      for (let col = -1; col < 512 / bw + 1; col++) {
        const bx = col * bw + offset;
        const by = row * bh;
        const delta = Math.floor((Math.random() - 0.5) * 26);
        ctx.fillStyle = `rgba(${132 + delta}, ${72 + delta * 0.5}, ${58 + delta * 0.4}, 0.85)`;
        ctx.fillRect(bx + 1, by + 1, bw - 2, bh - 2);
        hCtx.fillStyle = '#e8e8e8';
        hCtx.fillRect(bx + 1, by + 1, bw - 2, bh - 2);
      }
    }
  } else {
    // Precast stone grain & panel seams
    for (let i = 0; i < 8000; i++) {
      const v = 95 + Math.floor(Math.random() * 45);
      ctx.fillStyle = `rgba(${v},${v - 2},${v - 6},0.28)`;
      ctx.fillRect(Math.random() * 512, Math.random() * 512, 2, 2);
    }
  }

  // Punched architectural windows with protruding concrete sills
  const cols = 6;
  const rows = 8;
  const cw = 512 / cols;
  const ch = 512 / rows;

  for (let r = 0; r < rows; r++) {
    // Floor cornice seam
    ctx.fillStyle = 'rgba(30, 32, 36, 0.35)';
    ctx.fillRect(0, r * ch, 512, 4);
    hCtx.fillStyle = '#ffffff';
    hCtx.fillRect(0, r * ch + 4, 512, 5);

    for (let c = 0; c < cols; c++) {
      const x = c * cw + 12;
      const y = r * ch + 14;
      const w = cw - 24;
      const h = ch - 24;

      // Dark metal frame
      ctx.fillStyle = '#1f242c';
      ctx.fillRect(x - 2, y - 2, w + 4, h + 4);

      const lit = Math.random();
      if (lit > 0.75) {
        ctx.fillStyle = 'rgba(255, 212, 145, 0.65)';
      } else if (lit > 0.58) {
        ctx.fillStyle = 'rgba(145, 195, 235, 0.45)';
      } else {
        ctx.fillStyle = '#1b2b3b';
      }
      ctx.fillRect(x, y, w, h);

      // Protruding sill below window
      ctx.fillStyle = '#9ca3af';
      ctx.fillRect(x - 4, y + h + 1, w + 8, 5);
      hCtx.fillStyle = '#ffffff';
      hCtx.fillRect(x - 4, y + h + 1, w + 8, 5);

      // Deep recessed glass in heightmap & glossy in roughnessMap
      hCtx.fillStyle = '#202020';
      hCtx.fillRect(x, y, w, h);
      rCtx.fillStyle = '#1c1c1c';
      rCtx.fillRect(x, y, w, h);
    }
  }

  return {
    map: toTexture(canvas, 1, 2, true),
    normalMap: heightCanvasToNormalMap(hCanvas, 2.8, 1, 2),
    roughnessMap: toTexture(rCanvas, 1, 2, false),
  };
}

export function createConcretePBRMaps(repeatX = 2, repeatY = 2): {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const [canvas, ctx] = createCanvas(512);
  const [hCanvas, hCtx] = createCanvas(512);
  const [rCanvas, rCtx] = createCanvas(512);

  ctx.fillStyle = '#6c7075';
  ctx.fillRect(0, 0, 512, 512);
  hCtx.fillStyle = '#888888';
  hCtx.fillRect(0, 0, 512, 512);
  rCtx.fillStyle = '#dcdcdc';
  rCtx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 14000; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const v = 86 + Math.floor(Math.random() * 48);
    ctx.fillStyle = `rgba(${v},${v},${v + 2},0.35)`;
    ctx.fillRect(x, y, 2, 2);

    const hv = 100 + Math.floor(Math.random() * 60);
    hCtx.fillStyle = `rgb(${hv},${hv},${hv})`;
    hCtx.fillRect(x, y, 2, 2);
  }

  // Expansion seams
  ctx.strokeStyle = 'rgba(26,29,34,0.55)';
  hCtx.strokeStyle = '#181818';
  ctx.lineWidth = 3;
  hCtx.lineWidth = 4;
  for (let y = 0; y < 512; y += 128) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
    hCtx.beginPath();
    hCtx.moveTo(0, y);
    hCtx.lineTo(512, y);
    hCtx.stroke();
  }
  for (let x = 0; x < 512; x += 256) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 512);
    ctx.stroke();
    hCtx.beginPath();
    hCtx.moveTo(x, 0);
    hCtx.lineTo(x, 512);
    hCtx.stroke();
  }

  // Oil / damp weathering spots for industrial tarmac
  for (let i = 0; i < 10; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const r = 18 + Math.random() * 42;
    const g = ctx.createRadialGradient(x, y, 2, x, y, r);
    g.addColorStop(0, 'rgba(30,33,38,0.32)');
    g.addColorStop(1, 'rgba(30,33,38,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();

    const rg = rCtx.createRadialGradient(x, y, 2, x, y, r);
    rg.addColorStop(0, 'rgba(70,70,70,0.75)');
    rg.addColorStop(1, 'rgba(220,220,220,0)');
    rCtx.fillStyle = rg;
    rCtx.beginPath();
    rCtx.arc(x, y, r, 0, Math.PI * 2);
    rCtx.fill();
  }

  return {
    map: toTexture(canvas, repeatX, repeatY, true),
    normalMap: heightCanvasToNormalMap(hCanvas, 2.3, repeatX, repeatY),
    roughnessMap: toTexture(rCanvas, repeatX, repeatY, false),
  };
}

export function createWaterNormalMap(repeat = 14): THREE.CanvasTexture {
  const [hCanvas, hCtx] = createCanvas(256);
  hCtx.fillStyle = '#808080';
  hCtx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 120; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const rx = 14 + Math.random() * 34;
    const ry = 4 + Math.random() * 10;
    const v = Math.random() > 0.5 ? 210 : 50;
    hCtx.fillStyle = `rgba(${v},${v},${v},0.3)`;
    hCtx.beginPath();
    hCtx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    hCtx.fill();
  }
  return heightCanvasToNormalMap(hCanvas, 1.8, repeat, repeat);
}

export function createCorrugatedMetalTexture(baseHex: string): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const [canvas, ctx] = createCanvas(512);
  const [bCanvas, bCtx] = createCanvas(512);

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 512, 512);

  const ribs = 24;
  const rw = 512 / ribs;

  for (let i = 0; i < ribs; i++) {
    const x = i * rw;
    const grad = ctx.createLinearGradient(x, 0, x + rw, 0);
    grad.addColorStop(0, 'rgba(0,0,0,0.38)');
    grad.addColorStop(0.3, 'rgba(255,255,255,0.14)');
    grad.addColorStop(0.7, 'rgba(255,255,255,0.04)');
    grad.addColorStop(1, 'rgba(0,0,0,0.4)');
    ctx.fillStyle = grad;
    ctx.fillRect(x, 0, rw, 512);

    const bGrad = bCtx.createLinearGradient(x, 0, x + rw, 0);
    bGrad.addColorStop(0, '#222');
    bGrad.addColorStop(0.45, '#eee');
    bGrad.addColorStop(1, '#222');
    bCtx.fillStyle = bGrad;
    bCtx.fillRect(x, 0, rw, 512);
  }

  for (let i = 0; i < 600; i++) {
    ctx.fillStyle =
      Math.random() > 0.5 ? 'rgba(92, 46, 22, 0.22)' : 'rgba(20, 20, 20, 0.16)';
    ctx.fillRect(
      Math.random() * 512,
      Math.random() * 512,
      4 + Math.random() * 10,
      2 + Math.random() * 6
    );
  }

  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.font = 'bold 26px monospace';
  ctx.fillText('IC-4920', 34, 72);

  return {
    map: toTexture(canvas, 1, 1),
    bumpMap: toTexture(bCanvas, 1, 1, false),
  };
}

export function createSkyDome(
  topHex: string,
  horizonHex: string,
  bottomHex: string,
  sunDir: THREE.Vector3 = new THREE.Vector3(0.55, 0.42, 0.35),
  sunHex = '#fff2d6'
): THREE.Mesh {
  const geo = new THREE.SphereGeometry(320, 40, 24);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color(topHex) },
      horizonColor: { value: new THREE.Color(horizonHex) },
      bottomColor: { value: new THREE.Color(bottomHex) },
      sunDirection: { value: sunDir.clone().normalize() },
      sunColor: { value: new THREE.Color(sunHex) },
    },
    vertexShader: `
      varying vec3 vWorldPosition;
      void main() {
        vec4 worldPosition = modelMatrix * vec4(position, 1.0);
        vWorldPosition = worldPosition.xyz;
        gl_Position = projectionMatrix * viewMatrix * worldPosition;
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 horizonColor;
      uniform vec3 bottomColor;
      uniform vec3 sunDirection;
      uniform vec3 sunColor;
      varying vec3 vWorldPosition;
      void main() {
        vec3 dir = normalize(vWorldPosition);
        float h = dir.y;
        vec3 col = h >= 0.0
          ? mix(horizonColor, topColor, pow(clamp(h, 0.0, 1.0), 0.52))
          : mix(horizonColor, bottomColor, clamp(-h * 3.0, 0.0, 1.0));

        // Atmospheric sun disc + Mie halo
        float sunAmt = max(dot(dir, sunDirection), 0.0);
        col += sunColor * pow(sunAmt, 14.0) * 0.32;
        col += sunColor * pow(sunAmt, 220.0) * 1.1;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  return new THREE.Mesh(geo, mat);
}
