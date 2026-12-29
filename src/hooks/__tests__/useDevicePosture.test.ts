import { describe, it, expect } from 'vitest';
import { computeDevicePostureMetrics } from '../useDevicePosture';

describe('useDevicePosture / computeDevicePostureMetrics (Phone, Tablet & Foldable)', () => {
  it('classifies phone portrait (390x844) as stacked layout with compact HUD', () => {
    const m = computeDevicePostureMetrics({ width: 390, height: 844, isCoarsePointer: true });
    expect(m.formFactor).toBe('phone-portrait');
    expect(m.preferSideBySide).toBe(false);
    expect(m.compactHudRecommended).toBe(true);
    expect(m.isFoldableDualScreen).toBe(false);
  });

  it('classifies phone landscape (844x390) as side-by-side layout with compact HUD', () => {
    const m = computeDevicePostureMetrics({ width: 844, height: 390, isCoarsePointer: true });
    expect(m.formFactor).toBe('phone-landscape');
    expect(m.preferSideBySide).toBe(true);
    expect(m.compactHudRecommended).toBe(true);
  });

  it('classifies iPad portrait (768x1024) as tablet-portrait stacked layout', () => {
    const m = computeDevicePostureMetrics({ width: 768, height: 1024, isCoarsePointer: true });
    expect(m.formFactor).toBe('tablet-portrait');
    expect(m.preferSideBySide).toBe(false);
  });

  it('classifies iPad landscape (1180x820) as tablet-landscape side-by-side layout', () => {
    const m = computeDevicePostureMetrics({ width: 1180, height: 820, isCoarsePointer: true });
    expect(m.formFactor).toBe('tablet-landscape');
    expect(m.preferSideBySide).toBe(true);
  });

  it('detects W3C dual-screen Book Fold (e.g. Surface Duo / iPhone Duo) with exact hinge gap', () => {
    const m = computeDevicePostureMetrics({
      width: 1114,
      height: 720,
      segments: [
        { left: 0, top: 0, width: 540, height: 720 },
        { left: 574, top: 0, width: 540, height: 720 },
      ],
      posture: 'folded',
      isCoarsePointer: true,
    });
    expect(m.formFactor).toBe('foldable-book');
    expect(m.horizontalSegments).toBe(2);
    expect(m.leftSegmentWidthPx).toBe(540);
    expect(m.rightSegmentWidthPx).toBe(540);
    expect(m.hingeSizePx).toBe(34);
    expect(m.preferSideBySide).toBe(true);
    expect(m.isFoldableDualScreen).toBe(true);
  });

  it('detects W3C Tabletop Flex Fold (2 vertical segments) with exact top segment & hinge gap', () => {
    const m = computeDevicePostureMetrics({
      width: 720,
      height: 1114,
      segments: [
        { left: 0, top: 0, width: 720, height: 540 },
        { left: 0, top: 574, width: 720, height: 540 },
      ],
      posture: 'folded',
      isCoarsePointer: true,
    });
    expect(m.formFactor).toBe('foldable-tabletop');
    expect(m.verticalSegments).toBe(2);
    expect(m.topSegmentHeightPx).toBe(540);
    expect(m.hingeSizePx).toBe(34);
    expect(m.preferSideBySide).toBe(false);
    expect(m.isFoldableDualScreen).toBe(true);
  });

  it('detects unfolded near-square touch foldable (e.g. iPhone Duo / Galaxy Z Fold 820x900) as book mode', () => {
    const m = computeDevicePostureMetrics({ width: 820, height: 900, isCoarsePointer: true });
    expect(m.formFactor).toBe('foldable-book');
    expect(m.preferSideBySide).toBe(true);
    expect(m.isFoldableDualScreen).toBe(true);
  });

  it('classifies wide desktop (1440x900) as desktop with expanded HUD', () => {
    const m = computeDevicePostureMetrics({ width: 1440, height: 900, isCoarsePointer: false });
    expect(m.formFactor).toBe('desktop');
    expect(m.preferSideBySide).toBe(true);
    expect(m.compactHudRecommended).toBe(false);
  });
});
