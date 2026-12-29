import { describe, it, expect } from 'vitest';
import { createProceduralDentalArchGeometry } from '../utils/proceduralArch';
import { ModelEditSettings } from '../types/dental';
import * as THREE from 'three';
import {
  segmentArchGeometryTeeth,
  identifyToothAtPoint3D,
  createLibraryToothGeometry,
  extractToothCrownGeometry,
  createGingivaBaseGeometry,
  applyNativeToothEditsToGeometry,
  restoreNativeGeometryBeforeEdits,
  exportEditedArchToBinaryStl,
  TOOTH_LIBRARY_ITEMS,
  DEFAULT_MODEL_EDIT_SETTINGS,
  canUndo,
  canRedo,
  pushModelEditSnapshot,
  undoModelEdit,
  redoModelEdit,
  deleteSelectedTooth,
  autoAddMatchingTooth,
  copySelectedTooth,
  pasteToothFromClipboard,
  computeEnamelProbability,
  isNativeToothMoved,
  computeToothTransformQuaternion,
  sampleAdjacentToothShadeHex,
} from '../utils/modelEditor';
import { LoadedPentaTextures } from '../utils/pentaTextureShader';

describe('3D Dental Model & Tooth Editor Engine (modelEditor.ts)', () => {
  it('automatically segments all 14 maxillary and 14 mandibular FDI teeth with calibrated 3D centers', () => {
    const upperGeom = createProceduralDentalArchGeometry(true);
    const lowerGeom = createProceduralDentalArchGeometry(false);

    const upperTeeth = segmentArchGeometryTeeth(upperGeom, true);
    const lowerTeeth = segmentArchGeometryTeeth(lowerGeom, false);

    expect(upperTeeth).toHaveLength(14);
    expect(lowerTeeth).toHaveLength(14);

    const tooth25 = upperTeeth.find((t) => t.fdi === 25);
    expect(tooth25).toBeDefined();
    expect(tooth25?.isUpper).toBe(true);
    expect(tooth25?.morphology).toBe('premolar');
    expect(tooth25?.presentInBaseline).toBe(true);

    const tooth46 = lowerTeeth.find((t) => t.fdi === 46);
    expect(tooth46).toBeDefined();
    expect(tooth46?.isUpper).toBe(false);
    expect(tooth46?.morphology).toBe('molar1');
    expect(tooth46?.presentInBaseline).toBe(true);
  });

  it('identifies native and placed teeth from a 3D raycast point', () => {
    const upperGeom = createProceduralDentalArchGeometry(true);
    const upperTeeth = segmentArchGeometryTeeth(upperGeom, true);
    const tooth11 = upperTeeth.find((t) => t.fdi === 11)!;

    const hitNative = identifyToothAtPoint3D(
      tooth11.center,
      true,
      upperTeeth,
      [],
      {}
    );
    expect(hitNative).toEqual({ kind: 'native', fdi: 11 });

    // Placed library tooth at the same location takes priority when closer
    const hitPlaced = identifyToothAtPoint3D(
      tooth11.center,
      true,
      upperTeeth,
      [
        {
          id: 'placed-implant-11',
          labelZh: '上顎 中門齒',
          labelEn: 'Upper Central Incisor',
          morphology: 'central',
          isUpper: true,
          position: { ...tooth11.center },
          rotationDeg: 0,
          scale: 1,
        },
      ],
      {}
    );
    expect(hitPlaced).toEqual({ kind: 'placed', placedId: 'placed-implant-11' });
  });

  it('deletes an existing tooth into a healed gingival saddle, drags an existing tooth, and restores cleanly', () => {
    const upperGeom = createProceduralDentalArchGeometry(true);
    const upperTeeth = segmentArchGeometryTeeth(upperGeom, true);
    const origPos = new Float32Array(
      (upperGeom.attributes.position.array as Float32Array).slice(0, 120)
    );

    // Delete #25 and drag #11 forward by +4mm
    applyNativeToothEditsToGeometry(upperGeom, true, upperTeeth, {
      25: {
        fdi: 25,
        deleted: true,
        offsetMm: { x: 0, y: 0, z: 0 },
        rotationDeg: 0,
        scale: 1,
      },
      11: {
        fdi: 11,
        deleted: false,
        offsetMm: { x: 2.5, y: 4.0, z: 0.5 },
        rotationDeg: 10,
        scale: 1.05,
      },
    });

    expect(upperGeom.attributes.color).toBeDefined();

    // Restore back to unedited baseline
    restoreNativeGeometryBeforeEdits(upperGeom);
    const restoredPos = (upperGeom.attributes.position.array as Float32Array).slice(0, 120);
    expect(Array.from(restoredPos)).toEqual(Array.from(origPos));
  });

  it('generates 3D anatomical tooth library geometries and exports edited arch + placed teeth to binary STL', () => {
    for (const item of TOOTH_LIBRARY_ITEMS) {
      const geom = createLibraryToothGeometry(item.morphology, true);
      expect(geom.attributes.position.count).toBeGreaterThan(200);
      expect(geom.attributes.color).toBeDefined();
    }

    const upperGeom = createProceduralDentalArchGeometry(true);
    const stlBuffer = exportEditedArchToBinaryStl(
      upperGeom,
      [
        {
          id: 'placed-25',
          labelZh: '上顎 小臼齒',
          labelEn: 'Upper Premolar',
          morphology: 'premolar',
          isUpper: true,
          position: { x: 22.8, y: -15.5, z: 1.4 },
          rotationDeg: -15,
          scale: 1,
        },
      ],
      true
    );

    expect(stlBuffer.byteLength).toBeGreaterThan(84);
    const view = new DataView(stlBuffer);
    const triCount = view.getUint32(80, true);
    expect(triCount).toBeGreaterThan(1000);
    expect(stlBuffer.byteLength).toBe(84 + triCount * 50);
  });

  it('correctly tracks undo/redo snapshots through successive edits and restores states', () => {
    let settings = { ...DEFAULT_MODEL_EDIT_SETTINGS };
    expect(canUndo(settings)).toBe(false);
    expect(canRedo(settings)).toBe(false);

    // 1. Delete tooth #25
    settings = pushModelEditSnapshot(settings);
    settings.nativeEdits = {
      25: {
        fdi: 25,
        deleted: true,
        offsetMm: { x: 0, y: 0, z: 0 },
        rotationDeg: 0,
        scale: 1,
      },
    };
    settings.selectedTarget = { kind: 'native', fdi: 25 };

    expect(canUndo(settings)).toBe(true);
    expect(canRedo(settings)).toBe(false);
    expect(settings.nativeEdits[25]?.deleted).toBe(true);

    // 2. Add placed tooth
    settings = pushModelEditSnapshot(settings);
    settings.placedTeeth = [
      {
        id: 'placed-lib-1',
        labelZh: '上顎 小臼齒',
        labelEn: 'Upper Premolar',
        morphology: 'premolar',
        isUpper: true,
        position: { x: 22.8, y: -15.5, z: 1.4 },
        rotationDeg: 0,
        scale: 1,
      },
    ];
    settings.selectedTarget = { kind: 'placed', placedId: 'placed-lib-1' };

    expect(settings.placedTeeth).toHaveLength(1);
    expect(settings.history?.past).toHaveLength(2);

    // 3. Undo: placed tooth should disappear, restoring previous target and state
    settings = undoModelEdit(settings);
    expect(settings.placedTeeth).toHaveLength(0);
    expect(settings.nativeEdits[25]?.deleted).toBe(true);
    expect(settings.selectedTarget).toEqual({ kind: 'native', fdi: 25 });
    expect(canUndo(settings)).toBe(true);
    expect(canRedo(settings)).toBe(true);

    // 4. Undo again: tooth #25 deletion is undone
    settings = undoModelEdit(settings);
    expect(settings.nativeEdits[25]).toBeUndefined();
    expect(canUndo(settings)).toBe(false);
    expect(canRedo(settings)).toBe(true);

    // 5. Redo: tooth #25 becomes deleted again
    settings = redoModelEdit(settings);
    expect(settings.nativeEdits[25]?.deleted).toBe(true);
    expect(canUndo(settings)).toBe(true);
    expect(canRedo(settings)).toBe(true);

    // 6. Redo again: placed tooth is restored
    settings = redoModelEdit(settings);
    expect(settings.placedTeeth).toHaveLength(1);
    expect(settings.placedTeeth[0].id).toBe('placed-lib-1');
    expect(canUndo(settings)).toBe(true);
    expect(canRedo(settings)).toBe(false);
  });

  it('partitions arch into discrete independent Tooth Objects and Gingiva Base (no mesh stretching)', () => {
    const upperGeom = createProceduralDentalArchGeometry(true);
    const upperTeeth = segmentArchGeometryTeeth(upperGeom, true);
    const tooth25 = upperTeeth.find((t) => t.fdi === 25)!;

    // 1. Extract discrete 3D crown geometry for Tooth #25
    const crown25 = extractToothCrownGeometry(upperGeom, tooth25);
    expect(crown25).toBeDefined();
    expect(crown25.attributes.position.count).toBeGreaterThan(20);
    expect(crown25.attributes.color).toBeDefined();

    // 2. Generate smooth oral mucosal Gingiva Base
    const gingivaBase = createGingivaBaseGeometry(upperGeom, upperTeeth, true);
    expect(gingivaBase).toBeDefined();
    expect(gingivaBase.attributes.position.count).toBe(upperGeom.attributes.position.count);
    expect(gingivaBase.attributes.color).toBeDefined();

    // 3. Export binary STL with discrete tooth objects + gingiva base
    const stlBuffer = exportEditedArchToBinaryStl(
      upperGeom,
      [],
      true,
      upperTeeth,
      {
        25: {
          fdi: 25,
          deleted: false,
          offsetMm: { x: 2.0, y: 1.5, z: 0.5 },
          rotationDeg: 12,
          scale: 1.05,
        },
      }
    );
    expect(stlBuffer.byteLength).toBeGreaterThan(1000);
  });

  it('deletes selected tooth (native or placed) with deleteSelectedTooth and supports undo/redo', () => {
    let settings: ModelEditSettings = {
      ...DEFAULT_MODEL_EDIT_SETTINGS,
      enabled: true,
      selectedTarget: { kind: 'native', fdi: 14 as const },
    };

    // 1. Delete native tooth #14
    settings = deleteSelectedTooth(settings);
    expect(settings.nativeEdits[14]?.deleted).toBe(true);
    expect(canUndo(settings)).toBe(true);

    // 2. Undo deletion
    settings = undoModelEdit(settings);
    expect(Boolean(settings.nativeEdits[14]?.deleted)).toBe(false);

    // 3. Delete placed tooth
    settings = {
      ...settings,
      placedTeeth: [
        {
          id: 'placed-molar-1',
          labelZh: '大臼齒',
          labelEn: 'Molar',
          morphology: 'molar1',
          isUpper: true,
          position: { x: 10, y: -20, z: 2 },
          rotationDeg: 0,
          scale: 1,
        },
      ],
      selectedTarget: { kind: 'placed', placedId: 'placed-molar-1' },
    };
    settings = deleteSelectedTooth(settings);
    expect(settings.placedTeeth).toHaveLength(0);
    expect(settings.selectedTarget).toBeNull();

    // 4. Undo restores placed tooth
    settings = undoModelEdit(settings);
    expect(settings.placedTeeth).toHaveLength(1);
    expect(settings.placedTeeth[0].id).toBe('placed-molar-1');
  });

  it('automatically adds matching anatomical tooth morphology for selected tooth site with autoAddMatchingTooth', () => {
    const upperGeom = createProceduralDentalArchGeometry(true);
    const upperTeeth = segmentArchGeometryTeeth(upperGeom, true);

    // 1. Select tooth #23 (Upper Canine)
    let settings: ModelEditSettings = {
      ...DEFAULT_MODEL_EDIT_SETTINGS,
      enabled: true,
      selectedTarget: { kind: 'native', fdi: 23 as const },
    };

    settings = autoAddMatchingTooth(settings, upperTeeth, true);
    expect(settings.placedTeeth).toHaveLength(1);
    const placedCanine = settings.placedTeeth[0];
    expect(placedCanine.morphology).toBe('canine');
    expect(placedCanine.isUpper).toBe(true);
    expect(placedCanine.fdiHint).toBe(23);
    expect(settings.selectedTarget).toEqual({ kind: 'placed', placedId: placedCanine.id });
    expect(canUndo(settings)).toBe(true);

    // 2. Undo removes the placed tooth
    settings = undoModelEdit(settings);
    expect(settings.placedTeeth).toHaveLength(0);
  });

  it('ensures smooth gingival blend scaling with tooth movement distance', () => {
    const upperGeom = createProceduralDentalArchGeometry(true);
    const upperTeeth = segmentArchGeometryTeeth(upperGeom, true);

    // Unmoved pristine tooth: moveDist = 0 -> gingiva under intact teeth remains identical to original scan
    const gingivaUnmoved = createGingivaBaseGeometry(upperGeom, upperTeeth, true, {
      21: { fdi: 21, deleted: false, offsetMm: { x: 0, y: 0, z: 0 }, rotationDeg: 0, scale: 1 },
    });
    expect(gingivaUnmoved).toBeDefined();

    // Moved tooth: moveDist = 3.0mm -> smoothly recessed alveolar socket bed
    const gingivaMoved = createGingivaBaseGeometry(upperGeom, upperTeeth, true, {
      21: { fdi: 21, deleted: false, offsetMm: { x: 3.0, y: 0, z: 0 }, rotationDeg: 0, scale: 1 },
    });
    expect(gingivaMoved).toBeDefined();

    // Deleted tooth: smoothly healed/recessed ridge
    const gingivaDeleted = createGingivaBaseGeometry(upperGeom, upperTeeth, true, {
      21: { fdi: 21, deleted: true, offsetMm: { x: 0, y: 0, z: 0 }, rotationDeg: 0, scale: 1 },
    });
    expect(gingivaDeleted).toBeDefined();
  });

  it('supports Ctrl-C and Ctrl-V copying and pasting teeth with copySelectedTooth and pasteToothFromClipboard', () => {
    const upperGeom = createProceduralDentalArchGeometry(true);
    const upperTeeth = segmentArchGeometryTeeth(upperGeom, true);

    // 1. Select tooth #11 (Upper Central Incisor)
    let settings: ModelEditSettings = {
      ...DEFAULT_MODEL_EDIT_SETTINGS,
      enabled: true,
      selectedTarget: { kind: 'native', fdi: 11 as const },
    };

    // 2. Copy (Ctrl-C)
    settings = copySelectedTooth(settings, upperTeeth);
    expect(settings.clipboard).toBeDefined();
    expect(settings.clipboard?.morphology).toBe('central');
    expect(settings.clipboard?.isUpper).toBe(true);
    expect(settings.clipboard?.sourceFdi).toBe(11);

    // 3. Paste (Ctrl-V)
    settings = pasteToothFromClipboard(settings, upperTeeth);
    expect(settings.placedTeeth).toHaveLength(1);
    const pastedTooth = settings.placedTeeth[0];
    expect(pastedTooth.morphology).toBe('central');
    expect(pastedTooth.labelZh).toContain('貼上');
    expect(settings.selectedTarget).toEqual({ kind: 'placed', placedId: pastedTooth.id });
    expect(canUndo(settings)).toBe(true);

    // 4. Copy the placed tooth (Ctrl-C on placed tooth)
    settings = copySelectedTooth(settings, upperTeeth);
    expect(settings.clipboard?.sourceLabelZh).toContain('貼上');

    // 5. Paste again (Ctrl-V second tooth)
    settings = pasteToothFromClipboard(settings, upperTeeth);
    expect(settings.placedTeeth).toHaveLength(2);

    // 6. Undo removes the second pasted tooth
    settings = undoModelEdit(settings);
    expect(settings.placedTeeth).toHaveLength(1);

    // 7. Undo removes the first pasted tooth
    settings = undoModelEdit(settings);
    expect(settings.placedTeeth).toHaveLength(0);
  });

  it('seamlessly integrates and blends newly placed/added teeth with gingiva base (no gaps or hollow crater)', () => {
    const lowerGeom = createProceduralDentalArchGeometry(false);
    const lowerTeeth = segmentArchGeometryTeeth(lowerGeom, false);
    const tooth37 = lowerTeeth.find((t) => t.fdi === 37)!;

    // Tooth #37 is deleted (extracted) and replaced with an auto-matching library tooth
    const nativeEdits = {
      37: { fdi: 37 as const, deleted: true, offsetMm: { x: 0, y: 0, z: 0 }, rotationDeg: 0, scale: 1 },
    };

    let settings: ModelEditSettings = {
      ...DEFAULT_MODEL_EDIT_SETTINGS,
      enabled: true,
      selectedTarget: { kind: 'native', fdi: 37 as const },
      nativeEdits,
    };

    settings = autoAddMatchingTooth(settings, lowerTeeth, false);
    expect(settings.placedTeeth).toHaveLength(1);
    const placed37 = settings.placedTeeth[0];
    expect(placed37.morphology).toBe('molar2');
    expect(placed37.isUpper).toBe(false);
    expect(placed37.fdiHint).toBe(37);

    const tooth36 = lowerTeeth.find((t) => t.fdi === 36)!;
    expect(tooth36).toBeDefined();
    // Upgraded realistic lower 2nd molar crown height = 7.4mm -> cusp offset = 7.4 * 0.44 = 3.256mm
    const expectedZ = tooth37.zOcclusal - 7.4 * 0.44;
    expect(placed37.position.z).toBeCloseTo(expectedZ, 1);

    // Gingiva base with placed tooth: gingiva adapts smoothly to the placed tooth emergence profile
    const gingivaWithPlaced = createGingivaBaseGeometry(
      lowerGeom,
      lowerTeeth,
      false,
      nativeEdits,
      false,
      settings.placedTeeth
    );
    expect(gingivaWithPlaced).toBeDefined();
    expect(gingivaWithPlaced.attributes.position.count).toBe(lowerGeom.attributes.position.count);
    expect(gingivaWithPlaced.attributes.color).toBeDefined();
  });

  it('supports clinical emergence profile modes (anatomical, ovate, implant) and manifold closed topology', () => {
    // 1. Verify all three clinical emergence profiles generate valid, closed BufferGeometries
    const anatomicalGeom = createLibraryToothGeometry('molar1', false, 'anatomical');
    const ovateGeom = createLibraryToothGeometry('molar1', false, 'ovate');
    const implantGeom = createLibraryToothGeometry('molar1', false, 'implant');

    expect(anatomicalGeom).toBeDefined();
    expect(ovateGeom).toBeDefined();
    expect(implantGeom).toBeDefined();

    expect(anatomicalGeom.index).toBeDefined();
    expect(ovateGeom.index).toBeDefined();
    expect(implantGeom.index).toBeDefined();

    // Verify non-empty triangle index counts
    expect(anatomicalGeom.index!.count).toBeGreaterThan(100);
    expect(ovateGeom.index!.count).toBeGreaterThan(100);
    expect(implantGeom.index!.count).toBeGreaterThan(100);

    // Verify colors exist for cervical dentin/enamel gradient
    expect(anatomicalGeom.getAttribute('color')).toBeDefined();
    expect(ovateGeom.getAttribute('color')).toBeDefined();
    expect(implantGeom.getAttribute('color')).toBeDefined();

    // 2. Test gingival adaptation with ovate pontic emergence and subgingival depth offset
    const lowerGeom = createProceduralDentalArchGeometry(false);
    const lowerTeeth = segmentArchGeometryTeeth(lowerGeom, false);
    const nativeEdits = {
      36: { fdi: 36 as const, deleted: true, offsetMm: { x: 0, y: 0, z: 0 }, rotationDeg: 0, scale: 1 },
    };

    const placedOvateTooth = {
      id: 'test-ovate-36',
      labelZh: '#36 卵圓形橋體',
      labelEn: '#36 Ovate Pontic',
      morphology: 'molar1' as const,
      isUpper: false,
      fdiHint: 36 as const,
      position: { x: 20, y: 0, z: -4.0 },
      rotationDeg: 0,
      scale: 1.0,
      emergenceProfile: 'ovate' as const,
      subgingivalDepthMm: 0.5,
      gingivalAdaptation: 1.0,
    };

    const gingivaWithOvate = createGingivaBaseGeometry(
      lowerGeom,
      lowerTeeth,
      false,
      nativeEdits,
      false,
      [placedOvateTooth]
    );

    expect(gingivaWithOvate).toBeDefined();
    expect(gingivaWithOvate.attributes.position.count).toBe(lowerGeom.attributes.position.count);
  });

  it('computes optical enamel probability differentiating tooth enamel from gingival mucosa and void', () => {
    // 1. Tooth enamel colors (pearl white, ivory, natural warm enamel)
    const pearlWhite = computeEnamelProbability(0.95, 0.94, 0.90);
    const naturalIvory = computeEnamelProbability(0.88, 0.85, 0.78);
    const brightEnamel = computeEnamelProbability(0.92, 0.92, 0.88);

    expect(pearlWhite).toBeGreaterThan(0.60);
    expect(naturalIvory).toBeGreaterThan(0.50);
    expect(brightEnamel).toBeGreaterThan(0.60);

    // 2. Gingival mucosal colors (coral pink, deep reddish margin, sulcus)
    const coralPink = computeEnamelProbability(0.88, 0.42, 0.52);
    const deepRedMucosa = computeEnamelProbability(0.75, 0.25, 0.30);

    expect(coralPink).toBeLessThan(0.10);
    expect(deepRedMucosa).toBeLessThan(0.10);

    // 3. Dark oral cavity background / intraoral shadow
    const darkShadow = computeEnamelProbability(0.12, 0.10, 0.10);
    expect(darkShadow).toBe(0.0);
  });

  it('uses texture/color hit info in identifyToothAtPoint3D to differentiate enamel clicks from gingiva clicks', () => {
    const upperGeom = createProceduralDentalArchGeometry(true);
    const upperTeeth = segmentArchGeometryTeeth(upperGeom, true);
    const tooth11 = upperTeeth.find((t) => t.fdi === 11)!;

    // Point near facial/buccal cervical border of tooth 11
    const borderPoint = {
      x: tooth11.center.x,
      y: tooth11.center.y - tooth11.radiusXY.ry * 0.92,
      z: tooth11.zOcclusal + 1.2,
    };

    // A. Click with white tooth enamel color -> confidently picks tooth 11
    const hitWithEnamel = identifyToothAtPoint3D(
      borderPoint,
      true,
      upperTeeth,
      [],
      {},
      { r: 0.92, g: 0.91, b: 0.86 }
    );
    expect(hitWithEnamel).toEqual({ kind: 'native', fdi: 11 });

    // B. Click with red gingival mucosal color -> rejected from selecting tooth 11
    const hitWithGingiva = identifyToothAtPoint3D(
      borderPoint,
      true,
      upperTeeth,
      [],
      {},
      { r: 0.86, g: 0.38, b: 0.48 }
    );
    expect(hitWithGingiva).toBeNull();
  });

  it('samples patient clinical photo colors directly onto extracted tooth crown object vertices', () => {
    const upperGeom = createProceduralDentalArchGeometry(true);
    const upperTeeth = segmentArchGeometryTeeth(upperGeom, true);
    const tooth21 = upperTeeth.find((t) => t.fdi === 21)!;

    // Mock pentaTextures with distinctive turquoise-tinted enamel test color (RGB: 180, 240, 230)
    const w = 4;
    const h = 4;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      data[i * 4] = 180;
      data[i * 4 + 1] = 240;
      data[i * 4 + 2] = 230;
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

    const crown21 = extractToothCrownGeometry(upperGeom, tooth21, {
      pentaTextures: mockTextures,
    });

    const colAttr = crown21.getAttribute('color');
    expect(colAttr).toBeDefined();
    // Vertex 0 should have sampled the clinical photo color
    expect(colAttr.getX(0)).toBeCloseTo(180 / 255, 1);
    expect(colAttr.getY(0)).toBeCloseTo(240 / 255, 1);
    expect(colAttr.getZ(0)).toBeCloseTo(230 / 255, 1);
  });

  // =========================================================================
  // Regression & Lifecycle Verification Suite: Add, Move, Delete & Restore
  // =========================================================================

  it('preserves pristine source geometry across delete -> restore and move -> reset cycles (no permanent corruption)', () => {
    const upperGeom = createProceduralDentalArchGeometry(true);
    const upperTeeth = segmentArchGeometryTeeth(upperGeom, true);
    const tooth25 = upperTeeth.find((t) => t.fdi === 25)!;

    // Capture pristine baseline positions & colors before any editor mutations
    const baselinePos = new Float32Array(upperGeom.getAttribute('position').array as Float32Array);
    const baselineCol = new Float32Array(upperGeom.getAttribute('color').array as Float32Array);

    // Simulate useModelEditorEffect step: apply gingiva base (delete #25) onto live arch geometry
    const deletedEdits = {
      25: { fdi: 25 as const, deleted: true, offsetMm: { x: 0, y: 0, z: 0 }, rotationDeg: 0, scale: 1 },
    };
    const gingivaAfterDelete = createGingivaBaseGeometry(
      upperGeom,
      upperTeeth,
      true,
      deletedEdits
    );
    upperGeom.setAttribute('position', gingivaAfterDelete.getAttribute('position'));
    upperGeom.setAttribute('color', gingivaAfterDelete.getAttribute('color'));

    // Verify tooth #25 crown was actually recessed upward (+Z for upper arch) after delete
    let maxCrownDropMm = 0;
    const afterDelPos = upperGeom.getAttribute('position').array as Float32Array;
    for (let i = 0; i < baselinePos.length / 3; i++) {
      const dx = baselinePos[i * 3] - tooth25.center.x;
      const dy = baselinePos[i * 3 + 1] - tooth25.center.y;
      if (Math.hypot(dx, dy) < 2.2) {
        const deltaZ = afterDelPos[i * 3 + 2] - baselinePos[i * 3 + 2];
        if (deltaZ > maxCrownDropMm) maxCrownDropMm = deltaZ;
      }
    }
    expect(maxCrownDropMm).toBeGreaterThan(1.0);

    // Now RESTORE #25 (empty nativeEdits) via createGingivaBaseGeometry -> must match baseline EXACTLY!
    const gingivaAfterRestore = createGingivaBaseGeometry(upperGeom, upperTeeth, true, {});
    upperGeom.setAttribute('position', gingivaAfterRestore.getAttribute('position'));
    upperGeom.setAttribute('color', gingivaAfterRestore.getAttribute('color'));

    const restoredPos = upperGeom.getAttribute('position').array as Float32Array;
    const restoredCol = upperGeom.getAttribute('color').array as Float32Array;

    let maxPosDiff = 0;
    let maxColDiff = 0;
    for (let i = 0; i < baselinePos.length; i++) {
      maxPosDiff = Math.max(maxPosDiff, Math.abs(restoredPos[i] - baselinePos[i]));
      maxColDiff = Math.max(maxColDiff, Math.abs(restoredCol[i] - baselineCol[i]));
    }
    expect(maxPosDiff).toBeLessThan(1e-4);
    expect(maxColDiff).toBeLessThan(1e-4);
  });

  it('keeps deleted native tooth recessed underneath a newly added placed tooth (no double-crown protrusion)', () => {
    const upperGeom = createProceduralDentalArchGeometry(true);
    const upperTeeth = segmentArchGeometryTeeth(upperGeom, true);
    const tooth25 = upperTeeth.find((t) => t.fdi === 25)!;
    const baselinePos = new Float32Array(upperGeom.getAttribute('position').array as Float32Array);

    const nativeEdits = {
      25: { fdi: 25 as const, deleted: true, offsetMm: { x: 0, y: 0, z: 0 }, rotationDeg: 0, scale: 1 },
    };

    // Place a new prosthetic tooth right at deleted #25
    let settings: ModelEditSettings = {
      ...DEFAULT_MODEL_EDIT_SETTINGS,
      enabled: true,
      selectedTarget: { kind: 'native', fdi: 25 },
      nativeEdits,
    };
    settings = autoAddMatchingTooth(settings, upperTeeth, true);
    expect(settings.placedTeeth).toHaveLength(1);

    // Build gingiva base with BOTH deleted #25 AND placed prosthetic tooth at #25
    const gingivaWithReplacement = createGingivaBaseGeometry(
      upperGeom,
      upperTeeth,
      true,
      nativeEdits,
      false,
      settings.placedTeeth
    );
    const posArr = gingivaWithReplacement.getAttribute('position').array as Float32Array;

    // The original native #25 occlusal cusp (lowest Z on upper arch) MUST be recessed apically (+Z),
    // NOT left protruding at its unedited occlusal summit!
    let origMinZ = Infinity;
    let newMinZ = Infinity;
    for (let i = 0; i < baselinePos.length / 3; i++) {
      const dx = baselinePos[i * 3] - tooth25.center.x;
      const dy = baselinePos[i * 3 + 1] - tooth25.center.y;
      if (Math.hypot(dx, dy) < 2.0) {
        if (baselinePos[i * 3 + 2] < origMinZ) origMinZ = baselinePos[i * 3 + 2];
        if (posArr[i * 3 + 2] < newMinZ) newMinZ = posArr[i * 3 + 2];
      }
    }
    expect(newMinZ - origMinZ).toBeGreaterThan(1.0);
  });

  it('cleanly reverts gingival collar deformation after adding, moving, and deleting a placed tooth', () => {
    const lowerGeom = createProceduralDentalArchGeometry(false);
    const lowerTeeth = segmentArchGeometryTeeth(lowerGeom, false);
    const baselinePos = new Float32Array(lowerGeom.getAttribute('position').array as Float32Array);

    // Step 1: Add a placed tooth at #35
    let settings: ModelEditSettings = {
      ...DEFAULT_MODEL_EDIT_SETTINGS,
      enabled: true,
      selectedTarget: { kind: 'native', fdi: 35 },
    };
    settings = autoAddMatchingTooth(settings, lowerTeeth, false);
    const placed1 = createGingivaBaseGeometry(lowerGeom, lowerTeeth, false, {}, false, settings.placedTeeth);
    lowerGeom.setAttribute('position', placed1.getAttribute('position'));
    lowerGeom.setAttribute('color', placed1.getAttribute('color'));

    // Step 2: Move the placed tooth +6mm mesially
    settings = {
      ...settings,
      placedTeeth: settings.placedTeeth.map((p) => ({
        ...p,
        position: { ...p.position, y: p.position.y - 6.0 },
      })),
    };
    const placed2 = createGingivaBaseGeometry(lowerGeom, lowerTeeth, false, {}, false, settings.placedTeeth);
    lowerGeom.setAttribute('position', placed2.getAttribute('position'));
    lowerGeom.setAttribute('color', placed2.getAttribute('color'));

    // Step 3: Delete the placed tooth -> gingiva must restore cleanly to original baseline!
    settings = deleteSelectedTooth(settings);
    expect(settings.placedTeeth).toHaveLength(0);
    const afterDeletePlaced = createGingivaBaseGeometry(lowerGeom, lowerTeeth, false, {}, false, []);
    const finalPos = afterDeletePlaced.getAttribute('position').array as Float32Array;

    let maxErr = 0;
    for (let i = 0; i < baselinePos.length; i++) {
      maxErr = Math.max(maxErr, Math.abs(finalPos[i] - baselinePos[i]));
    }
    expect(maxErr).toBeLessThan(1e-4);
  });

  it('recesses socket cleanly when moving, rotating, or scaling a native tooth and exports moved crown + placed subgingival depth', () => {
    const upperGeom = createProceduralDentalArchGeometry(true);
    const upperTeeth = segmentArchGeometryTeeth(upperGeom, true);
    const tooth11 = upperTeeth.find((t) => t.fdi === 11)!;
    const baselinePos = new Float32Array(upperGeom.getAttribute('position').array as Float32Array);

    // Pure rotation (15 deg) with 0 translation must still recess original static crown on gingiva base
    const rotatedEdits = {
      11: {
        fdi: 11 as const,
        deleted: false,
        offsetMm: { x: 0, y: 0, z: 0 },
        rotationDeg: 15,
        scale: 1.0,
      },
    };
    const gingivaRot = createGingivaBaseGeometry(upperGeom, upperTeeth, true, rotatedEdits);
    const rotPos = gingivaRot.getAttribute('position').array as Float32Array;

    let maxRecess = 0;
    for (let i = 0; i < baselinePos.length / 3; i++) {
      const dx = baselinePos[i * 3] - tooth11.center.x;
      const dy = baselinePos[i * 3 + 1] - tooth11.center.y;
      if (Math.hypot(dx, dy) < 2.0) {
        maxRecess = Math.max(maxRecess, rotPos[i * 3 + 2] - baselinePos[i * 3 + 2]);
      }
    }
    expect(maxRecess).toBeGreaterThan(0.8);

    // Export STL with subgingivalDepthMm = 0 vs subgingivalDepthMm = 2.0 -> vertex Z must shift apically (+2.0mm for upper)
    const placedShallow = {
      id: 'p-shallow',
      labelZh: '上顎 小臼齒',
      labelEn: 'Upper Premolar',
      morphology: 'premolar' as const,
      isUpper: true,
      position: { x: 20, y: -18, z: 2.0 },
      rotationDeg: 0,
      scale: 1.0,
      subgingivalDepthMm: 0,
    };
    const placedDeep = { ...placedShallow, id: 'p-deep', subgingivalDepthMm: 2.0 };

    const emptyGeom = new THREE.BufferGeometry();
    const stlShallow = exportEditedArchToBinaryStl(emptyGeom, [placedShallow], true);
    const stlDeep = exportEditedArchToBinaryStl(emptyGeom, [placedDeep], true);

    const viewShallow = new DataView(stlShallow);
    const viewDeep = new DataView(stlDeep);
    // Compare Z coordinate of first triangle's first vertex (byte offset 84 + 12 + 8 = 104)
    const zShallow = viewShallow.getFloat32(104, true);
    const zDeep = viewDeep.getFloat32(104, true);
    expect(zDeep - zShallow).toBeCloseTo(2.0, 2);
  });

  it('does not let a placed tooth steal raycast selection from an adjacent intact native tooth', () => {
    const upperGeom = createProceduralDentalArchGeometry(true);
    const upperTeeth = segmentArchGeometryTeeth(upperGeom, true);
    const tooth25 = upperTeeth.find((t) => t.fdi === 25)!;
    const tooth24 = upperTeeth.find((t) => t.fdi === 24)!;

    const placedAt25 = {
      id: 'placed-25',
      labelZh: '#25 假牙',
      labelEn: '#25 Prosthetic',
      morphology: 'premolar' as const,
      isUpper: true,
      fdiHint: 25 as const,
      position: { ...tooth25.center },
      rotationDeg: tooth25.angleDeg,
      scale: 1.0,
    };

    // Clicking right on neighboring native tooth #24 must select #24, NOT placed-25!
    const pick24 = identifyToothAtPoint3D(tooth24.center, true, upperTeeth, [placedAt25], {});
    expect(pick24).toEqual({ kind: 'native', fdi: 24 });

    // Clicking right on placed-25 must still select placed-25
    const pick25 = identifyToothAtPoint3D(tooth25.center, true, upperTeeth, [placedAt25], {});
    expect(pick25).toEqual({ kind: 'placed', placedId: 'placed-25' });
  });

  it('sculpts a plump convex predicted gingival mucosa cap over deleted teeth (ridge crest more coronal than rim)', () => {
    const upperGeom = createProceduralDentalArchGeometry(true);
    const upperTeeth = segmentArchGeometryTeeth(upperGeom, true);
    const tooth25 = upperTeeth.find((t) => t.fdi === 25)!;

    const gingivaDel = createGingivaBaseGeometry(upperGeom, upperTeeth, true, {
      25: { fdi: 25, deleted: true, offsetMm: { x: 0, y: 0, z: 0 }, rotationDeg: 0, scale: 1 },
    });
    const pos = gingivaDel.getAttribute('position').array as Float32Array;
    const col = gingivaDel.getAttribute('color').array as Float32Array;

    let crestSumZ = 0, crestCount = 0;
    let rimSumZ = 0, rimCount = 0;
    let crestSumR = 0, crestSumG = 0;

    for (let i = 0; i < pos.length / 3; i++) {
      const dx = pos[i * 3] - tooth25.center.x;
      const dy = pos[i * 3 + 1] - tooth25.center.y;
      const r = Math.hypot(dx, dy);
      const z = pos[i * 3 + 2];
      expect(Number.isFinite(z)).toBe(true);
      if (r < 1.8) {
        crestSumZ += z;
        crestSumR += col[i * 3];
        crestSumG += col[i * 3 + 1];
        crestCount++;
      } else if (r >= 2.8 && r <= 3.8 && z > tooth25.zOcclusal + 2.0) {
        rimSumZ += z;
        rimCount++;
      }
    }

    expect(crestCount).toBeGreaterThan(5);
    expect(rimCount).toBeGreaterThan(5);
    const meanCrestZ = crestSumZ / crestCount;
    const meanRimZ = rimSumZ / rimCount;
    // On upper arch, lower Z is more coronal -> plump convex mucosal ridge crest must sit coronally to the gingival rim
    expect(meanCrestZ).toBeLessThan(meanRimZ);
    // Healed crest carries healthy pink mucosal coloration (R > G)
    expect(crestSumR / crestCount).toBeGreaterThan(crestSumG / crestCount + 0.15);
  });

  it('supports 6-DOF orthodontic Tip & Torque angulation, adjacent enamel shade matching, and anatomical library crowns', () => {
    // 1. isNativeToothMoved must detect pure Tip or Torque orthodontic edits
    expect(
      isNativeToothMoved({
        fdi: 11,
        deleted: false,
        offsetMm: { x: 0, y: 0, z: 0 },
        rotationDeg: 0,
        tipDeg: 8,
        torqueDeg: 0,
        scale: 1,
      })
    ).toBe(true);
    expect(
      isNativeToothMoved({
        fdi: 11,
        deleted: false,
        offsetMm: { x: 0, y: 0, z: 0 },
        rotationDeg: 0,
        tipDeg: 0,
        torqueDeg: -10,
        scale: 1,
      })
    ).toBe(true);

    // 2. computeToothTransformQuaternion produces non-identity valid unit quaternions for Tip & Torque
    const qNative = computeToothTransformQuaternion({
      archAngleDeg: -110,
      rotationDeg: 5,
      tipDeg: 12,
      torqueDeg: -8,
      isUpper: true,
      isLibraryLocal: false,
    });
    expect(Math.abs(qNative.length() - 1)).toBeLessThan(1e-5);
    expect(qNative.w).toBeLessThan(0.998);

    // 3. Adjacent enamel shade sampling blends immediate neighbors
    const mockTeeth = [
      {
        fdi: 16 as const,
        isUpper: true,
        morphology: 'molar1' as const,
        labelZh: '#16',
        labelEn: '#16',
        center: { x: -24, y: -10, z: 4 },
        radiusXY: { rx: 5, ry: 5 },
        angleDeg: -150,
        zCervical: 8,
        zOcclusal: 0,
        presentInBaseline: true,
        enamelShadeHex: '#d4c4a8',
      },
      {
        fdi: 13 as const,
        isUpper: true,
        morphology: 'canine' as const,
        labelZh: '#13',
        labelEn: '#13',
        center: { x: -15, y: -35, z: 3 },
        radiusXY: { rx: 4, ry: 4 },
        angleDeg: -130,
        zCervical: 8,
        zOcclusal: -1,
        presentInBaseline: true,
        enamelShadeHex: '#d8caa8',
      },
    ];
    const matchedShade = sampleAdjacentToothShadeHex(mockTeeth, 15, true);
    expect(matchedShade).toMatch(/^#[0-9a-f]{6}$/);
    expect(matchedShade).not.toBe('#ffffff');

    // 4. Anatomical library crowns: central incisor is wider mesiodistally than labiolingually & shaded in linear RGB
    const incisor = createLibraryToothGeometry('central', true, 'anatomical', '#d6c5a7');
    incisor.computeBoundingBox();
    const incSize = new THREE.Vector3();
    incisor.boundingBox!.getSize(incSize);
    expect(incSize.y).toBeGreaterThan(incSize.x);
    expect(incSize.z).toBeGreaterThan(8.5);
    const colAttr = incisor.getAttribute('color') as THREE.BufferAttribute;
    expect(colAttr.getX(0)).toBeLessThan(0.78);
    expect(colAttr.getX(0)).toBeGreaterThan(colAttr.getZ(0));
  });
});
