import * as THREE from 'three';
import { ClinicalPhoto } from '../types/dental';

export interface TexturePixelBuffer {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export interface LoadedPentaTextures {
  front?: THREE.Texture;
  upper?: THREE.Texture;
  lower?: THREE.Texture;
  right?: THREE.Texture;
  left?: THREE.Texture;
  pixelBuffers: {
    front?: TexturePixelBuffer;
    upper?: TexturePixelBuffer;
    lower?: TexturePixelBuffer;
    right?: TexturePixelBuffer;
    left?: TexturePixelBuffer;
  };
  rects: {
    front: THREE.Vector4;
    upper: THREE.Vector4;
    lower: THREE.Vector4;
    right: THREE.Vector4;
    left: THREE.Vector4;
  };
}

/**
 * Scan an image on an offscreen canvas to find the normalized WebGL UV bounding box
 * [uMin, uMax, vMin, vMax] of non-white pixels (the dental model silhouette)
 * and optionally capture the raw pixel buffer for texture-guided 3D sampling.
 */
export function computeImageContentInfo(img: HTMLImageElement): {
  rect: THREE.Vector4;
  pixelBuffer?: TexturePixelBuffer;
} {
  try {
    const w = 480;
    const h = Math.max(1, Math.round((img.height / img.width) * w));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return { rect: new THREE.Vector4(0.15, 0.85, 0.15, 0.85) };

    ctx.drawImage(img, 0, 0, w, h);
    const imgData = ctx.getImageData(0, 0, w, h);
    const { data } = imgData;

    let minX = w;
    let maxX = 0;
    let minY = h;
    let maxY = 0;
    let found = false;

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        const a = data[idx + 3];

        // Non-white and non-transparent pixel (exact logic from 7c782036)
        if (a > 20 && (r < 245 || g < 245 || b < 245)) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
          found = true;
        }
      }
    }

    if (!found || maxX <= minX || maxY <= minY) {
      return {
        rect: new THREE.Vector4(0.15, 0.85, 0.15, 0.85),
        pixelBuffer: { width: w, height: h, data },
      };
    }

    const uMin = minX / w;
    const uMax = maxX / w;
    // WebGL flipY = true: v=0 is bottom (y=h), v=1 is top (y=0)
    const vMin = 1.0 - maxY / h;
    const vMax = 1.0 - minY / h;

    return {
      rect: new THREE.Vector4(uMin, uMax, vMin, vMax),
      pixelBuffer: { width: w, height: h, data },
    };
  } catch {
    return { rect: new THREE.Vector4(0.15, 0.85, 0.15, 0.85) };
  }
}

/**
 * Scan an image on an offscreen canvas to find the normalized WebGL UV bounding box
 * [uMin, uMax, vMin, vMax] of non-white pixels (the dental model silhouette).
 */
export function computeImageContentUVRect(img: HTMLImageElement): THREE.Vector4 {
  return computeImageContentInfo(img).rect;
}

function loadSingleTextureWithRect(
  url?: string
): Promise<{
  texture?: THREE.Texture;
  rect: THREE.Vector4;
  pixelBuffer?: TexturePixelBuffer;
}> {
  if (!url) {
    return Promise.resolve({ rect: new THREE.Vector4(0, 1, 0, 1) });
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const { rect, pixelBuffer } = computeImageContentInfo(img);
      const tex = new THREE.Texture(img);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.generateMipmaps = true;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.needsUpdate = true;
      resolve({ texture: tex, rect, pixelBuffer });
    };
    img.onerror = () => {
      resolve({ rect: new THREE.Vector4(0, 1, 0, 1) });
    };
    img.src = url;
  });
}

/**
 * Load all 5 penta view textures from ClinicalPhoto array and compute their content bounding rects
 */
export async function loadPentaViewTextures(
  photos: ClinicalPhoto[]
): Promise<LoadedPentaTextures> {
  const findSrc = (id: string) => photos.find((p) => p.id === id)?.src;

  const [frontRes, upperRes, lowerRes, rightRes, leftRes] = await Promise.all([
    loadSingleTextureWithRect(findSrc('front')),
    loadSingleTextureWithRect(findSrc('upper')),
    loadSingleTextureWithRect(findSrc('lower')),
    loadSingleTextureWithRect(findSrc('patientright')),
    loadSingleTextureWithRect(findSrc('patientleft')),
  ]);

  return {
    front: frontRes.texture,
    upper: upperRes.texture,
    lower: lowerRes.texture,
    right: rightRes.texture,
    left: leftRes.texture,
    pixelBuffers: {
      front: frontRes.pixelBuffer,
      upper: upperRes.pixelBuffer,
      lower: lowerRes.pixelBuffer,
      right: rightRes.pixelBuffer,
      left: leftRes.pixelBuffer,
    },
    rects: {
      front: frontRes.rect,
      upper: upperRes.rect,
      lower: lowerRes.rect,
      right: rightRes.rect,
      left: leftRes.rect,
    },
  };
}

/**
 * Pure helper to compute the exact WebGL UV coordinates for each of the 5 clinical views
 * given a 3D vertex position P, arch bounding box, and combined bounding box.
 * Exported for deterministic unit testing of 3D-to-2D orthographic registration.
 */
export function computePentaProjectedUVs(params: {
  point: { x: number; y: number; z: number };
  isUpper: boolean;
  archMin: { x: number; y: number; z: number };
  archMax: { x: number; y: number; z: number };
  combMin: { x: number; y: number; z: number };
  combMax: { x: number; y: number; z: number };
  rects: {
    front: { x: number; y: number; z: number; w: number };
    occlusal: { x: number; y: number; z: number; w: number };
    right: { x: number; y: number; z: number; w: number };
    left: { x: number; y: number; z: number; w: number };
  };
}) {
  const { point: P, isUpper, archMin, archMax, combMin, combMax, rects } = params;
  const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;

  const nArch = {
    x: clamp01((P.x - archMin.x) / Math.max(0.001, archMax.x - archMin.x)),
    y: clamp01((P.y - archMin.y) / Math.max(0.001, archMax.y - archMin.y)),
    z: clamp01((P.z - archMin.z) / Math.max(0.001, archMax.z - archMin.z)),
  };

  const nComb = {
    x: clamp01((P.x - combMin.x) / Math.max(0.001, combMax.x - combMin.x)),
    y: clamp01((P.y - combMin.y) / Math.max(0.001, combMax.y - combMin.y)),
    z: clamp01((P.z - combMin.z) / Math.max(0.001, combMax.z - combMin.z)),
  };

  // In STL coordinates:
  // - Anterior (Incisors) is at Y_min (-47.4 mm, nY = 0.0)
  // - Posterior (Molars) is at Y_max (+10.7 mm, nY = 1.0)
  // - Patient Right is at X_min (-32.3 mm, nX = 0.0)
  // - Patient Left is at X_max (+34.9 mm, nX = 1.0)
  //
  // 1. Upper Occlusal (penta_upper): Anterior (nY=0) is at TOP (vMax = w), Posterior (nY=1) is at BOTTOM (vMin = z)
  // 2. Lower Occlusal (penta_lower): Anterior (nY=0) is at BOTTOM (vMin = z), Posterior (nY=1) is at TOP (vMax = w)
  const uvOcclusal = {
    u: mix(rects.occlusal.x, rects.occlusal.y, nArch.x),
    v: isUpper
      ? mix(rects.occlusal.w, rects.occlusal.z, nArch.y)
      : mix(rects.occlusal.z, rects.occlusal.w, nArch.y),
  };

  // 3. Front (penta_front): X_min (nX=0) is LEFT (uMin = x), X_max (nX=1) is RIGHT (uMax = y)
  const uvFront = {
    u: mix(rects.front.x, rects.front.y, nComb.x),
    v: mix(rects.front.z, rects.front.w, nComb.z),
  };

  // 4. Right Buccal (penta_patientright, X < 0 side):
  //    Anterior (nY=0) is on the RIGHT (uMax = y), Posterior (nY=1) is on the LEFT (uMin = x)
  const uvRight = {
    u: mix(rects.right.y, rects.right.x, nComb.y),
    v: mix(rects.right.z, rects.right.w, nComb.z),
  };

  // 5. Left Buccal (penta_patientleft, X > 0 side):
  //    Anterior (nY=0) is on the LEFT (uMin = x), Posterior (nY=1) is on the RIGHT (uMax = y)
  const uvLeft = {
    u: mix(rects.left.x, rects.left.y, nComb.y),
    v: mix(rects.left.z, rects.left.w, nComb.z),
  };

  return { uvOcclusal, uvFront, uvRight, uvLeft };
}

/**
 * Sample RGB color [0..1, 0..1, 0..1] at normalized WebGL UV coordinates (u, v) from a TexturePixelBuffer.
 */
export function sampleTexturePixelRGB(
  buffer: TexturePixelBuffer | undefined,
  u: number,
  v: number
): [number, number, number] | null {
  if (!buffer || !buffer.data || buffer.width <= 0 || buffer.height <= 0) return null;
  const clampedU = Math.max(0, Math.min(1, u));
  const clampedV = Math.max(0, Math.min(1, v));
  // In WebGL flipY = true: v=0 is bottom (y=h-1), v=1 is top (y=0)
  const px = Math.min(buffer.width - 1, Math.max(0, Math.floor(clampedU * (buffer.width - 1))));
  const py = Math.min(buffer.height - 1, Math.max(0, Math.floor((1.0 - clampedV) * (buffer.height - 1))));
  const idx = (py * buffer.width + px) * 4;
  const r = buffer.data[idx] / 255.0;
  const g = buffer.data[idx + 1] / 255.0;
  const b = buffer.data[idx + 2] / 255.0;
  return [r, g, b];
}

/**
 * Sample the projected clinical photo color at a 3D dental arch position P.
 * Employs normal-weighted multi-view projection identical to the WebGL shader,
 * seamlessly blending occlusal views with lateral buccal and frontal views.
 */
export function samplePentaTextureColor(
  pentaTextures: LoadedPentaTextures | undefined | null,
  point: { x: number; y: number; z: number },
  isUpper: boolean,
  archBox?: THREE.Box3,
  combinedBox?: THREE.Box3,
  normal?: { x: number; y: number; z: number }
): [number, number, number] | null {
  if (!pentaTextures) return null;

  const archMin = archBox
    ? archBox.min
    : { x: -32.5, y: isUpper ? -47.4 : -43.8, z: isUpper ? -2.0 : -16.0 };
  const archMax = archBox
    ? archBox.max
    : { x: 35.0, y: isUpper ? 4.0 : 11.0, z: isUpper ? 18.0 : 7.0 };
  const combMin = combinedBox ? combinedBox.min : { x: -32.5, y: -47.4, z: -16.0 };
  const combMax = combinedBox ? combinedBox.max : { x: 35.0, y: 11.0, z: 18.0 };

  const rects = {
    front: {
      x: pentaTextures.rects.front.x,
      y: pentaTextures.rects.front.y,
      z: pentaTextures.rects.front.z,
      w: pentaTextures.rects.front.w,
    },
    occlusal: isUpper
      ? {
          x: pentaTextures.rects.upper.x,
          y: pentaTextures.rects.upper.y,
          z: pentaTextures.rects.upper.z,
          w: pentaTextures.rects.upper.w,
        }
      : {
          x: pentaTextures.rects.lower.x,
          y: pentaTextures.rects.lower.y,
          z: pentaTextures.rects.lower.z,
          w: pentaTextures.rects.lower.w,
        },
    right: {
      x: pentaTextures.rects.right.x,
      y: pentaTextures.rects.right.y,
      z: pentaTextures.rects.right.z,
      w: pentaTextures.rects.right.w,
    },
    left: {
      x: pentaTextures.rects.left.x,
      y: pentaTextures.rects.left.y,
      z: pentaTextures.rects.left.z,
      w: pentaTextures.rects.left.w,
    },
  };

  const { uvOcclusal, uvFront, uvRight, uvLeft } = computePentaProjectedUVs({
    point,
    isUpper,
    archMin,
    archMax,
    combMin,
    combMax,
    rects,
  });

  // Determine radial outward direction from lingual/palatal center (0, -14)
  const radDx = point.x;
  const radDy = point.y - (-14.0);
  const radLen = Math.hypot(radDx, radDy) || 0.001;
  const radDirX = radDx / radLen;
  const radDirY = radDy / radLen;

  let normX = radDirX;
  let normY = radDirY;
  let normZ = 0;
  if (normal) {
    const nLen = Math.hypot(normal.x, normal.y, normal.z) || 1.0;
    normX = normal.x / nLen;
    normY = normal.y / nLen;
    normZ = normal.z / nLen;
  }

  const horizNormLen = Math.hypot(normX, normY) || 0.001;
  const hNormX = normX / horizNormLen;
  const hNormY = normY / horizNormLen;

  const dotRadial = radDirX * hNormX + radDirY * hNormY;
  const outward = Math.max(0, Math.min(1, (dotRadial - 0.05) / 0.40));

  const archZMask = isUpper
    ? Math.max(0, Math.min(1, (point.z - (-0.2)) / 2.7))
    : Math.max(0, Math.min(1, (0.2 - point.z) / 2.4));

  // Front directional weight (-normY > 0)
  const fFade = Math.max(0, Math.min(1, (point.y - (-32.0)) / 14.0));
  const wFront = Math.pow(Math.max(0, -normY), 1.5) * outward * (1.0 - fFade) * archZMask;

  // Right buccal directional weight (-normX > 0)
  const rFade = Math.max(0, Math.min(1, (point.x - (-14.0)) / 10.0));
  const wRight = Math.pow(Math.max(0, -normX), 1.5) * outward * (1.0 - rFade) * archZMask;

  // Left buccal directional weight (normX > 0)
  const lFade = Math.max(0, Math.min(1, (point.x - 4.0) / 10.0));
  const wLeft = Math.pow(Math.max(0, normX), 1.5) * outward * lFade * archZMask;

  // Occlusal weight
  const wOcc = Math.pow(Math.abs(normZ), 0.9) + (1.0 - outward * archZMask) * 1.15 + 0.18;

  // Sample available pixel buffers
  const occBuffer = isUpper
    ? pentaTextures.pixelBuffers.upper
    : pentaTextures.pixelBuffers.lower;
  const colOcc = sampleTexturePixelRGB(occBuffer, uvOcclusal.u, uvOcclusal.v);
  const colFront = sampleTexturePixelRGB(pentaTextures.pixelBuffers.front, uvFront.u, uvFront.v);
  const colRight = sampleTexturePixelRGB(pentaTextures.pixelBuffers.right, uvRight.u, uvRight.v);
  const colLeft = sampleTexturePixelRGB(pentaTextures.pixelBuffers.left, uvLeft.u, uvLeft.v);

  let totalR = 0;
  let totalG = 0;
  let totalB = 0;
  let totalW = 0;

  if (colOcc && wOcc > 0.001) {
    totalR += colOcc[0] * wOcc;
    totalG += colOcc[1] * wOcc;
    totalB += colOcc[2] * wOcc;
    totalW += wOcc;
  }
  if (colFront && wFront > 0.001) {
    totalR += colFront[0] * wFront;
    totalG += colFront[1] * wFront;
    totalB += colFront[2] * wFront;
    totalW += wFront;
  }
  if (colRight && wRight > 0.001) {
    totalR += colRight[0] * wRight;
    totalG += colRight[1] * wRight;
    totalB += colRight[2] * wRight;
    totalW += wRight;
  }
  if (colLeft && wLeft > 0.001) {
    totalR += colLeft[0] * wLeft;
    totalG += colLeft[1] * wLeft;
    totalB += colLeft[2] * wLeft;
    totalW += wLeft;
  }

  if (totalW > 0.001) {
    return [totalR / totalW, totalG / totalW, totalB / totalW];
  }

  return colOcc || colLeft || colRight || colFront || null;
}

let sharedFallbackWhiteTexture: THREE.DataTexture | null = null;

/**
 * Returns a shared 1x1 white RGBA DataTexture singleton to avoid creating DOM canvases and leaking WebGL textures.
 */
export function getFallbackWhiteTexture(): THREE.DataTexture {
  if (!sharedFallbackWhiteTexture) {
    const data = new Uint8Array([255, 255, 255, 255]);
    const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
    tex.needsUpdate = true;
    sharedFallbackWhiteTexture = tex;
  }
  return sharedFallbackWhiteTexture;
}

/**
 * Create a Three.js MeshPhysicalMaterial that projects the 5-view clinical photos
 * onto the 3D upper or lower dental arch using multi-view normal-weighted projection.
 */
export function createPentaTexturedMaterial(params: {
  isUpper: boolean;
  textures: LoadedPentaTextures;
  archBox: THREE.Box3;
  combinedBox: THREE.Box3;
  wireframe: boolean;
  clippingPlanes: THREE.Plane[];
}): THREE.MeshPhysicalMaterial {
  const { isUpper, textures, archBox, combinedBox, wireframe, clippingPlanes } = params;

  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.32,
    metalness: 0.02,
    clearcoat: 0.38,
    clearcoatRoughness: 0.22,
    ior: 1.52,
    side: THREE.DoubleSide,
    wireframe,
  });
  mat.clippingPlanes = clippingPlanes;

  const occlusalTex = isUpper ? textures.upper : textures.lower;
  const occlusalRect = isUpper ? textures.rects.upper : textures.rects.lower;
  const dummyTex = getFallbackWhiteTexture();

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTexFront = { value: textures.front || dummyTex };
    shader.uniforms.uTexOcclusal = { value: occlusalTex || dummyTex };
    shader.uniforms.uTexRight = { value: textures.right || dummyTex };
    shader.uniforms.uTexLeft = { value: textures.left || dummyTex };

    shader.uniforms.uRectFront = { value: textures.rects.front };
    shader.uniforms.uRectOcclusal = { value: occlusalRect };
    shader.uniforms.uRectRight = { value: textures.rects.right };
    shader.uniforms.uRectLeft = { value: textures.rects.left };

    shader.uniforms.uArchMin = { value: archBox.min.clone() };
    shader.uniforms.uArchMax = { value: archBox.max.clone() };
    shader.uniforms.uCombMin = { value: combinedBox.min.clone() };
    shader.uniforms.uCombMax = { value: combinedBox.max.clone() };
    shader.uniforms.uIsUpper = { value: isUpper ? 1.0 : 0.0 };

    shader.vertexShader =
      `
      varying vec3 vStlPos;
      varying vec3 vStlNormal;
      ` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        vStlPos = position;
        vStlNormal = objectNormal;
        `
      );

    shader.fragmentShader =
      `
      uniform sampler2D uTexFront;
      uniform sampler2D uTexOcclusal;
      uniform sampler2D uTexRight;
      uniform sampler2D uTexLeft;

      uniform vec4 uRectFront;
      uniform vec4 uRectOcclusal;
      uniform vec4 uRectRight;
      uniform vec4 uRectLeft;

      uniform vec3 uArchMin;
      uniform vec3 uArchMax;
      uniform vec3 uCombMin;
      uniform vec3 uCombMax;
      uniform float uIsUpper;

      varying vec3 vStlPos;
      varying vec3 vStlNormal;

      // Return foreground weight with smooth feathered borders (eliminates jagged edge clipping)
      float pentaForegroundMask(vec4 col, vec2 uv, vec4 rect) {
        float edgeX = smoothstep(rect.x, rect.x + 0.012, uv.x) * (1.0 - smoothstep(rect.y - 0.012, rect.y, uv.x));
        float edgeY = smoothstep(rect.z, rect.z + 0.012, uv.y) * (1.0 - smoothstep(rect.w - 0.012, rect.w, uv.y));
        float borderWeight = edgeX * edgeY;
        if (borderWeight < 0.001 || col.a < 0.1) {
          return 0.0;
        }
        float minChannel = min(col.r, min(col.g, col.b));
        return (1.0 - smoothstep(0.90, 0.965, minChannel)) * col.a * borderWeight;
      }
      ` +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
        #include <color_fragment>
        {
          vec3 P = vStlPos;
          vec3 N = normalize(vStlNormal);

          vec3 combSpan = max(uCombMax - uCombMin, vec3(0.001));
          vec3 archSpan = max(uArchMax - uArchMin, vec3(0.001));

          vec3 nComb = clamp((P - uCombMin) / combSpan, 0.0, 1.0);
          vec3 nArch = clamp((P - uArchMin) / archSpan, 0.0, 1.0);

          // 1. Occlusal UV (penta_upper has Anterior nArch.y=0 at TOP vMax=w;
          //                 penta_lower has Anterior nArch.y=0 at BOTTOM vMin=z)
          float vOcc = uIsUpper > 0.5
            ? mix(uRectOcclusal.w, uRectOcclusal.z, nArch.y)
            : mix(uRectOcclusal.z, uRectOcclusal.w, nArch.y);
          vec2 uvOcclusal = vec2(
            mix(uRectOcclusal.x, uRectOcclusal.y, nArch.x),
            vOcc
          );

          // 2. Front UV (Anterior is -Y looking toward +Y; X_min is left, X_max is right)
          vec2 uvFront = vec2(
            mix(uRectFront.x, uRectFront.y, nComb.x),
            mix(uRectFront.z, uRectFront.w, nComb.z)
          );

          // 3. Right Buccal UV (X < 0 side: Anterior nComb.y=0 is on the RIGHT uMax=y)
          vec2 uvRight = vec2(
            mix(uRectRight.y, uRectRight.x, nComb.y),
            mix(uRectRight.z, uRectRight.w, nComb.z)
          );

          // 4. Left Buccal UV (X > 0 side: Anterior nComb.y=0 is on the LEFT uMin=x)
          vec2 uvLeft = vec2(
            mix(uRectLeft.x, uRectLeft.y, nComb.y),
            mix(uRectLeft.z, uRectLeft.w, nComb.z)
          );

          vec4 texOcc = texture2D(uTexOcclusal, uvOcclusal);
          vec4 texFront = texture2D(uTexFront, uvFront);
          vec4 texRight = texture2D(uTexRight, uvRight);
          vec4 texLeft = texture2D(uTexLeft, uvLeft);

          vec3 colOcc = texOcc.rgb;
          vec3 colFront = texFront.rgb;
          vec3 colRight = texRight.rgb;
          vec3 colLeft = texLeft.rgb;

          float maskOcc = pentaForegroundMask(texOcc, uvOcclusal, uRectOcclusal);
          float maskFront = pentaForegroundMask(texFront, uvFront, uRectFront);
          float maskRight = pentaForegroundMask(texRight, uvRight, uRectRight);
          float maskLeft = pentaForegroundMask(texLeft, uvLeft, uRectLeft);

          // Determine outward labial/buccal orientation from palatal/lingual arch center (0, -14)
          vec2 archCenter = vec2(0.0, -14.0);
          vec2 radialDir = normalize(P.xy - archCenter + vec2(0.0001));
          vec2 horizNorm = normalize(N.xy + vec2(0.0001));
          float outward = smoothstep(0.05, 0.45, dot(radialDir, horizNorm));

          // Guard against closed-bite overlap near the occlusal plane (Z ≈ 0) in side/front views
          float archZMask = uIsUpper > 0.5
            ? smoothstep(-0.2, 2.5, P.z)
            : smoothstep(0.2, -2.2, P.z);

          // Directional weights:
          // Front: Anterior is -Y (labial faces -Y so -N.y > 0)
          float wFront = pow(max(0.0, -N.y), 1.5) * outward * (1.0 - smoothstep(-32.0, -18.0, P.y)) * archZMask * maskFront;
          // Right Buccal: Patient Right is -X (buccal faces -X so -N.x > 0)
          float wRight = pow(max(0.0, -N.x), 1.5) * outward * (1.0 - smoothstep(-14.0, -4.0, P.x)) * archZMask * maskRight;
          // Left Buccal: Patient Left is +X (buccal faces +X so N.x > 0)
          float wLeft  = pow(max(0.0,  N.x), 1.5) * outward * smoothstep( 4.0,  14.0, P.x) * archZMask * maskLeft;
          // Occlusal: Top/bottom occlusal table + lingual/palatal anatomy
          float wOcc   = (pow(abs(N.z), 0.9) + (1.0 - outward * archZMask) * 1.15 + 0.18) * maskOcc;

          float totalW = wFront + wRight + wLeft + wOcc;
          vec3 fallbackColor = vec3(0.88, 0.78, 0.74);

          vec3 blended = totalW > 0.001
            ? (colFront * wFront + colRight * wRight + colLeft * wLeft + colOcc * wOcc) / totalW
            : (maskOcc > 0.01 ? colOcc : fallbackColor);

          diffuseColor.rgb = blended;
        }
        `
      );
  };

  mat.customProgramCacheKey = () => `penta-tex-${isUpper ? 'u' : 'l'}-${wireframe ? 'w' : 's'}`;
  return mat;
}
