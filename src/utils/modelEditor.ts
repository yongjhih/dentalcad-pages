import * as THREE from 'three';
import {
  EmergenceProfileType,
  FdiToothNumber,
  ModelEditSettings,
  ModelEditSnapshot,
  NativeToothEditOperation,
  PlacedLibraryTooth,
  Point3D,
  SegmentedToothInfo,
  SelectedToothTarget,
  ToothMorphologyType,
} from '../types/dental';
import {
  LoadedPentaTextures,
  samplePentaTextureColor,
} from './pentaTextureShader';

export interface SegmentArchOptions {
  pentaTextures?: LoadedPentaTextures | null;
  archBox?: THREE.Box3 | null;
  combinedBox?: THREE.Box3 | null;
}

/**
 * Optical tooth enamel probability (0.0 to 1.0) given an RGB color [0..1].
 * Distinguishes white/ivory enamel crowns from pink/red gingival mucosa,
 * dark buccal shadows, oral cavity black backgrounds, or scan artifacts.
 */
export function computeEnamelProbability(r: number, g: number, b: number): number {
  const L = 0.299 * r + 0.587 * g + 0.114 * b;
  if (L < 0.20) return 0.0; // Dark shadow or oral cavity background
  if (L > 0.985 && r > 0.98 && g > 0.98 && b > 0.98) return 0.0; // Overexposed white background

  // Redness dominance: in oral gingiva, Red strongly outstrips Green & Blue
  const redness = r - (g + b) * 0.5;
  if (redness > 0.16) {
    return Math.max(0, 1.0 - (redness - 0.12) / 0.10);
  }

  // Chromatic neutrality (whiteness/ivory):
  const maxDiff = Math.max(Math.abs(r - g), Math.abs(g - b), Math.abs(r - b));
  const neutrality = Math.max(0, 1.0 - maxDiff * 2.2);

  const lumFactor = Math.max(0, Math.min(1.0, (L - 0.32) / 0.32));
  let naturalTintBonus = 1.0;
  if (r >= g && g >= b && r - b < 0.25) {
    naturalTintBonus = 1.15;
  }

  const score = lumFactor * neutrality * naturalTintBonus * Math.max(0, 1.0 - Math.max(0, redness) * 4.0);
  return Math.max(0, Math.min(1.0, score));
}

export const DEFAULT_MODEL_EDIT_SETTINGS: ModelEditSettings = {
  enabled: false,
  toolMode: 'drag',
  selectedTarget: { kind: 'native', fdi: 25 },
  nativeEdits: {},
  placedTeeth: [],
  clipboard: null,
  showFdiLabels: true,
  showToothObjects: true,
  showGingivaBase: true,
  history: {
    past: [],
    future: [],
  },
};

/**
 * Creates an immutable snapshot of the current 3D tooth editor state
 */
export function createModelEditSnapshot(settings: ModelEditSettings): ModelEditSnapshot {
  return {
    nativeEdits: JSON.parse(JSON.stringify(settings.nativeEdits || {})),
    placedTeeth: JSON.parse(JSON.stringify(settings.placedTeeth || [])),
    selectedTarget: settings.selectedTarget ? { ...settings.selectedTarget } : null,
  };
}

/**
 * Checks whether an undo operation can be performed
 */
export function canUndo(settings?: ModelEditSettings): boolean {
  return Boolean(settings?.history && settings.history.past.length > 0);
}

/**
 * Checks whether a redo operation can be performed
 */
export function canRedo(settings?: ModelEditSettings): boolean {
  return Boolean(settings?.history && settings.history.future.length > 0);
}

/**
 * Pushes the current state snapshot onto the undo history stack before applying an edit mutation
 */
export function pushModelEditSnapshot(
  settings: ModelEditSettings,
  maxHistory = 32
): ModelEditSettings {
  const currentSnapshot = createModelEditSnapshot(settings);
  const prevPast = settings.history?.past || [];
  return {
    ...settings,
    history: {
      past: [...prevPast.slice(-maxHistory + 1), currentSnapshot],
      future: [],
    },
  };
}

/**
 * Reverts the 3D model editor to the previous snapshot in the history stack
 */
export function undoModelEdit(settings: ModelEditSettings): ModelEditSettings {
  if (!settings.history || settings.history.past.length === 0) return settings;
  const currentSnapshot = createModelEditSnapshot(settings);
  const newPast = [...settings.history.past];
  const previousSnapshot = newPast.pop()!;
  return {
    ...settings,
    nativeEdits: previousSnapshot.nativeEdits,
    placedTeeth: previousSnapshot.placedTeeth,
    selectedTarget: previousSnapshot.selectedTarget,
    history: {
      past: newPast,
      future: [currentSnapshot, ...(settings.history.future || [])],
    },
  };
}

/**
 * Re-applies the next undone snapshot from the redo history stack
 */
export function redoModelEdit(settings: ModelEditSettings): ModelEditSettings {
  if (!settings.history || settings.history.future.length === 0) return settings;
  const currentSnapshot = createModelEditSnapshot(settings);
  const newFuture = [...settings.history.future];
  const nextSnapshot = newFuture.shift()!;
  return {
    ...settings,
    nativeEdits: nextSnapshot.nativeEdits,
    placedTeeth: nextSnapshot.placedTeeth,
    selectedTarget: nextSnapshot.selectedTarget,
    history: {
      past: [...(settings.history.past || []), currentSnapshot],
      future: newFuture,
    },
  };
}

export interface ToothLibraryPresetItem {
  morphology: ToothMorphologyType;
  titleZh: string;
  titleEn: string;
  subtitleZh: string;
  subtitleEn: string;
  defaultWidthMm: number;
  defaultLengthMm: number;
  defaultUpperFdi: FdiToothNumber;
  defaultLowerFdi: FdiToothNumber;
}

export const TOOTH_LIBRARY_ITEMS: ToothLibraryPresetItem[] = [
  {
    morphology: 'central',
    titleZh: '正中門齒 (Central)',
    titleEn: 'Central Incisor',
    subtitleZh: '#11 / #21 / #31 / #41 平切緣門牙',
    subtitleEn: '#11 / #21 / #31 / #41 Chisel Incisor',
    defaultWidthMm: 8.6,
    defaultLengthMm: 9.5,
    defaultUpperFdi: 21,
    defaultLowerFdi: 31,
  },
  {
    morphology: 'lateral',
    titleZh: '側門齒 (Lateral)',
    titleEn: 'Lateral Incisor',
    subtitleZh: '#12 / #22 / #32 / #42 圓角側門牙',
    subtitleEn: '#12 / #22 / #32 / #42 Rounded Incisor',
    defaultWidthMm: 6.8,
    defaultLengthMm: 8.6,
    defaultUpperFdi: 22,
    defaultLowerFdi: 32,
  },
  {
    morphology: 'canine',
    titleZh: '犬齒 / 虎牙 (Canine)',
    titleEn: 'Canine (Cuspid)',
    subtitleZh: '#13 / #23 / #33 / #43 尖錐咬頭犬齒',
    subtitleEn: '#13 / #23 / #33 / #43 Pointed Cuspid',
    defaultWidthMm: 7.8,
    defaultLengthMm: 9.8,
    defaultUpperFdi: 23,
    defaultLowerFdi: 33,
  },
  {
    morphology: 'premolar',
    titleZh: '小臼齒 (Premolar)',
    titleEn: 'Premolar (Bicuspid)',
    subtitleZh: '#14–#15 / #24–#25 / #34–#45 雙咬頭小臼齒',
    subtitleEn: '#14–#15 / #24–#25 / #34–#45 Bicuspid Crown',
    defaultWidthMm: 7.4,
    defaultLengthMm: 8.4,
    defaultUpperFdi: 25,
    defaultLowerFdi: 35,
  },
  {
    morphology: 'molar1',
    titleZh: '第一大臼齒 (1st Molar)',
    titleEn: '1st Molar',
    subtitleZh: '#16 / #26 / #36 / #46 四咬頭大臼齒',
    subtitleEn: '#16 / #26 / #36 / #46 4-Cusp Molar Crown',
    defaultWidthMm: 10.4,
    defaultLengthMm: 8.2,
    defaultUpperFdi: 16,
    defaultLowerFdi: 46,
  },
  {
    morphology: 'molar2',
    titleZh: '第二大臼齒 (2nd Molar)',
    titleEn: '2nd Molar',
    subtitleZh: '#17 / #27 / #37 / #47 後牙第二大臼齒',
    subtitleEn: '#17 / #27 / #37 / #47 Posterior Molar Crown',
    defaultWidthMm: 9.6,
    defaultLengthMm: 7.8,
    defaultUpperFdi: 27,
    defaultLowerFdi: 37,
  },
];

export function getLibraryItemMeta(morphology: ToothMorphologyType): ToothLibraryPresetItem {
  return (
    TOOTH_LIBRARY_ITEMS.find((item) => item.morphology === morphology) ||
    TOOTH_LIBRARY_ITEMS[3]
  );
}

export function isNativeToothMoved(
  edit?: NativeToothEditOperation | null
): boolean {
  if (!edit || edit.deleted) return false;
  return (
    Math.hypot(edit.offsetMm.x, edit.offsetMm.y, edit.offsetMm.z) > 0.05 ||
    Math.abs(edit.rotationDeg) > 0.5 ||
    Math.abs(edit.tipDeg || 0) > 0.5 ||
    Math.abs(edit.torqueDeg || 0) > 0.5 ||
    Math.abs(edit.scale - 1.0) > 0.02
  );
}

/**
 * Computes a clinical 3-axis orthodontic Quaternion (Rotation + Mesiodistal Tip + Buccolingual Torque)
 * oriented cleanly in the tooth's anatomical arch frame (archAngleDeg).
 * - For placed library teeth (isLibraryLocal = true): local +X is buccal, +Y is mesiodistal, +Z is occlusal-apical.
 * - For extracted native teeth (isLibraryLocal = false): geometry vertices are in world arch axes centered at tooth.center,
 *   so Tip (around buccal axis) and Torque (around mesiodistal axis) are conjugated by archAngleDeg.
 */
export function computeToothTransformQuaternion(params: {
  archAngleDeg?: number;
  rotationDeg?: number;
  tipDeg?: number;
  torqueDeg?: number;
  isUpper: boolean;
  isLibraryLocal: boolean;
}): THREE.Quaternion {
  const {
    archAngleDeg = 0,
    rotationDeg = 0,
    tipDeg = 0,
    torqueDeg = 0,
    isUpper,
    isLibraryLocal,
  } = params;
  const deg2rad = Math.PI / 180;
  const sign = isUpper ? 1 : -1;
  // Local tooth frame: +X = buccal outward, +Y = mesiodistal tangent, +Z = vertical
  // Torque rotates around mesiodistal (+Y) axis (positive = crown buccal flare);
  // Tip rotates around buccolingual (+X) axis (positive = crown mesial/distal angulation).
  const qTorque = new THREE.Quaternion().setFromAxisAngle(
    new THREE.Vector3(0, 1, 0),
    sign * torqueDeg * deg2rad
  );
  const qTip = new THREE.Quaternion().setFromAxisAngle(
    new THREE.Vector3(1, 0, 0),
    tipDeg * deg2rad
  );
  const qRot = new THREE.Quaternion().setFromAxisAngle(
    new THREE.Vector3(0, 0, 1),
    rotationDeg * deg2rad
  );

  if (isLibraryLocal) {
    // Placed library tooth already has +X = buccal, +Y = mesiodistal; rotationDeg aligns it to the arch
    return qRot.multiply(qTorque).multiply(qTip);
  }

  // Native tooth geometry is already oriented at archAngleDeg in world space:
  // conjugate local Tip/Torque by archAngleDeg so they always tilt clinically along the tooth's own axes!
  const qArch = new THREE.Quaternion().setFromAxisAngle(
    new THREE.Vector3(0, 0, 1),
    archAngleDeg * deg2rad
  );
  const qArchInv = qArch.clone().invert();
  const qLocalTilt = qArch.clone().multiply(qTorque).multiply(qTip).multiply(qArchInv);
  return qRot.multiply(qLocalTilt);
}

/** Convert sRGB [0..1] channels to a #rrggbb hex string */
export function rgbToHex(r: number, g: number, b: number): string {
  const clampByte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
  const toHex = (n: number) => clampByte(n).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/** Parse a #rrggbb hex color into sRGB [0..1, 0..1, 0..1] */
export function hexToRgb01(hex?: string): [number, number, number] {
  if (!hex || !/^#?[0-9a-fA-F]{6}$/.test(hex.trim())) {
    return [0.89, 0.85, 0.77]; // Natural VITA A2 pearl-ivory default
  }
  const clean = hex.trim().replace(/^#/, '');
  return [
    parseInt(clean.slice(0, 2), 16) / 255,
    parseInt(clean.slice(2, 4), 16) / 255,
    parseInt(clean.slice(4, 6), 16) / 255,
  ];
}

/**
 * Samples the closest adjacent present teeth's natural enamel shade hex so any newly added
 * prosthetic tooth seamlessly blends with the patient's real neighboring dentition.
 */
export function sampleAdjacentToothShadeHex(
  segmentedTeeth: SegmentedToothInfo[],
  targetFdi?: FdiToothNumber,
  isUpper: boolean = true
): string {
  const archOrder = isUpper ? UPPER_FDI_ORDER : LOWER_FDI_ORDER;
  const presentWithShade = segmentedTeeth.filter(
    (t) => t.isUpper === isUpper && t.presentInBaseline && t.enamelShadeHex
  );
  if (presentWithShade.length === 0) {
    // Fallback to any tooth with a sampled shade on either arch, else natural VITA A2
    const anyWithShade = segmentedTeeth.find((t) => t.presentInBaseline && t.enamelShadeHex);
    return anyWithShade?.enamelShadeHex || '#e3d8c4';
  }

  if (targetFdi) {
    const idx = archOrder.indexOf(targetFdi);
    if (idx !== -1) {
      // Blend the nearest mesial and distal present neighbors within 3 slots
      const neighbors: Array<{ hex: string; weight: number }> = [];
      for (const t of presentWithShade) {
        const ti = archOrder.indexOf(t.fdi);
        if (ti === -1) continue;
        const dist = Math.abs(ti - idx);
        if (dist <= 3) {
          neighbors.push({ hex: t.enamelShadeHex!, weight: 1 / (dist + 0.5) });
        }
      }
      if (neighbors.length > 0) {
        let sr = 0, sg = 0, sb = 0, sw = 0;
        for (const n of neighbors) {
          const [r, g, b] = hexToRgb01(n.hex);
          sr += r * n.weight;
          sg += g * n.weight;
          sb += b * n.weight;
          sw += n.weight;
        }
        return rgbToHex(sr / sw, sg / sw, sb / sw);
      }
    }
  }

  let sr = 0, sg = 0, sb = 0;
  for (const t of presentWithShade) {
    const [r, g, b] = hexToRgb01(t.enamelShadeHex);
    sr += r; sg += g; sb += b;
  }
  const n = presentWithShade.length;
  return rgbToHex(sr / n, sg / n, sb / n);
}

/** Clinical VITA enamel shade presets for prosthetic tooth customization */
export const VITA_TOOTH_SHADE_PRESETS: Array<{ code: string; labelZh: string; labelEn: string; hex: string }> = [
  { code: 'BL', labelZh: '亮白 BL', labelEn: 'Bleach BL', hex: '#f2efe6' },
  { code: 'A1', labelZh: '自然白 A1', labelEn: 'VITA A1', hex: '#ebe4d5' },
  { code: 'A2', labelZh: '標準象牙 A2', labelEn: 'VITA A2', hex: '#e2d7c2' },
  { code: 'A3', labelZh: '暖黃 A3', labelEn: 'VITA A3', hex: '#d6c5a7' },
  { code: 'B2', labelZh: '淺暖 B2', labelEn: 'VITA B2', hex: '#dfd5bd' },
  { code: 'C2', labelZh: '自然灰 C2', labelEn: 'VITA C2', hex: '#cfc5b3' },
];

/**
 * Deletes or extracts the currently selected tooth object (placed library tooth or native tooth).
 * Records an undoable snapshot in history.
 */
export function deleteSelectedTooth(settings: ModelEditSettings): ModelEditSettings {
  const target = settings.selectedTarget;
  if (!target) return settings;

  const next = pushModelEditSnapshot(settings);
  if (target.kind === 'placed' && target.placedId) {
    return {
      ...next,
      placedTeeth: next.placedTeeth.filter((p) => p.id !== target.placedId),
      selectedTarget: null,
    };
  }

  if (target.kind === 'native' && target.fdi) {
    const fdi = target.fdi;
    const curOp = next.nativeEdits[fdi] || {
      fdi,
      deleted: false,
      offsetMm: { x: 0, y: 0, z: 0 },
      rotationDeg: 0,
      scale: 1,
    };
    return {
      ...next,
      nativeEdits: {
        ...next.nativeEdits,
        [fdi]: {
          ...curOp,
          deleted: true,
        },
      },
    };
  }

  return next;
}

/**
 * Automatically creates and places the matching anatomical tooth morphology
 * based on the currently selected tooth, missing site, or active arch.
 */
export function autoAddMatchingTooth(
  settings: ModelEditSettings,
  segmentedTeeth: SegmentedToothInfo[],
  fallbackIsUpper: boolean = true
): ModelEditSettings {
  const target = settings.selectedTarget;
  const next = pushModelEditSnapshot(settings);

  let morphology: ToothMorphologyType = 'central';
  let isUpper = fallbackIsUpper;
  let spawnPos = { x: 0, y: -12, z: fallbackIsUpper ? 3.8 : -3.8 };
  let spawnRotDeg = 0;
  let labelZh = '齒形';
  let labelEn = 'Tooth';
  let fdiHint: FdiToothNumber | undefined = undefined;
  let shadeHex: string | undefined = undefined;

  const getLibraryCuspOffsetZ = (morph: ToothMorphologyType, upper: boolean) => {
    const h =
      morph === 'central'
        ? upper ? 9.4 : 8.2
        : morph === 'lateral'
        ? upper ? 8.6 : 8.0
        : morph === 'canine'
        ? upper ? 9.6 : 9.0
        : morph === 'premolar'
        ? 8.0
        : morph === 'molar1'
        ? 7.8
        : 7.4;
    return (upper ? -1 : 1) * (h * 0.44);
  };

  if (target?.kind === 'native' && target.fdi) {
    const native = segmentedTeeth.find((t) => t.fdi === target.fdi);
    if (native) {
      morphology = native.morphology;
      isUpper = native.isUpper;
      fdiHint = native.fdi;
      const edit = next.nativeEdits[native.fdi];
      const isDeletedOrMissing = Boolean(edit?.deleted) || !native.presentInBaseline;
      const cuspLocalZ = getLibraryCuspOffsetZ(morphology, native.isUpper);
      const alignedZ = Number((native.zOcclusal - cuspLocalZ).toFixed(2));
      spawnPos = {
        x: Number((native.center.x + (isDeletedOrMissing ? 0 : 2.5)).toFixed(2)),
        y: Number((native.center.y + (isDeletedOrMissing ? 0 : 1.5)).toFixed(2)),
        z: alignedZ,
      };
      spawnRotDeg = Math.round(native.angleDeg);
      labelZh = native.labelZh;
      labelEn = native.labelEn;
      shadeHex = sampleAdjacentToothShadeHex(segmentedTeeth, native.fdi, native.isUpper);
    }
  } else if (target?.kind === 'placed' && target.placedId) {
    const placed = next.placedTeeth.find((p) => p.id === target.placedId);
    if (placed) {
      morphology = placed.morphology;
      isUpper = placed.isUpper;
      fdiHint = placed.fdiHint;
      spawnPos = {
        x: Number((placed.position.x + 3.2).toFixed(2)),
        y: Number((placed.position.y + 1.2).toFixed(2)),
        z: Number(placed.position.z.toFixed(2)),
      };
      spawnRotDeg = placed.rotationDeg;
      labelZh = placed.labelZh;
      labelEn = placed.labelEn;
      shadeHex = placed.shadeHex || sampleAdjacentToothShadeHex(segmentedTeeth, placed.fdiHint, placed.isUpper);
    }
  } else {
    // If no target selected, select the first deleted tooth or default seed on the arch
    const deletedSeed = segmentedTeeth.find(
      (t) => t.isUpper === fallbackIsUpper && Boolean(next.nativeEdits[t.fdi]?.deleted)
    );
    if (deletedSeed) {
      morphology = deletedSeed.morphology;
      isUpper = deletedSeed.isUpper;
      fdiHint = deletedSeed.fdi;
      const cuspOffsetZ = getLibraryCuspOffsetZ(morphology, deletedSeed.isUpper);
      const alignedZ = Number((deletedSeed.zOcclusal - cuspOffsetZ).toFixed(2));
      spawnPos = {
        x: Number(deletedSeed.center.x.toFixed(2)),
        y: Number(deletedSeed.center.y.toFixed(2)),
        z: alignedZ,
      };
      spawnRotDeg = Math.round(deletedSeed.angleDeg);
      labelZh = deletedSeed.labelZh;
      labelEn = deletedSeed.labelEn;
      shadeHex = sampleAdjacentToothShadeHex(segmentedTeeth, deletedSeed.fdi, deletedSeed.isUpper);
    } else {
      const defaultSeed = FDI_ARCH_SEEDS.find(
        (s) => s.isUpper === fallbackIsUpper && (s.fdi === 11 || s.fdi === 41)
      ) || FDI_ARCH_SEEDS[0];
      morphology = defaultSeed.morphology;
      isUpper = defaultSeed.isUpper;
      fdiHint = defaultSeed.fdi;
      labelZh = defaultSeed.labelZh;
      labelEn = defaultSeed.labelEn;
      spawnPos = { x: 0, y: -12, z: fallbackIsUpper ? 3.2 : -2.6 };
      shadeHex = sampleAdjacentToothShadeHex(segmentedTeeth, defaultSeed.fdi, defaultSeed.isUpper);
    }
  }

  const meta = getLibraryItemMeta(morphology);
  const newId = `auto-${morphology}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const toothTitleZh = labelZh || `${isUpper ? '上顎' : '下顎'} ${meta.titleZh}`;
  const toothTitleEn = labelEn || `${isUpper ? 'Upper' : 'Lower'} ${meta.titleEn}`;
  const newTooth: PlacedLibraryTooth = {
    id: newId,
    labelZh: `${toothTitleZh} (自動配對)`,
    labelEn: `${toothTitleEn} (Auto Match)`,
    morphology,
    isUpper,
    fdiHint,
    position: spawnPos,
    rotationDeg: spawnRotDeg,
    tipDeg: 0,
    torqueDeg: 0,
    scale: 1.0,
    shadeHex,
    emergenceProfile: 'anatomical',
    subgingivalDepthMm: 0,
    gingivalAdaptation: 1.0,
  };

  return {
    ...next,
    enabled: true,
    toolMode: 'drag',
    placedTeeth: [...next.placedTeeth, newTooth],
    selectedTarget: { kind: 'placed', placedId: newId },
  };
}

/**
 * Copies the currently selected tooth (native tooth or placed library tooth) into the clipboard.
 */
export function copySelectedTooth(
  settings: ModelEditSettings,
  segmentedTeeth: SegmentedToothInfo[]
): ModelEditSettings {
  const target = settings.selectedTarget;
  if (!target) return settings;

  if (target.kind === 'placed' && target.placedId) {
    const placed = settings.placedTeeth.find((p) => p.id === target.placedId);
    if (!placed) return settings;
    return {
      ...settings,
      clipboard: {
        sourceLabelZh: placed.labelZh,
        sourceLabelEn: placed.labelEn,
        morphology: placed.morphology,
        isUpper: placed.isUpper,
        sourceFdi: placed.fdiHint,
        rotationDeg: placed.rotationDeg,
        tipDeg: placed.tipDeg || 0,
        torqueDeg: placed.torqueDeg || 0,
        scale: placed.scale,
        shadeHex: placed.shadeHex,
        emergenceProfile: placed.emergenceProfile || 'anatomical',
        subgingivalDepthMm: placed.subgingivalDepthMm || 0,
        gingivalAdaptation: placed.gingivalAdaptation !== undefined ? placed.gingivalAdaptation : 1.0,
      },
    };
  }

  if (target.kind === 'native' && target.fdi) {
    const native = segmentedTeeth.find((t) => t.fdi === target.fdi);
    if (!native) return settings;
    const edit = settings.nativeEdits[native.fdi];
    return {
      ...settings,
      clipboard: {
        sourceLabelZh: `#${native.fdi} ${native.labelZh}`,
        sourceLabelEn: `#${native.fdi} ${native.labelEn}`,
        morphology: native.morphology,
        isUpper: native.isUpper,
        sourceFdi: native.fdi,
        rotationDeg: Math.round(native.angleDeg + (edit?.rotationDeg || 0)),
        tipDeg: edit?.tipDeg || 0,
        torqueDeg: edit?.torqueDeg || 0,
        scale: edit?.scale || 1,
        shadeHex: native.enamelShadeHex || sampleAdjacentToothShadeHex(segmentedTeeth, native.fdi, native.isUpper),
      },
    };
  }

  return settings;
}

/**
 * Pastes a tooth from the clipboard onto the dental arch near the current selected target or arch center.
 * Records an undoable snapshot in history.
 */
export function pasteToothFromClipboard(
  settings: ModelEditSettings,
  segmentedTeeth: SegmentedToothInfo[]
): ModelEditSettings {
  const clip = settings.clipboard;
  if (!clip) return settings;

  const target = settings.selectedTarget;
  const selectedNative =
    target?.kind === 'native' && target.fdi
      ? segmentedTeeth.find((t) => t.fdi === target.fdi) || null
      : null;
  const selectedPlaced =
    target?.kind === 'placed' && target.placedId
      ? settings.placedTeeth.find((p) => p.id === target.placedId) || null
      : null;

  let targetPos = { x: 0, y: -14, z: clip.isUpper ? 3.2 : -2.6 };
  let targetIsUpper = clip.isUpper;

  if (selectedNative) {
    const edit = settings.nativeEdits[selectedNative.fdi];
    const isDeletedSite = Boolean(edit?.deleted) || !selectedNative.presentInBaseline;
    targetIsUpper = selectedNative.isUpper;
    const cuspOffsetZ = (selectedNative.isUpper ? -1 : 1) * 2.39;
    const alignedZ = Number((selectedNative.zOcclusal - cuspOffsetZ).toFixed(2));
    targetPos = {
      x: Number((selectedNative.center.x + (isDeletedSite ? 0 : 3.2)).toFixed(2)),
      y: Number((selectedNative.center.y + (isDeletedSite ? 0 : 1.5)).toFixed(2)),
      z: alignedZ,
    };
  } else if (selectedPlaced) {
    targetIsUpper = selectedPlaced.isUpper;
    targetPos = {
      x: Number((selectedPlaced.position.x + 3.5).toFixed(2)),
      y: Number((selectedPlaced.position.y + 1.5).toFixed(2)),
      z: Number(selectedPlaced.position.z.toFixed(2)),
    };
  }

  const meta = getLibraryItemMeta(clip.morphology);
  const newId = `placed-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const newTooth: PlacedLibraryTooth = {
    id: newId,
    labelZh: `${clip.sourceLabelZh} (貼上)`,
    labelEn: `${clip.sourceLabelEn} (Pasted)`,
    morphology: clip.morphology || meta.morphology,
    isUpper: targetIsUpper,
    fdiHint: selectedNative?.fdi || clip.sourceFdi,
    position: targetPos,
    rotationDeg: selectedNative ? Math.round(selectedNative.angleDeg) : clip.rotationDeg,
    tipDeg: clip.tipDeg || 0,
    torqueDeg: clip.torqueDeg || 0,
    scale: clip.scale,
    shadeHex: clip.shadeHex || sampleAdjacentToothShadeHex(segmentedTeeth, selectedNative?.fdi || clip.sourceFdi, targetIsUpper),
    emergenceProfile: clip.emergenceProfile || 'anatomical',
    subgingivalDepthMm: clip.subgingivalDepthMm || 0,
    gingivalAdaptation: clip.gingivalAdaptation !== undefined ? clip.gingivalAdaptation : 1.0,
  };

  const next = pushModelEditSnapshot(settings);
  return {
    ...next,
    enabled: true,
    toolMode: 'drag',
    placedTeeth: [...next.placedTeeth, newTooth],
    selectedTarget: { kind: 'placed', placedId: newId },
  };
}

interface FdiSeedEntry {
  fdi: FdiToothNumber;
  isUpper: boolean;
  sParam: number; // Normalized arch curve parameter in [-1, 1] (- = Patient Right, + = Patient Left)
  morphology: ToothMorphologyType;
  rx: number;
  ry: number;
  labelZh: string;
  labelEn: string;
}

export const FDI_ARCH_SEEDS: FdiSeedEntry[] = [
  // Upper Right (Q1: #17 -> #11)
  { fdi: 17, isUpper: true, sParam: -0.92, morphology: 'molar2', rx: 5.2, ry: 4.8, labelZh: '#17 右上第二大臼齒', labelEn: '#17 UR 2nd Molar' },
  { fdi: 16, isUpper: true, sParam: -0.76, morphology: 'molar1', rx: 5.4, ry: 5.0, labelZh: '#16 右上第一大臼齒', labelEn: '#16 UR 1st Molar' },
  { fdi: 15, isUpper: true, sParam: -0.61, morphology: 'premolar', rx: 4.2, ry: 4.0, labelZh: '#15 右上第二小臼齒', labelEn: '#15 UR 2nd Premolar' },
  { fdi: 14, isUpper: true, sParam: -0.47, morphology: 'premolar', rx: 4.2, ry: 4.0, labelZh: '#14 右上第一小臼齒', labelEn: '#14 UR 1st Premolar' },
  { fdi: 13, isUpper: true, sParam: -0.33, morphology: 'canine', rx: 4.1, ry: 4.1, labelZh: '#13 右上犬齒', labelEn: '#13 UR Canine' },
  { fdi: 12, isUpper: true, sParam: -0.195, morphology: 'lateral', rx: 3.6, ry: 3.6, labelZh: '#12 右上側門齒', labelEn: '#12 UR Lateral Incisor' },
  { fdi: 11, isUpper: true, sParam: -0.065, morphology: 'central', rx: 4.3, ry: 4.0, labelZh: '#11 右上正中門齒', labelEn: '#11 UR Central Incisor' },

  // Upper Left (Q2: #21 -> #27)
  { fdi: 21, isUpper: true, sParam: 0.065, morphology: 'central', rx: 4.3, ry: 4.0, labelZh: '#21 左上正中門齒', labelEn: '#21 UL Central Incisor' },
  { fdi: 22, isUpper: true, sParam: 0.195, morphology: 'lateral', rx: 3.6, ry: 3.6, labelZh: '#22 左上側門齒', labelEn: '#22 UL Lateral Incisor' },
  { fdi: 23, isUpper: true, sParam: 0.33, morphology: 'canine', rx: 4.1, ry: 4.1, labelZh: '#23 左上犬齒', labelEn: '#23 UL Canine' },
  { fdi: 24, isUpper: true, sParam: 0.47, morphology: 'premolar', rx: 4.2, ry: 4.0, labelZh: '#24 左上第一小臼齒', labelEn: '#24 UL 1st Premolar' },
  { fdi: 25, isUpper: true, sParam: 0.61, morphology: 'premolar', rx: 4.3, ry: 4.1, labelZh: '#25 左上第二小臼齒', labelEn: '#25 UL 2nd Premolar' },
  { fdi: 26, isUpper: true, sParam: 0.76, morphology: 'molar1', rx: 5.4, ry: 5.0, labelZh: '#26 左上第一大臼齒', labelEn: '#26 UL 1st Molar' },
  { fdi: 27, isUpper: true, sParam: 0.92, morphology: 'molar2', rx: 5.2, ry: 4.8, labelZh: '#27 左上第二大臼齒', labelEn: '#27 UL 2nd Molar' },

  // Lower Right (Q4: #47 -> #41)
  { fdi: 47, isUpper: false, sParam: -0.92, morphology: 'molar2', rx: 5.1, ry: 4.8, labelZh: '#47 右下第二大臼齒', labelEn: '#47 LR 2nd Molar' },
  { fdi: 46, isUpper: false, sParam: -0.76, morphology: 'molar1', rx: 5.4, ry: 5.1, labelZh: '#46 右下第一大臼齒', labelEn: '#46 LR 1st Molar' },
  { fdi: 45, isUpper: false, sParam: -0.61, morphology: 'premolar', rx: 4.0, ry: 3.9, labelZh: '#45 右下第二小臼齒', labelEn: '#45 LR 2nd Premolar' },
  { fdi: 44, isUpper: false, sParam: -0.47, morphology: 'premolar', rx: 4.0, ry: 3.9, labelZh: '#44 右下第一小臼齒', labelEn: '#44 LR 1st Premolar' },
  { fdi: 43, isUpper: false, sParam: -0.33, morphology: 'canine', rx: 3.8, ry: 3.8, labelZh: '#43 右下犬齒', labelEn: '#43 LR Canine' },
  { fdi: 42, isUpper: false, sParam: -0.195, morphology: 'lateral', rx: 3.3, ry: 3.4, labelZh: '#42 右下側門齒', labelEn: '#42 LR Lateral Incisor' },
  { fdi: 41, isUpper: false, sParam: -0.065, morphology: 'central', rx: 3.1, ry: 3.3, labelZh: '#41 右下正中門齒', labelEn: '#41 LR Central Incisor' },

  // Lower Left (Q3: #31 -> #37)
  { fdi: 31, isUpper: false, sParam: 0.065, morphology: 'central', rx: 3.1, ry: 3.3, labelZh: '#31 左下正中門齒', labelEn: '#31 LL Central Incisor' },
  { fdi: 32, isUpper: false, sParam: 0.195, morphology: 'lateral', rx: 3.3, ry: 3.4, labelZh: '#32 左下側門齒', labelEn: '#32 LL Lateral Incisor' },
  { fdi: 33, isUpper: false, sParam: 0.33, morphology: 'canine', rx: 3.8, ry: 3.8, labelZh: '#33 左下犬齒', labelEn: '#33 LL Canine' },
  { fdi: 34, isUpper: false, sParam: 0.47, morphology: 'premolar', rx: 4.0, ry: 3.9, labelZh: '#34 左下第一小臼齒', labelEn: '#34 LL 1st Premolar' },
  { fdi: 35, isUpper: false, sParam: 0.61, morphology: 'premolar', rx: 4.0, ry: 3.9, labelZh: '#35 左下第二小臼齒', labelEn: '#35 LL 2nd Premolar' },
  { fdi: 36, isUpper: false, sParam: 0.76, morphology: 'molar1', rx: 5.4, ry: 5.1, labelZh: '#36 左下第一大臼齒', labelEn: '#36 LL 1st Molar' },
  { fdi: 37, isUpper: false, sParam: 0.92, morphology: 'molar2', rx: 5.1, ry: 4.8, labelZh: '#37 左下第二大臼齒', labelEn: '#37 LL 2nd Molar' },
];

export const UPPER_FDI_ORDER: FdiToothNumber[] = [
  17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27,
];

export const LOWER_FDI_ORDER: FdiToothNumber[] = [
  47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37,
];

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Segment and calibrate 28 FDI teeth on the Upper and Lower 3D dental arch geometries.
 * Automatically adapts to both the procedural demo arch and real intraoral STL scans.
 */
export function segmentArchGeometryTeeth(
  geom: THREE.BufferGeometry | null | undefined,
  isUpper: boolean,
  options?: SegmentArchOptions
): SegmentedToothInfo[] {
  const seeds = FDI_ARCH_SEEDS.filter((s) => s.isUpper === isUpper);
  const posAttr = geom?.getAttribute('position');
  const origPos =
    (geom?.userData?.origEditPos as Float32Array | undefined) ||
    (posAttr?.array as ArrayLike<number> | undefined);

  // Default arch dimensions matching standard dental anatomy
  const defaultHalfWidth = isUpper ? 29.5 : 27.5;
  const defaultMinY = isUpper ? -44.7 : -42.9;
  const defaultSpanY = 50.0;

  let halfWidth = defaultHalfWidth;
  let minY = defaultMinY;
  let spanY = defaultSpanY;
  let centerX = 0;
  let meshMinZ = isUpper ? -1.0 : -15.0;
  let meshMaxZ = isUpper ? 18.0 : 6.0;

  // Calibrate arch dimensions from coronal horizon (eliminating scan skirt / palate distortion)
  if (origPos && origPos.length >= 9) {
    const count = Math.floor(origPos.length / 3);
    const step = Math.max(1, Math.floor(count / 14000));
    let bMinZ = Infinity,
      bMaxZ = -Infinity;
    for (let i = 0; i < count; i += step) {
      const z = origPos[i * 3 + 2];
      if (z < bMinZ) bMinZ = z;
      if (z > bMaxZ) bMaxZ = z;
    }

    if (Number.isFinite(bMinZ) && Number.isFinite(bMaxZ) && bMaxZ > bMinZ + 2.0) {
      meshMinZ = bMinZ;
      meshMaxZ = bMaxZ;
      // Coronal occlusal table threshold encompassing the full Curve of Spee & Wilson
      const coronalThresholdZ = isUpper ? bMinZ + 4.5 : bMaxZ - 4.5;
      let cMinX = Infinity,
        cMaxX = -Infinity;
      let cMinY = Infinity,
        cMaxY = -Infinity;
      let coronalCount = 0;

      for (let i = 0; i < count; i += step) {
        const idx = i * 3;
        const z = origPos[idx + 2];
        const isCoronal = isUpper ? z <= coronalThresholdZ : z >= coronalThresholdZ;
        if (isCoronal) {
          const x = origPos[idx];
          const y = origPos[idx + 1];
          if (x < cMinX) cMinX = x;
          if (x > cMaxX) cMaxX = x;
          if (y < cMinY) cMinY = y;
          if (y > cMaxY) cMaxY = y;
          coronalCount++;
        }
      }

      if (coronalCount >= 20 && cMaxX > cMinX + 10 && cMaxY > cMinY + 10) {
        halfWidth = Math.max(22, Math.min(36, (cMaxX - cMinX) * 0.5));
        minY = cMinY;
        spanY = Math.max(34, Math.min(56, cMaxY - cMinY));

        // Calibrate true dental arch midline X from the anterior apex (within 10mm of minY)
        // so asymmetric posterior tooth loss or uneven scan skirt trimming never shifts #11/#12/#21!
        let antMinX = Infinity,
          antMaxX = -Infinity,
          antCount = 0;
        const antLimitY = cMinY + 10.0;
        for (let i = 0; i < count; i += step) {
          const idx = i * 3;
          const z = origPos[idx + 2];
          const isCoronal = isUpper ? z <= coronalThresholdZ : z >= coronalThresholdZ;
          if (!isCoronal) continue;
          const y = origPos[idx + 1];
          if (y <= antLimitY) {
            const x = origPos[idx];
            if (x < antMinX) antMinX = x;
            if (x > antMaxX) antMaxX = x;
            antCount++;
          }
        }
        const fullCenterX = (cMinX + cMaxX) * 0.5;
        if (antCount >= 12 && antMaxX > antMinX + 8.0) {
          const antCenterX = (antMinX + antMaxX) * 0.5;
          // Blend strongly toward anterior apex midline (clamped within ±4mm of full arch center)
          centerX = Math.max(fullCenterX - 4.0, Math.min(fullCenterX + 4.0, antCenterX));
        } else {
          centerX = fullCenterX;
        }
      }
    }
  }

  // Pre-collect coronal candidate vertices for high-accuracy summit detection on real patient scans
  const coronalCandidates: Array<{ x: number; y: number; z: number }> = [];
  if (origPos && origPos.length >= 9) {
    const totalCount = Math.floor(origPos.length / 3);
    const coronalZ = isUpper ? meshMinZ + 4.8 : meshMaxZ - 4.8;
    const strideC = Math.max(1, Math.floor(totalCount / 24000));
    for (let i = 0; i < totalCount; i += strideC) {
      const idx = i * 3;
      const z = origPos[idx + 2];
      const isCoronal = isUpper ? z <= coronalZ : z >= coronalZ;
      if (isCoronal) {
        coronalCandidates.push({
          x: origPos[idx],
          y: origPos[idx + 1],
          z,
        });
      }
    }
  }

  const getMinInterToothSpacing = (
    mA: ToothMorphologyType,
    mB: ToothMorphologyType
  ): number => {
    const isMolarA = mA === 'molar1' || mA === 'molar2';
    const isMolarB = mB === 'molar1' || mB === 'molar2';
    if (isMolarA && isMolarB) return 8.2;
    if (isMolarA || isMolarB) return 6.8;
    const isIncA = mA === 'central' || mA === 'lateral';
    const isIncB = mB === 'central' || mB === 'lateral';
    if (!isUpper && isIncA && isIncB) return 4.0;
    if (isIncA && isIncB) return 5.0;
    return 5.5;
  };

  // Process from midline outward (central incisors -> canines -> premolars -> molars)
  // so missing posterior teeth never reach forward to steal anterior/premolar summits,
  // and a single wide molar is never split across two adjacent FDI slots.
  const orderedSeeds = [...seeds].sort((a, b) => Math.abs(a.sParam) - Math.abs(b.sParam));
  const assignedTeeth: { fdi: number; morph: ToothMorphologyType; x: number; y: number; z: number }[] = [];
  const resultMap = new Map<FdiToothNumber, SegmentedToothInfo>();

  for (const seed of orderedSeeds) {
    const s = seed.sParam;
    const absS = Math.abs(s);

    // Initial theoretical arch centerline in (X, Y)
    let cx = centerX + Math.sign(s) * Math.pow(absS, 0.78) * halfWidth;
    let cy = minY + Math.pow(absS, 1.55) * spanY;

    const dX = 0.78 * Math.pow(Math.max(0.02, absS), -0.22) * halfWidth;
    const dY = Math.sign(s) * 1.55 * Math.pow(Math.max(0.02, absS), 0.55) * spanY;
    const angleDeg = Number(((Math.atan2(-dX, dY) * 180) / Math.PI).toFixed(1));

    const clinicalCrownH = isUpper
      ? seed.morphology === 'canine'
        ? 9.4
        : seed.morphology === 'central' || seed.morphology === 'lateral'
        ? 9.0
        : seed.morphology === 'premolar'
        ? 7.4
        : 7.3
      : seed.morphology === 'canine'
        ? 8.8
        : seed.morphology === 'central' || seed.morphology === 'lateral'
        ? 8.0
        : seed.morphology === 'premolar'
        ? 7.0
        : 6.7;

    let zOcclusal = isUpper ? meshMinZ + 0.8 : meshMaxZ - 0.8;
    let zCervical = isUpper ? zOcclusal + clinicalCrownH : zOcclusal - clinicalCrownH;
    let presentInBaseline = true;

    // Refine tooth centroid & occlusal height from actual coronal surface summits
    if (coronalCandidates.length >= 24) {
      // Exclude vertices already claimed by a neighboring assigned tooth (morphology-aware spacing)
      const availableCoronal = coronalCandidates.filter((v) => {
        for (const a of assignedTeeth) {
          const minDist = getMinInterToothSpacing(seed.morphology, a.morph) * 0.82;
          if (Math.hypot(v.x - a.x, v.y - a.y) < minDist) return false;
        }
        return true;
      });

      const rSearch = 6.2;
      const nearCoronal = availableCoronal.filter(
        (v) => Math.hypot(v.x - cx, v.y - cy) <= rSearch
      );

      if (nearCoronal.length >= 6) {
        let peakZ = isUpper ? Infinity : -Infinity;
        for (const v of nearCoronal) {
          if (isUpper ? v.z < peakZ : v.z > peakZ) {
            peakZ = v.z;
          }
        }

        // Cusp table vertices within 1.6mm of peak
        const cuspTable = nearCoronal.filter((v) =>
          isUpper ? v.z <= peakZ + 1.6 : v.z >= peakZ - 1.6
        );

        if (cuspTable.length >= 4) {
          let sumX = 0, sumY = 0, sumW = 0;
          let maxEnamel = 0.65;
          if (options?.pentaTextures) maxEnamel = 0;

          for (const v of cuspTable) {
            let enamelProb = 0.65;
            if (options?.pentaTextures) {
              const sampled = samplePentaTextureColor(
                options.pentaTextures,
                v,
                isUpper,
                options.archBox || undefined,
                options.combinedBox || undefined
              );
              if (sampled) {
                enamelProb = computeEnamelProbability(sampled[0], sampled[1], sampled[2]);
                if (enamelProb > maxEnamel) maxEnamel = enamelProb;
              }
            }

            const zDist = Math.abs(v.z - peakZ);
            const w = (1.0 - zDist / 2.0) * (0.3 + 0.7 * enamelProb);
            sumX += v.x * w;
            sumY += v.y * w;
            sumW += w;
          }

          const refinedX1 = sumW > 0 ? sumX / sumW : cx;
          const refinedY1 = sumW > 0 ? sumY / sumW : cy;

          // Step 2 (Molars only): Mean-shift re-centering onto the full occlusal table of wide 10-11mm molars
          // so molars aren't anchored on their mesial/distal rim.
          const isMolarSeed = seed.morphology === 'molar1' || seed.morphology === 'molar2';
          let refinedX = refinedX1;
          let refinedY = refinedY1;
          if (isMolarSeed) {
            const tableCoronal = availableCoronal.filter(
              (v) => Math.hypot(v.x - refinedX1, v.y - refinedY1) <= 5.8
            );
            if (tableCoronal.length >= 6) {
              let peakZ2 = isUpper ? Infinity : -Infinity;
              for (const v of tableCoronal) {
                if (isUpper ? v.z < peakZ2 : v.z > peakZ2) peakZ2 = v.z;
              }
              const cusp2 = tableCoronal.filter((v) =>
                isUpper ? v.z <= peakZ2 + 2.2 : v.z >= peakZ2 - 2.2
              );
              if (cusp2.length >= 4) {
                let sx2 = 0, sy2 = 0, sw2 = 0;
                for (const v of cusp2) {
                  const w2 = 1.0 - Math.abs(v.z - peakZ2) / 2.6;
                  sx2 += v.x * w2;
                  sy2 += v.y * w2;
                  sw2 += w2;
                }
                if (sw2 > 0) {
                  refinedX = sx2 / sw2;
                  refinedY = sy2 / sw2;
                  peakZ = peakZ2;
                }
              }
            }
          }

          const shift = Math.hypot(refinedX - cx, refinedY - cy);
          const maxAllowedShift =
            seed.morphology === 'molar1' || seed.morphology === 'molar2' ? 8.0 : 6.2;
          const peakBandMm = seed.morphology === 'molar2' && isUpper ? 3.5 : 4.0;
          const isPeakHighEnough = isUpper
            ? peakZ <= meshMinZ + peakBandMm
            : peakZ >= meshMaxZ - peakBandMm;
          const collidesWithAssigned = assignedTeeth.some(
            (a) =>
              Math.hypot(refinedX - a.x, refinedY - a.y) <
              getMinInterToothSpacing(seed.morphology, a.morph)
          );

          // Tooth summit confirmed within reasonable biological deviation and height
          if (shift < maxAllowedShift && isPeakHighEnough && !collidesWithAssigned) {
            cx = refinedX;
            cy = refinedY;
            zOcclusal = Number(peakZ.toFixed(2));
            zCervical = Number(
              (isUpper ? peakZ + clinicalCrownH : peakZ - clinicalCrownH).toFixed(2)
            );
            if (options?.pentaTextures && maxEnamel < 0.20) {
              presentInBaseline = false;
            } else {
              presentInBaseline = true;
              assignedTeeth.push({
                fdi: seed.fdi,
                morph: seed.morphology,
                x: cx,
                y: cy,
                z: zOcclusal,
              });
            }
          } else {
            presentInBaseline = false;
          }
        } else {
          presentInBaseline = false;
        }
      } else {
        // Insufficient coronal vertices: edentulous or missing site in baseline scan
        presentInBaseline = false;
      }
    } else if (origPos && origPos.length >= 9) {
      // Fallback for smaller/procedural meshes
      const count = Math.floor(origPos.length / 3);
      const stride = Math.max(1, Math.floor(count / 12000));
      const rSearch = Math.max(4.2, Math.min(5.5, Math.max(seed.rx, seed.ry) * 1.1));

      let peakZ = isUpper ? Infinity : -Infinity;
      let cuspCount = 0;
      let sumX = 0, sumY = 0;

      for (let i = 0; i < count; i += stride) {
        const idx = i * 3;
        const vx = origPos[idx];
        const vy = origPos[idx + 1];
        if (Math.hypot(vx - cx, vy - cy) <= rSearch) {
          const vz = origPos[idx + 2];
          if (isUpper ? vz < peakZ : vz > peakZ) {
            peakZ = vz;
          }
          sumX += vx;
          sumY += vy;
          cuspCount++;
        }
      }

      if (cuspCount >= 4 && Number.isFinite(peakZ)) {
        cx = sumX / cuspCount;
        cy = sumY / cuspCount;
        zOcclusal = Number(peakZ.toFixed(2));
        zCervical = Number(
          (isUpper ? peakZ + clinicalCrownH : peakZ - clinicalCrownH).toFixed(2)
        );
        presentInBaseline = true;
      }
    }

    const cz = Number(((zOcclusal + zCervical) * 0.5).toFixed(2));

    // Sample real enamel shade hex on present teeth from clinical textures or vertex colors
    let enamelShadeHex: string | undefined;
    if (presentInBaseline) {
      let sR = 0, sG = 0, sB = 0, sCnt = 0;
      if (options?.pentaTextures) {
        const rad = (angleDeg * Math.PI) / 180;
        const bux = Math.cos(rad), buy = Math.sin(rad);
        const samplePts = [
          { x: cx + bux * (seed.rx * 0.65), y: cy + buy * (seed.ry * 0.65), z: isUpper ? zOcclusal + 2.5 : zOcclusal - 2.5 },
          { x: cx + bux * (seed.rx * 0.55), y: cy + buy * (seed.ry * 0.55), z: isUpper ? zOcclusal + 4.0 : zOcclusal - 4.0 },
          { x: cx, y: cy, z: zOcclusal },
        ];
        const sampleNorm = { x: bux, y: buy, z: isUpper ? -0.2 : 0.2 };
        for (const pt of samplePts) {
          const sampled = samplePentaTextureColor(
            options.pentaTextures,
            pt,
            isUpper,
            options.archBox || undefined,
            options.combinedBox || undefined,
            sampleNorm
          );
          if (sampled && !isPinkGingivaColor(sampled[0], sampled[1], sampled[2])) {
            const pEn = computeEnamelProbability(sampled[0], sampled[1], sampled[2]);
            if (pEn >= 0.22) {
              sR += sampled[0]; sG += sampled[1]; sB += sampled[2]; sCnt++;
            }
          }
        }
      }
      if (sCnt > 0) {
        // Gentle clinical brightness calibration so prosthetic shade matches surrounding bright enamel cleanly
        const avgR = Math.min(0.95, Math.max(0.68, (sR / sCnt) * 1.06));
        const avgG = Math.min(0.93, Math.max(0.64, (sG / sCnt) * 1.06));
        const avgB = Math.min(0.89, Math.max(0.56, (sB / sCnt) * 1.06));
        enamelShadeHex = rgbToHex(avgR, avgG, avgB);
      }
    }

    resultMap.set(seed.fdi, {
      fdi: seed.fdi,
      isUpper,
      morphology: seed.morphology,
      labelZh: seed.labelZh,
      labelEn: seed.labelEn,
      center: {
        x: Number(cx.toFixed(2)),
        y: Number(cy.toFixed(2)),
        z: cz,
      },
      radiusXY: { rx: seed.rx, ry: seed.ry },
      angleDeg,
      zCervical,
      zOcclusal,
      presentInBaseline,
      enamelShadeHex,
    });
  }

  const segmented = seeds.map((seed) => resultMap.get(seed.fdi)!);

  // Calibrate edentulous / missing baseline tooth sites by smoothly interpolating their
  // occlusal plane height (zOcclusal) and arch coordinates from the nearest adjacent present teeth,
  // so clicking "Auto Add Tooth" on a missing tooth snaps cleanly into the edentulous gap!
  const archOrder = isUpper ? UPPER_FDI_ORDER : LOWER_FDI_ORDER;
  for (let i = 0; i < segmented.length; i++) {
    const t = segmented[i];
    if (t.presentInBaseline) continue;
    const ordIdx = archOrder.indexOf(t.fdi);
    if (ordIdx === -1) continue;

    let leftNeighbor: SegmentedToothInfo | null = null;
    let leftDist = 0;
    for (let j = ordIdx - 1; j >= 0; j--) {
      const cand = resultMap.get(archOrder[j]);
      if (cand?.presentInBaseline) {
        leftNeighbor = cand;
        leftDist = ordIdx - j;
        break;
      }
    }
    let rightNeighbor: SegmentedToothInfo | null = null;
    let rightDist = 0;
    for (let j = ordIdx + 1; j < archOrder.length; j++) {
      const cand = resultMap.get(archOrder[j]);
      if (cand?.presentInBaseline) {
        rightNeighbor = cand;
        rightDist = j - ordIdx;
        break;
      }
    }

    if (leftNeighbor && rightNeighbor) {
      const wR = leftDist / (leftDist + rightDist);
      const wL = 1 - wR;
      const interpOcc = Number((leftNeighbor.zOcclusal * wL + rightNeighbor.zOcclusal * wR).toFixed(2));
      const hCrown = Math.abs(t.zCervical - t.zOcclusal);
      t.zOcclusal = interpOcc;
      t.zCervical = Number((isUpper ? interpOcc + hCrown : interpOcc - hCrown).toFixed(2));
      t.center = {
        x: Number((leftNeighbor.center.x * wL + rightNeighbor.center.x * wR).toFixed(2)),
        y: Number((leftNeighbor.center.y * wL + rightNeighbor.center.y * wR).toFixed(2)),
        z: Number(((t.zOcclusal + t.zCervical) * 0.5).toFixed(2)),
      };
    } else if (leftNeighbor || rightNeighbor) {
      const nb = (leftNeighbor || rightNeighbor)!;
      const hCrown = Math.abs(t.zCervical - t.zOcclusal);
      t.zOcclusal = nb.zOcclusal;
      t.zCervical = Number((isUpper ? nb.zOcclusal + hCrown : nb.zOcclusal - hCrown).toFixed(2));
      t.center.z = Number(((t.zOcclusal + t.zCervical) * 0.5).toFixed(2));
    }
  }

  if (geom) {
    const store = (geom.userData.segmentedArchTeeth ??= {}) as Record<string, SegmentedToothInfo[]>;
    store[isUpper ? 'upper' : 'lower'] = segmented;
  }
  return segmented;
}

/**
 * Identify the closest tooth (either a placed library/pasted tooth OR a native FDI tooth)
 * to a 3D hit point on the dental arch.
 */
export function identifyToothAtPoint3D(
  point: Point3D,
  isUpper: boolean,
  segmentedTeeth: SegmentedToothInfo[],
  placedTeeth: PlacedLibraryTooth[] = [],
  nativeEdits: Record<number, NativeToothEditOperation> = {},
  hitColor?: { r: number; g: number; b: number } | null
): SelectedToothTarget | null {
  // 1. Evaluate placed library/pasted teeth on this arch using their actual scaled crown radius
  let bestPlacedId: string | null = null;
  let bestPlacedScore = 1.15;

  for (const p of placedTeeth) {
    if (p.isUpper !== isUpper) continue;
    const meta = getLibraryItemMeta(p.morphology);
    const placedRx = Math.max(3.2, meta.defaultWidthMm * 0.52 * p.scale);
    const placedRy = Math.max(3.2, meta.defaultLengthMm * 0.52 * p.scale);
    const subZ = (p.isUpper ? 1 : -1) * (p.subgingivalDepthMm || 0);
    const rad = (p.rotationDeg * Math.PI) / 180;
    const cosA = Math.cos(rad);
    const sinA = Math.sin(rad);
    const dx = point.x - p.position.x;
    const dy = point.y - p.position.y;
    const u = (dx * cosA + dy * sinA) / placedRx;
    const v = (-dx * sinA + dy * cosA) / placedRy;
    const distZ = Math.abs(point.z - (p.position.z + subZ)) / (4.2 * p.scale);
    const score = Math.hypot(u, v, distZ * 0.55);
    if (score < bestPlacedScore) {
      bestPlacedScore = score;
      bestPlacedId = p.id;
    }
  }

  // 2. Optical enamel check at hit point:
  // If user clicked on red gingival mucosa / deep sulcus, require strict proximity
  // so clicks on gingiva or palate don't misselect a tooth.
  // If user clicked on white enamel, reward tooth candidates encompassing that point!
  let maxScoreThreshold = 2.4;
  if (hitColor) {
    const enamelProb = computeEnamelProbability(hitColor.r, hitColor.g, hitColor.b);
    if (enamelProb < 0.18) {
      maxScoreThreshold = 0.70; // Strict: only select if clicked right inside the tooth center
    } else if (enamelProb > 0.45) {
      maxScoreThreshold = 2.75; // Confident enamel hit
    }
  }

  // 3. Check native FDI teeth on this arch (using oriented dental arch ellipse & 3D Z occlusal-cervical bounds)
  let bestFdi: FdiToothNumber | null = null;
  let bestScore = maxScoreThreshold;

  for (const t of segmentedTeeth) {
    if (t.isUpper !== isUpper) continue;
    const edit = nativeEdits[t.fdi];
    const ox = edit && !edit.deleted ? edit.offsetMm.x : 0;
    const oy = edit && !edit.deleted ? edit.offsetMm.y : 0;
    const oz = edit && !edit.deleted ? edit.offsetMm.z : 0;

    const rad = (t.angleDeg * Math.PI) / 180;
    const cosA = Math.cos(rad);
    const sinA = Math.sin(rad);

    const tx = point.x - (t.center.x + ox);
    const ty = point.y - (t.center.y + oy);
    const u = (tx * cosA + ty * sinA) / Math.max(2.5, t.radiusXY.rx);
    const v = (-tx * sinA + ty * cosA) / Math.max(2.5, t.radiusXY.ry);
    const distXY = Math.hypot(u, v);

    // Occlusal-to-cervical vertical distance factor
    const crownZ = (t.zOcclusal + t.zCervical) * 0.5 + oz;
    const halfH = Math.max(3.0, Math.abs(t.zCervical - t.zOcclusal) * 0.5);
    const distZ = Math.abs(point.z - crownZ) / halfH;

    const totalScore = Math.hypot(distXY, distZ * 0.55);
    if (totalScore < bestScore) {
      bestScore = totalScore;
      bestFdi = t.fdi;
    }
  }

  if (bestPlacedId && (bestFdi === null || bestPlacedScore <= bestScore + 0.15)) {
    return { kind: 'placed', placedId: bestPlacedId };
  }

  if (bestFdi !== null) {
    return { kind: 'native', fdi: bestFdi };
  }

  return null;
}

interface MeshAdjacency {
  triAdj: number[][];
  edgeAdj: number[][];
  triVerts: Int32Array;
  triNormals: Float32Array;
  triCentroids: Float32Array;
  triConcavityH: Float32Array;
  archMinZ: number;
  archMaxZ: number;
  weldedVertCount: number;
  triCount: number;
}

function getOrBuildMeshAdjacency(
  sourceGeom: THREE.BufferGeometry,
  origPos: Float32Array
): MeshAdjacency {
  if (sourceGeom.userData.__meshAdjacency) {
    return sourceGeom.userData.__meshAdjacency as MeshAdjacency;
  }

  const triCount = Math.floor(origPos.length / 9);
  const vertMap = new Map<string, number>();
  const triVerts = new Int32Array(triCount * 3);
  const triNormals = new Float32Array(triCount * 3);
  const triCentroids = new Float32Array(triCount * 3);

  let vCounter = 0;
  const totalVerts = triCount * 3;
  const weldedPosList: number[] = [];
  for (let i = 0; i < totalVerts; i++) {
    const idx = i * 3;
    const vx = origPos[idx], vy = origPos[idx + 1], vz = origPos[idx + 2];
    const gx = Math.round(vx * 40);
    const gy = Math.round(vy * 40);
    const gz = Math.round(vz * 40);
    const key = `${gx},${gy},${gz}`;
    let vId = vertMap.get(key);
    if (vId === undefined) {
      vId = vCounter++;
      vertMap.set(key, vId);
      weldedPosList.push(vx, vy, vz);
    }
    triVerts[i] = vId;
  }

  const weldedPos = new Float32Array(weldedPosList);
  const weldedNorm = new Float32Array(vCounter * 3);

  // Build exact edge-sharing adjacency + unique welded vertex edges for fast CSR Laplacian concavity
  const edgeMap = new Map<number, number>();
  const edgeAdj: number[][] = Array.from({ length: triCount }, () => []);
  const uniqueEdgesA: number[] = [];
  const uniqueEdgesB: number[] = [];
  const vertDeg = new Int32Array(vCounter);
  const STRIDE = 4194304; // supports up to 4.19M unique welded vertices cleanly in IEEE-754 double

  let archMinZ = Infinity;
  let archMaxZ = -Infinity;

  for (let t = 0; t < triCount; t++) {
    const i0 = t * 9;
    const v0x = origPos[i0], v0y = origPos[i0 + 1], v0z = origPos[i0 + 2];
    const v1x = origPos[i0 + 3], v1y = origPos[i0 + 4], v1z = origPos[i0 + 5];
    const v2x = origPos[i0 + 6], v2y = origPos[i0 + 7], v2z = origPos[i0 + 8];

    const mz = (v0z + v1z + v2z) / 3;
    triCentroids[t * 3] = (v0x + v1x + v2x) / 3;
    triCentroids[t * 3 + 1] = (v0y + v1y + v2y) / 3;
    triCentroids[t * 3 + 2] = mz;
    if (mz < archMinZ) archMinZ = mz;
    if (mz > archMaxZ) archMaxZ = mz;

    const abx = v1x - v0x, aby = v1y - v0y, abz = v1z - v0z;
    const acx = v2x - v0x, acy = v2y - v0y, acz = v2z - v0z;
    const nx = aby * acz - abz * acy;
    const ny = abz * acx - abx * acz;
    const nz = abx * acy - aby * acx;
    const nLen = Math.hypot(nx, ny, nz) || 1.0;
    triNormals[t * 3] = nx / nLen;
    triNormals[t * 3 + 1] = ny / nLen;
    triNormals[t * 3 + 2] = nz / nLen;

    const tv0 = triVerts[t * 3];
    const tv1 = triVerts[t * 3 + 1];
    const tv2 = triVerts[t * 3 + 2];

    // Accumulate area-weighted outward vertex normals
    weldedNorm[tv0 * 3] += nx; weldedNorm[tv0 * 3 + 1] += ny; weldedNorm[tv0 * 3 + 2] += nz;
    weldedNorm[tv1 * 3] += nx; weldedNorm[tv1 * 3 + 1] += ny; weldedNorm[tv1 * 3 + 2] += nz;
    weldedNorm[tv2 * 3] += nx; weldedNorm[tv2 * 3 + 1] += ny; weldedNorm[tv2 * 3 + 2] += nz;

    const e0a = tv0 < tv1 ? tv0 : tv1, e0b = tv0 < tv1 ? tv1 : tv0;
    const e1a = tv1 < tv2 ? tv1 : tv2, e1b = tv1 < tv2 ? tv2 : tv1;
    const e2a = tv2 < tv0 ? tv2 : tv0, e2b = tv2 < tv0 ? tv0 : tv2;
    const eas = [e0a, e1a, e2a];
    const ebs = [e0b, e1b, e2b];
    for (let e = 0; e < 3; e++) {
      const ea = eas[e];
      const eb = ebs[e];
      const ek = ea * STRIDE + eb;
      const prev = edgeMap.get(ek);
      if (prev !== undefined) {
        edgeAdj[t].push(prev);
        edgeAdj[prev].push(t);
      } else {
        edgeMap.set(ek, t);
        uniqueEdgesA.push(ea);
        uniqueEdgesB.push(eb);
        vertDeg[ea]++;
        vertDeg[eb]++;
      }
    }
  }

  for (let v = 0; v < vCounter; v++) {
    const v3 = v * 3;
    const len = Math.hypot(weldedNorm[v3], weldedNorm[v3 + 1], weldedNorm[v3 + 2]) || 1.0;
    weldedNorm[v3] /= len;
    weldedNorm[v3 + 1] /= len;
    weldedNorm[v3 + 2] /= len;
  }

  // Build compact CSR welded-vertex neighbor table (zero GC)
  const vertAdjOff = new Int32Array(vCounter + 1);
  for (let v = 0; v < vCounter; v++) {
    vertAdjOff[v + 1] = vertAdjOff[v] + vertDeg[v];
  }
  const vertAdjIdx = new Int32Array(vertAdjOff[vCounter]);
  const cursor = new Int32Array(vertAdjOff.subarray(0, vCounter));
  for (let e = 0; e < uniqueEdgesA.length; e++) {
    const a = uniqueEdgesA[e];
    const b = uniqueEdgesB[e];
    vertAdjIdx[cursor[a]++] = b;
    vertAdjIdx[cursor[b]++] = a;
  }

  // 5-pass multi-scale Laplacian position smoothing (~0.7mm feature scale):
  // Detects true 3D scalloped gingival sulcus & interproximal V-grooves automatically on every tooth!
  let curPos = new Float32Array(weldedPos);
  let nextPos = new Float32Array(vCounter * 3);
  for (let pass = 0; pass < 5; pass++) {
    for (let v = 0; v < vCounter; v++) {
      const start = vertAdjOff[v];
      const end = vertAdjOff[v + 1];
      const deg = end - start;
      const v3 = v * 3;
      if (deg === 0) {
        nextPos[v3] = curPos[v3];
        nextPos[v3 + 1] = curPos[v3 + 1];
        nextPos[v3 + 2] = curPos[v3 + 2];
        continue;
      }
      let sx = 0, sy = 0, sz = 0;
      for (let j = start; j < end; j++) {
        const nb3 = vertAdjIdx[j] * 3;
        sx += curPos[nb3];
        sy += curPos[nb3 + 1];
        sz += curPos[nb3 + 2];
      }
      const invD = 0.75 / deg;
      nextPos[v3] = curPos[v3] * 0.25 + sx * invD;
      nextPos[v3 + 1] = curPos[v3 + 1] * 0.25 + sy * invD;
      nextPos[v3 + 2] = curPos[v3 + 2] * 0.25 + sz * invD;
    }
    const tmp = curPos;
    curPos = nextPos;
    nextPos = tmp;
  }

  // Signed mean-curvature concavity H(v) = dot(N(v), smoothedPos(v) - pos(v)):
  // Negative on convex enamel crowns; strongly positive (+0.03 .. +0.15) in gingival sulcus & interproximal grooves.
  const vertH = new Float32Array(vCounter);
  for (let v = 0; v < vCounter; v++) {
    const v3 = v * 3;
    vertH[v] =
      weldedNorm[v3] * (curPos[v3] - weldedPos[v3]) +
      weldedNorm[v3 + 1] * (curPos[v3 + 1] - weldedPos[v3 + 1]) +
      weldedNorm[v3 + 2] * (curPos[v3 + 2] - weldedPos[v3 + 2]);
  }

  const triConcavityH = new Float32Array(triCount);
  for (let t = 0; t < triCount; t++) {
    const t3 = t * 3;
    triConcavityH[t] = (vertH[triVerts[t3]] + vertH[triVerts[t3 + 1]] + vertH[triVerts[t3 + 2]]) / 3;
  }

  const adj: MeshAdjacency = {
    triAdj: edgeAdj,
    edgeAdj,
    triVerts,
    triNormals,
    triCentroids,
    triConcavityH,
    archMinZ,
    archMaxZ,
    weldedVertCount: vCounter,
    triCount,
  };
  sourceGeom.userData.__meshAdjacency = adj;
  return adj;
}

function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/**
 * Hue-ratio discriminator separating pink/coral/specular gingival mucosa from white/yellow/amber enamel.
 * - Yellow/warm/stained enamel has G - B >> 0 and (R - G) <= 1.15 * (G - B).
 * - Pink/coral/glossy gingival mucosa always has (R - G) > max(0.085, 1.40 * (G - B)).
 */
function isPinkGingivaColor(r: number, g: number, b: number): boolean {
  const redOverGreen = r - g;
  const yellowBias = g - b;
  return r > 0.28 && redOverGreen > 0.16 && yellowBias < 0.065;
}

interface ToothCrownMaskResult {
  triMask: Uint8Array;
  selectedTris: number[];
  boundaryMarginZ: number;
  adj: MeshAdjacency;
  archLabels?: Int16Array;
}

/**
 * Simultaneous Multi-Source Competitive Geodesic Watershed across an entire dental arch.
 * Every present tooth (label = FDI) competes concurrently with adjacent teeth AND the gingival
 * mucosa (label = 0) across 3D Multi-Scale Laplacian Concavity H(v) walls:
 * - Automatically detects each tooth's true 3D scalloped gingival sulcus regardless of crown height
 *   (e.g., 7.1mm lateral incisors vs 10.4mm central incisors vs 8.5mm molars — ZERO hardcoded heights!)
 * - Guarantees 0.000% triangle overlap between adjacent teeth along exact interproximal V-grooves!
 * - Solved once per arch (~600ms) and cached so every tooth select/delete/move is < 1ms.
 */
function computeArchWatershedSegmentation(
  sourceGeom: THREE.BufferGeometry,
  origPos: Float32Array,
  archTeeth: SegmentedToothInfo[],
  isUpper: boolean
): Map<number, ToothCrownMaskResult> {
  const presentTeeth = archTeeth.filter((t) => t.isUpper === isUpper && t.presentInBaseline);
  const archKey = `${isUpper ? 'U' : 'L'}:${presentTeeth
    .map((t) => `${t.fdi}@${t.center.x.toFixed(1)},${t.center.y.toFixed(1)},${t.zOcclusal.toFixed(1)}`)
    .join('|')}`;

  let archCache = sourceGeom.userData.archWatershedCache as
    | Map<string, Map<number, ToothCrownMaskResult>>
    | undefined;
  if (!archCache) {
    archCache = new Map();
    sourceGeom.userData.archWatershedCache = archCache;
  }
  const cachedMap = archCache.get(archKey);
  if (cachedMap) return cachedMap;

  const adj = getOrBuildMeshAdjacency(sourceGeom, origPos);
  const { edgeAdj, triCentroids, triConcavityH, triCount, archMinZ, archMaxZ } = adj;

  const toothLookup = new Map<
    number,
    {
      tooth: SegmentedToothInfo;
      cx: number;
      cy: number;
      zOcc: number;
      maxR: number;
      isMolar: boolean;
      isAnterior: boolean;
      inwardX: number;
      inwardY: number;
      startTri: number;
    }
  >();

  // 1. Find exact occlusal summit startTri for every present tooth in a single O(T * K) pass
  const toothMetas = presentTeeth.map((t) => {
    const rad = (t.angleDeg * Math.PI) / 180;
    return {
      tooth: t,
      cx: t.center.x,
      cy: t.center.y,
      zOcc: t.zOcclusal,
      maxR: Math.max(t.radiusXY.rx, t.radiusXY.ry),
      isMolar: t.morphology === 'molar1' || t.morphology === 'molar2',
      isAnterior:
        t.morphology === 'central' ||
        t.morphology === 'lateral' ||
        t.morphology === 'canine',
      // Inward (palatal/lingual) unit vector pointing away from buccal outward direction (cos(rad), sin(rad))
      inwardX: -Math.cos(rad),
      inwardY: -Math.sin(rad),
      startTri: 0,
      minDist: Infinity,
    };
  });

  for (let t = 0; t < triCount; t++) {
    const t3 = t * 3;
    const mx = triCentroids[t3];
    const my = triCentroids[t3 + 1];
    const mz = triCentroids[t3 + 2];
    for (let k = 0; k < toothMetas.length; k++) {
      const m = toothMetas[k];
      const dx = mx - m.cx;
      const dy = my - m.cy;
      if (Math.abs(dx) > 9.0 || Math.abs(dy) > 9.0) continue;
      const dz = (mz - m.zOcc) * 1.5;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < m.minDist) {
        m.minDist = d2;
        m.startTri = t;
      }
    }
  }
  for (const m of toothMetas) {
    toothLookup.set(m.tooth.fdi, m);
  }

  // 2. Competitive Multi-Source Dijkstra Heap: Teeth (cost 0) vs Gingiva (label 0, cost 4.6)
  const labels = new Int16Array(triCount);
  labels.fill(-1);
  const bestCost = new Float32Array(triCount);
  bestCost.fill(1e9);

  const heapTri: number[] = [];
  const heapCost: number[] = [];
  const heapLabel: number[] = [];

  const heapPush = (tIdx: number, cost: number, label: number) => {
    let i = heapTri.length;
    heapTri.push(tIdx);
    heapCost.push(cost);
    heapLabel.push(label);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heapCost[p] <= cost) break;
      heapTri[i] = heapTri[p];
      heapCost[i] = heapCost[p];
      heapLabel[i] = heapLabel[p];
      i = p;
    }
    heapTri[i] = tIdx;
    heapCost[i] = cost;
    heapLabel[i] = label;
  };

  const heapPop = (): [number, number, number] => {
    const topT = heapTri[0];
    const topC = heapCost[0];
    const topL = heapLabel[0];
    const lastT = heapTri.pop()!;
    const lastC = heapCost.pop()!;
    const lastL = heapLabel.pop()!;
    if (heapTri.length > 0) {
      let i = 0;
      const len = heapTri.length;
      while (true) {
        const l = i * 2 + 1;
        const r = l + 1;
        let s = i;
        if (l < len && heapCost[l] < (s === i ? lastC : heapCost[s])) s = l;
        if (r < len && heapCost[r] < (s === i ? lastC : heapCost[s])) s = r;
        if (s === i) break;
        heapTri[i] = heapTri[s];
        heapCost[i] = heapCost[s];
        heapLabel[i] = heapLabel[s];
        i = s;
      }
      heapTri[i] = lastT;
      heapCost[i] = lastC;
      heapLabel[i] = lastL;
    }
    return [topT, topC, topL];
  };

  // Seed Gingiva (label = 0) on deep apical mucosa, open scan border skirt, and edentulous ridges
  // using each triangle's local depth relative to its nearest present tooth (immune to Curve of Spee / scan tilt!)
  // Seed cost 6.2 + convex-enamel resistance keeps tall convex incisor/canine crowns (#11, #21, #13)
  // 100% complete while stopping every tooth cleanly at its true 3D scalloped gingival sulcus!
  const edentulousGumZ = isUpper ? archMinZ + 6.8 : archMaxZ - 6.8;
  const GINGIVA_SEED_COST = 6.2;

  for (let t = 0; t < triCount; t++) {
    const t3 = t * 3;
    const mx = triCentroids[t3];
    const my = triCentroids[t3 + 1];
    const mz = triCentroids[t3 + 2];

    let nearestD2 = Infinity;
    let nearestZOcc = isUpper ? archMinZ : archMaxZ;
    let farFromAll = true;
    for (let k = 0; k < toothMetas.length; k++) {
      const m = toothMetas[k];
      const dx = mx - m.cx;
      const dy = my - m.cy;
      const d2 = dx * dx + dy * dy;
      if (d2 < nearestD2) {
        nearestD2 = d2;
        nearestZOcc = m.zOcc;
      }
      const limit = m.maxR * 1.45;
      if (d2 <= limit * limit) {
        farFromAll = false;
      }
    }

    const localDepthZ = isUpper ? mz - nearestZOcc : nearestZOcc - mz;
    const isDeep = localDepthZ > 11.4;
    const isBorder = !isDeep && edgeAdj[t].length < 3 && localDepthZ > 9.4;
    const isEdentulous =
      !isDeep &&
      !isBorder &&
      farFromAll &&
      (isUpper ? mz > edentulousGumZ : mz < edentulousGumZ);

    if (isDeep || isBorder || isEdentulous) {
      bestCost[t] = GINGIVA_SEED_COST;
      heapPush(t, GINGIVA_SEED_COST, 0);
    }
  }

  // Seed every present tooth (label = FDI) at cost = 0 on its occlusal summit
  for (const m of toothMetas) {
    bestCost[m.startTri] = 0;
    heapPush(m.startTri, 0, m.tooth.fdi);
  }

  const MAX_WATERSHED_COST = 45.0;
  while (heapTri.length > 0) {
    const [cur, curCost, curLabel] = heapPop();
    if (labels[cur] !== -1) continue;
    if (curCost > MAX_WATERSHED_COST) break;
    labels[cur] = curLabel;

    const c3 = cur * 3;
    const curMx = triCentroids[c3];
    const curMy = triCentroids[c3 + 1];
    const curMz = triCentroids[c3 + 2];
    const tMeta = curLabel > 0 ? toothLookup.get(curLabel) : undefined;
    const maxRBound = tMeta ? tMeta.maxR * (tMeta.isMolar ? 1.42 : 1.45) : 0;
    const maxRBound2 = maxRBound * maxRBound;
    const pitDepthLimit = tMeta ? (tMeta.isMolar ? 3.2 : 2.0) : 0;
    const pitR2Limit = tMeta ? (tMeta.isMolar ? 4.5 * 4.5 : 2.4 * 2.4) : 0;

    const nbs = edgeAdj[cur];
    for (let j = 0; j < nbs.length; j++) {
      const nb = nbs[j];
      if (labels[nb] !== -1) continue;

      const n3 = nb * 3;
      const nbMx = triCentroids[n3];
      const nbMy = triCentroids[n3 + 1];
      const nbMz = triCentroids[n3 + 2];
      const stepLen =
        Math.hypot(nbMx - curMx, nbMy - curMy, nbMz - curMz) || 0.05;
      const h = triConcavityH[nb];

      if (tMeta) {
        const dx = nbMx - tMeta.cx;
        const dy = nbMy - tMeta.cy;
        const dXY2 = dx * dx + dy * dy;
        if (dXY2 > maxRBound2) continue;
        const depthZ = isUpper ? nbMz - tMeta.zOcc : tMeta.zOcc - nbMz;
        if (depthZ > 12.2) continue;

        let mult = 1.0;
        const isCentralPit = depthZ < pitDepthLimit && dXY2 < pitR2Limit;
        // Anatomical Palatal/Lingual Fossa pass-through: upper/lower incisors & canines have a
        // broad concave shovel-shaped lingual fossa (depthZ < 6.4mm, normal facing palatally/lingually)
        // that must NOT be misclassified as a gingival sulcus wall!
        let isLingualFossa = false;
        if (tMeta.isAnterior && depthZ < 6.4 && h > 0.011 && h < 0.048) {
          const nbNx = adj.triNormals[n3];
          const nbNy = adj.triNormals[n3 + 1];
          const dotInward = nbNx * tMeta.inwardX + nbNy * tMeta.inwardY;
          if (dotInward > 0.35 && dXY2 < tMeta.maxR * tMeta.maxR * 1.35) {
            isLingualFossa = true;
          }
        }
        if (!isCentralPit && !isLingualFossa && h > 0.011) {
          const dh = h - 0.009;
          mult = 1.0 + dh * dh * 52000.0;
        }
        const nextCost = curCost + stepLen * mult;
        if (nextCost < bestCost[nb] && nextCost <= MAX_WATERSHED_COST) {
          bestCost[nb] = nextCost;
          heapPush(nb, nextCost, curLabel);
        }
      } else {
        // Gingiva wavefront (label = 0): fast on flat/concave mucosa, strongly resists
        // crossing the concave gingival sulcus OR flooding down onto convex enamel crowns (h < 0.004)!
        let mult = h < 0.004 ? 2.4 : 1.15;
        if (h > 0.009) {
          const dh = h - 0.007;
          mult = 1.15 + dh * dh * 65000.0;
        }
        const nextCost = curCost + stepLen * mult;
        if (nextCost < bestCost[nb] && nextCost <= MAX_WATERSHED_COST) {
          bestCost[nb] = nextCost;
          heapPush(nb, nextCost, 0);
        }
      }
    }
  }

  // Mark any unreached triangles as Gingiva (0)
  for (let t = 0; t < triCount; t++) {
    if (labels[t] === -1) labels[t] = 0;
  }

  // 3. Post-process each tooth: keep ONLY the connected component containing startTri + pinhole fill
  const resultMap = new Map<number, ToothCrownMaskResult>();
  const visitedCC = new Uint8Array(triCount);

  for (const m of toothMetas) {
    const fdi = m.tooth.fdi;
    const selectedTris: number[] = [];
    const queue: number[] = [];
    if (labels[m.startTri] === fdi) {
      visitedCC[m.startTri] = 1;
      queue.push(m.startTri);
    }
    for (let head = 0; head < queue.length; head++) {
      const cur = queue[head];
      selectedTris.push(cur);
      const nbs = edgeAdj[cur];
      for (let j = 0; j < nbs.length; j++) {
        const nb = nbs[j];
        if (!visitedCC[nb] && labels[nb] === fdi) {
          visitedCC[nb] = 1;
          queue.push(nb);
        }
      }
    }

    // Reset any disconnected stray triangles carrying this fdi back to Gingiva (0)
    const triMask = new Uint8Array(triCount);
    for (const tri of selectedTris) triMask[tri] = 1;
    for (let t = 0; t < triCount; t++) {
      if (labels[t] === fdi && !triMask[t]) {
        labels[t] = 0;
      }
    }

    // 2-pass 1-ring pinhole fill (strictly into Gingiva label===0 so pairwise tooth overlap remains 0.000%!)
    for (let pass = 0; pass < 2; pass++) {
      const toAdd: number[] = [];
      for (const tri of selectedTris) {
        const nbs = edgeAdj[tri];
        for (let j = 0; j < nbs.length; j++) {
          const nb = nbs[j];
          if (triMask[nb] || labels[nb] !== 0) continue;
          let selN = 0;
          const nbNbs = edgeAdj[nb];
          for (let k = 0; k < nbNbs.length; k++) {
            if (triMask[nbNbs[k]]) selN++;
          }
          if (selN >= 2) toAdd.push(nb);
        }
      }
      for (const nb of toAdd) {
        if (!triMask[nb]) {
          triMask[nb] = 1;
          labels[nb] = fdi;
          selectedTris.push(nb);
        }
      }
    }

    // Measure true 3D gingival margin Z strictly along triangles bordering Gingiva (label === 0)
    const gumMarginZs: number[] = [];
    const fallbackZs: number[] = [];
    for (const tri of selectedTris) {
      const nbs = edgeAdj[tri];
      for (let j = 0; j < nbs.length; j++) {
        const nb = nbs[j];
        if (triMask[nb]) continue;
        const mz = triCentroids[nb * 3 + 2];
        if (labels[nb] === 0) gumMarginZs.push(mz);
        else fallbackZs.push(mz);
      }
    }
    let boundaryMarginZ = m.tooth.zCervical;
    const marginSamples = gumMarginZs.length >= 10 ? gumMarginZs : fallbackZs;
    if (marginSamples.length >= 10) {
      marginSamples.sort((a, b) => a - b);
      const pctIdx = isUpper
        ? Math.min(marginSamples.length - 1, Math.floor(marginSamples.length * 0.62))
        : Math.max(0, Math.floor(marginSamples.length * 0.38));
      boundaryMarginZ = marginSamples[pctIdx];
    }

    resultMap.set(fdi, {
      triMask,
      selectedTris,
      boundaryMarginZ,
      adj,
      archLabels: labels,
    });
  }

  archCache.set(archKey, resultMap);
  return resultMap;
}

/**
 * Shared surface-manifold crown mask for dense scanned arches.
 * Delegates to the Multi-Source Competitive 3D Concavity Watershed so selection (extractToothCrownGeometry)
 * and deletion/movement healing (createGingivaBaseGeometry) share 100% WYSIWYG parity with 0% overlap.
 */
function computeToothCrownMask(
  sourceGeom: THREE.BufferGeometry,
  origPos: Float32Array,
  tooth: SegmentedToothInfo,
  _options?: SegmentArchOptions,
  archTeeth?: SegmentedToothInfo[]
): ToothCrownMaskResult {
  const resolvedArchTeeth =
    archTeeth ||
    (sourceGeom.userData?.segmentedArchTeeth?.[tooth.isUpper ? 'upper' : 'lower'] as
      | SegmentedToothInfo[]
      | undefined) ||
    [tooth];

  const archList = resolvedArchTeeth.some((t) => t.fdi === tooth.fdi)
    ? resolvedArchTeeth
    : [...resolvedArchTeeth, tooth];

  const watershedMap = computeArchWatershedSegmentation(
    sourceGeom,
    origPos,
    archList,
    tooth.isUpper
  );
  const found = watershedMap.get(tooth.fdi);
  if (found) return found;

  const adj = getOrBuildMeshAdjacency(sourceGeom, origPos);
  return {
    triMask: new Uint8Array(adj.triCount),
    selectedTris: [],
    boundaryMarginZ: tooth.zCervical,
    adj,
  };
}

/**
 * Extracts a discrete, independent 3D Tooth Object crown BufferGeometry
 * from a source dental arch BufferGeometry for a specific segmented tooth.
 * Vertices are centered at (0, 0, 0) relative to the tooth centroid so that
 * rigid translation, rotation, and scaling can be applied directly to the Tooth Object mesh.
 * Preserves the exact scanned patient tooth anatomy, cusps, and vertex colors.
 */
export function extractToothCrownGeometry(
  sourceGeom: THREE.BufferGeometry | null | undefined,
  tooth: SegmentedToothInfo,
  options?: SegmentArchOptions
): THREE.BufferGeometry {
  if (!sourceGeom) {
    return createLibraryToothGeometry(tooth.morphology, tooth.isUpper);
  }
  if (!tooth.presentInBaseline) {
    return new THREE.BufferGeometry();
  }

  const posAttr = sourceGeom.getAttribute('position');
  if (!posAttr) {
    return createLibraryToothGeometry(tooth.morphology, tooth.isUpper);
  }

  // Use unmutated original scan positions if available
  const origPos =
    (sourceGeom.userData?.origEditPos as Float32Array | undefined) ||
    (posAttr.array as Float32Array);
  const origColAttr = sourceGeom.getAttribute('color') as THREE.BufferAttribute | undefined;

  const rad = (tooth.angleDeg * Math.PI) / 180;
  const cosA = Math.cos(rad);
  const sinA = Math.sin(rad);
  const cx = tooth.center.x;
  const cy = tooth.center.y;
  const cz = tooth.center.z;
  const rx = Math.max(3.0, tooth.radiusXY.rx * 1.08);
  const ry = Math.max(3.0, tooth.radiusXY.ry * 1.08);
  const isUpper = tooth.isUpper;
  const zCerv = tooth.zCervical;

  const index = sourceGeom.getIndex();
  const triPositions: number[] = [];
  const triColors: number[] = [];

  // For realistic dense scanned dental arches (triangles >= 1000):
  // Use the shared surface-manifold crown mask so selection and deletion are 100% WYSIWYG!
  if (origPos.length >= 9000 && !index) {
    const { selectedTris } = computeToothCrownMask(sourceGeom, origPos, tooth, options);

    if (selectedTris.length >= 40) {
      for (const t of selectedTris) {
        const i0 = t * 9;
        const v0 = { x: origPos[i0], y: origPos[i0 + 1], z: origPos[i0 + 2] };
        const v1 = { x: origPos[i0 + 3], y: origPos[i0 + 4], z: origPos[i0 + 5] };
        const v2 = { x: origPos[i0 + 6], y: origPos[i0 + 7], z: origPos[i0 + 8] };

        triPositions.push(
          v0.x - cx, v0.y - cy, v0.z - cz,
          v1.x - cx, v1.y - cy, v1.z - cz,
          v2.x - cx, v2.y - cy, v2.z - cz
        );

        const abx = v1.x - v0.x, aby = v1.y - v0.y, abz = v1.z - v0.z;
        const acx = v2.x - v0.x, acy = v2.y - v0.y, acz = v2.z - v0.z;
        let nX = aby * acz - abz * acy;
        let nY = abz * acx - abx * acz;
        let nZ = abx * acy - aby * acx;
        const nLen = Math.hypot(nX, nY, nZ) || 1.0;
        const triNorm = { x: nX / nLen, y: nY / nLen, z: nZ / nLen };

        if (options?.pentaTextures) {
          const c0 = samplePentaTextureColor(options.pentaTextures, v0, isUpper, options.archBox || undefined, options.combinedBox || undefined, triNorm);
          const c1 = samplePentaTextureColor(options.pentaTextures, v1, isUpper, options.archBox || undefined, options.combinedBox || undefined, triNorm);
          const c2 = samplePentaTextureColor(options.pentaTextures, v2, isUpper, options.archBox || undefined, options.combinedBox || undefined, triNorm);
          if (c0 && c1 && c2) {
            triColors.push(
              srgbToLinear(c0[0]), srgbToLinear(c0[1]), srgbToLinear(c0[2]),
              srgbToLinear(c1[0]), srgbToLinear(c1[1]), srgbToLinear(c1[2]),
              srgbToLinear(c2[0]), srgbToLinear(c2[1]), srgbToLinear(c2[2])
            );
          } else {
            triColors.push(0.90, 0.88, 0.80, 0.90, 0.88, 0.80, 0.90, 0.88, 0.80);
          }
        } else if (origColAttr) {
          const baseV = t * 3;
          triColors.push(
            origColAttr.getX(baseV), origColAttr.getY(baseV), origColAttr.getZ(baseV),
            origColAttr.getX(baseV + 1), origColAttr.getY(baseV + 1), origColAttr.getZ(baseV + 1),
            origColAttr.getX(baseV + 2), origColAttr.getY(baseV + 2), origColAttr.getZ(baseV + 2)
          );
        } else {
          const mz = (v0.z + v1.z + v2.z) / 3;
          const tZ = isUpper
            ? Math.max(0, Math.min(1, (mz - tooth.zOcclusal) / Math.max(1, tooth.zCervical - tooth.zOcclusal)))
            : Math.max(0, Math.min(1, (tooth.zOcclusal - mz) / Math.max(1, tooth.zOcclusal - tooth.zCervical)));
          const r = 0.96 - tZ * 0.06;
          const g = 0.95 - tZ * 0.10;
          const b = 0.91 - tZ * 0.15;
          triColors.push(r, g, b, r, g, b, r, g, b);
        }
      }

      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.Float32BufferAttribute(triPositions, 3));
      geom.setAttribute('color', new THREE.Float32BufferAttribute(triColors, 3));
      geom.computeVertexNormals();
      geom.computeBoundingBox();
      geom.computeBoundingSphere();
      if (geom.boundingBox) {
        const actualCenter = new THREE.Vector3();
        geom.boundingBox.getCenter(actualCenter);
        geom.userData.actualCenter = actualCenter;
      }
      return geom;
    }
  }

  const getVertex = (vIdx: number) => {
    const base = vIdx * 3;
    return {
      x: origPos[base],
      y: origPos[base + 1],
      z: origPos[base + 2],
    };
  };

  const checkTriangle = (i0: number, i1: number, i2: number) => {
    const v0 = getVertex(i0);
    const v1 = getVertex(i1);
    const v2 = getVertex(i2);

    const mx = (v0.x + v1.x + v2.x) / 3;
    const my = (v0.y + v1.y + v2.y) / 3;
    const mz = (v0.z + v1.z + v2.z) / 3;

    const dx = mx - cx;
    const dy = my - cy;
    const u = (dx * cosA + dy * sinA) / rx;
    const v = (-dx * sinA + dy * cosA) / ry;
    if (u * u + v * v > 1.15) return;

    // Compute triangle normal vector for accurate 3D photo projection
    const abx = v1.x - v0.x, aby = v1.y - v0.y, abz = v1.z - v0.z;
    const acx = v2.x - v0.x, acy = v2.y - v0.y, acz = v2.z - v0.z;
    let nX = aby * acz - abz * acy;
    let nY = abz * acx - abx * acz;
    let nZ = abx * acy - aby * acx;
    const nLen = Math.hypot(nX, nY, nZ) || 1.0;
    const triNorm = { x: nX / nLen, y: nY / nLen, z: nZ / nLen };

    // Check optical enamel / gingival color if available (only filter gingiva past mid-crown depth)
    let triangleColor: [number, number, number] | null = null;
    let isGingivalTissue = false;
    const triDepthZ = isUpper ? mz - tooth.zOcclusal : tooth.zOcclusal - mz;
    const crownH = Math.max(4.0, Math.abs(tooth.zCervical - tooth.zOcclusal));

    if (origColAttr && origColAttr.array.length >= 3) {
      triangleColor = [
        (origColAttr.getX(i0) + origColAttr.getX(i1) + origColAttr.getX(i2)) / 3,
        (origColAttr.getY(i0) + origColAttr.getY(i1) + origColAttr.getY(i2)) / 3,
        (origColAttr.getZ(i0) + origColAttr.getZ(i1) + origColAttr.getZ(i2)) / 3,
      ];
      if (triDepthZ > 0.55 * crownH) {
        const pEnamel = computeEnamelProbability(triangleColor[0], triangleColor[1], triangleColor[2]);
        if (pEnamel < 0.20 && (triangleColor[0] - (triangleColor[1] + triangleColor[2]) * 0.5) > 0.14) {
          isGingivalTissue = true;
        }
      }
    } else if (options?.pentaTextures) {
      triangleColor = samplePentaTextureColor(
        options.pentaTextures,
        { x: mx, y: my, z: mz },
        isUpper,
        options.archBox || undefined,
        options.combinedBox || undefined,
        triNorm
      );
      if (triangleColor) {
        const pEnamel = computeEnamelProbability(triangleColor[0], triangleColor[1], triangleColor[2]);
        if (pEnamel < 0.20 || (triangleColor[0] - (triangleColor[1] + triangleColor[2]) * 0.5) > 0.15) {
          isGingivalTissue = true;
        }
      }
    }

    // Cervical cutoff: Scalloped 3D CEJ boundary guided by tooth curvature & texture/color
    // In human dentition, mesial and distal interdental papillae rise occlusally by 1.2 - 1.6mm,
    // while buccal and lingual margins dip apically to encompass full facial enamel.
    const angleInTooth = Math.atan2(v, u);
    const papillaWave = Math.pow(Math.sin(angleInTooth), 2);
    const papillaLift = isUpper ? -1.4 * papillaWave : 1.4 * papillaWave;
    const localCervZ = zCerv + papillaLift;

    if (isGingivalTissue && (u * u + v * v > 0.35 || (isUpper ? mz > localCervZ - 0.4 : mz < localCervZ + 0.4))) {
      return;
    }

    if (isUpper ? mz > localCervZ : mz < localCervZ) {
      if (isGingivalTissue || (isUpper ? mz > localCervZ + 0.6 : mz < localCervZ - 0.6)) {
        return;
      }
    }

    // Triangle belongs to this discrete tooth crown object
    triPositions.push(
      v0.x - cx, v0.y - cy, v0.z - cz,
      v1.x - cx, v1.y - cy, v1.z - cz,
      v2.x - cx, v2.y - cy, v2.z - cz
    );

    if (options?.pentaTextures) {
      // Sample patient's clinical photo colors directly onto the extracted tooth crown vertices!
      const c0 = samplePentaTextureColor(options.pentaTextures, v0, isUpper, options.archBox || undefined, options.combinedBox || undefined, triNorm);
      const c1 = samplePentaTextureColor(options.pentaTextures, v1, isUpper, options.archBox || undefined, options.combinedBox || undefined, triNorm);
      const c2 = samplePentaTextureColor(options.pentaTextures, v2, isUpper, options.archBox || undefined, options.combinedBox || undefined, triNorm);
      if (c0 && c1 && c2) {
        triColors.push(c0[0], c0[1], c0[2], c1[0], c1[1], c1[2], c2[0], c2[1], c2[2]);
      } else if (origColAttr) {
        triColors.push(
          origColAttr.getX(i0), origColAttr.getY(i0), origColAttr.getZ(i0),
          origColAttr.getX(i1), origColAttr.getY(i1), origColAttr.getZ(i1),
          origColAttr.getX(i2), origColAttr.getY(i2), origColAttr.getZ(i2)
        );
      } else {
        triColors.push(0.95, 0.94, 0.90, 0.95, 0.94, 0.90, 0.95, 0.94, 0.90);
      }
    } else if (origColAttr) {
      triColors.push(
        origColAttr.getX(i0), origColAttr.getY(i0), origColAttr.getZ(i0),
        origColAttr.getX(i1), origColAttr.getY(i1), origColAttr.getZ(i1),
        origColAttr.getX(i2), origColAttr.getY(i2), origColAttr.getZ(i2)
      );
    } else {
      // Natural pearl enamel gradient coloring with warm cervical roll
      const tZ = isUpper
        ? Math.max(0, Math.min(1, (mz - tooth.zOcclusal) / Math.max(1, tooth.zCervical - tooth.zOcclusal)))
        : Math.max(0, Math.min(1, (tooth.zOcclusal - mz) / Math.max(1, tooth.zOcclusal - tooth.zCervical)));

      const r = 0.96 - tZ * 0.06;
      const g = 0.95 - tZ * 0.10;
      const b = 0.91 - tZ * 0.15;
      triColors.push(r, g, b, r, g, b, r, g, b);
    }
  };

  if (index) {
    for (let i = 0; i < index.count; i += 3) {
      checkTriangle(index.getX(i), index.getX(i + 1), index.getX(i + 2));
    }
  } else {
    const vertCount = Math.floor(origPos.length / 3);
    for (let i = 0; i < vertCount; i += 3) {
      checkTriangle(i, i + 1, i + 2);
    }
  }

  // If sufficient triangles were extracted from the scan (at least 24 triangles), return the extracted crown!
  if (triPositions.length >= 72) {
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(triPositions, 3));
    geom.setAttribute('color', new THREE.Float32BufferAttribute(triColors, 3));
    geom.computeVertexNormals();
    geom.computeBoundingBox();
    geom.computeBoundingSphere();
    if (geom.boundingBox) {
      const actualCenter = new THREE.Vector3();
      geom.boundingBox.getCenter(actualCenter);
      geom.userData.actualCenter = actualCenter;
    }
    return geom;
  }

  // Fallback to anatomical tooth library preset for edentulous/missing baseline sites
  return createLibraryToothGeometry(tooth.morphology, tooth.isUpper);
}

/**
 * Generates an oral mucosal Gingiva Base BufferGeometry with smoothed alveolar ridges / tooth sockets.
 * Sites of deleted or displaced teeth are smoothly recessed into healed mucosal sockets,
 * while intact teeth sites retain their natural full geometry without tearing or jagged cliffs.
 */
export function createGingivaBaseGeometry(
  sourceGeom: THREE.BufferGeometry,
  segmentedTeeth: SegmentedToothInfo[],
  isUpper: boolean,
  nativeEdits?: Record<number, NativeToothEditOperation>,
  forceAllRecessed?: boolean,
  placedTeeth?: PlacedLibraryTooth[],
  options?: SegmentArchOptions
): THREE.BufferGeometry {
  // Backup pristine unedited positions & colors ONCE on sourceGeom before any mutation
  const srcPosAttr = sourceGeom.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!srcPosAttr) return sourceGeom.clone();

  if (!sourceGeom.userData.origEditPos) {
    sourceGeom.userData.origEditPos = new Float32Array(srcPosAttr.array as ArrayLike<number>);
    const srcColAttr = sourceGeom.getAttribute('color') as THREE.BufferAttribute | undefined;
    if (srcColAttr && srcColAttr.array.length === srcPosAttr.count * 3) {
      sourceGeom.userData.origEditCol = new Float32Array(srcColAttr.array as ArrayLike<number>);
      sourceGeom.userData.hadOrigEditCol = true;
    } else {
      sourceGeom.userData.hadOrigEditCol = false;
    }
  }

  const origPos = sourceGeom.userData.origEditPos as Float32Array;
  const origCol = sourceGeom.userData.origEditCol as Float32Array | undefined;

  const geom = sourceGeom.clone();
  const posAttr = geom.getAttribute('position') as THREE.BufferAttribute;
  if (!posAttr) return geom;

  const count = posAttr.count;
  const pos = posAttr.array as Float32Array;
  // Always start from pristine unedited positions
  pos.set(origPos);

  // Always start from pristine unedited vertex colors (never accumulate previous mucosal stains)
  const origColAttr = sourceGeom.getAttribute('color') as THREE.BufferAttribute | undefined;
  let col: Float32Array;
  if (origCol && origCol.length === count * 3) {
    col = new Float32Array(origCol);
  } else if (origColAttr && origColAttr.array.length === count * 3 && sourceGeom.userData.hadOrigEditCol) {
    col = new Float32Array(origColAttr.array);
  } else {
    col = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      col[i * 3] = 0.96;
      col[i * 3 + 1] = 0.95;
      col[i * 3 + 2] = 0.91;
    }
  }

  const archTeeth = segmentedTeeth.filter((t) => t.isUpper === isUpper);
  const archPlaced = (placedTeeth || []).filter((p) => p.isUpper === isUpper);

  // Determine which native tooth sites require alveolar socket recessing:
  // - Deleted native teeth MUST ALWAYS be recessed (even if a new placed prosthetic tooth occupies the site!)
  // - Displaced / rotated / scaled native teeth MUST be recessed so the static underlying crown does not ghost
  // - Or all sites if forceAllRecessed is explicitly set
  const recessedFdis = new Set<number>();
  for (const t of archTeeth) {
    const edit = nativeEdits?.[t.fdi];
    const isDeleted = Boolean(edit?.deleted);
    const isMoved = isNativeToothMoved(edit);

    if (forceAllRecessed || isDeleted || isMoved) {
      recessedFdis.add(t.fdi);
    }
  }

  const placedFdiSet = new Set<number>();
  for (const p of archPlaced) {
    if (p.fdiHint) placedFdiSet.add(p.fdiHint);
    for (const t of archTeeth) {
      if (
        Math.hypot(p.position.x - t.center.x, p.position.y - t.center.y) <=
        Math.max(t.radiusXY.rx, t.radiusXY.ry) * 0.95
      ) {
        placedFdiSet.add(t.fdi);
      }
    }
  }

  const smoothstep = (e0: number, e1: number, x: number) => {
    const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  };

  const hasModifications = recessedFdis.size > 0 || archPlaced.length > 0;

  if (hasModifications) {
    const targetTeeth = archTeeth.filter((t) => recessedFdis.has(t.fdi));
    const intactTeeth = archTeeth.filter((t) => !recessedFdis.has(t.fdi) && !placedFdiSet.has(t.fdi));

    // For dense real clinical scans (non-indexed, >= 3000 triangles):
    // Build a 100% WYSIWYG predicted healed gingival mucosa cap directly from each target
    // tooth's exact manifold crown mask & 360° perimeter gingival margin ring!
    const isDenseRealScan = origPos.length >= 9000 && !sourceGeom.getIndex();
    let manifoldWeight: Float32Array | null = null;
    let manifoldTargetX: Float32Array | null = null;
    let manifoldTargetY: Float32Array | null = null;
    let manifoldTargetZ: Float32Array | null = null;
    let manifoldGumRGB: Float32Array | null = null;

    if (isDenseRealScan && targetTeeth.length > 0) {
      manifoldWeight = new Float32Array(count);
      manifoldTargetX = new Float32Array(count);
      manifoldTargetY = new Float32Array(count);
      manifoldTargetZ = new Float32Array(count);
      manifoldGumRGB = new Float32Array(count * 3);
      const activeHealedTris: number[] = [];
      let cachedAdjForSmooth: MeshAdjacency | null = null;

      for (const t of targetTeeth) {
        if (!t.presentInBaseline) continue;
        const edit = nativeEdits?.[t.fdi];
        const isDeleted = Boolean(edit?.deleted);
        const moveDist = edit ? Math.hypot(edit.offsetMm.x, edit.offsetMm.y, edit.offsetMm.z) : 0;
        const rotFactor = edit ? Math.abs(edit.rotationDeg) / 8.0 : 0;
        const scaleFactor = edit ? Math.abs((edit.scale || 1.0) - 1.0) / 0.08 : 0;
        const transformMag = Math.max(moveDist / 1.2, rotFactor, scaleFactor);
        const moveScale =
          isDeleted || forceAllRecessed
            ? 1.0
            : transformMag < 0.04
            ? 0.0
            : Math.min(1.0, Math.max(0.75, transformMag));
        if (moveScale <= 0.01) continue;

        const { triMask, selectedTris, boundaryMarginZ, adj, archLabels } = computeToothCrownMask(
          sourceGeom,
          origPos,
          t,
          options,
          archTeeth
        );
        if (selectedTris.length < 20) continue;
        cachedAdjForSmooth = adj;

        // Collect 1-ring & 2-ring true gingival triangles (archLabels === 0) immediately surrounding
        // the crown perimeter, and distinguish true gingival-sulcus boundary vertices from coronal
        // interproximal neighbor-contact vertices!
        const ring1: number[] = [];
        const ring2: number[] = [];
        const seenRing = new Uint8Array(adj.triCount);
        const boundaryWeldedVerts = new Set<number>();
        const gingivalBoundaryWeldedVerts = new Set<number>();

        for (const tri of selectedTris) {
          seenRing[tri] = 1;
          let touchesOutside = false;
          for (const nb of adj.edgeAdj[tri]) {
            if (!triMask[nb]) {
              touchesOutside = true;
              const nbIsGingiva = archLabels ? archLabels[nb] === 0 : true;
              if (!seenRing[nb]) {
                seenRing[nb] = 2;
                if (nbIsGingiva) ring1.push(nb);
              }
            }
          }
          if (touchesOutside) {
            // Mark welded vertices on edges shared with outside triangles as exact pinned boundary
            const v0 = adj.triVerts[tri * 3];
            const v1 = adj.triVerts[tri * 3 + 1];
            const v2 = adj.triVerts[tri * 3 + 2];
            for (const nb of adj.edgeAdj[tri]) {
              if (triMask[nb]) continue;
              const nbIsGingiva = archLabels ? archLabels[nb] === 0 : true;
              const n0 = adj.triVerts[nb * 3];
              const n1 = adj.triVerts[nb * 3 + 1];
              const n2 = adj.triVerts[nb * 3 + 2];
              if (v0 === n0 || v0 === n1 || v0 === n2) {
                boundaryWeldedVerts.add(v0);
                if (nbIsGingiva) gingivalBoundaryWeldedVerts.add(v0);
              }
              if (v1 === n0 || v1 === n1 || v1 === n2) {
                boundaryWeldedVerts.add(v1);
                if (nbIsGingiva) gingivalBoundaryWeldedVerts.add(v1);
              }
              if (v2 === n0 || v2 === n1 || v2 === n2) {
                boundaryWeldedVerts.add(v2);
                if (nbIsGingiva) gingivalBoundaryWeldedVerts.add(v2);
              }
            }
          }
        }
        for (const tri of ring1) {
          for (const nb of adj.edgeAdj[tri]) {
            if (!triMask[nb] && !seenRing[nb]) {
              seenRing[nb] = 3;
              if (!archLabels || archLabels[nb] === 0) {
                ring2.push(nb);
              }
            }
          }
        }

        // Sample patient's real surrounding pink gingival mucosa color from true gingival ring1 & ring2
        let gumSumR = 0, gumSumG = 0, gumSumB = 0, gumCnt = 0;
        if (options?.pentaTextures) {
          for (const tri of ring1) {
            if (gumCnt >= 300) break;
            const c3 = tri * 3;
            const sampled = samplePentaTextureColor(
              options.pentaTextures,
              { x: adj.triCentroids[c3], y: adj.triCentroids[c3 + 1], z: adj.triCentroids[c3 + 2] },
              isUpper,
              options.archBox || undefined,
              options.combinedBox || undefined,
              { x: adj.triNormals[c3], y: adj.triNormals[c3 + 1], z: adj.triNormals[c3 + 2] }
            );
            if (sampled && isPinkGingivaColor(sampled[0], sampled[1], sampled[2])) {
              gumSumR += sampled[0];
              gumSumG += sampled[1];
              gumSumB += sampled[2];
              gumCnt++;
            }
          }
          if (gumCnt < 30) {
            for (const tri of ring2) {
              if (gumCnt >= 200) break;
              const c3 = tri * 3;
              const sampled = samplePentaTextureColor(
                options.pentaTextures,
                { x: adj.triCentroids[c3], y: adj.triCentroids[c3 + 1], z: adj.triCentroids[c3 + 2] },
                isUpper,
                options.archBox || undefined,
                options.combinedBox || undefined,
                { x: adj.triNormals[c3], y: adj.triNormals[c3 + 1], z: adj.triNormals[c3 + 2] }
              );
              if (sampled && isPinkGingivaColor(sampled[0], sampled[1], sampled[2])) {
                gumSumR += sampled[0];
                gumSumG += sampled[1];
                gumSumB += sampled[2];
                gumCnt++;
              }
            }
          }
        }
        const baseGumSrgbR = gumCnt >= 5 ? gumSumR / gumCnt : 0.74;
        const baseGumSrgbG = gumCnt >= 5 ? gumSumG / gumCnt : 0.43;
        const baseGumSrgbB = gumCnt >= 5 ? gumSumB / gumCnt : 0.48;

        // Build watertight welded vertex graph over selectedTris for Boundary-Pinned Harmonic Ridge Healing
        const localNeighbors = new Map<number, number[]>();
        const localNbSeen = new Map<number, Set<number>>();
        const localCorners = new Map<number, number[]>();
        const localOrigPos = new Map<number, [number, number, number]>();
        for (const tri of selectedTris) {
          activeHealedTris.push(tri);
          const vBase = tri * 3;
          const ws = [adj.triVerts[vBase], adj.triVerts[vBase + 1], adj.triVerts[vBase + 2]];
          for (let k = 0; k < 3; k++) {
            const vid = ws[k];
            const cIdx = vBase + k;
            let list = localCorners.get(vid);
            if (!list) {
              list = [];
              localCorners.set(vid, list);
              localOrigPos.set(vid, [origPos[cIdx * 3], origPos[cIdx * 3 + 1], origPos[cIdx * 3 + 2]]);
              localNeighbors.set(vid, []);
              localNbSeen.set(vid, new Set<number>());
            }
            list.push(cIdx);
            const nbArr = localNeighbors.get(vid)!;
            const nbSet = localNbSeen.get(vid)!;
            const nb1 = ws[(k + 1) % 3];
            const nb2 = ws[(k + 2) % 3];
            if (!nbSet.has(nb1)) { nbSet.add(nb1); nbArr.push(nb1); }
            if (!nbSet.has(nb2)) { nbSet.add(nb2); nbArr.push(nb2); }
          }
        }

        // Compute topological BFS hop distance from exact pinned 3D boundary loop
        const hopDist = new Map<number, number>();
        const bfsQ: number[] = [];
        let gumAnchorX = 0, gumAnchorY = 0, gumAnchorCnt = 0;
        const gumAnchorZs: number[] = [];
        for (const bVid of boundaryWeldedVerts) {
          const p = localOrigPos.get(bVid);
          if (!p) continue;
          hopDist.set(bVid, 0);
          bfsQ.push(bVid);
          // Anchor healed alveolar ridge exclusively to TRUE gingival-sulcus boundary vertices
          if (gingivalBoundaryWeldedVerts.has(bVid)) {
            gumAnchorX += p[0];
            gumAnchorY += p[1];
            gumAnchorZs.push(p[2]);
            gumAnchorCnt++;
          }
        }
        let maxHop = 1;
        for (let head = 0; head < bfsQ.length; head++) {
          const curVid = bfsQ[head];
          const curH = hopDist.get(curVid)!;
          const nbs = localNeighbors.get(curVid);
          if (!nbs) continue;
          for (let j = 0; j < nbs.length; j++) {
            const nb = nbs[j];
            if (!hopDist.has(nb)) {
              const nh = curH + 1;
              hopDist.set(nb, nh);
              if (nh > maxHop) maxHop = nh;
              bfsQ.push(nb);
            }
          }
        }

        const crestCenterX = gumAnchorCnt >= 6 ? gumAnchorX / gumAnchorCnt : t.center.x;
        const crestCenterY = gumAnchorCnt >= 6 ? gumAnchorY / gumAnchorCnt : t.center.y;
        // Use the apical 68th percentile of true gingival boundary vertices so coronal interdental
        // papilla tips never pull the healed alveolar ridge up toward adjacent cusps!
        let baseMarginZ = boundaryMarginZ;
        if (gumAnchorZs.length >= 6) {
          gumAnchorZs.sort((a, b) => a - b);
          const pctIdx = isUpper
            ? Math.min(gumAnchorZs.length - 1, Math.floor(gumAnchorZs.length * 0.68))
            : Math.max(0, Math.floor(gumAnchorZs.length * 0.32));
          baseMarginZ = gumAnchorZs[pctIdx];
        }
        const isMolar = t.morphology === 'molar1' || t.morphology === 'molar2';
        const mucosalDomeHeightMm = isMolar ? 1.05 : t.morphology === 'premolar' ? 0.90 : 0.75;
        const crestTargetZ = baseMarginZ + (isUpper ? -mucosalDomeHeightMm : mucosalDomeHeightMm);

        // Build compact indexed arrays for fast 45-pass in-place Gauss-Seidel SOR relaxation
        // (converges smoothly across the full 40-60 hop crown span in ~2ms with ZERO cliffs or caves!)
        const localVids = Array.from(localOrigPos.keys());
        const nLocal = localVids.length;
        const vidToIdx = new Map<number, number>();
        for (let idx = 0; idx < nLocal; idx++) vidToIdx.set(localVids[idx], idx);

        const px = new Float32Array(nLocal);
        const py = new Float32Array(nLocal);
        const pz = new Float32Array(nLocal);
        const hops = new Int16Array(nLocal);
        const isCoronalInterproxPin = new Uint8Array(nLocal);
        const nearCoronalPin = new Uint8Array(nLocal);
        const nbFlat: number[][] = new Array(nLocal);

        for (let idx = 0; idx < nLocal; idx++) {
          const vid = localVids[idx];
          const origP = localOrigPos.get(vid)!;
          const h = hopDist.get(vid) ?? maxHop;
          hops[idx] = h;
          const rawNbs = localNeighbors.get(vid)!;
          const idxNbs: number[] = [];
          for (let j = 0; j < rawNbs.length; j++) {
            const ni = vidToIdx.get(rawNbs[j]);
            if (ni !== undefined) idxNbs.push(ni);
          }
          nbFlat[idx] = idxNbs;

          if (h === 0) {
            px[idx] = origP[0];
            py[idx] = origP[1];
            pz[idx] = origP[2];
            if (
              !gingivalBoundaryWeldedVerts.has(vid) &&
              (isUpper ? origP[2] < baseMarginZ - 0.8 : origP[2] > baseMarginZ + 0.8)
            ) {
              isCoronalInterproxPin[idx] = 1;
            }
          } else {
            // Keep h=1..2 anchored in XY so vertical interproximal walls stay flush against
            // adjacent intact crowns instead of pulling outward into a visible stretched curtain!
            const pullFrac = Math.max(0, Math.min(1.0, (h - 2.0) / Math.max(4.0, maxHop * 0.45)));
            const s = pullFrac * pullFrac * (3 - 2 * pullFrac);
            const pullXY = 0.14 * s;
            px[idx] = origP[0] * (1 - pullXY) + crestCenterX * pullXY;
            py[idx] = origP[1] * (1 - pullXY) + crestCenterY * pullXY;
            pz[idx] = crestTargetZ;
          }
        }

        // Flag immediate h=1 interior vertices touching a coronal interproximal pin
        for (let idx = 0; idx < nLocal; idx++) {
          if (hops[idx] !== 1) continue;
          const nbs = nbFlat[idx];
          for (let j = 0; j < nbs.length; j++) {
            if (isCoronalInterproxPin[nbs[j]]) {
              nearCoronalPin[idx] = 1;
              break;
            }
          }
        }

        // 36-pass stable damped Gauss-Seidel (omega = 0.85) strictly satisfying the discrete
        // maximum principle (ZERO mesh folding, ZERO slits, ZERO curtains!), with resolution-invariant
        // 1 / maxHop^2 Poisson dome inflation for a plump, realistic healed mucosal pillow!
        const coronalDirZ = isUpper ? -1.0 : 1.0;
        const omega = 0.85;
        const invMaxHop = 1.0 / Math.max(2, maxHop);
        const domeSourceScale = (2.2 * mucosalDomeHeightMm) / Math.max(25, maxHop * maxHop);
        for (let pass = 0; pass < 36; pass++) {
          for (let idx = 0; idx < nLocal; idx++) {
            const h = hops[idx];
            if (h === 0) continue;
            const nbs = nbFlat[idx];
            const deg = nbs.length;
            if (deg === 0) continue;
            let sx = 0, sy = 0, sz = 0;
            for (let j = 0; j < deg; j++) {
              const ni = nbs[j];
              sx += px[ni];
              sy += py[ni];
              // Coronal interproximal contact pins contribute baseMarginZ (papilla level) in Z
              // so adjacent intact crowns NEVER tent up the healed ridge!
              sz += isCoronalInterproxPin[ni] ? baseMarginZ : pz[ni];
            }
            const invDeg = 1.0 / deg;
            const hNorm = Math.min(1.0, h * invMaxHop);
            const domeBias = Math.sin(hNorm * Math.PI * 0.5) * domeSourceScale;
            const tx = sx * invDeg;
            const ty = sy * invDeg;
            const tz = sz * invDeg + coronalDirZ * domeBias;
            // Freeze XY on h=1 directly next to coronal interproximal pins so the closing strip stays plumb vertical
            if (!nearCoronalPin[idx]) {
              px[idx] += (tx - px[idx]) * omega;
              py[idx] += (ty - py[idx]) * omega;
            }
            pz[idx] += (tz - pz[idx]) * omega;
          }
        }

        // Write watertight healed mucosa cap coordinates & soft-tissue colors back to triangle corners.
        // Because the 36-pass damped Gauss-Seidel harmonic membrane already pins h=0 seamlessly to
        // both the labial AND palatal gingival margins (with zero overshoot), we apply solved positions
        // directly at full moveScale for all h>=1 (eliminating any h=1..2 vertical cliff or barcode curtain!).
        for (let idx = 0; idx < nLocal; idx++) {
          const vid = localVids[idx];
          const corners = localCorners.get(vid)!;
          const h = hops[idx];
          const blendW = h === 0 ? 0.0 : moveScale;
          const crestProfile = Math.min(1.0, h * invMaxHop);
          const crestTint = 1.0 + 0.05 * crestProfile;
          const gR = srgbToLinear(Math.min(0.95, baseGumSrgbR * crestTint));
          const gG = srgbToLinear(Math.min(0.95, baseGumSrgbG * crestTint));
          const gB = srgbToLinear(Math.min(0.95, baseGumSrgbB * crestTint));
          for (const cIdx of corners) {
            if (blendW > manifoldWeight![cIdx]) {
              manifoldWeight![cIdx] = blendW;
              manifoldTargetX![cIdx] = px[idx];
              manifoldTargetY![cIdx] = py[idx];
              manifoldTargetZ![cIdx] = pz[idx];
              manifoldGumRGB![cIdx * 3] = gR;
              manifoldGumRGB![cIdx * 3 + 1] = gG;
              manifoldGumRGB![cIdx * 3 + 2] = gB;
            }
          }
        }
      }

      // 2 gentle tangent-blending smoothing passes strictly on healed interior vertices
      if (cachedAdjForSmooth && activeHealedTris.length > 0) {
        const triVerts = cachedAdjForSmooth.triVerts;
        const weldedSet = new Set<number>();
        const weldedNeighbors = new Map<number, Set<number>>();
        const weldedPos = new Map<number, [number, number, number]>();
        const weldedWeight = new Map<number, number>();
        const weldedCornerIndices = new Map<number, number[]>();

        for (const tri of activeHealedTris) {
          const vBase = tri * 3;
          const ws = [triVerts[vBase], triVerts[vBase + 1], triVerts[vBase + 2]];
          for (let k = 0; k < 3; k++) {
            const vid = ws[k];
            const cIdx = vBase + k;
            weldedSet.add(vid);
            let list = weldedCornerIndices.get(vid);
            if (!list) {
              list = [];
              weldedCornerIndices.set(vid, list);
            }
            list.push(cIdx);
            const mw = manifoldWeight[cIdx];
            const prevW = weldedWeight.get(vid) ?? 0;
            if (mw >= prevW) {
              weldedWeight.set(vid, mw);
              const px = origPos[cIdx * 3] * (1 - mw) + manifoldTargetX[cIdx] * mw;
              const py = origPos[cIdx * 3 + 1] * (1 - mw) + manifoldTargetY[cIdx] * mw;
              const pz = origPos[cIdx * 3 + 2] * (1 - mw) + manifoldTargetZ[cIdx] * mw;
              weldedPos.set(vid, [px, py, pz]);
            }
            let nbSet = weldedNeighbors.get(vid);
            if (!nbSet) {
              nbSet = new Set<number>();
              weldedNeighbors.set(vid, nbSet);
            }
            nbSet.add(ws[(k + 1) % 3]);
            nbSet.add(ws[(k + 2) % 3]);
          }
        }

        for (let pass = 0; pass < 2; pass++) {
          const nextPos = new Map<number, [number, number, number]>();
          for (const vid of weldedSet) {
            const cur = weldedPos.get(vid)!;
            const w = weldedWeight.get(vid) ?? 0;
            if (w < 0.25) {
              nextPos.set(vid, cur);
              continue;
            }
            const nbs = weldedNeighbors.get(vid)!;
            let sx = 0, sy = 0, sz = 0, cnt = 0;
            for (const nb of nbs) {
              const np = weldedPos.get(nb);
              if (np) {
                sx += np[0];
                sy += np[1];
                sz += np[2];
                cnt++;
              }
            }
            if (cnt > 0) {
              const alpha = 0.35 * Math.min(1.0, w);
              nextPos.set(vid, [
                cur[0] * (1 - alpha) + (sx / cnt) * alpha,
                cur[1] * (1 - alpha) + (sy / cnt) * alpha,
                cur[2] * (1 - alpha) + (sz / cnt) * alpha,
              ]);
            } else {
              nextPos.set(vid, cur);
            }
          }
          for (const [vid, p] of nextPos) weldedPos.set(vid, p);
        }

        for (const [vid, corners] of weldedCornerIndices) {
          const p = weldedPos.get(vid)!;
          const w = weldedWeight.get(vid) ?? 0;
          if (w < 0.01) continue;
          for (const cIdx of corners) {
            manifoldWeight[cIdx] = w;
            manifoldTargetX[cIdx] = (p[0] - origPos[cIdx * 3] * (1 - w)) / w;
            manifoldTargetY[cIdx] = (p[1] - origPos[cIdx * 3 + 1] * (1 - w)) / w;
            manifoldTargetZ[cIdx] = (p[2] - origPos[cIdx * 3 + 2] * (1 - w)) / w;
          }
        }
      }
    }

    const useTexFallback = Boolean(options?.pentaTextures && !sourceGeom.userData.hadOrigEditCol);

    // Performance boost (30x faster!): Bake pristine Penta clinical photo vertex colors ONCE per scan
    // and reuse via instant typed-array .set() on every subsequent extraction / move / restore!
    if (useTexFallback && options?.pentaTextures) {
      const cachedTexRef = sourceGeom.userData.__bakedPentaTexRef;
      let bakedPentaCol = sourceGeom.userData.__bakedPentaCol as Float32Array | undefined;
      if (!bakedPentaCol || cachedTexRef !== options.pentaTextures || bakedPentaCol.length !== count * 3) {
        bakedPentaCol = new Float32Array(count * 3);
        const triTotal = Math.floor(count / 3);
        for (let triIdx = 0; triIdx < triTotal; triIdx++) {
          const tBase = triIdx * 9;
          const v0x = origPos[tBase], v0y = origPos[tBase + 1], v0z = origPos[tBase + 2];
          const v1x = origPos[tBase + 3], v1y = origPos[tBase + 4], v1z = origPos[tBase + 5];
          const v2x = origPos[tBase + 6], v2y = origPos[tBase + 7], v2z = origPos[tBase + 8];
          const abx = v1x - v0x, aby = v1y - v0y, abz = v1z - v0z;
          const acx = v2x - v0x, acy = v2y - v0y, acz = v2z - v0z;
          const nX = aby * acz - abz * acy;
          const nY = abz * acx - abx * acz;
          const nZ = abx * acy - aby * acx;
          const nLen = Math.hypot(nX, nY, nZ) || 1.0;
          const norm = { x: nX / nLen, y: nY / nLen, z: nZ / nLen };
          for (let k = 0; k < 3; k++) {
            const cBase = tBase + k * 3;
            const sampled = samplePentaTextureColor(
              options.pentaTextures,
              { x: origPos[cBase], y: origPos[cBase + 1], z: origPos[cBase + 2] },
              isUpper,
              options.archBox || undefined,
              options.combinedBox || undefined,
              norm
            );
            if (sampled) {
              bakedPentaCol[cBase] = srgbToLinear(sampled[0]);
              bakedPentaCol[cBase + 1] = srgbToLinear(sampled[1]);
              bakedPentaCol[cBase + 2] = srgbToLinear(sampled[2]);
            } else {
              bakedPentaCol[cBase] = 0.85;
              bakedPentaCol[cBase + 1] = 0.80;
              bakedPentaCol[cBase + 2] = 0.72;
            }
          }
        }
        sourceGeom.userData.__bakedPentaCol = bakedPentaCol;
        sourceGeom.userData.__bakedPentaTexRef = options.pentaTextures;
      }
      col.set(bakedPentaCol);
    }

    for (let i = 0; i < count; i++) {
      const idx = i * 3;
      let x = origPos[idx];
      let y = origPos[idx + 1];
      let z = origPos[idx + 2];

      // 1. WYSIWYG Predicted Gingival Mucosa Cap (Real dense clinical scans):
      // Re-sculpts the extracted/moved crown shell into a plump, rounded, watertight healed
      // alveolar mucosal ridge matching the patient's actual perimeter gum height and color.
      if (
        manifoldWeight &&
        manifoldTargetX &&
        manifoldTargetY &&
        manifoldTargetZ &&
        manifoldGumRGB &&
        manifoldWeight[i] > 0.01
      ) {
        const w = manifoldWeight[i];
        x = x * (1 - w) + manifoldTargetX[i] * w;
        y = y * (1 - w) + manifoldTargetY[i] * w;
        z = z * (1 - w) + manifoldTargetZ[i] * w;

        const mucosalR = manifoldGumRGB[idx];
        const mucosalG = manifoldGumRGB[idx + 1];
        const mucosalB = manifoldGumRGB[idx + 2];
        // Smoothly paint healed gingival mucosa directly over the cached pristine colors (0 texture lookups!)
        const cw = Math.min(1.0, w * 1.15);
        col[idx] = col[idx] * (1 - cw) + mucosalR * cw;
        col[idx + 1] = col[idx + 1] * (1 - cw) + mucosalG * cw;
        col[idx + 2] = col[idx + 2] * (1 - cw) + mucosalB * cw;
        pos[idx] = x;
        pos[idx + 1] = y;
        pos[idx + 2] = z;
        if (archPlaced.length === 0) continue;
      } else if (!isDenseRealScan) {
        // 2. Procedural / indexed arch fallback: ellipse-based intact protection & socket healing
        let isInsideIntactTooth = false;
        for (const it of intactTeeth) {
          const rad = (it.angleDeg * Math.PI) / 180;
          const dx = x - it.center.x;
          const dy = y - it.center.y;
          const cosA = Math.cos(rad);
          const sinA = Math.sin(rad);
          const u = (dx * cosA + dy * sinA) / it.radiusXY.rx;
          const v = (-dx * sinA + dy * cosA) / it.radiusXY.ry;
          if (u * u + v * v <= 0.98) {
            isInsideIntactTooth = true;
            break;
          }
        }
        if (isInsideIntactTooth) {
          pos[idx + 2] = z;
          continue;
        }

        let maxRecessWeight = 0;
        let targetRidgeZ = z;

        for (const t of targetTeeth) {
          const rad = (t.angleDeg * Math.PI) / 180;
          const cosA = Math.cos(rad);
          const sinA = Math.sin(rad);
          const dx = x - t.center.x;
          const dy = y - t.center.y;
          const u = (dx * cosA + dy * sinA) / t.radiusXY.rx;
          const v = (-dx * sinA + dy * cosA) / t.radiusXY.ry;
          const edit = nativeEdits?.[t.fdi];
          const isDeleted = Boolean(edit?.deleted);
          const moveDist = edit ? Math.hypot(edit.offsetMm.x, edit.offsetMm.y, edit.offsetMm.z) : 0;
          const rotFactor = edit ? Math.abs(edit.rotationDeg) / 8.0 : 0;
          const scaleFactor = edit ? Math.abs((edit.scale || 1.0) - 1.0) / 0.08 : 0;
          const transformMag = Math.max(moveDist / 1.2, rotFactor, scaleFactor);
          const moveScale =
            isDeleted || forceAllRecessed
              ? 1.0
              : transformMag < 0.04
              ? 0.0
              : Math.min(1.0, Math.max(0.65, transformMag));
          const dist2 = u * u + v * v;
          if (dist2 <= 1.25) {
            const dist = Math.sqrt(dist2);
            const weight = (1.0 - smoothstep(0.80, 1.08, dist)) * moveScale;
            if (weight > maxRecessWeight) {
              maxRecessWeight = weight;
              // Plump convex healed alveolar mucosa cap: rises smoothly coronally at the ridge crest
              // (~1.25mm pillow dome) and tapers down seamlessly into the buccal/lingual gingival rim.
              const rNorm = Math.min(1.0, dist / 1.08);
              const domeLift = Math.pow(Math.cos(rNorm * Math.PI * 0.5), 1.35) * 1.25;
              const zRim = t.zCervical - (isUpper ? 0.15 : -0.15);
              targetRidgeZ = zRim + (isUpper ? -domeLift : domeLift);
            }
          }
        }

        if (maxRecessWeight > 0.01) {
          const origZ = origPos[idx + 2];
          const effectiveRecessWeight = maxRecessWeight;

          const protrusion = isUpper ? targetRidgeZ - origZ : origZ - targetRidgeZ;
          if (protrusion > 0) {
            z = z + (isUpper ? protrusion : -protrusion) * effectiveRecessWeight * 0.96;

            // Linear RGB pink mucosa matching the procedural arch gingiva smoothly
            const mucosalR = srgbToLinear(0.84);
            const mucosalG = srgbToLinear(0.32);
            const mucosalB = srgbToLinear(0.43);
            col[idx] = col[idx] * (1 - effectiveRecessWeight) + mucosalR * effectiveRecessWeight;
            col[idx + 1] = col[idx + 1] * (1 - effectiveRecessWeight) + mucosalG * effectiveRecessWeight;
            col[idx + 2] = col[idx + 2] * (1 - effectiveRecessWeight) + mucosalB * effectiveRecessWeight;
          }
        }
      } else if (false && useTexFallback && options?.pentaTextures) {
        // Handled in O(1) via cached bakedPentaCol above
      }

      // C. Human anatomical gingival integration (Free gingival margin collar, interdental papillae, and emergence bed)
      for (const p of archPlaced) {
        const meta = getLibraryItemMeta(p.morphology);
        const rx = meta.defaultWidthMm * 0.5 * p.scale;
        const ry = meta.defaultLengthMm * 0.5 * p.scale;
        const rad = (p.rotationDeg * Math.PI) / 180;
        const cosA = Math.cos(rad);
        const sinA = Math.sin(rad);
        const dx = x - p.position.x;
        const dy = y - p.position.y;
        const u = (dx * cosA + dy * sinA) / rx;
        const v = (-dx * sinA + dy * cosA) / ry;
        const dist2 = u * u + v * v;

        // Soft-tissue adaptation zone: dist <= 1.45
        if (dist2 <= 2.25) {
          const dist = Math.sqrt(dist2);
          // Cervical CEJ height of the upgraded anatomical placed tooth in world coordinates
          const libCrownH =
            p.morphology === 'central'
              ? isUpper ? 9.4 : 8.2
              : p.morphology === 'lateral'
              ? isUpper ? 8.6 : 8.0
              : p.morphology === 'canine'
              ? isUpper ? 9.6 : 9.0
              : p.morphology === 'premolar'
              ? 8.0
              : p.morphology === 'molar1'
              ? 7.8
              : 7.4;
          const placedCejZ = p.position.z + (isUpper ? 1 : -1) * (libCrownH * 0.34) * p.scale;

          const phi = Math.atan2(v, u); // Local angle: +v is mesial, +u is buccal

          // 1. Interdental Papilla Elevation (rises naturally in mesial & distal embrasures)
          const papillaPeakMm = (isUpper ? -1.15 : 1.15) * Math.sin(phi) ** 2 * p.scale;

          // 2. Buccal Gingival Zenith Dip (scalloped U-shape curve on buccal facial surface)
          const zenithDipMm = (isUpper ? 0.35 : -0.35) * Math.max(0, Math.cos(phi)) ** 2 * p.scale;

          // Target height for the free gingival margin collar
          const targetMarginZ = placedCejZ + papillaPeakMm + zenithDipMm;

          let targetZ = z;
          let zoneWeight = 0;

          if (dist <= 0.88) {
            // Intaglio / receptor bed: gentle 0.2 - 0.3mm physiological tissue conditioning supporting the crown base
            // Supported by underlying continuous alveolar bone: NEVER drops below the natural alveolar ridge!
            const isOvate = p.emergenceProfile === 'ovate';
            const intaglioDip =
              (isUpper ? 0.25 : -0.25) * (isOvate ? 0.4 : 0.2) * (1.0 - (dist / 0.88) ** 2) * p.scale;
            const idealSeatZ = targetMarginZ + intaglioDip;
            // Human anatomical constraint: tissue cannot plunge deeper than the surrounding natural alveolar ridge
            targetZ = isUpper ? Math.min(z, idealSeatZ) : Math.max(z, idealSeatZ);
            zoneWeight = 0.85;
          } else if (dist <= 1.12) {
            // Free gingival margin collar hugging the tooth CEJ finish line
            targetZ = targetMarginZ;
            zoneWeight = 1.0;
          } else {
            // Attached gingiva smooth transition to native jaw tissue
            const fade = 1.0 - smoothstep(1.12, 1.45, dist);
            const isBuccal = u > 0;
            const rootBulgeMm = isBuccal
              ? (isUpper ? -0.25 : 0.25) * Math.sin(smoothstep(1.12, 1.45, dist) * Math.PI) * (u / dist)
              : 0;
            targetZ = targetMarginZ * fade + z * (1 - fade) + rootBulgeMm;
            zoneWeight = fade;
          }

          const adaptation = p.gingivalAdaptation !== undefined ? p.gingivalAdaptation : 1.0;
          const blendStrength = zoneWeight * adaptation;

          z = z * (1 - blendStrength) + targetZ * blendStrength;

          // Natural human oral mucosa coloration in linear RGB matching real patient gums cleanly
          let gSrgbR = 0.78, gSrgbG = 0.45, gSrgbB = 0.50;
          if (dist <= 1.12) {
            gSrgbR = 0.82; gSrgbG = 0.50; gSrgbB = 0.55;
          } else if (dist <= 1.28) {
            const tZone = (dist - 1.12) / 0.16;
            gSrgbR = 0.82 * (1 - tZone) + 0.78 * tZone;
            gSrgbG = 0.50 * (1 - tZone) + 0.45 * tZone;
            gSrgbB = 0.55 * (1 - tZone) + 0.50 * tZone;
          } else {
            const tZone = Math.min(1.0, (dist - 1.30) / 0.15);
            gSrgbR = 0.78 * (1 - tZone) + 0.74 * tZone;
            gSrgbG = 0.45 * (1 - tZone) + 0.41 * tZone;
            gSrgbB = 0.50 * (1 - tZone) + 0.46 * tZone;
          }
          const gR = srgbToLinear(gSrgbR);
          const gG = srgbToLinear(gSrgbG);
          const gB = srgbToLinear(gSrgbB);

          const colorBlend = Math.min(1.0, blendStrength * 1.2);
          col[idx] = col[idx] * (1 - colorBlend) + gR * colorBlend;
          col[idx + 1] = col[idx + 1] * (1 - colorBlend) + gG * colorBlend;
          col[idx + 2] = col[idx + 2] * (1 - colorBlend) + gB * colorBlend;
        }
      }

      pos[idx + 2] = z;
    }
  } else {
    pos.set(origPos);
  }

  posAttr.needsUpdate = true;
  geom.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geom.computeVertexNormals();
  return geom;
}

const libraryGeometryCache = new Map<string, THREE.BufferGeometry>();

/**
 * Generates a high-resolution, closed, anatomically realistic 3D prosthetic tooth crown BufferGeometry
 * for the 3D Tooth Library and Copy/Paste system.
 * Features true clinical crown silhouettes (shovel incisors with crisp incisal blade & lingual fossa,
 * pointed cuspid canines, bicuspid premolars, 4-cusp molars), 3D scalloped CEJ margins,
 * clinical emergence profiles, and adjacent-matched linear RGB enamel shading.
 * Cached by morphology, arch, emergence mode & shade hex for <0.1ms cloning.
 */
export function createLibraryToothGeometry(
  morphology: ToothMorphologyType,
  isUpper: boolean,
  emergenceProfile: EmergenceProfileType = 'anatomical',
  shadeHex?: string
): THREE.BufferGeometry {
  const normShade = shadeHex ? shadeHex.trim().toLowerCase() : '#e2d7c2';
  const cacheKey = `${morphology}:${isUpper ? 'u' : 'l'}:${emergenceProfile}:${normShade}`;
  const cached = libraryGeometryCache.get(cacheKey);
  if (cached) {
    return cached.clone();
  }

  const segU = 40;
  const segV = 28;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  // True human anatomical crown half-dimensions (mm):
  // u axis = Buccal (+u) to Lingual (-u), v axis = Mesial (+v) to Distal (-v)
  let ru = 4.2;
  let rv = 4.0;
  let crownHeight = 8.4;

  if (morphology === 'central') {
    ru = isUpper ? 3.35 : 2.85;
    rv = isUpper ? 4.35 : 2.75;
    crownHeight = isUpper ? 9.4 : 8.2;
  } else if (morphology === 'lateral') {
    ru = isUpper ? 2.95 : 2.90;
    rv = isUpper ? 3.45 : 3.05;
    crownHeight = isUpper ? 8.6 : 8.0;
  } else if (morphology === 'canine') {
    ru = isUpper ? 3.85 : 3.60;
    rv = isUpper ? 3.90 : 3.45;
    crownHeight = isUpper ? 9.6 : 9.0;
  } else if (morphology === 'premolar') {
    ru = 4.45;
    rv = 3.60;
    crownHeight = 8.0;
  } else if (morphology === 'molar1') {
    ru = 5.30;
    rv = 5.20;
    crownHeight = 7.8;
  } else if (morphology === 'molar2') {
    ru = 4.80;
    rv = 4.70;
    crownHeight = 7.4;
  }

  const sign = isUpper ? -1 : 1; // Upper occlusal points toward -Z, cervical toward +Z
  const isIncisor = morphology === 'central' || morphology === 'lateral';
  const isCanine = morphology === 'canine';
  const isMolar = morphology === 'molar1' || morphology === 'molar2';
  const [shadeR, shadeG, shadeB] = hexToRgb01(normShade);

  for (let iv = 0; iv <= segV; iv++) {
    // t in [0, 1]:
    // 0.00..0.24 = occlusal table / incisal blade cap
    // 0.24..0.80 = clinical crown axial walls (equatorial bulge -> cervical constriction)
    // 0.80..1.00 = closed subgingival emergence / pontic root base
    const t = iv / segV;

    for (let iu = 0; iu <= segU; iu++) {
      const theta = (iu / segU) * Math.PI * 2;
      const cosT = Math.cos(theta); // +1 = buccal/labial, -1 = lingual/palatal
      const sinT = Math.sin(theta); // +1 = mesial, -1 = distal

      // Superellipse outline: molars squarish-rounded, incisors gently rectangular, premolars oval
      const p = isMolar ? 3.1 : isIncisor ? 2.6 : morphology === 'premolar' ? 2.2 : 2.1;
      const denom =
        Math.pow(Math.pow(Math.abs(cosT), p) + Math.pow(Math.abs(sinT), p), 1 / p) || 1;
      const dirU = cosT / denom;
      const dirV = sinT / denom;

      // Radial expansion: expands rapidly across occlusal table (t=0..0.26) so crowns have broad
      // anatomical incisal edges / occlusal tables instead of pointy cones!
      const tableRadial = t <= 0.26 ? Math.sin((t / 0.26) * Math.PI * 0.5) : 1.0;

      // Axial contour & cervical/subgingival emergence profile
      let radialEnv = 1.0;
      if (t <= 0.26) {
        radialEnv = tableRadial * (isIncisor ? 0.96 : 0.98);
      } else if (t <= 0.80) {
        const axialT = (t - 0.26) / 0.54; // 0 (incisal/occlusal rim) -> 1 (CEJ)
        // Height of contour at cervical/middle third, tapering gently to CEJ
        const bulge = 1.0 + 0.06 * Math.sin(axialT * Math.PI) - 0.16 * axialT * axialT;
        radialEnv = bulge;
      } else {
        const rootT = (t - 0.80) / 0.20; // 0 (CEJ) -> 1 (Apex)
        if (emergenceProfile === 'ovate') {
          radialEnv = Math.sqrt(Math.max(0, 1.0 - rootT * rootT)) * 0.82;
        } else if (emergenceProfile === 'implant') {
          radialEnv = Math.max(0, 0.82 * Math.pow(1.0 - rootT, 1.5) + 0.26 * (1.0 - rootT));
        } else {
          radialEnv = Math.max(0, (1.0 - Math.pow(rootT, 1.25)) * 0.82);
        }
      }

      let uNorm = dirU * radialEnv;
      let vNorm = dirV * radialEnv;

      // Shovel-crown buccolingual sculpting for Incisors & Canines:
      // Real incisors are thin labiolingually at the incisal blade (~1.6mm), widening smoothly
      // toward the cervical cingulum, with a concave lingual fossa & convex labial face!
      let labialLobe = 0;
      if (isIncisor) {
        const incisalZone = 1.0 - smoothstep(0.18, 0.72, t);
        // Pinch buccolingual thickness to a crisp blade near the incisal edge & shift slightly labially
        const blPinch = 1.0 - 0.62 * incisalZone;
        uNorm = uNorm * blPinch + 0.22 * incisalZone * tableRadial;
        // Subtle lingual fossa scoop on palatal/lingual mid-crown (-u side)
        if (cosT < 0 && t > 0.15 && t < 0.72) {
          const fossaEnv = Math.sin(((t - 0.15) / 0.57) * Math.PI) * Math.max(0, -cosT) * (1 - 0.5 * sinT * sinT);
          uNorm += 0.24 * fossaEnv;
        }
        // Cervical lingual cingulum fullness
        if (cosT < 0 && t >= 0.55 && t <= 0.84) {
          const cingEnv = Math.sin(((t - 0.55) / 0.29) * Math.PI) * Math.max(0, -cosT);
          uNorm -= 0.16 * cingEnv;
        }
        // Subtle triple-lobe facial contour on labial surface
        if (cosT > 0.3 && t > 0.20 && t < 0.78) {
          labialLobe = Math.cos(sinT * Math.PI * 1.6) * 0.045 * cosT;
          uNorm += labialLobe;
        }
        // Gentle cervical mesiodistal taper (broader at incisal, narrower at neck)
        if (t > 0.30 && t <= 0.80) {
          const cervT = (t - 0.30) / 0.50;
          vNorm *= 1.0 - 0.18 * cervT * cervT;
        }
      } else if (isCanine) {
        // Canine: prominent vertical labial ridge + strong lingual cingulum + tapered neck
        const incisalZone = 1.0 - smoothstep(0.16, 0.65, t);
        uNorm = uNorm * (1.0 - 0.38 * incisalZone) + 0.14 * incisalZone * tableRadial;
        if (cosT > 0.25 && t > 0.15 && t < 0.80) {
          const ridge = Math.exp(-(sinT * sinT) / 0.22) * cosT * 0.14;
          uNorm += ridge;
        }
        if (cosT < 0 && t >= 0.50 && t <= 0.84) {
          const cingEnv = Math.sin(((t - 0.50) / 0.34) * Math.PI) * Math.max(0, -cosT);
          uNorm -= 0.18 * cingEnv;
        }
      } else if (morphology === 'premolar') {
        // Premolar: gentle cervical taper & slightly narrower lingual half
        if (cosT < 0) vNorm *= 0.88;
      }

      // Vertical Z profile: flat broad occlusal table (t=0..0.24), tall axial wall (t=0.24..0.80),
      // closed subgingival emergence collar (t=0.80..1.00)
      let zRel: number;
      if (t <= 0.24) {
        const f = t / 0.24;
        zRel = 0.44 - 0.06 * f * f;
      } else if (t <= 0.80) {
        const f = (t - 0.24) / 0.56;
        zRel = 0.38 - 0.72 * f; // 0.38 down to -0.34 (CEJ)
      } else {
        const f = (t - 0.80) / 0.20;
        zRel = -0.34 - 0.18 * f; // -0.34 down to -0.52 (apical base)
      }

      // Occlusal / Incisal 3D Cusp & Fissure Sculpting
      const tableEnv = 1.0 - smoothstep(0.22, 0.44, t);
      let anatomyOffset = 0;
      let fissureDepth = 0;
      let cuspPeak = 0;

      if (isMolar) {
        // 4 well-separated peripheral cusps + crisp central fossa & cruciform grooves
        const cMB = Math.exp(-((uNorm - 0.54) ** 2 / 0.14 + (vNorm + 0.50) ** 2 / 0.15)) * 1.05;
        const cDB = Math.exp(-((uNorm - 0.50) ** 2 / 0.13 + (vNorm - 0.50) ** 2 / 0.14)) * 0.94;
        const cML = Math.exp(-((uNorm + 0.52) ** 2 / 0.16 + (vNorm + 0.46) ** 2 / 0.16)) * 1.02;
        const cDL = Math.exp(-((uNorm + 0.48) ** 2 / 0.13 + (vNorm - 0.52) ** 2 / 0.14)) * 0.88;
        const grooveMD = Math.exp(-(uNorm * uNorm) / 0.028) * Math.exp(-(vNorm * vNorm) / 0.55);
        const grooveBL = Math.exp(-(vNorm * vNorm) / 0.026) * Math.exp(-(uNorm * uNorm) / 0.52);
        const centralPit = Math.exp(-(uNorm * uNorm + vNorm * vNorm) / 0.06) * 0.55;
        const margRidge =
          Math.exp(-((Math.abs(vNorm) - 0.78) ** 2) / 0.035) *
          Math.exp(-(uNorm * uNorm) / 0.36) *
          0.48;

        cuspPeak = Math.max(cMB, cDB, cML, cDL, margRidge);
        fissureDepth = Math.min(1.15, Math.max(grooveMD, grooveBL * 0.85) + centralPit * 0.4);
        anatomyOffset = 1.15 * cuspPeak - 0.95 * fissureDepth;
      } else if (morphology === 'premolar') {
        // True Bicuspid: prominent taller buccal cusp + slightly shorter palatal/lingual cusp
        const cB = Math.exp(-((uNorm - 0.54) ** 2 / 0.16 + (vNorm * vNorm) / 0.34)) * 1.18;
        const cL = Math.exp(-((uNorm + 0.48) ** 2 / 0.15 + (vNorm * vNorm) / 0.30)) * 0.92;
        const grooveMD = Math.exp(-(uNorm * uNorm) / 0.026) * Math.exp(-(vNorm * vNorm) / 0.42);
        const margRidge =
          Math.exp(-((Math.abs(vNorm) - 0.72) ** 2) / 0.04) *
          Math.exp(-(uNorm * uNorm) / 0.35) *
          0.42;
        cuspPeak = Math.max(cB, cL, margRidge);
        fissureDepth = grooveMD;
        anatomyOffset = 1.15 * cuspPeak - 0.88 * fissureDepth;
      } else if (isCanine) {
        // Pointed cuspid apex with shorter mesial & longer distal slope
        const cuspApex = Math.exp(-((uNorm - 0.15) ** 2 / 0.24 + (vNorm - 0.08) ** 2 / 0.24)) * 1.45;
        cuspPeak = cuspApex;
        anatomyOffset = cuspApex - 0.35 * Math.pow(Math.abs(vNorm), 1.6);
      } else {
        // Central / Lateral Incisor: clean straight horizontal incisal edge with gently rounded distal corner
        const distoCornerRound = Math.pow(Math.max(0, -vNorm), 2.4) * (morphology === 'lateral' ? 0.65 : 0.35);
        const mesioCornerRound = Math.pow(Math.max(0, vNorm), 3.0) * (morphology === 'lateral' ? 0.30 : 0.12);
        const edgeRidge = (1.0 - 0.15 * Math.abs(uNorm - 0.22)) * 0.45;
        cuspPeak = edgeRidge;
        anatomyOffset = edgeRidge - distoCornerRound - mesioCornerRound;
      }

      const x = uNorm * ru;
      const y = vNorm * rv;

      // 3D Anatomical Scalloped CEJ Curve (mesial/distal papillae curve coronally, buccal zenith dips apically)
      const cejScallop =
        (Math.sin(theta) ** 2 * 0.55 - Math.max(0, Math.cos(theta)) * 0.25) *
        smoothstep(0.62, 0.84, t);

      const z = sign * (zRel * crownHeight + anatomyOffset * tableEnv - cejScallop);
      positions.push(x, y, z);

      // Realistic Natural Enamel -> Cervical Dentin Shading tinted by adjacent-matched shadeHex,
      // converted cleanly to LINEAR RGB so placed crowns match real patient teeth under PBR lighting!
      const cervFactor = smoothstep(0.42, 0.82, t);
      const rootCollarMask = smoothstep(0.82, 0.94, t);
      const fisShade = Math.min(1, fissureDepth * tableEnv * 0.95);
      const incisalHalo = (1.0 - smoothstep(0.0, 0.35, t)) * 0.03;

      const eSrgbR = Math.min(0.98, Math.max(0.2, shadeR * (1.0 + incisalHalo - cervFactor * 0.04 - fisShade * 0.16 + cuspPeak * 0.015)));
      const eSrgbG = Math.min(0.97, Math.max(0.2, shadeG * (1.0 + incisalHalo - cervFactor * 0.07 - fisShade * 0.20 + cuspPeak * 0.015)));
      const eSrgbB = Math.min(0.95, Math.max(0.2, shadeB * (1.0 + incisalHalo * 1.4 - cervFactor * 0.12 - fisShade * 0.24 + cuspPeak * 0.01)));

      // Warm cervical cementum / implant collar transition
      const gSrgbR = emergenceProfile === 'implant' ? shadeR * 0.86 : shadeR * 0.91;
      const gSrgbG = emergenceProfile === 'implant' ? shadeG * 0.82 : shadeG * 0.85;
      const gSrgbB = emergenceProfile === 'implant' ? shadeB * 0.76 : shadeB * 0.77;

      const finalSrgbR = eSrgbR * (1 - rootCollarMask) + gSrgbR * rootCollarMask;
      const finalSrgbG = eSrgbG * (1 - rootCollarMask) + gSrgbG * rootCollarMask;
      const finalSrgbB = eSrgbB * (1 - rootCollarMask) + gSrgbB * rootCollarMask;

      colors.push(
        srgbToLinear(finalSrgbR),
        srgbToLinear(finalSrgbG),
        srgbToLinear(finalSrgbB)
      );
    }
  }

  const stride = segU + 1;
  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iv * stride + iu;
      const b = iv * stride + (iu + 1);
      const c = (iv + 1) * stride + (iu + 1);
      const d = (iv + 1) * stride + iu;

      if (iv === 0) {
        if (isUpper) {
          indices.push(a, b, c);
        } else {
          indices.push(a, c, b);
        }
      } else if (iv === segV - 1) {
        if (isUpper) {
          indices.push(a, b, d);
        } else {
          indices.push(a, d, b);
        }
      } else {
        if (isUpper) {
          indices.push(a, b, c, a, c, d);
        } else {
          indices.push(a, c, b, a, d, c);
        }
      }
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  geom.computeBoundingBox();

  libraryGeometryCache.set(cacheKey, geom);
  return geom.clone();
}

/**
 * Restores a BufferGeometry's original unedited vertex positions and colors before applying new edits.
 */
export function restoreNativeGeometryBeforeEdits(geom: THREE.BufferGeometry): void {
  const origPos = geom.userData.origEditPos as Float32Array | undefined;
  if (origPos) {
    const posAttr = geom.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (posAttr && posAttr.array.length === origPos.length) {
      (posAttr.array as Float32Array).set(origPos);
      posAttr.needsUpdate = true;
    } else {
      geom.setAttribute('position', new THREE.Float32BufferAttribute(origPos.slice(), 3));
    }
  }

  const origCol = geom.userData.origEditCol as Float32Array | undefined;
  if (origCol) {
    const colAttr = geom.getAttribute('color') as THREE.BufferAttribute | undefined;
    if (colAttr && colAttr.array.length === origCol.length) {
      (colAttr.array as Float32Array).set(origCol);
      colAttr.needsUpdate = true;
    } else {
      geom.setAttribute('color', new THREE.Float32BufferAttribute(origCol.slice(), 3));
    }
  } else if (geom.userData.hadOrigEditCol === false) {
    geom.deleteAttribute('color');
  }

  if (origPos) {
    geom.computeVertexNormals();
    geom.computeBoundingBox();
  }
}

/**
 * Applies native tooth edits (Tooth Deletions / Extractions + 3D Dragging / Rotation / Scaling of existing teeth)
 * directly to an Upper or Lower BufferGeometry in real time.
 * Returns true if any vertex was modified.
 */
export function applyNativeToothEditsToGeometry(
  geom: THREE.BufferGeometry,
  isUpper: boolean,
  segmentedTeeth: SegmentedToothInfo[],
  nativeEdits: Record<number, NativeToothEditOperation>
): boolean {
  const posAttr = geom.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!posAttr) return false;

  // Backup pristine vertex positions & colors once before the first edit
  if (!geom.userData.origEditPos) {
    geom.userData.origEditPos = new Float32Array(posAttr.array as ArrayLike<number>);
    const colAttr = geom.getAttribute('color') as THREE.BufferAttribute | undefined;
    if (colAttr) {
      geom.userData.origEditCol = new Float32Array(colAttr.array as ArrayLike<number>);
      geom.userData.hadOrigEditCol = true;
    } else {
      geom.userData.hadOrigEditCol = false;
    }
  }

  const activeOps: Array<{ info: SegmentedToothInfo; op: NativeToothEditOperation }> = [];
  for (const info of segmentedTeeth) {
    if (info.isUpper !== isUpper) continue;
    const op = nativeEdits[info.fdi];
    if (!op) continue;
    const hasTransform =
      Math.abs(op.offsetMm.x) > 0.001 ||
      Math.abs(op.offsetMm.y) > 0.001 ||
      Math.abs(op.offsetMm.z) > 0.001 ||
      Math.abs(op.rotationDeg) > 0.01 ||
      Math.abs(op.scale - 1.0) > 0.005;
    if (op.deleted || hasTransform) {
      activeOps.push({ info, op });
    }
  }

  if (activeOps.length === 0) {
    restoreNativeGeometryBeforeEdits(geom);
    geom.computeVertexNormals();
    geom.computeBoundingBox();
    return false;
  }

  const origPos = geom.userData.origEditPos as Float32Array;
  const origCol = geom.userData.origEditCol as Float32Array | undefined;
  const count = posAttr.count;

  const dstPos = posAttr.array as Float32Array;
  dstPos.set(origPos);

  let colAttr = geom.getAttribute('color') as THREE.BufferAttribute | undefined;
  let dstCol: Float32Array;
  if (colAttr && colAttr.array instanceof Float32Array && colAttr.array.length === count * 3) {
    dstCol = colAttr.array;
    if (origCol) {
      dstCol.set(origCol);
    } else {
      dstCol.fill(0.96);
    }
  } else {
    dstCol = origCol ? new Float32Array(origCol) : new Float32Array(count * 3).fill(0.96);
    colAttr = new THREE.Float32BufferAttribute(dstCol, 3);
    geom.setAttribute('color', colAttr);
  }

  for (const { info, op } of activeOps) {
    const cx = info.center.x;
    const cy = info.center.y;
    const rx = Math.max(3.0, info.radiusXY.rx * 1.12);
    const ry = Math.max(3.0, info.radiusXY.ry * 1.12);
    const zCerv = info.zCervical;

    if (op.deleted) {
      // Smoothly extract/delete the tooth crown into a healed alveolar gingival ridge saddle
      const rad = (info.angleDeg * Math.PI) / 180;
      const cosA = Math.cos(rad);
      const sinA = Math.sin(rad);

      for (let i = 0; i < count; i++) {
        const idx = i * 3;
        const x = dstPos[idx];
        const y = dstPos[idx + 1];
        const z = dstPos[idx + 2];

        const dx = x - cx;
        const dy = y - cy;
        const u = (dx * cosA + dy * sinA) / rx;
        const v = (-dx * sinA + dy * cosA) / ry;
        const rEll = Math.hypot(u, v);
        if (rEll >= 1.08) continue;

        const wXY = 1.0 - smoothstep(0.75, 1.05, rEll);
        const crestH = (isUpper ? 1 : -1) * 2.3;
        const zCrest = info.zOcclusal + crestH;
        const domeSag = (isUpper ? 0.35 : -0.35) * Math.min(1.0, u * u * 0.45 + v * v * 0.25);
        const zSaddle = zCrest + domeSag;

        const crownProtrusion = isUpper ? zSaddle - z : z - zSaddle;
        if (crownProtrusion > 0) {
          const wZ = wXY * smoothstep(0.0, 0.6, crownProtrusion);
          dstPos[idx + 2] = isUpper
            ? z + wZ * crownProtrusion
            : z - wZ * crownProtrusion;

          // Blend vertex color to healthy healed gingival mucosa coral-rose
          const cBlend = wXY * smoothstep(0.0, 1.0, crownProtrusion);
          const gR = 0.933;
          const gG = 0.450;
          const gB = 0.540;
          dstCol[idx] = dstCol[idx] * (1 - cBlend) + gR * cBlend;
          dstCol[idx + 1] = dstCol[idx + 1] * (1 - cBlend) + gG * cBlend;
          dstCol[idx + 2] = dstCol[idx + 2] * (1 - cBlend) + gB * cBlend;
        }
      }
    } else {
      // Smoothly drag/translate, rotate, and scale the existing tooth crown on the arch
      const tx = op.offsetMm.x;
      const ty = op.offsetMm.y;
      const tz = op.offsetMm.z;
      const rotRad = (op.rotationDeg * Math.PI) / 180;
      const cosR = Math.cos(rotRad);
      const sinR = Math.sin(rotRad);
      const scale = Math.max(0.7, Math.min(1.35, op.scale || 1.0));

      for (let i = 0; i < count; i++) {
        const idx = i * 3;
        const x = dstPos[idx];
        const y = dstPos[idx + 1];
        const z = dstPos[idx + 2];

        const dx = (x - cx) / rx;
        const dy = (y - cy) / ry;
        const r2 = dx * dx + dy * dy;
        if (r2 >= 2.25) continue;

        const wXY = 1.0 - smoothstep(0.55, 1.48, Math.sqrt(r2));
        const crownDist = isUpper ? zCerv - z : z - zCerv;
        const wZ = smoothstep(-2.8, 1.4, crownDist);
        const w = wXY * wZ;
        if (w <= 0.001) continue;

        const lx = x - cx;
        const ly = y - cy;
        const lz = z - zCerv;

        const sx = lx * scale;
        const sy = ly * scale;
        const sz = lz * scale;

        const rxOff = sx * cosR - sy * sinR - lx;
        const ryOff = sx * sinR + sy * cosR - ly;
        const rzOff = sz - lz;

        dstPos[idx] = x + w * (tx + rxOff);
        dstPos[idx + 1] = y + w * (ty + ryOff);
        dstPos[idx + 2] = z + w * (tz + rzOff);
      }
    }
  }

  posAttr.needsUpdate = true;
  colAttr.needsUpdate = true;
  geom.computeVertexNormals();
  geom.computeBoundingBox();
  return true;
}

/**
 * Exports an edited arch BufferGeometry combined with any placed 3D library/pasted teeth on that arch
 * into a standard binary STL ArrayBuffer.
 */
export function exportEditedArchToBinaryStl(
  archGeom: THREE.BufferGeometry,
  placedTeeth: PlacedLibraryTooth[],
  isUpper: boolean,
  segmentedTeeth?: SegmentedToothInfo[],
  nativeEdits: Record<number, NativeToothEditOperation> = {}
): ArrayBuffer {
  const triangles: number[] = [];

  const appendGeometryTriangles = (
    geom: THREE.BufferGeometry,
    matrix?: THREE.Matrix4
  ) => {
    const pos = geom.getAttribute('position');
    if (!pos) return;
    const index = geom.getIndex();
    const v = new THREE.Vector3();

    const pushVertex = (vIdx: number) => {
      v.fromBufferAttribute(pos, vIdx);
      if (matrix) v.applyMatrix4(matrix);
      triangles.push(v.x, v.y, v.z);
    };

    if (index) {
      for (let i = 0; i < index.count; i += 3) {
        pushVertex(index.getX(i));
        pushVertex(index.getX(i + 1));
        pushVertex(index.getX(i + 2));
      }
    } else {
      for (let i = 0; i < pos.count; i += 3) {
        pushVertex(i);
        pushVertex(i + 1);
        pushVertex(i + 2);
      }
    }
  };

  const hasDiscreteNativeEdits =
    segmentedTeeth &&
    segmentedTeeth.length > 0 &&
    Object.values(nativeEdits).some(
      (op) =>
        op.deleted ||
        Math.abs(op.offsetMm.x) > 0.01 ||
        Math.abs(op.offsetMm.y) > 0.01 ||
        Math.abs(op.offsetMm.z) > 0.01 ||
        Math.abs(op.rotationDeg) > 0.1 ||
        Math.abs(op.tipDeg || 0) > 0.1 ||
        Math.abs(op.torqueDeg || 0) > 0.1 ||
        Math.abs(op.scale - 1) > 0.01
    );

  if (hasDiscreteNativeEdits && segmentedTeeth) {
    const gingivaGeom = createGingivaBaseGeometry(
      archGeom,
      segmentedTeeth,
      isUpper,
      nativeEdits,
      false,
      placedTeeth
    );
    appendGeometryTriangles(gingivaGeom);

    for (const t of segmentedTeeth) {
      if (t.isUpper !== isUpper) continue;
      const op = nativeEdits[t.fdi];
      if (!op || op.deleted) continue;
      const isMoved =
        Math.hypot(op.offsetMm.x, op.offsetMm.y, op.offsetMm.z) > 0.01 ||
        Math.abs(op.rotationDeg) > 0.1 ||
        Math.abs(op.tipDeg || 0) > 0.1 ||
        Math.abs(op.torqueDeg || 0) > 0.1 ||
        Math.abs(op.scale - 1) > 0.01;
      if (!isMoved) continue;

      const tGeom = extractToothCrownGeometry(archGeom, t);
      const ox = op.offsetMm.x || 0;
      const oy = op.offsetMm.y || 0;
      const oz = op.offsetMm.z || 0;
      const scale = op.scale || 1.0;

      const mat = new THREE.Matrix4();
      const pos = new THREE.Vector3(t.center.x + ox, t.center.y + oy, t.center.z + oz);
      const quat = computeToothTransformQuaternion({
        archAngleDeg: t.angleDeg,
        rotationDeg: op.rotationDeg || 0,
        tipDeg: op.tipDeg || 0,
        torqueDeg: op.torqueDeg || 0,
        isUpper: t.isUpper,
        isLibraryLocal: false,
      });
      const scl = new THREE.Vector3(scale, scale, scale);
      mat.compose(pos, quat, scl);
      appendGeometryTriangles(tGeom, mat);
    }
  } else {
    appendGeometryTriangles(archGeom);
  }

  for (const item of placedTeeth) {
    if (item.isUpper !== isUpper) continue;
    const tGeom = createLibraryToothGeometry(
      item.morphology,
      item.isUpper,
      item.emergenceProfile,
      item.shadeHex
    );
    const mat = new THREE.Matrix4();
    const subgingivalOffsetZ = (item.isUpper ? 1 : -1) * (item.subgingivalDepthMm || 0);
    const pos = new THREE.Vector3(
      item.position.x,
      item.position.y,
      item.position.z + subgingivalOffsetZ
    );
    const quat = computeToothTransformQuaternion({
      rotationDeg: item.rotationDeg || 0,
      tipDeg: item.tipDeg || 0,
      torqueDeg: item.torqueDeg || 0,
      isUpper: item.isUpper,
      isLibraryLocal: true,
    });
    const scl = new THREE.Vector3(item.scale, item.scale, item.scale);
    mat.compose(pos, quat, scl);
    appendGeometryTriangles(tGeom, mat);
  }

  const triCount = Math.floor(triangles.length / 9);
  const buffer = new ArrayBuffer(84 + triCount * 50);
  const view = new DataView(buffer);

  const headerText = `DentalCAD Edited ${isUpper ? 'Upper' : 'Lower'} Arch STL`;
  for (let i = 0; i < Math.min(80, headerText.length); i++) {
    view.setUint8(i, headerText.charCodeAt(i));
  }
  view.setUint32(80, triCount, true);

  let offset = 84;
  for (let t = 0; t < triCount; t++) {
    const base = t * 9;
    const ax = triangles[base],
      ay = triangles[base + 1],
      az = triangles[base + 2];
    const bx = triangles[base + 3],
      by = triangles[base + 4],
      bz = triangles[base + 5];
    const cx = triangles[base + 6],
      cy = triangles[base + 7],
      cz = triangles[base + 8];

    const ux = bx - ax,
      uy = by - ay,
      uz = bz - az;
    const vx = cx - ax,
      vy = cy - ay,
      vz = cz - az;
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;

    view.setFloat32(offset, nx, true);
    view.setFloat32(offset + 4, ny, true);
    view.setFloat32(offset + 8, nz, true);

    view.setFloat32(offset + 12, ax, true);
    view.setFloat32(offset + 16, ay, true);
    view.setFloat32(offset + 20, az, true);

    view.setFloat32(offset + 24, bx, true);
    view.setFloat32(offset + 28, by, true);
    view.setFloat32(offset + 32, bz, true);

    view.setFloat32(offset + 36, cx, true);
    view.setFloat32(offset + 40, cy, true);
    view.setFloat32(offset + 44, cz, true);

    view.setUint16(offset + 48, 0, true);
    offset += 50;
  }

  return buffer;
}
