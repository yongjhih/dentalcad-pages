import { useEffect, useState } from 'react';

export type DeviceFormFactor =
  | 'phone-portrait'
  | 'phone-landscape'
  | 'tablet-portrait'
  | 'tablet-landscape'
  | 'foldable-book'
  | 'foldable-tabletop'
  | 'desktop';

export interface ViewportSegmentMetrics {
  /** Number of horizontal viewport segments (2 = side-by-side book fold, e.g. iPhone Duo / Fold / Surface Duo) */
  horizontalSegments: number;
  /** Number of vertical viewport segments (2 = top/bottom tabletop flex fold) */
  verticalSegments: number;
  /** Physical fold posture from W3C Device Posture API when supported */
  posture: 'continuous' | 'folded';
  /** Exact left segment width (px) in horizontal dual-screen book mode, or null if single continuous display */
  leftSegmentWidthPx: number | null;
  /** Exact right segment width (px) in horizontal dual-screen book mode, or null */
  rightSegmentWidthPx: number | null;
  /** Exact top segment height (px) in vertical tabletop fold mode, or null */
  topSegmentHeightPx: number | null;
  /** Hinge / fold crease thickness (px) to keep clear of interactive controls */
  hingeSizePx: number;
  /** Classified ergonomic device form factor */
  formFactor: DeviceFormFactor;
  /** Recommended default workspace split direction */
  preferSideBySide: boolean;
  /** True when viewport is a touch tablet/foldable/phone with constrained 3D pane height or width */
  compactHudRecommended: boolean;
  /** True when device is a dual-screen / foldable posture */
  isFoldableDualScreen: boolean;
  /** Current viewport CSS pixel dimensions */
  width: number;
  height: number;
}

interface ExperimentalViewportSegment {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface WindowWithFoldableApis extends Window {
  viewport?: {
    segments?: ExperimentalViewportSegment[] | null;
  };
}

interface NavigatorWithPosture extends Navigator {
  devicePosture?: {
    type?: 'continuous' | 'folded';
    addEventListener?: (type: string, listener: EventListener) => void;
    removeEventListener?: (type: string, listener: EventListener) => void;
  };
}

/**
 * Pure helper to classify viewport dimensions + optional W3C Viewport Segments / Device Posture
 * into a deterministic layout profile for Phone, Tablet (iPad), Foldable (Book & Tabletop), and Desktop.
 */
export function computeDevicePostureMetrics(params: {
  width: number;
  height: number;
  segments?: ExperimentalViewportSegment[] | null;
  mqHorizontalTwo?: boolean;
  mqVerticalTwo?: boolean;
  posture?: 'continuous' | 'folded';
  isCoarsePointer?: boolean;
}): ViewportSegmentMetrics {
  const width = Math.max(320, Math.round(params.width || 1280));
  const height = Math.max(320, Math.round(params.height || 800));
  const aspect = width / height;
  const segments = params.segments && params.segments.length >= 2 ? params.segments : null;
  const posture: 'continuous' | 'folded' = params.posture === 'folded' ? 'folded' : 'continuous';

  let horizontalSegments = params.mqHorizontalTwo ? 2 : 1;
  let verticalSegments = params.mqVerticalTwo ? 2 : 1;
  let leftSegmentWidthPx: number | null = null;
  let rightSegmentWidthPx: number | null = null;
  let topSegmentHeightPx: number | null = null;
  let hingeSizePx = 0;

  if (segments && segments.length >= 2) {
    const s0 = segments[0];
    const s1 = segments[1];
    // Horizontal side-by-side segments (Book fold: left & right panes separated by vertical hinge)
    if (Math.abs(s1.left - s0.left) > Math.abs(s1.top - s0.top)) {
      horizontalSegments = 2;
      verticalSegments = 1;
      const leftSeg = s0.left <= s1.left ? s0 : s1;
      const rightSeg = s0.left <= s1.left ? s1 : s0;
      leftSegmentWidthPx = Math.round(leftSeg.width);
      rightSegmentWidthPx = Math.round(rightSeg.width);
      hingeSizePx = Math.max(0, Math.round(rightSeg.left - (leftSeg.left + leftSeg.width)));
    } else {
      // Vertical top/bottom segments (Tabletop / Flex mode separated by horizontal hinge)
      verticalSegments = 2;
      horizontalSegments = 1;
      const topSeg = s0.top <= s1.top ? s0 : s1;
      const bottomSeg = s0.top <= s1.top ? s1 : s0;
      topSegmentHeightPx = Math.round(topSeg.height);
      hingeSizePx = Math.max(0, Math.round(bottomSeg.top - (topSeg.top + topSeg.height)));
    }
  } else if (horizontalSegments === 2) {
    leftSegmentWidthPx = Math.floor(width / 2);
    rightSegmentWidthPx = width - leftSegmentWidthPx;
  } else if (verticalSegments === 2) {
    topSegmentHeightPx = Math.floor(height / 2);
  }

  // Heuristic for unfolded book-style foldables on browsers that don't expose Viewport Segments yet
  // (e.g. iPhone Fold/Duo, Galaxy Z Fold unfolded ~710-960px wide near-square aspect 0.80..1.25 with touch)
  const isNearSquareUnfolded =
    Boolean(params.isCoarsePointer) &&
    width >= 680 &&
    width <= 1020 &&
    height >= 600 &&
    aspect >= 0.78 &&
    aspect <= 1.28;

  let formFactor: DeviceFormFactor;
  if (horizontalSegments >= 2) {
    formFactor = 'foldable-book';
  } else if (verticalSegments >= 2) {
    formFactor = 'foldable-tabletop';
  } else if (isNearSquareUnfolded) {
    formFactor = 'foldable-book';
  } else if (width < 640 && height >= width) {
    formFactor = 'phone-portrait';
  } else if (height <= 500 && width > height) {
    formFactor = 'phone-landscape';
  } else if (width < 1024 && height > width) {
    formFactor = 'tablet-portrait';
  } else if (width < 1280 && (params.isCoarsePointer || width < 1024)) {
    formFactor = 'tablet-landscape';
  } else {
    formFactor = 'desktop';
  }

  const isFoldableDualScreen =
    formFactor === 'foldable-book' || formFactor === 'foldable-tabletop';

  // Side-by-side dual pane is ideal for Desktop, Tablet Landscape, Foldable Book, AND Phone Landscape!
  // Stacked vertical split is ideal for Phone Portrait, Tablet Portrait, and Foldable Tabletop!
  const preferSideBySide =
    formFactor === 'desktop' ||
    formFactor === 'tablet-landscape' ||
    formFactor === 'foldable-book' ||
    formFactor === 'phone-landscape';

  const estimated3dPaneW =
    leftSegmentWidthPx ?? (preferSideBySide ? Math.round(width * 0.56) : width);
  const estimated3dPaneH =
    topSegmentHeightPx ?? (preferSideBySide ? height - 56 : Math.round(height * 0.48));

  // Auto-collapse floating bottom HUD whenever the 3D pane is narrow or short so the 3D arch stays unobstructed
  const compactHudRecommended = estimated3dPaneW < 520 || estimated3dPaneH < 460;

  return {
    horizontalSegments,
    verticalSegments,
    posture,
    leftSegmentWidthPx,
    rightSegmentWidthPx,
    topSegmentHeightPx,
    hingeSizePx,
    formFactor,
    preferSideBySide,
    compactHudRecommended,
    isFoldableDualScreen,
    width,
    height,
  };
}

function readCurrentPostureMetrics(): ViewportSegmentMetrics {
  if (typeof window === 'undefined') {
    return computeDevicePostureMetrics({ width: 1280, height: 800 });
  }
  const win = window as WindowWithFoldableApis;
  const nav = navigator as NavigatorWithPosture;
  const mqH2 =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(horizontal-viewport-segments: 2)').matches
      : false;
  const mqV2 =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(vertical-viewport-segments: 2)').matches
      : false;
  const isCoarse =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(pointer: coarse)').matches
      : false;

  return computeDevicePostureMetrics({
    width: window.innerWidth,
    height: window.innerHeight,
    segments: win.viewport?.segments ?? null,
    mqHorizontalTwo: mqH2,
    mqVerticalTwo: mqV2,
    posture: nav.devicePosture?.type,
    isCoarsePointer: isCoarse,
  });
}

/**
 * React hook subscribing to viewport resize, orientation changes, W3C Viewport Segments
 * (horizontal/vertical foldable screens), and W3C Device Posture API changes.
 */
export function useDevicePosture(): ViewportSegmentMetrics {
  const [metrics, setMetrics] = useState<ViewportSegmentMetrics>(() => readCurrentPostureMetrics());

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const update = () => setMetrics(readCurrentPostureMetrics());

    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    const nav = navigator as NavigatorWithPosture;
    nav.devicePosture?.addEventListener?.('change', update);

    const mqH2 =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(horizontal-viewport-segments: 2)')
        : null;
    const mqV2 =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(vertical-viewport-segments: 2)')
        : null;
    mqH2?.addEventListener?.('change', update);
    mqV2?.addEventListener?.('change', update);

    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
      nav.devicePosture?.removeEventListener?.('change', update);
      mqH2?.removeEventListener?.('change', update);
      mqV2?.removeEventListener?.('change', update);
    };
  }, []);

  return metrics;
}
