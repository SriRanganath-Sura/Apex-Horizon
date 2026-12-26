import * as THREE from 'three';

/**
 * Generates seamless procedural PBR CanvasTextures (zero external URL dependencies).
 * Albedo maps use SRGBColorSpace; bump/roughness maps remain linear.
 */
export function createAsphaltTextures(
  baseHex: string,
  accentHex: string,
  maxAnisotropy: number
): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const size = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d')!;

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  // Subtle aggregate asphalt speckle
  for (let i = 0; i < 6500; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const v = Math.random() > 0.5 ? 255 : 0;
    const a = 0.02 + Math.random() * 0.06;
    ctx.fillStyle = `rgba(${v},${v},${v},${a})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Faint racing tire groove darkening
  const gradL = ctx.createLinearGradient(size * 0.22, 0, size * 0.42, 0);
  gradL.addColorStop(0, 'rgba(0,0,0,0)');
  gradL.addColorStop(0.5, 'rgba(0,0,0,0.22)');
  gradL.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = gradL;
  ctx.fillRect(size * 0.22, 0, size * 0.2, size);

  const gradR = ctx.createLinearGradient(size * 0.58, 0, size * 0.78, 0);
  gradR.addColorStop(0, 'rgba(0,0,0,0)');
  gradR.addColorStop(0.5, 'rgba(0,0,0,0.22)');
  gradR.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = gradR;
  ctx.fillRect(size * 0.58, 0, size * 0.2, size);

  // Crisp shoulder lines
  ctx.fillStyle = 'rgba(241, 245, 249, 0.78)';
  ctx.fillRect(18, 0, 10, size);
  ctx.fillRect(size - 28, 0, 10, size);

  // Subtle accent inner stripe
  ctx.fillStyle = accentHex;
  ctx.globalAlpha = 0.55;
  ctx.fillRect(32, 0, 4, size);
  ctx.fillRect(size - 36, 0, 4, size);
  ctx.globalAlpha = 1;

  // Dashed center line
  ctx.fillStyle = 'rgba(248, 250, 252, 0.72)';
  for (let y = 24; y < size; y += 128) {
    ctx.fillRect(size / 2 - 4, y, 8, 64);
  }

  // Bump / roughness canvas
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  for (let i = 0; i < 9000; i++) {
    const g = 90 + Math.floor(Math.random() * 75);
    bCtx.fillStyle = `rgb(${g},${g},${g})`;
    bCtx.fillRect(Math.random() * size, Math.random() * size, 2, 2);
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = maxAnisotropy;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = Math.min(4, maxAnisotropy);

  const roughnessMap = new THREE.CanvasTexture(bumpCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;

  return { map, bumpMap, roughnessMap };
}

export function createStartBannerTexture(title: string, accentHex: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1536;
  c.height = 192;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#0a101d';
  ctx.fillRect(0, 0, c.width, c.height);

  // Checkered edge bands
  const sq = 24;
  for (let y = 0; y < c.height; y += sq) {
    for (let x = 0; x < 168; x += sq) {
      const white = ((x / sq) + (y / sq)) % 2 === 0;
      ctx.fillStyle = white ? '#f8fafc' : '#0a101d';
      ctx.fillRect(x, y, sq, sq);
      ctx.fillRect(c.width - 168 + x, y, sq, sq);
    }
  }

  // Accent racing bars
  ctx.fillStyle = accentHex;
  ctx.fillRect(168, 0, c.width - 336, 12);
  ctx.fillRect(168, c.height - 12, c.width - 336, 12);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 68px "Oxanium", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title.toUpperCase(), c.width / 2, c.height / 2 + 2);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createCheckeredStripTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const sq = 32;
  for (let y = 0; y < c.height; y += sq) {
    for (let x = 0; x < c.width; x += sq) {
      ctx.fillStyle = ((x / sq) + (y / sq)) % 2 === 0 ? '#f1f5f9' : '#111827';
      ctx.fillRect(x, y, sq, sq);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
}

export function createBuildingWindowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#090f1d';
  ctx.fillRect(0, 0, c.width, c.height);

  for (let y = 12; y < c.height - 12; y += 20) {
    for (let x = 10; x < c.width - 10; x += 22) {
      const r = Math.random();
      if (r < 0.36) {
        const warm = r < 0.16;
        ctx.fillStyle = warm ? 'rgba(255, 204, 112, 0.88)' : 'rgba(92, 204, 255, 0.82)';
        ctx.fillRect(x, y, 13, 9);
      } else {
        ctx.fillStyle = 'rgba(22, 33, 52, 0.72)';
        ctx.fillRect(x, y, 13, 9);
      }
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(
    size / 2,
    size / 2,
    size * 0.08,
    size / 2,
    size / 2,
    size * 0.49
  );
  grad.addColorStop(0, 'rgba(0,0,0,0.78)');
  grad.addColorStop(0.58, 'rgba(0,0,0,0.38)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  return tex;
}

export function createTerrainTexture(
  baseHex: string,
  secondaryHex: string,
  grainHex: string
): THREE.CanvasTexture {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 42; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 30 + Math.random() * 90;
    const g = ctx.createRadialGradient(x, y, 5, x, y, r);
    g.addColorStop(0, secondaryHex);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.globalAlpha = 0.25;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 0.16;
  ctx.fillStyle = grainHex;
  for (let i = 0; i < 4000; i++) {
    ctx.fillRect(Math.random() * size, Math.random() * size, 3, 2);
  }
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(22, 22);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createSkyDomeMaterial(topHex: string, horizonHex: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      topColor: { value: new THREE.Color(topHex) },
      horizonColor: { value: new THREE.Color(horizonHex) },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 horizonColor;
      varying vec3 vWorldPos;
      void main() {
        float h = normalize(vWorldPos).y;
        float t = clamp(pow(max(h, 0.0), 0.48), 0.0, 1.0);
        gl_FragColor = vec4(mix(horizonColor, topColor, t), 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
}
