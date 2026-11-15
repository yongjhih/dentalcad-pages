import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import {
  computePentaProjectedUVs,
  sampleTexturePixelRGB,
  samplePentaTextureColor,
  TexturePixelBuffer,
  LoadedPentaTextures,
} from '../pentaTextureShader';

describe('pentaTextureShader 5-View Orthographic Registration', () => {
  const uMin = { x: -31.584, y: -47.398, z: -1.5 };
  const uMax = { x: 34.915, y: 3.721, z: 17.996 };
  const lMin = { x: -32.328, y: -43.825, z: -15.525 };
  const lMax = { x: 32.797, y: 10.683, z: 6.659 };
  const cMin = { x: -32.328, y: -47.398, z: -15.525 };
  const cMax = { x: 34.915, y: 10.683, z: 17.996 };

  const rects = {
    front: { x: 0.22, y: 0.78, z: 0.25, w: 0.75 },
    occlusal: { x: 0.14, y: 0.86, z: 0.01, w: 0.99 },
    right: { x: 0.26, y: 0.74, z: 0.25, w: 0.75 },
    left: { x: 0.26, y: 0.74, z: 0.25, w: 0.75 },
  };

  it('maps Upper Anterior Incisors (Y_min) to TOP of penta_upper (vMax) and Posterior Molars (Y_max) to BOTTOM (vMin)', () => {
    const incisorUV = computePentaProjectedUVs({
      point: { x: 0, y: uMin.y, z: 2 },
      isUpper: true,
      archMin: uMin,
      archMax: uMax,
      combMin: cMin,
      combMax: cMax,
      rects,
    });
    const molarUV = computePentaProjectedUVs({
      point: { x: 0, y: uMax.y, z: 2 },
      isUpper: true,
      archMin: uMin,
      archMax: uMax,
      combMin: cMin,
      combMax: cMax,
      rects,
    });

    expect(incisorUV.uvOcclusal.v).toBeCloseTo(rects.occlusal.w, 4);
    expect(molarUV.uvOcclusal.v).toBeCloseTo(rects.occlusal.z, 4);
  });

  it('maps Lower Anterior Incisors (Y_min) to BOTTOM of penta_lower (vMin) and Posterior Molars (Y_max) to TOP (vMax)', () => {
    const incisorUV = computePentaProjectedUVs({
      point: { x: 0, y: lMin.y, z: -2 },
      isUpper: false,
      archMin: lMin,
      archMax: lMax,
      combMin: cMin,
      combMax: cMax,
      rects,
    });
    const molarUV = computePentaProjectedUVs({
      point: { x: 0, y: lMax.y, z: -2 },
      isUpper: false,
      archMin: lMin,
      archMax: lMax,
      combMin: cMin,
      combMax: cMax,
      rects,
    });

    expect(incisorUV.uvOcclusal.v).toBeCloseTo(rects.occlusal.z, 4);
    expect(molarUV.uvOcclusal.v).toBeCloseTo(rects.occlusal.w, 4);
  });

  it('maps Anterior (Y_min) to RIGHT (uMax) on Right Buccal and LEFT (uMin) on Left Buccal', () => {
    const anteriorUV = computePentaProjectedUVs({
      point: { x: 0, y: cMin.y, z: 0 },
      isUpper: true,
      archMin: uMin,
      archMax: uMax,
      combMin: cMin,
      combMax: cMax,
      rects,
    });
    const posteriorUV = computePentaProjectedUVs({
      point: { x: 0, y: cMax.y, z: 0 },
      isUpper: true,
      archMin: uMin,
      archMax: uMax,
      combMin: cMin,
      combMax: cMax,
      rects,
    });

    expect(anteriorUV.uvRight.u).toBeCloseTo(rects.right.y, 4);
    expect(posteriorUV.uvRight.u).toBeCloseTo(rects.right.x, 4);

    expect(anteriorUV.uvLeft.u).toBeCloseTo(rects.left.x, 4);
    expect(posteriorUV.uvLeft.u).toBeCloseTo(rects.left.y, 4);
  });

  it('samples pixel colors accurately from a TexturePixelBuffer', () => {
    // 2x2 test image:
    // row 0 (top, v=1.0): [red, green]
    // row 1 (bottom, v=0.0): [blue, white]
    const data = new Uint8ClampedArray([
      255, 0, 0, 255,     0, 255, 0, 255,
      0, 0, 255, 255,     255, 255, 255, 255,
    ]);
    const buffer: TexturePixelBuffer = { width: 2, height: 2, data };

    // In WebGL, v=1.0 is top (row 0), v=0.0 is bottom (row 1)
    const topLeft = sampleTexturePixelRGB(buffer, 0.0, 1.0);
    const topRight = sampleTexturePixelRGB(buffer, 1.0, 1.0);
    const bottomLeft = sampleTexturePixelRGB(buffer, 0.0, 0.0);
    const bottomRight = sampleTexturePixelRGB(buffer, 1.0, 0.0);

    expect(topLeft).toEqual([1.0, 0.0, 0.0]); // red
    expect(topRight).toEqual([0.0, 1.0, 0.0]); // green
    expect(bottomLeft).toEqual([0.0, 0.0, 1.0]); // blue
    expect(bottomRight).toEqual([1.0, 1.0, 1.0]); // white
  });

  it('samples 3D projected clinical photo color via samplePentaTextureColor', () => {
    // Test upper texture buffer filled with ivory tooth enamel color (RGB: 240, 235, 220)
    const w = 4;
    const h = 4;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      data[i * 4] = 240;
      data[i * 4 + 1] = 235;
      data[i * 4 + 2] = 220;
      data[i * 4 + 3] = 255;
    }

    const mockTextures: LoadedPentaTextures = {
      pixelBuffers: {
        upper: { width: w, height: h, data },
      },
      rects: {
        front: new THREE.Vector4(0, 1, 0, 1),
        upper: new THREE.Vector4(0, 1, 0, 1),
        lower: new THREE.Vector4(0, 1, 0, 1),
        right: new THREE.Vector4(0, 1, 0, 1),
        left: new THREE.Vector4(0, 1, 0, 1),
      },
    };

    const sampled = samplePentaTextureColor(
      mockTextures,
      { x: 0, y: -45, z: 2 },
      true
    );

    expect(sampled).toBeDefined();
    expect(sampled![0]).toBeCloseTo(240 / 255, 2);
    expect(sampled![1]).toBeCloseTo(235 / 255, 2);
    expect(sampled![2]).toBeCloseTo(220 / 255, 2);
  });
});
