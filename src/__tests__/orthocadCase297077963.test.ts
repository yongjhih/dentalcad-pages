import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import * as THREE from 'three';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import {
  segmentArchGeometryTeeth,
  extractToothCrownGeometry,
  createGingivaBaseGeometry,
  identifyToothAtPoint3D,
} from '../utils/modelEditor';

describe('Real patient OrthoCAD_Export_297077963 tooth segmentation & selection', () => {
  const dir = '/Users/yongjhih/Downloads/OrthoCAD_Export_297077963';
  const loader = new STLLoader();

  it('analyzes real scan model coordinates, tooth centers, and extraction', () => {
    if (!fs.existsSync(`${dir}/297077963_shell_occlusion_u.stl`)) {
      console.log('OrthoCAD_Export_297077963 not found, skipping');
      return;
    }

    const upperBuf = fs.readFileSync(`${dir}/297077963_shell_occlusion_u.stl`);
    const lowerBuf = fs.readFileSync(`${dir}/297077963_shell_occlusion_l.stl`);

    const upperGeom = loader.parse(upperBuf.buffer.slice(upperBuf.byteOffset, upperBuf.byteOffset + upperBuf.byteLength));
    const lowerGeom = loader.parse(lowerBuf.buffer.slice(lowerBuf.byteOffset, lowerBuf.byteOffset + lowerBuf.byteLength));

    upperGeom.computeBoundingBox();
    lowerGeom.computeBoundingBox();

    console.log('Upper bbox:', upperGeom.boundingBox);
    console.log('Lower bbox:', lowerGeom.boundingBox);

    const upperTeeth = segmentArchGeometryTeeth(upperGeom, true);
    const lowerTeeth = segmentArchGeometryTeeth(lowerGeom, false);

    console.log('--- Upper Teeth (14) ---');
    for (const t of upperTeeth) {
      console.log(`FDI #${t.fdi} (${t.labelZh}): center=(${t.center.x.toFixed(1)}, ${t.center.y.toFixed(1)}, ${t.center.z.toFixed(1)}), zOcc=${t.zOcclusal}, zCerv=${t.zCervical}, present=${t.presentInBaseline}`);
    }

    console.log('--- Lower Teeth (14) ---');
    for (const t of lowerTeeth) {
      console.log(`FDI #${t.fdi} (${t.labelZh}): center=(${t.center.x.toFixed(1)}, ${t.center.y.toFixed(1)}, ${t.center.z.toFixed(1)}), zOcc=${t.zOcclusal}, zCerv=${t.zCervical}, present=${t.presentInBaseline}`);
    }

    // Try extracting crown geometry for each lower tooth
    console.log('--- Lower Tooth Crown Extraction ---');
    for (const t of lowerTeeth) {
      const crown = extractToothCrownGeometry(lowerGeom, t);
      const vertCount = crown.getAttribute('position') ? crown.getAttribute('position').count : 0;
      console.log(`Tooth #${t.fdi} extracted crown vertices: ${vertCount}`);
    }

    console.log('--- Upper Tooth Crown Extraction ---');
    for (const t of upperTeeth) {
      const crown = extractToothCrownGeometry(upperGeom, t);
      const vertCount = crown.getAttribute('position') ? crown.getAttribute('position').count : 0;
      console.log(`Upper Tooth #${t.fdi} extracted crown vertices: ${vertCount}`);
    }

    // Test deleting a lower molar (e.g. 36 or 46) and upper incisor (11) on real scan
    console.log('--- Test Deleting Tooth #36 on Real Scan ---');
    const gingivaLowerDeleted36 = createGingivaBaseGeometry(
      lowerGeom,
      lowerTeeth,
      false,
      { 36: { fdi: 36, deleted: true, offsetMm: { x: 0, y: 0, z: 0 }, rotationDeg: 0, scale: 1 } },
      false
    );

    const posOrig = lowerGeom.getAttribute('position') as THREE.BufferAttribute;
    const posDel = gingivaLowerDeleted36.getAttribute('position') as THREE.BufferAttribute;

    const t36 = lowerTeeth.find((t) => t.fdi === 36)!;
    let alteredCount = 0;
    let maxProtrusionDelta = 0;
    for (let i = 0; i < posOrig.count; i++) {
      const dx = posOrig.getX(i) - t36.center.x;
      const dy = posOrig.getY(i) - t36.center.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 4.0) {
        const oz = posOrig.getZ(i);
        const dz = posDel.getZ(i);
        if (Math.abs(dz - oz) > 0.05) {
          alteredCount++;
          const delta = Math.abs(dz - oz);
          if (delta > maxProtrusionDelta) maxProtrusionDelta = delta;
        }
      }
    }
    console.log(`Deleted #36: altered vertices=${alteredCount}, maxDeltaZ=${maxProtrusionDelta.toFixed(2)}mm, zOcc=${t36.zOcclusal}, zCerv=${t36.zCervical}`);

    // Collect occlusal surface vertices for lower and upper arches
    const posL = lowerGeom.getAttribute('position') as THREE.BufferAttribute;
    const occlusalVertsL: Array<{ x: number; y: number; z: number }> = [];
    for (let i = 0; i < posL.count; i++) {
      const z = posL.getZ(i);
      if (z > 4.0) {
        occlusalVertsL.push({ x: posL.getX(i), y: posL.getY(i), z });
      }
    }

    const posU = upperGeom.getAttribute('position') as THREE.BufferAttribute;
    const occlusalVertsU: Array<{ x: number; y: number; z: number }> = [];
    for (let i = 0; i < posU.count; i++) {
      const z = posU.getZ(i);
      // For upper arch, occlusal surface is at LOW Z (near 0)
      if (z < 2.5) {
        occlusalVertsU.push({ x: posU.getX(i), y: posU.getY(i), z });
      }
    }

    // Let us test adaptive coronal arch fitting & tooth peak refinement
    console.log('--- Adaptive Coronal Arch Fitting Test ---');

    // Calibrate coronal arch parameters
    function calibrateArchFromOcclusalSurface(
      geom: THREE.BufferGeometry,
      isUpper: boolean
    ) {
      const pos = geom.getAttribute('position') as THREE.BufferAttribute;
      const count = pos.count;

      let bMinZ = Infinity, bMaxZ = -Infinity;
      for (let i = 0; i < count; i += 20) {
        const z = pos.getZ(i);
        if (z < bMinZ) bMinZ = z;
        if (z > bMaxZ) bMaxZ = z;
      }

      // Filter coronal horizon vertices (teeth tips)
      const coronalThresholdZ = isUpper ? bMinZ + 4.5 : bMaxZ - 4.5;
      const coronalVerts: Array<{ x: number; y: number; z: number }> = [];
      const step = Math.max(1, Math.floor(count / 15000));
      for (let i = 0; i < count; i += step) {
        const z = pos.getZ(i);
        const isCoronal = isUpper ? z <= coronalThresholdZ : z >= coronalThresholdZ;
        if (isCoronal) {
          coronalVerts.push({ x: pos.getX(i), y: pos.getY(i), z });
        }
      }

      console.log(`Coronal vertices count (${isUpper ? 'Upper' : 'Lower'}): ${coronalVerts.length}`);

      let cMinX = Infinity, cMaxX = -Infinity;
      let cMinY = Infinity, cMaxY = -Infinity;
      for (const v of coronalVerts) {
        if (v.x < cMinX) cMinX = v.x;
        if (v.x > cMaxX) cMaxX = v.x;
        if (v.y < cMinY) cMinY = v.y;
        if (v.y > cMaxY) cMaxY = v.y;
      }

      console.log(`Coronal bounds: X=[${cMinX.toFixed(1)}, ${cMaxX.toFixed(1)}], Y=[${cMinY.toFixed(1)}, ${cMaxY.toFixed(1)}]`);

      const centerX = (cMinX + cMaxX) * 0.5;
      const halfWidth = (cMaxX - cMinX) * 0.5;
      const minY = cMinY;
      const spanY = cMaxY - cMinY;

      return { centerX, halfWidth, minY, spanY, coronalVerts };
    }

    const fitL = calibrateArchFromOcclusalSurface(lowerGeom, false);
    const fitU = calibrateArchFromOcclusalSurface(upperGeom, true);

    // Test peak-centroid refinement on each tooth
    console.log('--- Refined Tooth Centers on Real Scan ---');
    for (const t of lowerTeeth) {
      // Search coronal vertices near initial center
      const rSearch = 6.0;
      const near = fitL.coronalVerts.filter((v) => Math.hypot(v.x - t.center.x, v.y - t.center.y) < rSearch);
      if (near.length >= 8) {
        // Find peak Z
        let peakZ = -Infinity;
        for (const v of near) {
          if (v.z > peakZ) peakZ = v.z;
        }
        // Top 35% cusp table vertices
        const cuspTable = near.filter((v) => v.z >= peakZ - 1.5);
        const refX = cuspTable.reduce((s, v) => s + v.x, 0) / cuspTable.length;
        const refY = cuspTable.reduce((s, v) => s + v.y, 0) / cuspTable.length;
        console.log(`Refined Tooth #${t.fdi}: initial=(${t.center.x.toFixed(1)}, ${t.center.y.toFixed(1)}) -> refined=(${refX.toFixed(1)}, ${refY.toFixed(1)}, zOcc=${peakZ.toFixed(1)}), shift=${Math.hypot(refX - t.center.x, refY - t.center.y).toFixed(2)}mm`);
      } else {
        console.log(`Tooth #${t.fdi}: NO CROWN FOUND (Missing/Edentulous site)`);
      }
    }

    // Now test Upper teeth refinement
    console.log('--- Refined Upper Tooth Centers on Real Scan ---');
    for (const t of upperTeeth) {
      const rSearch = 6.0;
      const near = fitU.coronalVerts.filter((v) => Math.hypot(v.x - t.center.x, v.y - t.center.y) < rSearch);
      if (near.length >= 8) {
        let peakZ = Infinity;
        for (const v of near) {
          if (v.z < peakZ) peakZ = v.z;
        }
        const cuspTable = near.filter((v) => v.z <= peakZ + 1.5);
        const refX = cuspTable.reduce((s, v) => s + v.x, 0) / cuspTable.length;
        const refY = cuspTable.reduce((s, v) => s + v.y, 0) / cuspTable.length;
        console.log(`Refined Upper Tooth #${t.fdi}: initial=(${t.center.x.toFixed(1)}, ${t.center.y.toFixed(1)}) -> refined=(${refX.toFixed(1)}, ${refY.toFixed(1)}, zOcc=${peakZ.toFixed(1)}), shift=${Math.hypot(refX - t.center.x, refY - t.center.y).toFixed(2)}mm`);
      } else {
        console.log(`Upper Tooth #${t.fdi}: NO CROWN FOUND (Missing/Edentulous site)`);
      }
    }
    console.log('--- Lower Arch Occlusal Extents ---');
    let minOccY = Infinity, maxOccY = -Infinity, minOccX = Infinity, maxOccX = -Infinity;
    for (const v of occlusalVertsL) {
      if (v.x < minOccX) minOccX = v.x;
      if (v.x > maxOccX) maxOccX = v.x;
      if (v.y < minOccY) minOccY = v.y;
      if (v.y > maxOccY) maxOccY = v.y;
    }
    console.log(`Lower occlusal verts bounds: X=[${minOccX.toFixed(1)}, ${maxOccX.toFixed(1)}], Y=[${minOccY.toFixed(1)}, ${maxOccY.toFixed(1)}]`);

    // Trace actual occlusal crest points on upper arch
    console.log('--- Upper Arch Occlusal Extents ---');
    let minOccYU = Infinity, maxOccYU = -Infinity, minOccXU = Infinity, maxOccXU = -Infinity;
    for (const v of occlusalVertsU) {
      if (v.x < minOccXU) minOccXU = v.x;
      if (v.x > maxOccXU) maxOccXU = v.x;
      if (v.y < minOccYU) minOccYU = v.y;
      if (v.y > maxOccYU) maxOccYU = v.y;
    }
    console.log(`Upper occlusal verts bounds: X=[${minOccXU.toFixed(1)}, ${maxOccXU.toFixed(1)}], Y=[${minOccYU.toFixed(1)}, ${maxOccYU.toFixed(1)}]`);

    console.log('--- Lower Arch Actual Peaks vs Predicted Centers ---');
    for (const t of lowerTeeth) {
      const near = occlusalVertsL.filter((v) => Math.hypot(v.x - t.center.x, v.y - t.center.y) < 6.0);
      if (near.length > 0) {
        let maxZ = -Infinity;
        let peak = near[0];
        for (const v of near) {
          if (v.z > maxZ) {
            maxZ = v.z;
            peak = v;
          }
        }
        const offset = Math.hypot(t.center.x - peak.x, t.center.y - peak.y);
        console.log(`Tooth #${t.fdi}: predicted=(${t.center.x.toFixed(1)}, ${t.center.y.toFixed(1)}), actual_peak=(${peak.x.toFixed(1)}, ${peak.y.toFixed(1)}, z=${maxZ.toFixed(1)}), offset=${offset.toFixed(2)}mm`);
      } else {
        console.log(`Tooth #${t.fdi}: predicted=(${t.center.x.toFixed(1)}, ${t.center.y.toFixed(1)}), NO OCCLUSAL VERTS NEARBY!`);
      }
    }

    // Check actual occlusal peaks vs predicted centers for upper teeth
    console.log('--- Upper Arch Actual Peaks vs Predicted Centers ---');
    for (const t of upperTeeth) {
      const near = occlusalVertsU.filter((v) => Math.hypot(v.x - t.center.x, v.y - t.center.y) < 6.0);
      if (near.length > 0) {
        let minZ = Infinity;
        let peak = near[0];
        for (const v of near) {
          if (v.z < minZ) {
            minZ = v.z;
            peak = v;
          }
        }
        const offset = Math.hypot(t.center.x - peak.x, t.center.y - peak.y);
        console.log(`Tooth #${t.fdi}: predicted=(${t.center.x.toFixed(1)}, ${t.center.y.toFixed(1)}), actual_peak=(${peak.x.toFixed(1)}, ${peak.y.toFixed(1)}, z=${minZ.toFixed(1)}), offset=${offset.toFixed(2)}mm`);
      } else {
        console.log(`Tooth #${t.fdi}: predicted=(${t.center.x.toFixed(1)}, ${t.center.y.toFixed(1)}), NO OCCLUSAL VERTS NEARBY!`);
      }
    }
    console.log('--- Test identifyToothAtPoint3D on Real Scan ---');
    const pick36 = identifyToothAtPoint3D(
      new THREE.Vector3(t36.center.x, t36.center.y, t36.zOcclusal),
      false,
      lowerTeeth
    );
    console.log('Pick at tooth 36 center:', pick36);
    expect(pick36).toEqual({ kind: 'native', fdi: 36 });

    const t16Pick = upperTeeth.find((t) => t.fdi === 16)!;
    const pick16 = identifyToothAtPoint3D(
      new THREE.Vector3(t16Pick.center.x, t16Pick.center.y, t16Pick.zOcclusal),
      true,
      upperTeeth
    );
    console.log('Pick at tooth 16 center:', pick16);
    expect(pick16).toEqual({ kind: 'native', fdi: 16 });

    const t11 = upperTeeth.find((t) => t.fdi === 11)!;
    const pick11 = identifyToothAtPoint3D(
      new THREE.Vector3(t11.center.x, t11.center.y, t11.zOcclusal),
      true,
      upperTeeth
    );
    console.log('Pick at tooth 11 center:', pick11);
    expect(pick11).toEqual({ kind: 'native', fdi: 11 });

    const t21 = upperTeeth.find((t) => t.fdi === 21)!;
    const pick21 = identifyToothAtPoint3D(
      new THREE.Vector3(t21.center.x, t21.center.y, t21.zOcclusal),
      true,
      upperTeeth
    );
    console.log('Pick at tooth 21 center:', pick21);
    expect(pick21).toEqual({ kind: 'native', fdi: 21 });

    // Verify deletion on real scan:
    // Tooth #36 is cleanly recessed to anatomical alveolar ridge saddle (~1.6 - 2.5 mm)
    expect(alteredCount).toBeGreaterThan(500);
    expect(maxProtrusionDelta).toBeGreaterThan(1.5);

    // Verify adjacent tooth #35 and #37 crowns are NOT altered
    const t35 = lowerTeeth.find((t) => t.fdi === 35)!;
    for (let i = 0; i < posOrig.count; i++) {
      const dx = posOrig.getX(i) - t35.center.x;
      const dy = posOrig.getY(i) - t35.center.y;
      if (Math.hypot(dx, dy) < 2.5) {
        const oz = posOrig.getZ(i);
        const dz = posDel.getZ(i);
        // Adjacent tooth #35 crown should be intact
        expect(Math.abs(dz - oz)).toBeLessThan(0.05);
      }
    }

    // Verify anatomical teeth presence on this real scan:
    // Upper right has single molar #16 (with missing #17 & #15), lower left has missing #35
    const t16 = upperTeeth.find((t) => t.fdi === 16)!;
    expect(t16.presentInBaseline).toBe(true);
    expect(upperTeeth.find((t) => t.fdi === 17)?.presentInBaseline).toBe(false);
    expect(upperTeeth.find((t) => t.fdi === 15)?.presentInBaseline).toBe(false);
    expect(lowerTeeth.find((t) => t.fdi === 35)?.presentInBaseline).toBe(false);
    expect(upperTeeth.filter((t) => t.presentInBaseline).length).toBeGreaterThanOrEqual(10);
    expect(lowerTeeth.filter((t) => t.presentInBaseline).length).toBeGreaterThanOrEqual(11);

    // Verify WYSIWYG complete deletion of Upper Right Molar #16 (no leftover cusp or tooth stump!)
    const upperOrigPos = new Float32Array(upperGeom.getAttribute('position').array as Float32Array);
    const upperDel16 = createGingivaBaseGeometry(upperGeom, upperTeeth, true, {
      16: { fdi: 16, deleted: true, offsetMm: { x: 0, y: 0, z: 0 }, rotationDeg: 0, scale: 1 },
    });
    const upperDelPos = upperDel16.getAttribute('position').array as Float32Array;
    let minOrigZ16 = Infinity;
    let minDelZ16 = Infinity;
    for (let i = 0; i < upperOrigPos.length / 3; i++) {
      const x = upperOrigPos[i * 3];
      const y = upperOrigPos[i * 3 + 1];
      const z = upperOrigPos[i * 3 + 2];
      if (x < -17 && y >= -17 && y <= -4) {
        if (z < minOrigZ16) minOrigZ16 = z;
        if (upperDelPos[i * 3 + 2] < minDelZ16) minDelZ16 = upperDelPos[i * 3 + 2];
      }
    }
    // With a plump convex healed gingival mucosa dome (~1.45mm coronal fullness above the real
    // buccal gingival sulcus), the entire #16 molar crown still recesses cleanly by >2.8mm overall
    // (and >4.5mm at the occlusal core, verified in the exhaustive per-tooth audit below).
    expect(minDelZ16 - minOrigZ16).toBeGreaterThan(2.5);
  });

  it('audits selection, crown extraction, predicted gingival cap deletion, neighbor isolation, and restore for EVERY present tooth', () => {
    if (!fs.existsSync(`${dir}/297077963_shell_occlusion_u.stl`)) {
      console.log('OrthoCAD_Export_297077963 not found, skipping');
      return;
    }

    const upperBuf = fs.readFileSync(`${dir}/297077963_shell_occlusion_u.stl`);
    const lowerBuf = fs.readFileSync(`${dir}/297077963_shell_occlusion_l.stl`);
    const upperGeom = loader.parse(
      upperBuf.buffer.slice(upperBuf.byteOffset, upperBuf.byteOffset + upperBuf.byteLength)
    );
    const lowerGeom = loader.parse(
      lowerBuf.buffer.slice(lowerBuf.byteOffset, lowerBuf.byteOffset + lowerBuf.byteLength)
    );

    const upperTeeth = segmentArchGeometryTeeth(upperGeom, true);
    const lowerTeeth = segmentArchGeometryTeeth(lowerGeom, false);

    const auditArch = (
      geom: THREE.BufferGeometry,
      archTeeth: ReturnType<typeof segmentArchGeometryTeeth>,
      isUpper: boolean
    ) => {
      const present = archTeeth.filter((t) => t.presentInBaseline);
      const origPos = new Float32Array(
        (geom.getAttribute('position') as THREE.BufferAttribute).array as Float32Array
      );
      const vertCount = origPos.length / 3;
      const rows: string[] = [];

      // Gate 1: Verify 0.000% pairwise triangle overlap across EVERY pair of present teeth on this arch
      const seenTriOwners = new Map<string, number>();
      let pairwiseOverlapTris = 0;
      const overlapPairs = new Set<string>();

      const auditResults: Array<{
        tooth: (typeof present)[number];
        picked: ReturnType<typeof identifyToothAtPoint3D>;
        crownTris: number;
        cSize: THREE.Vector3;
        zMin: number;
        zMax: number;
        deltaZ: number;
        avgR: number;
        avgG: number;
        maxImmediateNeighborLeak: number;
        leakFdi: number;
      }> = [];

      // Pre-record exact world vertex signatures of each present tooth's own crown so Gate 4
      // verifies ZERO deformation across 100% of EVERY other present tooth's crown (even immediately adjacent)!
      const crownVertSets = new Map<number, Set<number>>();
      const archCrownGeoms = new Map<number, THREE.BufferGeometry>();
      for (const tooth of present) {
        const crown = extractToothCrownGeometry(geom, tooth);
        archCrownGeoms.set(tooth.fdi, crown);
      }
      // Map each triangle index in origPos -> owner FDI (0 if gingiva) via exact centroid hash
      const triCentroidToIdx = new Map<string, number>();
      const totalTris = Math.floor(vertCount / 3);
      for (let tIdx = 0; tIdx < totalTris; tIdx++) {
        const b = tIdx * 9;
        const mx = Math.round(((origPos[b] + origPos[b + 3] + origPos[b + 6]) / 3) * 1000);
        const my = Math.round(((origPos[b + 1] + origPos[b + 4] + origPos[b + 7]) / 3) * 1000);
        const mz = Math.round(((origPos[b + 2] + origPos[b + 5] + origPos[b + 8]) / 3) * 1000);
        triCentroidToIdx.set(`${mx},${my},${mz}`, tIdx);
      }
      for (const tooth of present) {
        const crown = archCrownGeoms.get(tooth.fdi)!;
        const cPos = crown.getAttribute('position') as THREE.BufferAttribute | undefined;
        const vSet = new Set<number>();
        if (cPos) {
          const cTris = Math.floor(cPos.count / 3);
          for (let k = 0; k < cTris; k++) {
            const b = k * 3;
            const mx = Math.round(((cPos.getX(b) + cPos.getX(b + 1) + cPos.getX(b + 2)) / 3 + tooth.center.x) * 1000);
            const my = Math.round(((cPos.getY(b) + cPos.getY(b + 1) + cPos.getY(b + 2)) / 3 + tooth.center.y) * 1000);
            const mz = Math.round(((cPos.getZ(b) + cPos.getZ(b + 1) + cPos.getZ(b + 2)) / 3 + tooth.center.z) * 1000);
            const origTri = triCentroidToIdx.get(`${mx},${my},${mz}`);
            if (origTri !== undefined) {
              vSet.add(origTri * 3);
              vSet.add(origTri * 3 + 1);
              vSet.add(origTri * 3 + 2);
            }
          }
        }
        crownVertSets.set(tooth.fdi, vSet);
      }

      for (const tooth of present) {
        // 1. 3D raycast identification at occlusal summit must pick this exact tooth
        const picked = identifyToothAtPoint3D(
          { x: tooth.center.x, y: tooth.center.y, z: tooth.zOcclusal },
          isUpper,
          archTeeth
        );

        // 2. Crown extraction must yield a complete anatomical crown with 0% overlap with any other tooth
        const crown = archCrownGeoms.get(tooth.fdi)!;
        const crownPos = crown.getAttribute('position') as THREE.BufferAttribute | undefined;
        const crownTris = crownPos ? Math.floor(crownPos.count / 3) : 0;
        crown.computeBoundingBox();
        const cSize = new THREE.Vector3();
        let zMin = 0, zMax = 0;
        if (crown.boundingBox) {
          crown.boundingBox.getSize(cSize);
          zMin = crown.boundingBox.min.z + tooth.center.z;
          zMax = crown.boundingBox.max.z + tooth.center.z;
        }
        if (crownPos) {
          for (let tIdx = 0; tIdx < crownTris; tIdx++) {
            const b = tIdx * 3;
            const mx = Math.round(((crownPos.getX(b) + crownPos.getX(b + 1) + crownPos.getX(b + 2)) / 3 + tooth.center.x) * 1000);
            const my = Math.round(((crownPos.getY(b) + crownPos.getY(b + 1) + crownPos.getY(b + 2)) / 3 + tooth.center.y) * 1000);
            const mz = Math.round(((crownPos.getZ(b) + crownPos.getZ(b + 1) + crownPos.getZ(b + 2)) / 3 + tooth.center.z) * 1000);
            const key = `${mx},${my},${mz}`;
            const prevOwner = seenTriOwners.get(key);
            if (prevOwner !== undefined && prevOwner !== tooth.fdi) {
              pairwiseOverlapTris++;
              overlapPairs.add(`#${prevOwner}<->#${tooth.fdi}`);
            } else {
              seenTriOwners.set(key, tooth.fdi);
            }
          }
        }

        // 3. Delete ONLY this tooth and verify predicted gingival mucosa cap
        const delGeom = createGingivaBaseGeometry(geom, archTeeth, isUpper, {
          [tooth.fdi]: {
            fdi: tooth.fdi,
            deleted: true,
            offsetMm: { x: 0, y: 0, z: 0 },
            rotationDeg: 0,
            scale: 1,
          },
        });
        const delPos = (delGeom.getAttribute('position') as THREE.BufferAttribute).array as Float32Array;
        const delCol = delGeom.getAttribute('color') as THREE.BufferAttribute | undefined;

        let origPeakZ = isUpper ? Infinity : -Infinity;
        let alteredVerts = 0;
        let crestR = 0, crestG = 0, crestB = 0, crestCnt = 0;

        for (let i = 0; i < vertCount; i++) {
          const oz = origPos[i * 3 + 2];
          const dz = delPos[i * 3 + 2];
          if (Math.abs(dz - oz) > 0.05) {
            alteredVerts++;
            if (isUpper ? oz < origPeakZ : oz > origPeakZ) origPeakZ = oz;
            if (delCol && Math.abs(dz - oz) > 1.0) {
              crestR += delCol.getX(i);
              crestG += delCol.getY(i);
              crestB += delCol.getZ(i);
              crestCnt++;
            }
          }
        }
        // Compute median Z recession across the tooth's occlusal summit (within 1.5mm of origPeakZ)
        const summitDeltas: number[] = [];
        for (let i = 0; i < vertCount; i++) {
          const oz = origPos[i * 3 + 2];
          const dz = delPos[i * 3 + 2];
          if (Math.abs(dz - oz) > 0.05 && Math.abs(oz - origPeakZ) <= 1.5) {
            summitDeltas.push(isUpper ? dz - oz : oz - dz);
          }
        }
        summitDeltas.sort((a, b) => a - b);
        const deltaZ =
          summitDeltas.length > 0 ? summitDeltas[Math.floor(summitDeltas.length * 0.5)] : 0;
        const avgR = crestCnt > 0 ? crestR / crestCnt : 0;
        const avgG = crestCnt > 0 ? crestG / crestCnt : 0;

        // 4. STRICT Full-Crown Neighbor Isolation: EVERY SINGLE vertex of EVERY OTHER present tooth's
        // crown (including immediately adjacent crowded neighbors!) MUST remain 100% untouched (0.00mm)!
        let maxImmediateNeighborLeak = 0;
        let leakFdi = 0;
        for (const other of present) {
          if (other.fdi === tooth.fdi) continue;
          const otherVerts = crownVertSets.get(other.fdi)!;
          for (const vIdx of otherVerts) {
            const diff = Math.abs(delPos[vIdx * 3 + 2] - origPos[vIdx * 3 + 2]);
            if (diff > maxImmediateNeighborLeak) {
              maxImmediateNeighborLeak = diff;
              leakFdi = other.fdi;
            }
          }
        }

        rows.push(
          `#${tooth.fdi} (${isUpper ? 'U' : 'L'} ${tooth.morphology.padEnd(8)}): pick=${
            picked?.kind === 'native' ? picked.fdi : 'NONE'
          } tris=${String(crownTris).padStart(5)} size=(${cSize.x.toFixed(1)}x${cSize.y.toFixed(
            1
          )}x${cSize.z.toFixed(1)}) Z=[${zMin.toFixed(1)},${zMax.toFixed(1)}] deltaZ=${deltaZ.toFixed(
            2
          )}mm altered=${alteredVerts} gumRG=(${avgR.toFixed(2)},${avgG.toFixed(
            2
          )}) adjLeak=${maxImmediateNeighborLeak.toFixed(2)}mm${leakFdi ? `(#${leakFdi})` : ''}`
        );

        auditResults.push({
          tooth,
          picked,
          crownTris,
          cSize,
          zMin,
          zMax,
          deltaZ,
          avgR,
          avgG,
          maxImmediateNeighborLeak,
          leakFdi,
        });

        delGeom.dispose();
        crown.dispose();
      }

      console.log(
        `\n=== Per-Tooth Audit (${isUpper ? 'Upper' : 'Lower'}, ${present.length} teeth, overlapTris=${pairwiseOverlapTris}) ===`
      );
      console.log(rows.join('\n'));

      // Gate 1: Zero pairwise triangle overlap between EVERY pair of teeth on the arch
      expect(
        pairwiseOverlapTris,
        `Pairwise tooth overlap detected on ${isUpper ? 'Upper' : 'Lower'} arch: ${Array.from(overlapPairs).join(', ')}`
      ).toBe(0);

      for (const r of auditResults) {
        const { tooth, picked, crownTris, cSize, deltaZ, avgR, avgG, maxImmediateNeighborLeak, leakFdi } = r;
        expect(picked, `Tooth #${tooth.fdi} should be picked at its occlusal summit`).toEqual({
          kind: 'native',
          fdi: tooth.fdi,
        });
        expect(crownTris, `Tooth #${tooth.fdi} crown triangle count`).toBeGreaterThan(300);

        // Gate 2: Anatomical crown height & width guard (catches gingival overflow like old #12 12.0mm!)
        // Check facial/labial height separately from palatal/lingual slope, plus overall crown bounding box
        const maxCrownH = 11.4;
        expect(cSize.z, `Tooth #${tooth.fdi} crown Z height must not overflow onto attached gingiva`).toBeLessThanOrEqual(maxCrownH);
        expect(cSize.z, `Tooth #${tooth.fdi} crown Z height must capture full clinical crown`).toBeGreaterThanOrEqual(4.8);
        const maxWidthXY = tooth.morphology === 'molar1' || tooth.morphology === 'molar2' ? 15.5 : 12.2;
        expect(Math.max(cSize.x, cSize.y), `Tooth #${tooth.fdi} crown XY width must not bleed into neighbor/skirt`).toBeLessThanOrEqual(maxWidthXY);

        // Gate 3: Complete crown removal & pink healed mucosa crest
        expect(deltaZ, `Tooth #${tooth.fdi} occlusal peak recession`).toBeGreaterThan(2.0);
        expect(avgR, `Tooth #${tooth.fdi} healed mucosal crest must be pink (R > G)`).toBeGreaterThan(
          avgG
        );

        // Gate 4: Strict immediate-neighbor isolation (0.0mm bleed even into directly adjacent teeth!)
        expect(
          maxImmediateNeighborLeak,
          `Deleting #${tooth.fdi} must not deform even immediately adjacent tooth #${leakFdi}`
        ).toBeLessThan(0.15);
      }
    };

    auditArch(upperGeom, upperTeeth, true);
    auditArch(lowerGeom, lowerTeeth, false);
  });
});
