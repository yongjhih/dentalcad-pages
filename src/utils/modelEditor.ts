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
    Math.abs(edit.scale - 1.0) > 0.02
  );
}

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

  if (target?.kind === 'native' && target.fdi) {
    const native = segmentedTeeth.find((t) => t.fdi === target.fdi);
    if (native) {
      morphology = native.morphology;
      isUpper = native.isUpper;
      fdiHint = native.fdi;
      const edit = next.nativeEdits[native.fdi];
      const isDeletedOrMissing = Boolean(edit?.deleted) || !native.presentInBaseline;
      const cuspLocalZ = (native.isUpper ? -1 : 1) * 2.39;
      const alignedZ = Number((native.zOcclusal - cuspLocalZ).toFixed(2));
      spawnPos = {
        x: Number((native.center.x + (isDeletedOrMissing ? 0 : 2.5)).toFixed(2)),
        y: Number((native.center.y + (isDeletedOrMissing ? 0 : 1.5)).toFixed(2)),
        z: alignedZ,
      };
      spawnRotDeg = Math.round(native.angleDeg);
      labelZh = native.labelZh;
      labelEn = native.labelEn;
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
      const cuspOffsetZ = (deletedSeed.isUpper ? -1 : 1) * 2.39;
      const alignedZ = Number((deletedSeed.zOcclusal - cuspOffsetZ).toFixed(2));
      spawnPos = {
        x: Number(deletedSeed.center.x.toFixed(2)),
        y: Number(deletedSeed.center.y.toFixed(2)),
        z: alignedZ,
      };
      spawnRotDeg = Math.round(deletedSeed.angleDeg);
      labelZh = deletedSeed.labelZh;
      labelEn = deletedSeed.labelEn;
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
    scale: 1.0,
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
        scale: placed.scale,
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
        rotationDeg: edit?.rotationDeg || 0,
        scale: edit?.scale || 1,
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
    rotationDeg: clip.rotationDeg,
    scale: clip.scale,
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
    });
  }

  const segmented = seeds.map((seed) => resultMap.get(seed.fdi)!);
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
  for (let i = 0; i < totalVerts; i++) {
    const idx = i * 3;
    const gx = Math.round(origPos[idx] * 40);
    const gy = Math.round(origPos[idx + 1] * 40);
    const gz = Math.round(origPos[idx + 2] * 40);
    const key = `${gx},${gy},${gz}`;
    let vId = vertMap.get(key);
    if (vId === undefined) {
      vId = vCounter++;
      vertMap.set(key, vId);
    }
    triVerts[i] = vId;
  }

  // Build exact edge-sharing adjacency (at most 3 neighbors per triangle — fast & prevents diagonal contact leaks)
  const edgeMap = new Map<number, number>();
  const edgeAdj: number[][] = Array.from({ length: triCount }, () => []);
  const STRIDE = 4194304; // supports up to 4.19M unique welded vertices cleanly in IEEE-754 double

  for (let t = 0; t < triCount; t++) {
    const i0 = t * 9;
    const v0x = origPos[i0], v0y = origPos[i0 + 1], v0z = origPos[i0 + 2];
    const v1x = origPos[i0 + 3], v1y = origPos[i0 + 4], v1z = origPos[i0 + 5];
    const v2x = origPos[i0 + 6], v2y = origPos[i0 + 7], v2z = origPos[i0 + 8];

    triCentroids[t * 3] = (v0x + v1x + v2x) / 3;
    triCentroids[t * 3 + 1] = (v0y + v1y + v2y) / 3;
    triCentroids[t * 3 + 2] = (v0z + v1z + v2z) / 3;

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
    const e0a = tv0 < tv1 ? tv0 : tv1, e0b = tv0 < tv1 ? tv1 : tv0;
    const e1a = tv1 < tv2 ? tv1 : tv2, e1b = tv1 < tv2 ? tv2 : tv1;
    const e2a = tv2 < tv0 ? tv2 : tv0, e2b = tv2 < tv0 ? tv0 : tv2;
    const keys = [e0a * STRIDE + e0b, e1a * STRIDE + e1b, e2a * STRIDE + e2b];
    for (let e = 0; e < 3; e++) {
      const ek = keys[e];
      const prev = edgeMap.get(ek);
      if (prev !== undefined) {
        edgeAdj[t].push(prev);
        edgeAdj[prev].push(t);
      } else {
        edgeMap.set(ek, t);
      }
    }
  }

  const adj: MeshAdjacency = {
    triAdj: edgeAdj,
    edgeAdj,
    triVerts,
    triNormals,
    triCentroids,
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
}

/**
 * Shared surface-manifold connected region growing for dense scanned arches.
 * Guarantees 100% WYSIWYG parity between tooth selection (extractToothCrownGeometry)
 * and tooth deletion/movement socket healing (createGingivaBaseGeometry).
 */
function computeToothCrownMask(
  sourceGeom: THREE.BufferGeometry,
  origPos: Float32Array,
  tooth: SegmentedToothInfo,
  options?: SegmentArchOptions,
  archTeeth?: SegmentedToothInfo[]
): ToothCrownMaskResult {
  const resolvedArchTeeth =
    archTeeth ||
    (sourceGeom.userData?.segmentedArchTeeth?.[tooth.isUpper ? 'upper' : 'lower'] as
      | SegmentedToothInfo[]
      | undefined) ||
    [];
  const presentNeighborKey = resolvedArchTeeth
    .filter((o) => o.isUpper === tooth.isUpper && o.presentInBaseline && o.fdi !== tooth.fdi)
    .map((o) => o.fdi)
    .join(',');
  const cacheKey = `${tooth.fdi}:${tooth.center.x}:${tooth.center.y}:${options?.pentaTextures ? 'tex' : 'notex'}:${presentNeighborKey}`;
  let maskCache = sourceGeom.userData.crownMaskCache as Map<string, ToothCrownMaskResult> | undefined;
  if (!maskCache) {
    maskCache = new Map();
    sourceGeom.userData.crownMaskCache = maskCache;
  }
  const cached = maskCache.get(cacheKey);
  if (cached) return cached;

  const adj = getOrBuildMeshAdjacency(sourceGeom, origPos);
  const triCount = adj.triCount;
  const cx = tooth.center.x;
  const cy = tooth.center.y;
  const isUpper = tooth.isUpper;
  const isMolar = tooth.morphology === 'molar1' || tooth.morphology === 'molar2';
  const rad = (tooth.angleDeg * Math.PI) / 180;
  const cosA = Math.cos(rad);
  const sinA = Math.sin(rad);

  // Anatomical oriented crown bounding envelope:
  // Generous buccolingual headroom accommodates proclined anterior crowns & wide molars,
  // while interproximal Voronoi planes + 3D concave embrasure creases keep mesiodistal walls razor-tight.
  const envScaleX = isMolar ? 1.52 : tooth.morphology === 'premolar' ? 1.38 : 1.38;
  const envScaleY = isMolar ? 1.52 : tooth.morphology === 'premolar' ? 1.42 : 1.55;
  const maxRx = Math.max(4.0, tooth.radiusXY.rx * envScaleX);
  const maxRy = Math.max(4.4, tooth.radiusXY.ry * envScaleY);
  const selfRadius = Math.max(tooth.radiusXY.rx, tooth.radiusXY.ry);

  // Precompute interproximal Voronoi split planes against every nearby present neighbor tooth
  // so flood-fill stops cleanly at interproximal contacts and NEVER leaks into adjacent crowns!
  const neighborPlanes: Array<{
    ux: number;
    uy: number;
    splitDist: number;
    maxPerp: number;
  }> = [];
  for (const other of resolvedArchTeeth) {
    if (other.isUpper !== isUpper || !other.presentInBaseline || other.fdi === tooth.fdi) continue;
    const dx = other.center.x - cx;
    const dy = other.center.y - cy;
    const dist = Math.hypot(dx, dy);
    if (dist < 1.5 || dist > 16.5) continue;
    const otherRadius = Math.max(other.radiusXY.rx, other.radiusXY.ry);
    const ratio = Math.max(0.42, Math.min(0.58, selfRadius / (selfRadius + otherRadius)));
    neighborPlanes.push({
      ux: dx / dist,
      uy: dy / dist,
      splitDist: dist * ratio + 0.12,
      maxPerp: Math.max(selfRadius, otherRadius) * 1.45,
    });
  }

  // Only use vertex colors if the pristine source geometry originally had sRGB vertex colors!
  // Never read back synthetic linear-RGB colors baked onto real STLs by createGingivaBaseGeometry.
  const hasPristineVertCol = Boolean(sourceGeom.userData.hadOrigEditCol);
  const origColArr = hasPristineVertCol
    ? (sourceGeom.userData.origEditCol as Float32Array | undefined)
    : undefined;
  const origColAttr =
    !sourceGeom.userData.origEditPos && !options?.pentaTextures
      ? (sourceGeom.getAttribute('color') as THREE.BufferAttribute | undefined)
      : null;

  // 1. Locate start seed triangle closest to the tooth occlusal summit
  const seed = { x: cx, y: cy, z: tooth.zOcclusal };
  let startTri = 0;
  let minSeedDist = Infinity;
  for (let t = 0; t < triCount; t++) {
    const i0 = t * 9;
    const mx = (origPos[i0] + origPos[i0 + 3] + origPos[i0 + 6]) / 3;
    const my = (origPos[i0 + 1] + origPos[i0 + 4] + origPos[i0 + 7]) / 3;
    const mz = (origPos[i0 + 2] + origPos[i0 + 5] + origPos[i0 + 8]) / 3;
    const d = Math.hypot(mx - seed.x, my - seed.y, (mz - seed.z) * 1.5);
    if (d < minSeedDist) {
      minSeedDist = d;
      startTri = t;
    }
  }

  const clinicalCrownH = Math.abs(tooth.zCervical - tooth.zOcclusal);
  // Scalloped 3D anatomical CEJ ceiling with full buccal/labial zenith headroom (+2.3mm)
  // so tall adult crowns / slight gingival recession are 100% captured with zero residual cervical collar.
  const maxDepthZBase = clinicalCrownH + (isMolar ? 2.4 : 2.2);
  const maxGeoCost = isMolar ? 30.0 : tooth.morphology === 'premolar' ? 26.0 : 26.0;

  const { edgeAdj, triNormals, triCentroids } = adj;
  const triMask = new Uint8Array(triCount);
  const bestCost = new Float32Array(triCount);
  bestCost.fill(1e9);
  const selectedTris: number[] = [];
  const gingivalBoundaryZs: number[] = [];
  const allBoundaryZs: number[] = [];

  // Compact binary min-heap for Concave-Crease + Hue-Ratio Geodesic Wavefront (Dijkstra)
  const heapTri: number[] = [startTri];
  const heapCost: number[] = [0];
  bestCost[startTri] = 0;

  const heapPush = (tIdx: number, cost: number) => {
    let i = heapTri.length;
    heapTri.push(tIdx);
    heapCost.push(cost);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heapCost[p] <= cost) break;
      heapTri[i] = heapTri[p];
      heapCost[i] = heapCost[p];
      i = p;
    }
    heapTri[i] = tIdx;
    heapCost[i] = cost;
  };

  const heapPop = (): [number, number] => {
    const topT = heapTri[0];
    const topC = heapCost[0];
    const lastT = heapTri.pop()!;
    const lastC = heapCost.pop()!;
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
        i = s;
      }
      heapTri[i] = lastT;
      heapCost[i] = lastC;
    }
    return [topT, topC];
  };

  while (heapTri.length > 0) {
    const [cur, curCost] = heapPop();
    if (triMask[cur]) continue;
    if (curCost > maxGeoCost) break;
    triMask[cur] = 1;
    selectedTris.push(cur);

    const c3 = cur * 3;
    const curMx = triCentroids[c3], curMy = triCentroids[c3 + 1], curMz = triCentroids[c3 + 2];
    const curNx = triNormals[c3], curNy = triNormals[c3 + 1], curNz = triNormals[c3 + 2];

    for (const n of edgeAdj[cur]) {
      if (triMask[n]) continue;

      const n3 = n * 3;
      const mx = triCentroids[n3], my = triCentroids[n3 + 1], mz = triCentroids[n3 + 2];
      const dx = mx - cx;
      const dy = my - cy;

      // 1. Interproximal neighbor Voronoi plane guard (never cross into adjacent tooth crown)
      let crossesNeighbor = false;
      for (const np of neighborPlanes) {
        const proj = dx * np.ux + dy * np.uy;
        if (proj > np.splitDist) {
          const perp = Math.abs(-dx * np.uy + dy * np.ux);
          if (perp < np.maxPerp) {
            crossesNeighbor = true;
            break;
          }
        }
      }
      if (crossesNeighbor) {
        allBoundaryZs.push(mz);
        continue;
      }

      // 2. Oriented tooth-specific elliptical boundary
      const u = (dx * cosA + dy * sinA) / maxRx;
      const v = (-dx * sinA + dy * cosA) / maxRy;
      if (u * u + v * v > 1.0) {
        gingivalBoundaryZs.push(mz);
        allBoundaryZs.push(mz);
        continue;
      }

      const depthZ = isUpper ? mz - tooth.zOcclusal : tooth.zOcclusal - mz;
      // Scalloped CEJ contour: buccal/lingual faces dip apically to the gingival zenith while
      // mesial/distal interdental papillae curve coronally by ~1.1mm (natural human gumline).
      const localAngle = Math.atan2(v, u);
      const papillaWave = Math.pow(Math.sin(localAngle), 2);
      const localMaxDepthZ = maxDepthZBase - 1.05 * papillaWave;
      if (depthZ > localMaxDepthZ) {
        gingivalBoundaryZs.push(mz);
        allBoundaryZs.push(mz);
        continue;
      }

      // 3. 3D Dihedral Concavity Barrier:
      // - Convex tooth surfaces have diverging normals: dot(curN - nbN, c_nb - c_cur) < 0 (zero penalty!).
      // - Concave valleys (interproximal V-grooves & gingival sulcus) have converging normals:
      //   dot(curN - nbN, c_nb - c_cur) > 0 (blocks cleanly at the exact 3D embrasure & scalloped CEJ!).
      const sx = mx - curMx, sy = my - curMy, sz = mz - curMz;
      const stepLen = Math.hypot(sx, sy, sz) || 0.05;
      const nbNx = triNormals[n3], nbNy = triNormals[n3 + 1], nbNz = triNormals[n3 + 2];
      const concavity =
        ((curNx - nbNx) * sx + (curNy - nbNy) * sy + (curNz - nbNz) * sz) / stepLen;
      const distXY = Math.hypot(dx, dy);
      const axialMinR = isMolar ? 4.3 : tooth.morphology === 'premolar' ? 3.1 : 2.6;
      const isAxialInterproximal = depthZ > 1.8 && distXY > axialMinR && Math.abs(nbNz) < 0.65;
      const isCervicalZone = depthZ > 0.72 * clinicalCrownH;
      const isConcaveBarrierZone = isAxialInterproximal || isCervicalZone;

      if (isConcaveBarrierZone && concavity > 0.25) {
        if (isCervicalZone) gingivalBoundaryZs.push(mz);
        allBoundaryZs.push(mz);
        continue;
      }

      // 4. Attached-Gingiva Color Safety Net (activates above 102% nominal crown height with strict
      // pure-pink threshold so warm/brownish cervical enamel is never clipped, while real attached gingiva stops!)
      if (depthZ > 1.02 * clinicalCrownH) {
        const triNorm = { x: nbNx, y: nbNy, z: nbNz };
        let isPureGingiva = false;
        const checkPureGum = (r: number, g: number, b: number) =>
          r > 0.30 && r - g > 0.21 && g - b < 0.045;
        if (origColArr && origColArr.length >= (n * 3 + 1) * 3) {
          const base = n * 9;
          isPureGingiva = checkPureGum(origColArr[base], origColArr[base + 1], origColArr[base + 2]);
        } else if (origColAttr && origColAttr.array.length >= 3) {
          const vIdx = n * 3;
          isPureGingiva = checkPureGum(origColAttr.getX(vIdx), origColAttr.getY(vIdx), origColAttr.getZ(vIdx));
        } else if (options?.pentaTextures) {
          const sampled = samplePentaTextureColor(
            options.pentaTextures,
            { x: mx, y: my, z: mz },
            isUpper,
            options.archBox || undefined,
            options.combinedBox || undefined,
            triNorm
          );
          if (sampled) {
            isPureGingiva = checkPureGum(sampled[0], sampled[1], sampled[2]);
          }
        }

        if (isPureGingiva) {
          gingivalBoundaryZs.push(mz);
          allBoundaryZs.push(mz);
          continue;
        }
      }

      // Accumulate geodesic walking cost + concave sulcus/embrasure valley penalty
      let edgeCost = stepLen;
      if (isConcaveBarrierZone && concavity > 0.09) {
        edgeCost += (concavity - 0.08) * (concavity - 0.08) * 140.0;
      }
      const nextCost = curCost + edgeCost;
      if (nextCost <= maxGeoCost && nextCost < bestCost[n]) {
        bestCost[n] = nextCost;
        heapPush(n, nextCost);
      } else if (nextCost > maxGeoCost) {
        if (isCervicalZone) gingivalBoundaryZs.push(mz);
        allBoundaryZs.push(mz);
      }
    }
  }

  // Fill tiny single-triangle pinholes surrounded on >= 2 edges by selected crown triangles
  for (let pass = 0; pass < 2; pass++) {
    const toAdd: number[] = [];
    for (const tri of selectedTris) {
      for (const nb of edgeAdj[tri]) {
        if (triMask[nb]) continue;
        let selNeighbors = 0;
        for (const nb2 of edgeAdj[nb]) {
          if (triMask[nb2]) selNeighbors++;
        }
        if (selNeighbors >= 2) toAdd.push(nb);
      }
    }
    for (const nb of toAdd) {
      if (!triMask[nb]) {
        triMask[nb] = 1;
        selectedTris.push(nb);
      }
    }
  }

  // Measure actual gingival margin height from the buccal/lingual gingival collar boundary
  // (excluding coronal interproximal contact walls so healed ridges sit at the true gumline!)
  let boundaryMarginZ = tooth.zCervical;
  const marginSamples = gingivalBoundaryZs.length >= 10 ? gingivalBoundaryZs : allBoundaryZs;
  if (marginSamples.length >= 10) {
    marginSamples.sort((a, b) => a - b);
    const pctIdx = isUpper
      ? Math.min(marginSamples.length - 1, Math.floor(marginSamples.length * 0.72))
      : Math.max(0, Math.floor(marginSamples.length * 0.28));
    boundaryMarginZ = marginSamples[pctIdx];
  }

  const res: ToothCrownMaskResult = { triMask, selectedTris, boundaryMarginZ, adj };
  maskCache.set(cacheKey, res);
  return res;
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

        const { triMask, selectedTris, boundaryMarginZ, adj } = computeToothCrownMask(
          sourceGeom,
          origPos,
          t,
          options,
          archTeeth
        );
        if (selectedTris.length < 20) continue;
        cachedAdjForSmooth = adj;

        // Precompute intact neighbor crowns so gingival collar sampling & healing
        // NEVER distorts or pulls down an adjacent intact tooth's enamel crown!
        const isOnIntactNeighborCrown = (mx: number, my: number, mz: number): boolean => {
          for (const it of intactTeeth) {
            if (!it.presentInBaseline) continue;
            const dXY = Math.hypot(mx - it.center.x, my - it.center.y);
            if (dXY <= Math.max(it.radiusXY.rx, it.radiusXY.ry) * 1.15) {
              const itDepth = isUpper ? mz - it.zOcclusal : it.zOcclusal - mz;
              const itCrownH = Math.abs(it.zCervical - it.zOcclusal);
              if (itDepth < itCrownH * 0.72) return true;
            }
          }
          return false;
        };

        // Collect 1-ring & 2-ring real gingival triangles immediately surrounding the crown perimeter
        const ring1: number[] = [];
        const ring2: number[] = [];
        const seenRing = new Uint8Array(adj.triCount);
        const boundaryWeldedVerts = new Set<number>();

        for (const tri of selectedTris) {
          seenRing[tri] = 1;
          let touchesOutside = false;
          for (const nb of adj.edgeAdj[tri]) {
            if (!triMask[nb]) {
              touchesOutside = true;
              if (!seenRing[nb]) {
                seenRing[nb] = 2;
                const nb3 = nb * 3;
                if (
                  !isOnIntactNeighborCrown(
                    adj.triCentroids[nb3],
                    adj.triCentroids[nb3 + 1],
                    adj.triCentroids[nb3 + 2]
                  )
                ) {
                  ring1.push(nb);
                }
              }
            }
          }
          if (touchesOutside) {
            // Mark welded vertices on edges shared with outside triangles as exact pinned gingival boundary
            const v0 = adj.triVerts[tri * 3];
            const v1 = adj.triVerts[tri * 3 + 1];
            const v2 = adj.triVerts[tri * 3 + 2];
            for (const nb of adj.edgeAdj[tri]) {
              if (triMask[nb]) continue;
              const n0 = adj.triVerts[nb * 3];
              const n1 = adj.triVerts[nb * 3 + 1];
              const n2 = adj.triVerts[nb * 3 + 2];
              if (v0 === n0 || v0 === n1 || v0 === n2) boundaryWeldedVerts.add(v0);
              if (v1 === n0 || v1 === n1 || v1 === n2) boundaryWeldedVerts.add(v1);
              if (v2 === n0 || v2 === n1 || v2 === n2) boundaryWeldedVerts.add(v2);
            }
          }
        }
        for (const tri of ring1) {
          for (const nb of adj.edgeAdj[tri]) {
            if (!triMask[nb] && !seenRing[nb]) {
              seenRing[nb] = 3;
              const nb3 = nb * 3;
              if (
                !isOnIntactNeighborCrown(
                  adj.triCentroids[nb3],
                  adj.triCentroids[nb3 + 1],
                  adj.triCentroids[nb3 + 2]
                )
              ) {
                ring2.push(nb);
              }
            }
          }
        }

        // Sample patient's real surrounding pink gingival mucosa color from ring1 & ring2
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
        const localNeighbors = new Map<number, Set<number>>();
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
            }
            list.push(cIdx);
            let nbSet = localNeighbors.get(vid);
            if (!nbSet) {
              nbSet = new Set<number>();
              localNeighbors.set(vid, nbSet);
            }
            nbSet.add(ws[(k + 1) % 3]);
            nbSet.add(ws[(k + 2) % 3]);
          }
        }

        // Compute topological BFS hop distance from exact pinned 3D gingival boundary loop
        const hopDist = new Map<number, number>();
        const bfsQ: number[] = [];
        let gumAnchorX = 0, gumAnchorY = 0, gumAnchorZ = 0, gumAnchorCnt = 0;
        for (const bVid of boundaryWeldedVerts) {
          const p = localOrigPos.get(bVid);
          if (!p) continue;
          hopDist.set(bVid, 0);
          bfsQ.push(bVid);
          // Anchor healed alveolar ridge centroid strictly to true gingival-collar boundary vertices
          // (excluding coronal interproximal contact points so the ridge never gets pulled toward adjacent cusps)
          const bDepth = isUpper ? p[2] - t.zOcclusal : t.zOcclusal - p[2];
          if (bDepth >= Math.abs(boundaryMarginZ - t.zOcclusal) * 0.65) {
            gumAnchorX += p[0];
            gumAnchorY += p[1];
            gumAnchorZ += p[2];
            gumAnchorCnt++;
          }
        }
        let maxHop = 1;
        for (let head = 0; head < bfsQ.length; head++) {
          const curVid = bfsQ[head];
          const curH = hopDist.get(curVid)!;
          const nbs = localNeighbors.get(curVid);
          if (!nbs) continue;
          for (const nb of nbs) {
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
        const baseMarginZ = gumAnchorCnt >= 6 ? gumAnchorZ / gumAnchorCnt : boundaryMarginZ;
        const isMolar = t.morphology === 'molar1' || t.morphology === 'molar2';
        const mucosalDomeHeightMm = isMolar ? 1.15 : t.morphology === 'premolar' ? 1.0 : 0.85;
        const crestTargetZ = baseMarginZ + (isUpper ? -mucosalDomeHeightMm : mucosalDomeHeightMm);

        // Initialize interior vertices cleanly toward the harmonic ridge center (eliminates overhanging lips
        // and prevents interproximal coronal boundaries from stretching a pink web onto neighbor cusps!)
        const solvedPos = new Map<number, [number, number, number]>();
        for (const [vid, origP] of localOrigPos) {
          const h = hopDist.get(vid) ?? maxHop;
          if (h === 0) {
            solvedPos.set(vid, [origP[0], origP[1], origP[2]]);
          } else {
            const frac = Math.min(1.0, h / 5.0);
            const s = frac * frac * (3 - 2 * frac);
            const pullXY = 0.24 * s;
            solvedPos.set(vid, [
              origP[0] * (1 - pullXY) + crestCenterX * pullXY,
              origP[1] * (1 - pullXY) + crestCenterY * pullXY,
              origP[2] * (1 - s) + crestTargetZ * s,
            ]);
          }
        }

        // 16 passes of boundary-pinned Discrete Poisson / Harmonic Membrane Relaxation:
        // Connects buccal & palatal gingival margins into a plump, seamless, convex healed mucosal ridge
        // with ZERO overhanging shelves, ZERO flat cuts, and ZERO gaps!
        const coronalDirZ = isUpper ? -1.0 : 1.0;
        for (let pass = 0; pass < 16; pass++) {
          const nextSolved = new Map<number, [number, number, number]>();
          for (const [vid, curP] of solvedPos) {
            const h = hopDist.get(vid) ?? maxHop;
            if (h === 0) {
              nextSolved.set(vid, curP);
              continue;
            }
            const nbs = localNeighbors.get(vid)!;
            let sx = 0, sy = 0, sz = 0, cnt = 0;
            for (const nb of nbs) {
              const np = solvedPos.get(nb);
              if (np) {
                sx += np[0];
                sy += np[1];
                sz += np[2];
                cnt++;
              }
            }
            if (cnt > 0) {
              const avgX = sx / cnt;
              const avgY = sy / cnt;
              const avgZ = sz / cnt;
              // Gentle screened coronal alveolar ridge inflation maintains plumpness at socket center
              const hNorm = Math.min(1.0, h / Math.max(2, maxHop));
              const domeBias = Math.sin(hNorm * Math.PI * 0.5) * 0.012 * mucosalDomeHeightMm;
              nextSolved.set(vid, [avgX, avgY, avgZ + coronalDirZ * domeBias]);
            } else {
              nextSolved.set(vid, curP);
            }
          }
          for (const [vid, p] of nextSolved) solvedPos.set(vid, p);
        }

        // Write watertight healed mucosa cap coordinates & soft-tissue colors back to triangle corners
        for (const [vid, corners] of localCorners) {
          const p = solvedPos.get(vid)!;
          const h = hopDist.get(vid) ?? maxHop;
          // Exact boundary (h=0) keeps native position/color; transitions smoothly across h=1..3
          const blendW = h === 0 ? 0.0 : Math.min(1.0, h / 2.2) * moveScale;
          const crestProfile = Math.min(1.0, h / Math.max(2, maxHop));
          const crestTint = 1.0 + 0.05 * crestProfile;
          const gR = srgbToLinear(Math.min(0.95, baseGumSrgbR * crestTint));
          const gG = srgbToLinear(Math.min(0.95, baseGumSrgbG * crestTint));
          const gB = srgbToLinear(Math.min(0.95, baseGumSrgbB * crestTint));
          for (const cIdx of corners) {
            if (blendW > manifoldWeight![cIdx]) {
              manifoldWeight![cIdx] = blendW;
              manifoldTargetX![cIdx] = p[0];
              manifoldTargetY![cIdx] = p[1];
              manifoldTargetZ![cIdx] = p[2];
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
        if (useTexFallback && options?.pentaTextures) {
          const sampled = samplePentaTextureColor(
            options.pentaTextures,
            { x: origPos[idx], y: origPos[idx + 1], z: origPos[idx + 2] },
            isUpper,
            options.archBox || undefined,
            options.combinedBox || undefined
          );
          if (sampled) {
            col[idx] = srgbToLinear(sampled[0]) * (1 - w) + mucosalR * w;
            col[idx + 1] = srgbToLinear(sampled[1]) * (1 - w) + mucosalG * w;
            col[idx + 2] = srgbToLinear(sampled[2]) * (1 - w) + mucosalB * w;
          } else {
            col[idx] = mucosalR;
            col[idx + 1] = mucosalG;
            col[idx + 2] = mucosalB;
          }
        } else {
          col[idx] = col[idx] * (1 - w) + mucosalR * w;
          col[idx + 1] = col[idx + 1] * (1 - w) + mucosalG * w;
          col[idx + 2] = col[idx + 2] * (1 - w) + mucosalB * w;
        }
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
      } else if (useTexFallback && options?.pentaTextures) {
        const triIdx = Math.floor(i / 3);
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
        const sampled = samplePentaTextureColor(
          options.pentaTextures,
          { x, y, z },
          isUpper,
          options.archBox || undefined,
          options.combinedBox || undefined,
          { x: nX / nLen, y: nY / nLen, z: nZ / nLen }
        );
        if (sampled) {
          col[idx] = srgbToLinear(sampled[0]);
          col[idx + 1] = srgbToLinear(sampled[1]);
          col[idx + 2] = srgbToLinear(sampled[2]);
        }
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
          // Cervical CEJ height of the placed tooth in world coordinates
          const placedCejZ = p.position.z + (isUpper ? 1.52 : -1.52) * p.scale;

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

          // Natural human oral mucosa coloration (free margin light coral -> attached gingiva rose)
          let gR = 0.933, gG = 0.430, gB = 0.520;
          if (dist <= 1.12) {
            gR = 0.965; gG = 0.540; gB = 0.620; // Vibrant healthy free gingival collar
          } else if (dist <= 1.28) {
            const tZone = (dist - 1.12) / 0.16;
            gR = 0.965 * (1 - tZone) + 0.933 * tZone;
            gG = 0.540 * (1 - tZone) + 0.430 * tZone;
            gB = 0.620 * (1 - tZone) + 0.520 * tZone;
          } else {
            const tZone = Math.min(1.0, (dist - 1.30) / 0.15);
            gR = 0.933 * (1 - tZone) + 0.865 * tZone;
            gG = 0.430 * (1 - tZone) + 0.315 * tZone;
            gB = 0.520 * (1 - tZone) + 0.420 * tZone;
          }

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
 * Incorporates 3D scalloped CEJ margins and clinical emergence profile modes (Anatomical, Ovate Pontic, Implant).
 * Cached by morphology, arch & emergence mode for <0.1ms cloning.
 */
export function createLibraryToothGeometry(
  morphology: ToothMorphologyType,
  isUpper: boolean,
  emergenceProfile: EmergenceProfileType = 'anatomical'
): THREE.BufferGeometry {
  const cacheKey = `${morphology}:${isUpper ? 'u' : 'l'}:${emergenceProfile}`;
  const cached = libraryGeometryCache.get(cacheKey);
  if (cached) {
    return cached.clone();
  }

  const segU = 36;
  const segV = 24;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  // Anatomical dimensions in mm:
  // u axis = Buccal (+u) to Lingual (-u), v axis = Mesial (+v) to Distal (-v)
  let ru = 4.2;
  let rv = 4.0;
  let crownHeight = 5.2;

  if (morphology === 'central') {
    ru = 3.8;
    rv = isUpper ? 4.4 : 3.2;
    crownHeight = isUpper ? 6.8 : 5.8;
  } else if (morphology === 'lateral') {
    ru = 3.6;
    rv = isUpper ? 3.7 : 3.2;
    crownHeight = isUpper ? 6.4 : 5.5;
  } else if (morphology === 'canine') {
    ru = 4.2;
    rv = 4.0;
    crownHeight = isUpper ? 6.8 : 6.2;
  } else if (morphology === 'premolar') {
    ru = 4.5;
    rv = 3.9;
    crownHeight = 6.4;
  } else if (morphology === 'molar1') {
    ru = 5.3;
    rv = 5.2;
    crownHeight = 6.0;
  } else if (morphology === 'molar2') {
    ru = 4.9;
    rv = 4.7;
    crownHeight = 5.2;
  }

  const sign = isUpper ? -1 : 1; // Upper crown tip points toward -Z, cervical collar toward +Z

  for (let iv = 0; iv <= segV; iv++) {
    // t in [0, 1]: 0 = occlusal/incisal center, 0.80 = cervical CEJ line, 1.0 = closed apical emergence base
    const t = iv / segV;

    for (let iu = 0; iu <= segU; iu++) {
      const theta = (iu / segU) * Math.PI * 2;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);

      // Superellipse radial profile for realistic squarish-rounded molar/incisor outlines
      const p = morphology === 'molar1' || morphology === 'molar2' ? 2.45 : 2.15;
      const denom = Math.pow(
        Math.pow(Math.abs(cosT), p) + Math.pow(Math.abs(sinT), p),
        1 / p
      ) || 1;
      const baseU = (cosT / denom) * smoothstep(0.0, 0.85, t);
      const baseV = (sinT / denom) * smoothstep(0.0, 0.85, t);

      // Equatorial anatomical bulge & subgingival emergence root profile
      let radialEnv = 1.0;
      if (t <= 0.80) {
        radialEnv = Math.sin((t / 0.80) * Math.PI * 0.78) * 1.06;
      } else {
        const rootT = (t - 0.80) / 0.20; // 0 (CEJ) -> 1 (Apex)
        if (emergenceProfile === 'ovate') {
          // Ovate Pontic (smooth convex egg-dome for aligners and tissue conditioning)
          radialEnv = Math.sqrt(Math.max(0, 1.0 - rootT * rootT)) * 0.76;
        } else if (emergenceProfile === 'implant') {
          // Implant Subcritical Contour (Su & Weisgold concave S-curve flare into platform)
          const concave = 0.74 * Math.pow(1.0 - rootT, 1.5) + 0.32 * (1.0 - rootT);
          radialEnv = Math.max(0, concave);
        } else {
          // Anatomical Natural root trunk collar
          radialEnv = Math.max(0, (1.0 - Math.pow(rootT, 1.25)) * 0.72);
        }
      }

      const uNorm = baseU * radialEnv;
      const vNorm = baseV * radialEnv;

      // Occlusal / Incisal 3D Cusp & Fissure Morphology (active on coronal table t < 0.58)
      const tableEnv = 1.0 - smoothstep(0.28, 0.62, t);
      let anatomyOffset = 0;
      let fissureDepth = 0;
      let cuspPeak = 0;

      if (morphology === 'molar1' || morphology === 'molar2') {
        const cMB = Math.exp(-((uNorm - 0.44) ** 2 / 0.16 + (vNorm + 0.42) ** 2 / 0.16)) * 1.0;
        const cDB = Math.exp(-((uNorm - 0.40) ** 2 / 0.15 + (vNorm - 0.42) ** 2 / 0.15)) * 0.9;
        const cML = Math.exp(-((uNorm + 0.42) ** 2 / 0.18 + (vNorm + 0.36) ** 2 / 0.18)) * 0.96;
        const cDL = Math.exp(-((uNorm + 0.38) ** 2 / 0.14 + (vNorm - 0.44) ** 2 / 0.14)) * 0.84;
        const grooveMD = Math.exp(-(uNorm * uNorm) / 0.032) * Math.exp(-(vNorm * vNorm) / 0.5);
        const grooveBL = Math.exp(-(vNorm * vNorm) / 0.03) * Math.exp(-(uNorm * uNorm) / 0.48);
        const margRidge =
          Math.exp(-((Math.abs(vNorm) - 0.7) ** 2) / 0.04) *
          Math.exp(-(uNorm * uNorm) / 0.36) *
          0.46;

        cuspPeak = Math.max(cMB, cDB, cML, cDL, margRidge);
        fissureDepth = Math.max(grooveMD, grooveBL * 0.82);
        anatomyOffset = 1.35 * cuspPeak - 1.05 * fissureDepth;
      } else if (morphology === 'premolar') {
        const cB = Math.exp(-((uNorm - 0.44) ** 2 / 0.18 + (vNorm * vNorm) / 0.3)) * 1.05;
        const cL = Math.exp(-((uNorm + 0.42) ** 2 / 0.16 + (vNorm * vNorm) / 0.26)) * 0.9;
        const grooveMD = Math.exp(-(uNorm * uNorm) / 0.03) * Math.exp(-(vNorm * vNorm) / 0.38);
        cuspPeak = Math.max(cB, cL);
        fissureDepth = grooveMD;
        anatomyOffset = 1.25 * cuspPeak - 0.95 * fissureDepth;
      } else if (morphology === 'canine') {
        const coneTip = Math.exp(-((uNorm - 0.18) ** 2 / 0.22 + (vNorm * vNorm) / 0.22)) * 1.45;
        const cingulum = Math.exp(-((uNorm + 0.45) ** 2 / 0.18 + (vNorm * vNorm) / 0.28)) * 0.45;
        cuspPeak = Math.max(coneTip, cingulum);
        anatomyOffset = cuspPeak;
      } else {
        // Central / Lateral Incisor chisel blade + lingual fossa + cingulum
        const incisalBlade =
          Math.exp(-((uNorm - 0.22) ** 2) / 0.09) *
          (1.0 - 0.22 * Math.pow(vNorm, 2)) *
          1.25;
        const lingualFossa =
          Math.exp(-((uNorm + 0.15) ** 2 / 0.16 + (vNorm * vNorm) / 0.28)) * 0.45;
        const cingulum =
          Math.exp(-((uNorm + 0.52) ** 2 / 0.16 + (vNorm * vNorm) / 0.28)) * 0.55;
        cuspPeak = Math.max(incisalBlade, cingulum);
        fissureDepth = lingualFossa;
        anatomyOffset = incisalBlade + cingulum - lingualFossa;
      }

      const x = uNorm * ru;
      const y = vNorm * rv;

      // 3D Anatomical Scalloped CEJ Curve (peaks coronally at mesial/distal, dips apically at buccal/lingual)
      const cejScallop = (Math.sin(theta) ** 2 * 0.40 - Math.cos(theta) * 0.15) * smoothstep(0.65, 0.85, t);

      // Vertical Z coordinate centered around 0 (occlusal at sign * crownHeight * 0.46, cervical at -sign * crownHeight * 0.35)
      const zBase = (0.46 - smoothstep(0.08, 0.92, t) * 0.94) * crownHeight;
      const z = sign * (zBase + anatomyOffset * tableEnv - cejScallop);

      positions.push(x, y, z);

      // Clinical VITA Enamel -> Cervical Dentin -> Subgingival Emergence Shading
      const cervFactor = smoothstep(0.45, 0.82, t);
      const rootCollarMask = smoothstep(0.82, 0.94, t);
      const fisShade = Math.min(1, fissureDepth * tableEnv * 1.1);

      // Luminous translucent pearl-ivory enamel (RGB in 0..1)
      const eR = 0.98 - cervFactor * 0.03 - fisShade * 0.12 + cuspPeak * 0.02;
      const eG = 0.96 - cervFactor * 0.05 - fisShade * 0.16 + cuspPeak * 0.02;
      const eB = 0.92 - cervFactor * 0.09 - fisShade * 0.20 + cuspPeak * 0.015;

      // Clean natural dentin-cementum cervical finish line (RGB: 0.94, 0.88, 0.80)
      const gR = emergenceProfile === 'implant' ? 0.90 : 0.94;
      const gG = emergenceProfile === 'implant' ? 0.85 : 0.88;
      const gB = emergenceProfile === 'implant' ? 0.78 : 0.80;

      colors.push(
        eR * (1 - rootCollarMask) + gR * rootCollarMask,
        eG * (1 - rootCollarMask) + gG * rootCollarMask,
        eB * (1 - rootCollarMask) + gB * rootCollarMask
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
        // Occlusal apex closure fan (non-degenerate)
        if (isUpper) {
          indices.push(a, b, c);
        } else {
          indices.push(a, c, b);
        }
      } else if (iv === segV - 1) {
        // Apical root / pontic base closure fan (non-degenerate)
        if (isUpper) {
          indices.push(a, b, d);
        } else {
          indices.push(a, d, b);
        }
      } else {
        // Manifold quad body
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
        Math.abs(op.scale - 1) > 0.01;
      if (!isMoved) continue;

      const tGeom = extractToothCrownGeometry(archGeom, t);
      const ox = op.offsetMm.x || 0;
      const oy = op.offsetMm.y || 0;
      const oz = op.offsetMm.z || 0;
      const rot = op.rotationDeg || 0;
      const scale = op.scale || 1.0;

      const mat = new THREE.Matrix4();
      const pos = new THREE.Vector3(t.center.x + ox, t.center.y + oy, t.center.z + oz);
      const quat = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(0, 0, (rot * Math.PI) / 180)
      );
      const scl = new THREE.Vector3(scale, scale, scale);
      mat.compose(pos, quat, scl);
      appendGeometryTriangles(tGeom, mat);
    }
  } else {
    appendGeometryTriangles(archGeom);
  }

  for (const item of placedTeeth) {
    if (item.isUpper !== isUpper) continue;
    const tGeom = createLibraryToothGeometry(item.morphology, item.isUpper, item.emergenceProfile);
    const mat = new THREE.Matrix4();
    const subgingivalOffsetZ = (item.isUpper ? 1 : -1) * (item.subgingivalDepthMm || 0);
    const pos = new THREE.Vector3(
      item.position.x,
      item.position.y,
      item.position.z + subgingivalOffsetZ
    );
    const quat = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(0, 0, (item.rotationDeg * Math.PI) / 180)
    );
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
