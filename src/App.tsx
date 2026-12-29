import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  DEFAULT_CASE_BUNDLE,
  fetchCaseManifest,
  buildCaseBundleFromFiles,
  buildCaseBundlesFromFiles,
  updateCaseStlInIndexedDB,
  loadAllCasesFromIndexedDB,
  deleteCaseFromIndexedDB,
  updateStoredCaseMeshStats,
  saveLastActiveCaseId,
  getLastActiveCaseId,
  ViewportSettings,
  CameraPreset,
  DentalCaseBundle,
  MeshGeometryStats,
  ThemeMode,
  LocaleMode,
  OcclusogramStats,
  OrthoArchMetrics,
  CaliperMeasurement,
  Point3D,
  DEFAULT_ARTICULATOR_SETTINGS,
  DEFAULT_ORTHO_ARCH_METRICS,
  DEFAULT_MODEL_DIFF_SETTINGS,
  DEFAULT_MODEL_DIFF_STATS,
  DEFAULT_MODEL_EDIT_SETTINGS,
  ModelDiffStats,
  SegmentedToothInfo,
  createCaliperMeasurement,
  LOCALE_STORAGE_KEY,
  tr,
  detectInitialLocale,
  parseUrlDataParameter,
  ParsedUrlDataParam,
  ViewerUrlState,
  ViewerTabType,
  CameraTransform,
  parseViewerUrlParams,
  loadPersistedViewerState,
  savePersistedViewerState,
  updateBrowserUrl,
  resolveShowcaseScenarioState,
  DEFAULT_ARTICULATOR_STROKES,
} from '@dentalcad-pages/core';
import {
  Header,
  DentalViewer3D,
  CaseDossier,
  PentaGallery,
  ArticulatorPanel,
  ModelDiffPanel,
  ModelEditorPanel,
  CadToolsPanel,
  XmlInspector,
  AskAiDrawer,
  ViewerControlPayload,
  FeatureShowcaseModal,
  ShowcaseScenarioId,
} from '@dentalcad-pages/viewer';
import {
  FileText,
  Image as ImageIcon,
  Sliders,
  Code,
  Activity,
  GitCompare,
  Wand2,
  Upload,
  Link as LinkIcon,
  Copy,
  Check,
  X,
  PanelRightClose,
  PanelRightOpen,
  ChevronDown,
  ChevronUp,
  Columns2,
  Rows2,
} from 'lucide-react';
import { useDevicePosture } from './hooks/useDevicePosture';

type TabType = ViewerTabType;
type MobileLayoutMode = 'split' | '3d' | 'panel';

const FALLBACK_STATS: MeshGeometryStats = {
  upperTriangles: 0,
  lowerTriangles: 0,
  upperDimensions: { width: 0, depth: 0, height: 0 },
  lowerDimensions: { width: 0, depth: 0, height: 0 },
};

const DEFAULT_OCCLUSOGRAM_STATS: OcclusogramStats = {
  minClearanceMm: 0.08,
  meanContactClearanceMm: 0.42,
  contactAreaMm2: 38.4,
  heavyCollisionAreaMm2: 4.2,
  leftContactPercent: 49,
  rightContactPercent: 51,
  anteriorContactPercent: 24,
  posteriorContactPercent: 76,
  totalContactPoints: 142,
};

const THEME_STORAGE_KEY = 'dentalcad_theme';
const SIDEBAR_WIDTH_STORAGE_KEY = 'dentalcad_sidebar_width';
const DEFAULT_SIDEBAR_WIDTH = 500;
const MIN_SIDEBAR_WIDTH = 320;
const MAX_SIDEBAR_WIDTH = 880;

export const App: React.FC = () => {
  // Parse URL search parameters on boot, or fallback to the last saved state from localStorage if no query is provided
  const initialViewerParams = useMemo(() => {
    if (typeof window === 'undefined') return {};
    const hasSearch = Boolean(
      window.location.search && window.location.search.replace(/^\?/, '').trim()
    );
    if (hasSearch) {
      return parseViewerUrlParams(window.location.search);
    }
    return loadPersistedViewerState() || {};
  }, []);

  // Theme state (Light / Dark mode)
  const [theme, setTheme] = useState<ThemeMode>(() => {
    if (initialViewerParams.theme) return initialViewerParams.theme;
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'light' || saved === 'dark') return saved;
    } catch {
      // ignore
    }
    return 'dark';
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  // Language / Locale state: auto-detect browser language; default to English ('en') if non-Chinese or undetectable
  const [locale, setLocale] = useState<LocaleMode>(
    () => initialViewerParams.locale || detectInitialLocale()
  );

  useEffect(() => {
    document.documentElement.lang = locale;
    try {
      localStorage.setItem(LOCALE_STORAGE_KEY, locale);
    } catch {
      // ignore
    }
  }, [locale]);

  const handleToggleLocale = useCallback(() => {
    setLocale((prev) => (prev === 'zh-TW' ? 'en' : 'zh-TW'));
  }, []);

  // Case Registry state (builtin manifest + browser IndexedDB persisted cases)
  const [cases, setCases] = useState<DentalCaseBundle[]>([DEFAULT_CASE_BUNDLE]);
  const [activeCaseId, setActiveCaseId] = useState<string>(
    initialViewerParams.caseId || DEFAULT_CASE_BUNDLE.id
  );
  const [pendingUrlDataParam, setPendingUrlDataParam] = useState<ParsedUrlDataParam | null>(null);
  const [copiedUrlPath, setCopiedUrlPath] = useState<boolean>(false);
  const urlParamFileInputRef = useRef<HTMLInputElement>(null);

  // Select case and remember in localStorage
  const handleSelectCase = useCallback((caseId: string) => {
    setActiveCaseId(caseId);
    saveLastActiveCaseId(caseId);
  }, []);

  // Load both manifest.json, persisted IndexedDB cases, AND ?url= query parameter on startup
  useEffect(() => {
    Promise.all([fetchCaseManifest(), loadAllCasesFromIndexedDB()]).then(
      async ([manifest, storedCases]) => {
        const storedIds = new Set(storedCases.map((c) => c.id));
        const builtinCases = manifest.cases.filter((c) => !storedIds.has(c.id));
        const mergedCases = [...storedCases, ...builtinCases];
        setCases(mergedCases);

        const urlParams = new URLSearchParams(window.location.search);
        const requestedCase = initialViewerParams.caseId || urlParams.get('case');
        const rawUrlParam = urlParams.get('url');
        const lastSavedCaseId = getLastActiveCaseId();

        // Handle ?url="..." query parameter (e.g. ?url="/Users/.../Export_297077963.zip" or https://.../case.zip)
        if (rawUrlParam) {
          const parsedUrl = parseUrlDataParameter(rawUrlParam);

          // 1. If the inferred case ID is already persisted in browser IndexedDB, activate it immediately!
          const existingMatch = parsedUrl.inferredCaseId
            ? mergedCases.find((c) => c.id === parsedUrl.inferredCaseId)
            : undefined;
          if (existingMatch) {
            handleSelectCase(existingMatch.id);
            return;
          }

          // 2. If it is a remote HTTP/HTTPS URL (or localhost HTTP relay), attempt direct fetch + ZIP unpack
          if (parsedUrl.isRemoteHttpUrl) {
            try {
              const resp = await fetch(parsedUrl.cleanedUrlOrPath);
              if (resp.ok) {
                const blob = await resp.blob();
                const fetchedFile = new File([blob], parsedUrl.fileName, {
                  type: blob.type || 'application/octet-stream',
                });
                const imported = await buildCaseBundleFromFiles(
                  [fetchedFile],
                  DEFAULT_CASE_BUNDLE
                );
                setCases((prev) => [
                  imported,
                  ...prev.filter((c) => c.id !== imported.id),
                ]);
                handleSelectCase(imported.id);
                return;
              }
            } catch {
              // Fall through to interactive local/manual picker banner
            }
          }

          // 3. Local filesystem path (/Users/..., file://...) or blocked CORS URL:
          // Browser security sandbox blocks silent reading of local disk paths without user gesture,
          // so present a 1-click pre-targeted loader banner for that exact path/ZIP.
          setPendingUrlDataParam(parsedUrl);
        }

        if (requestedCase && mergedCases.some((c) => c.id === requestedCase)) {
          setActiveCaseId(requestedCase);
        } else if (lastSavedCaseId && mergedCases.some((c) => c.id === lastSavedCaseId)) {
          setActiveCaseId(lastSavedCaseId);
        } else if (storedCases.length > 0) {
          setActiveCaseId(storedCases[0].id);
        } else if (manifest.defaultCaseId) {
          setActiveCaseId(manifest.defaultCaseId);
        }
      }
    );
  }, [handleSelectCase]);

  const activeCase = useMemo(
    () => cases.find((c) => c.id === activeCaseId) || cases[0] || DEFAULT_CASE_BUNDLE,
    [cases, activeCaseId]
  );

  // Dynamic mesh statistics computed directly from the loaded STL geometries
  const [meshStats, setMeshStats] = useState<MeshGeometryStats>(
    activeCase.defaultMeshStats || FALLBACK_STATS
  );

  // Occlusogram & Arch Metrics
  const [occlusogramStats, setOcclusogramStats] = useState<OcclusogramStats>(
    DEFAULT_OCCLUSOGRAM_STATS
  );
  const [archMetrics, setArchMetrics] = useState<OrthoArchMetrics>(
    DEFAULT_ORTHO_ARCH_METRICS
  );
  const [modelDiffStats, setModelDiffStats] = useState<ModelDiffStats>(
    DEFAULT_MODEL_DIFF_STATS
  );
  const [segmentedTeeth, setSegmentedTeeth] = useState<SegmentedToothInfo[]>([]);
  const stlExporterRef = useRef<((isUpper: boolean) => void) | null>(null);
  const handleRegisterStlExporter = useCallback((fn: (isUpper: boolean) => void) => {
    stlExporterRef.current = fn;
  }, []);
  const handleExportEditedStl = useCallback((isUpper: boolean) => {
    stlExporterRef.current?.(isUpper);
  }, []);
  const [caliperMeasurements, setCaliperMeasurements] = useState<CaliperMeasurement[]>([
    createCaliperMeasurement(
      'init-u3',
      '上顎尖牙間距 (U3-U3)',
      { x: -17.4, y: -6.2, z: 1.5 },
      { x: 17.4, y: -6.2, z: 1.5 }
    ),
  ]);

  useEffect(() => {
    if (activeCase.defaultMeshStats) {
      setMeshStats(activeCase.defaultMeshStats);
    }
  }, [activeCase]);

  const handleMeshStatsComputed = useCallback(
    (stats: MeshGeometryStats) => {
      setMeshStats(stats);
      if (activeCase.source === 'custom') {
        updateStoredCaseMeshStats(activeCase.id, stats);
      }
    },
    [activeCase.id, activeCase.source]
  );

  const handleAddCaliperMeasurement = useCallback((pointA: Point3D, pointB: Point3D) => {
    setCaliperMeasurements((prev) => {
      const nextIdx = prev.length + 1;
      const m = createCaliperMeasurement(
        `caliper-${Date.now()}-${nextIdx}`,
        `3D 測距 #${nextIdx}`,
        pointA,
        pointB
      );
      return [m, ...prev];
    });
  }, []);

  const handleAddPresetCaliperMeasurement = useCallback(() => {
    setCaliperMeasurements((prev) => {
      const nextIdx = prev.length + 1;
      const presets: Array<{ label: string; a: Point3D; b: Point3D }> = [
        {
          label: '大臼齒間寬 (U6-U6)',
          a: { x: -26.3, y: -28.0, z: 1.2 },
          b: { x: 26.3, y: -28.0, z: 1.2 },
        },
        {
          label: '下顎尖牙間寬 (L3-L3)',
          a: { x: -13.7, y: -5.4, z: 0.4 },
          b: { x: 13.7, y: -5.4, z: 0.4 },
        },
        {
          label: '前牙水平覆蓋 (Overjet)',
          a: { x: 0.0, y: 8.6, z: 1.2 },
          b: { x: 0.0, y: 6.0, z: 1.2 },
        },
      ];
      const pick = presets[(nextIdx - 1) % presets.length];
      const m = createCaliperMeasurement(
        `preset-${Date.now()}-${nextIdx}`,
        pick.label,
        pick.a,
        pick.b
      );
      return [m, ...prev];
    });
  }, []);

  const handleClearCaliperMeasurements = useCallback(() => {
    setCaliperMeasurements([]);
  }, []);

  // Privacy toggle (HIPAA / clinical presentation - default ON)
  const [anonymizePatient, setAnonymizePatient] = useState<boolean>(true);

  // Active right pane tab (default to Articulator & Occlusogram, or restored from URL/persistence)
  const [activeTab, setActiveTab] = useState<TabType>(
    initialViewerParams.activeTab || 'articulator'
  );

  // Collapsible right/bottom sidebar panel state
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(false);

  // Resizable right sidebar width (clamped and persisted in localStorage)
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    try {
      const saved = localStorage.getItem(SIDEBAR_WIDTH_STORAGE_KEY);
      if (saved) {
        const val = parseInt(saved, 10);
        if (!isNaN(val) && val >= MIN_SIDEBAR_WIDTH && val <= MAX_SIDEBAR_WIDTH) {
          return val;
        }
      }
    } catch {
      // ignore
    }
    return DEFAULT_SIDEBAR_WIDTH;
  });

  const [isResizingSidebar, setIsResizingSidebar] = useState<boolean>(false);
  const mainRef = useRef<HTMLElement>(null);

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, sidebarWidth.toString());
    } catch {
      // ignore
    }
  }, [sidebarWidth]);

  const handleResizeStart = (e: React.PointerEvent) => {
    e.preventDefault();
    setIsResizingSidebar(true);
  };

  useEffect(() => {
    if (!isResizingSidebar) return;

    const onPointerMove = (e: PointerEvent) => {
      const mainEl = mainRef.current;
      const rightEdge = mainEl ? mainEl.getBoundingClientRect().right : window.innerWidth;
      const newWidth = rightEdge - e.clientX;
      const maxAllowed = Math.max(
        MIN_SIDEBAR_WIDTH,
        Math.min(MAX_SIDEBAR_WIDTH, (mainEl?.clientWidth ?? window.innerWidth) - 320)
      );
      const clamped = Math.max(MIN_SIDEBAR_WIDTH, Math.min(maxAllowed, Math.round(newWidth)));
      setSidebarWidth(clamped);
    };

    const onPointerUp = () => {
      setIsResizingSidebar(false);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [isResizingSidebar]);

  const handleResizeReset = () => {
    setSidebarWidth(DEFAULT_SIDEBAR_WIDTH);
  };

  const handleResizeKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setSidebarWidth((prev) => Math.min(MAX_SIDEBAR_WIDTH, prev + 24));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      setSidebarWidth((prev) => Math.max(MIN_SIDEBAR_WIDTH, prev - 24));
    } else if (e.key === 'Home') {
      e.preventDefault();
      setSidebarWidth(DEFAULT_SIDEBAR_WIDTH);
    }
  };

  // Ask AI Assistant slide-over drawer state
  const [askAiOpen, setAskAiOpen] = useState<boolean>(false);

  // Interactive Feature Showcase modal state (supports ?showcase=1 URL parameter)
  const [showcaseOpen, setShowcaseOpen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const p = new URLSearchParams(window.location.search).get('showcase');
    return p === '1' || p === 'true';
  });

  // Device form-factor & foldable posture detection (Phone, Tablet/iPad, Foldable Book/Tabletop, Desktop)
  const devicePosture = useDevicePosture();
  const [splitOrientationOverride, setSplitOrientationOverride] = useState<'auto' | 'side' | 'stack'>('auto');
  const isSideBySideLayout =
    splitOrientationOverride === 'side'
      ? true
      : splitOrientationOverride === 'stack'
      ? false
      : devicePosture.preferSideBySide;
  const effectiveSideSidebarWidth = useMemo(() => {
    if (devicePosture.horizontalSegments >= 2 && devicePosture.rightSegmentWidthPx) {
      return devicePosture.rightSegmentWidthPx;
    }
    if (devicePosture.formFactor === 'foldable-book') {
      return Math.max(300, Math.min(440, Math.round(devicePosture.width * 0.46)));
    }
    if (devicePosture.formFactor === 'phone-landscape') {
      return Math.max(260, Math.min(360, Math.round(devicePosture.width * 0.44)));
    }
    if (devicePosture.formFactor === 'tablet-landscape') {
      return Math.max(360, Math.min(460, Math.round(devicePosture.width * 0.41)));
    }
    if (devicePosture.formFactor === 'tablet-portrait') {
      return Math.max(320, Math.min(390, Math.round(devicePosture.width * 0.47)));
    }
    return sidebarWidth;
  }, [devicePosture, sidebarWidth]);

  // Mobile layout ratio mode ('split' | '3d' | 'panel') for small screens
  const [mobileLayoutMode, setMobileLayoutMode] = useState<MobileLayoutMode>('split');
  const mobileBundleInputRef = useRef<HTMLInputElement>(null);
  const mobileUpperInputRef = useRef<HTMLInputElement>(null);
  const mobileLowerInputRef = useRef<HTMLInputElement>(null);

  // Camera presets & free orbit/zoom transform
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>(
    initialViewerParams.cameraPreset || 'front'
  );
  const [currentCameraTransform, setCurrentCameraTransform] = useState<
    CameraTransform | undefined
  >(initialViewerParams.cameraTransform);

  const handleCameraChange = useCallback((cam: CameraTransform) => {
    setCurrentCameraTransform(cam);
  }, []);

  const handlePresetSelect = useCallback((preset: CameraPreset) => {
    setCameraPreset(preset);
    setCurrentCameraTransform(undefined); // Clear free-orbit coordinates so URL reflects the preset view cleanly
  }, []);

  // Viewport 3D settings (with 5-view photo texture mapping, Occlusogram & Virtual Articulator)
  const [viewportSettings, setViewportSettings] = useState<ViewportSettings>(() => ({
    showUpper:
      typeof initialViewerParams.showUpper === 'boolean'
        ? initialViewerParams.showUpper
        : true,
    showLower:
      typeof initialViewerParams.showLower === 'boolean'
        ? initialViewerParams.showLower
        : true,
    occlusionSeparation:
      typeof initialViewerParams.occlusionSeparation === 'number'
        ? initialViewerParams.occlusionSeparation
        : 0,
    shadingMode: initialViewerParams.shadingMode || 'enamel',
    photoTextureMapped:
      typeof initialViewerParams.photoTextureMapped === 'boolean'
        ? initialViewerParams.photoTextureMapped
        : true,
    occlusogramEnabled:
      typeof initialViewerParams.occlusogramEnabled === 'boolean'
        ? initialViewerParams.occlusogramEnabled
        : false,
    occlusogramMaxRangeMm: 1.6,
    caliperToolActive: false,
    showMeasurements: true,
    archDistinction: false,
    wireframeOverlay: false,
    clippingEnabled: false,
    clippingAxis: 'z',
    clippingOffset: 0,
    autoRotate: false,
    lightingIntensity: 1.0,
    articulator: {
      ...DEFAULT_ARTICULATOR_SETTINGS,
      mode: initialViewerParams.articulationMode || DEFAULT_ARTICULATOR_SETTINGS.mode,
      strokes:
        initialViewerParams.articulationStrokes ||
        DEFAULT_ARTICULATOR_SETTINGS.strokes,
    },
    modelDiff: {
      ...DEFAULT_MODEL_DIFF_SETTINGS,
      enabled:
        typeof initialViewerParams.modelDiffEnabled === 'boolean'
          ? initialViewerParams.modelDiffEnabled
          : DEFAULT_MODEL_DIFF_SETTINGS.enabled,
      displayMode:
        initialViewerParams.modelDiffMode || DEFAULT_MODEL_DIFF_SETTINGS.displayMode,
      compareTargetId:
        initialViewerParams.modelDiffTarget || DEFAULT_MODEL_DIFF_SETTINGS.compareTargetId,
    },
    modelEdit: {
      ...DEFAULT_MODEL_EDIT_SETTINGS,
      enabled:
        typeof initialViewerParams.modelEditEnabled === 'boolean'
          ? initialViewerParams.modelEditEnabled
          : DEFAULT_MODEL_EDIT_SETTINGS.enabled,
    },
  }));

  // Synchronize viewer state changes to URL query string and localStorage (for parameterless reloads)
  useEffect(() => {
    const timer = setTimeout(() => {
      const viewerState: ViewerUrlState = {
        caseId: activeCaseId,
        cameraPreset,
        cameraTransform: currentCameraTransform,
        shadingMode: viewportSettings.shadingMode,
        photoTextureMapped: viewportSettings.photoTextureMapped,
        showUpper: viewportSettings.showUpper,
        showLower: viewportSettings.showLower,
        occlusionSeparation: viewportSettings.occlusionSeparation,
        occlusogramEnabled: viewportSettings.occlusogramEnabled,
        modelDiffEnabled: viewportSettings.modelDiff?.enabled,
        modelDiffMode: viewportSettings.modelDiff?.displayMode,
        modelDiffTarget: viewportSettings.modelDiff?.compareTargetId,
        activeTab,
        theme,
        locale,
        articulationMode: viewportSettings.articulator.mode,
        articulationStrokes: viewportSettings.articulator.strokes,
      };
      savePersistedViewerState(viewerState);
      updateBrowserUrl(viewerState);
    }, 200);

    return () => clearTimeout(timer);
  }, [
    activeCaseId,
    cameraPreset,
    currentCameraTransform,
    viewportSettings.shadingMode,
    viewportSettings.photoTextureMapped,
    viewportSettings.showUpper,
    viewportSettings.showLower,
    viewportSettings.occlusionSeparation,
    viewportSettings.occlusogramEnabled,
    viewportSettings.modelDiff?.enabled,
    viewportSettings.modelDiff?.displayMode,
    viewportSettings.modelDiff?.compareTargetId,
    viewportSettings.articulator.mode,
    viewportSettings.articulator.strokes,
    activeTab,
    theme,
    locale,
  ]);

  // Apply live 3D viewer control commands from Ask AI or WebMCP (mcp.html via BroadcastChannel)
  const handleApplyViewerControl = useCallback((payload: ViewerControlPayload) => {
    if (payload.cameraPreset) {
      setCameraPreset(payload.cameraPreset);
    }
    if (payload.modelDiffEnabled) {
      setActiveTab('diff');
    }
    setViewportSettings((prev) => {
      const prevDiff = prev.modelDiff || DEFAULT_MODEL_DIFF_SETTINGS;
      const prevStrokes = prev.articulator.strokes || DEFAULT_ARTICULATOR_STROKES;
      return {
        ...prev,
        shadingMode: payload.shadingMode ?? prev.shadingMode,
        occlusogramEnabled:
          typeof payload.occlusogramEnabled === 'boolean'
            ? payload.occlusogramEnabled
            : prev.occlusogramEnabled,
        occlusionSeparation:
          typeof payload.occlusionSeparation === 'number'
            ? payload.occlusionSeparation
            : prev.occlusionSeparation,
        modelDiff: {
          ...prevDiff,
          enabled:
            typeof payload.modelDiffEnabled === 'boolean'
              ? payload.modelDiffEnabled
              : prevDiff.enabled,
          displayMode: payload.modelDiffMode ?? prevDiff.displayMode,
          compareTargetId: payload.modelDiffTargetId ?? prevDiff.compareTargetId,
        },
        articulator: {
          ...prev.articulator,
          mode: payload.articulationMode ?? prev.articulator.mode,
          strokes: payload.articulationStrokes
            ? { ...prevStrokes, ...payload.articulationStrokes }
            : prev.articulator.strokes,
          progress:
            typeof payload.articulationProgress === 'number'
              ? payload.articulationProgress
              : prev.articulator.progress,
        },
      };
    });
  }, []);

  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    let channel: BroadcastChannel | null = null;
    try {
      channel = new BroadcastChannel('dentalcad_mcp_channel');
      channel.onmessage = (ev) => {
        if (ev?.data?.type === 'DENTALCAD_MCP_CONTROL' && ev.data.payload) {
          handleApplyViewerControl(ev.data.payload);
        }
      };
    } catch {
      // ignore if BroadcastChannel is unsupported in test env
    }
    return () => {
      try {
        channel?.close();
      } catch {
        // ignore
      }
    };
  }, [handleApplyViewerControl]);

  // Import one or multiple new case bundles (supports multiple .zip archives, independent cases & auto-deduplication)
  const handleImportCaseFiles = async (fileList: FileList | File[]) => {
    const newBundles = await buildCaseBundlesFromFiles(fileList, activeCase);
    if (!newBundles || newBundles.length === 0) return;

    setCases((prev) => {
      const newIds = new Set(newBundles.map((b) => b.id));
      const remainingPrev = prev.filter((c) => !newIds.has(c.id));
      return [...newBundles, ...remainingPrev];
    });

    // Select the first imported case
    handleSelectCase(newBundles[0].id);
    setPendingUrlDataParam(null);
  };

  // Replace only upper or lower STL on the current active case and persist to IndexedDB
  const handleCustomStlSelected = async (upper?: File, lower?: File) => {
    const updatedBundle = await updateCaseStlInIndexedDB(activeCase, upper, lower);
    setCases((prev) => {
      const filtered = prev.filter((c) => c.id !== updatedBundle.id);
      return [updatedBundle, ...filtered];
    });
    handleSelectCase(updatedBundle.id);
  };

  // Launch an interactive 3D showcase scenario from FeatureShowcaseModal
  const handleLaunchShowcaseScenario = useCallback(
    (scenario: ShowcaseScenarioId) => {
      setShowcaseOpen(false);
      setSidebarCollapsed(false);

      setViewportSettings((prev) => {
        const resolution = resolveShowcaseScenarioState(scenario, prev);
        if (resolution.activeTab) {
          setActiveTab(resolution.activeTab);
        }
        if (resolution.cameraPreset) {
          handlePresetSelect(resolution.cameraPreset);
        }
        if (resolution.openAskAi) {
          setAskAiOpen(true);
        }
        return resolution.settings;
      });
    },
    [handlePresetSelect]
  );

  // Delete a custom case from IndexedDB
  const handleDeleteCustomCase = async (caseId: string) => {
    await deleteCaseFromIndexedDB(caseId);
    const manifest = await fetchCaseManifest();
    const storedCases = await loadAllCasesFromIndexedDB();
    const storedIds = new Set(storedCases.map((c) => c.id));
    const builtinCases = manifest.cases.filter((c) => !storedIds.has(c.id));
    const nextCases = [...storedCases, ...builtinCases];
    setCases(nextCases.length > 0 ? nextCases : [DEFAULT_CASE_BUNDLE]);

    if (activeCaseId === caseId) {
      const fallbackId = nextCases[0]?.id || DEFAULT_CASE_BUNDLE.id;
      handleSelectCase(fallbackId);
    }
  };

  return (
    <div className="flex flex-col h-screen supports-[height:100dvh]:h-[100dvh] w-screen overflow-hidden bg-slate-50 dark:bg-[#090d16] text-slate-900 dark:text-slate-100 font-sans transition-colors">
      {/* Top Navigation Bar */}
      <Header
        cases={cases}
        activeCase={activeCase}
        onSelectCase={handleSelectCase}
        onImportCaseFiles={handleImportCaseFiles}
        onDeleteCustomCase={handleDeleteCustomCase}
        anonymizePatient={anonymizePatient}
        onToggleAnonymize={() => setAnonymizePatient((v) => !v)}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        locale={locale}
        onToggleLocale={handleToggleLocale}
        onOpenAskAi={() => setAskAiOpen((v) => !v)}
        onOpenShowcase={() => setShowcaseOpen(true)}
        onOpenEditor={() => {
          setSidebarCollapsed(false);
          setActiveTab('editor');
          setViewportSettings((prev) => ({
            ...prev,
            modelEdit: {
              ...(prev.modelEdit || DEFAULT_MODEL_EDIT_SETTINGS),
              enabled: true,
            },
          }));
        }}
      />

      {/* Smart ?url= Local Path / ZIP Quick Loader Banner */}
      {pendingUrlDataParam && (
        <div
          data-testid="url-param-loader-banner"
          className="bg-sky-500/10 dark:bg-sky-950/80 border-b border-sky-500/40 dark:border-sky-800/80 px-3 sm:px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs z-30 flex-shrink-0"
        >
          <div className="flex items-center gap-2 min-w-0">
            <LinkIcon className="w-4 h-4 text-sky-600 dark:text-sky-400 flex-shrink-0" />
            <div className="min-w-0">
              <div className="font-medium text-slate-900 dark:text-slate-100 flex items-center gap-1.5 flex-wrap">
                <span>
                  {tr(
                    locale,
                    '偵測到網址指定載入檔案：',
                    'URL target data detected:'
                  )}
                </span>
                <code className="px-1.5 py-0.5 rounded bg-white/80 dark:bg-slate-900 border border-sky-500/30 font-mono text-[11px] text-sky-700 dark:text-sky-300 truncate max-w-xs sm:max-w-md">
                  {pendingUrlDataParam.cleanedUrlOrPath}
                </code>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-400 truncate">
                {tr(
                  locale,
                  '瀏覽器安全沙盒限制網頁直接讀取本機路徑；請點選下方按鈕授權載入該 ZIP/STL（自動解壓並存入 IndexedDB，下次開啟相同網址即可直接秒開！）',
                  'Browser security requires 1 click to read local disk paths. Select the ZIP/STL once to unpack & cache in IndexedDB for instant loading next time.'
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-shrink-0">
            <input
              ref={urlParamFileInputRef}
              data-testid="url-param-file-input"
              type="file"
              multiple
              accept=".zip,.stl,.xml,.jpg,.jpeg,.png,.pdf,.html,application/zip,application/x-zip-compressed,model/stl,application/sla,application/vnd.ms-pki.stl,application/octet-stream,image/*,application/pdf,text/xml,application/xml"
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  handleImportCaseFiles(e.target.files);
                  e.target.value = '';
                }
              }}
            />
            <button
              type="button"
              data-testid="url-param-copy-path-btn"
              onClick={() => {
                navigator.clipboard?.writeText(pendingUrlDataParam.cleanedUrlOrPath).catch(() => {});
                setCopiedUrlPath(true);
                setTimeout(() => setCopiedUrlPath(false), 2000);
              }}
              className="px-2.5 py-1 rounded bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-medium flex items-center gap-1 transition-colors"
              title={tr(
                locale,
                '複製完整本地路徑（於 macOS 檔案對話框按 ⌘+Shift+G 貼上即可直達）',
                'Copy full local path (press ⌘+Shift+G in macOS file dialog to paste directly)'
              )}
            >
              {copiedUrlPath ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-500" />
                  <span>{tr(locale, '已複製路徑', 'Path Copied')}</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-sky-500" />
                  <span>{tr(locale, '複製路徑 (⌘+Shift+G)', 'Copy Path')}</span>
                </>
              )}
            </button>

            <button
              type="button"
              data-testid="url-param-pick-btn"
              onClick={() => {
                navigator.clipboard?.writeText(pendingUrlDataParam.cleanedUrlOrPath).catch(() => {});
                urlParamFileInputRef.current?.click();
              }}
              className="px-3 py-1 rounded bg-sky-600 hover:bg-sky-500 text-white font-semibold flex items-center gap-1 shadow-sm transition-colors"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>
                {tr(
                  locale,
                  `選擇 ${pendingUrlDataParam.fileName} 載入`,
                  `Load ${pendingUrlDataParam.fileName}`
                )}
              </span>
            </button>

            <button
              type="button"
              data-testid="url-param-dismiss-btn"
              onClick={() => setPendingUrlDataParam(null)}
              className="p-1 rounded text-slate-500 hover:text-slate-900 dark:hover:text-white"
              title={tr(locale, '關閉提示', 'Dismiss banner')}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Main CAD Workspace Layout (Responsive Phone / Tablet / Foldable Dual-Screen Book & Tabletop / Desktop) */}
      <main
        ref={mainRef}
        data-testid="cad-workspace-main"
        data-form-factor={devicePosture.formFactor}
        data-layout-direction={isSideBySideLayout ? 'side-by-side' : 'stacked'}
        className={`flex-1 flex overflow-hidden relative foldable-workspace ${
          isSideBySideLayout ? 'flex-row' : 'flex-col'
        }`}
      >
        {/* Left / Top: 3D Dental CAD Viewport Canvas */}
        <section
          style={
            !sidebarCollapsed && devicePosture.horizontalSegments >= 2 && devicePosture.leftSegmentWidthPx
              ? { width: `${devicePosture.leftSegmentWidthPx}px`, flex: '0 0 auto' }
              : !sidebarCollapsed && devicePosture.verticalSegments >= 2 && devicePosture.topSegmentHeightPx
              ? { height: `${devicePosture.topSegmentHeightPx}px`, flex: '0 0 auto' }
              : undefined
          }
          className={`relative overflow-hidden foldable-pane-primary border-slate-200 dark:border-slate-800 ${
            isSideBySideLayout ? 'border-b-0 flex-1 h-full' : 'border-b'
          } ${
            isResizingSidebar ? 'transition-none select-none' : 'transition-all'
          } ${
            sidebarCollapsed
              ? 'flex-1 h-full'
              : isSideBySideLayout
              ? 'flex-1 h-full min-w-0'
              : mobileLayoutMode === '3d'
              ? 'h-[74dvh]'
              : mobileLayoutMode === 'panel'
              ? 'h-[26dvh]'
              : devicePosture.formFactor === 'tablet-portrait'
              ? 'h-[50dvh]'
              : 'h-[48dvh]'
          }`}
        >
          <DentalViewer3D
            upperStlUrl={activeCase.assets.upperStlUrl}
            lowerStlUrl={activeCase.assets.lowerStlUrl}
            photos={activeCase.photos}
            theme={theme}
            settings={viewportSettings}
            onSettingsChange={setViewportSettings}
            activePreset={cameraPreset}
            onPresetSelect={handlePresetSelect}
            initialCamera={initialViewerParams.cameraTransform}
            onCameraChange={handleCameraChange}
            onMeshStatsComputed={handleMeshStatsComputed}
            onOcclusogramStatsComputed={setOcclusogramStats}
            onArchMetricsComputed={setArchMetrics}
            caliperMeasurements={caliperMeasurements}
            onAddCaliperMeasurement={handleAddCaliperMeasurement}
            onClearCaliperMeasurements={handleClearCaliperMeasurements}
            onCustomFilesDrop={handleImportCaseFiles}
            locale={locale}
            cases={cases}
            activeCaseId={activeCase.id}
            diffStats={modelDiffStats}
            onModelDiffStatsComputed={setModelDiffStats}
            onSegmentedTeethComputed={setSegmentedTeeth}
            onRegisterStlExporter={handleRegisterStlExporter}
            onOpenEditorPanel={() => {
              setSidebarCollapsed(false);
              setActiveTab('editor');
            }}
          />

          {/* Floating Expand Sidebar Button when Sidebar is Collapsed */}
          {sidebarCollapsed && (
            <button
              type="button"
              data-testid="sidebar-expand-btn"
              onClick={() => setSidebarCollapsed(false)}
              title={tr(locale, '展開側欄面板', 'Expand Sidebar Panel')}
              className="absolute right-2.5 bottom-14 lg:bottom-auto lg:top-1/2 lg:-translate-y-1/2 z-30 flex items-center gap-1.5 px-2.5 py-2 rounded-lg bg-white/95 dark:bg-slate-900/95 hover:bg-sky-50 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 text-xs font-medium shadow-lg backdrop-blur-md transition-all"
            >
              <PanelRightOpen className="w-4 h-4 text-sky-500" />
              <span>{tr(locale, '展開側欄', 'Expand Panel')}</span>
            </button>
          )}
        </section>

        {/* Hinge-Safe Spacer for Physical Foldable Dual-Screen Displays (Book Fold / Tabletop Flex) */}
        {!sidebarCollapsed && devicePosture.hingeSizePx > 0 && (
          <div
            data-testid="foldable-hinge-spacer"
            aria-hidden="true"
            style={
              devicePosture.horizontalSegments >= 2
                ? { width: `${devicePosture.hingeSizePx}px` }
                : { height: `${devicePosture.hingeSizePx}px` }
            }
            className="foldable-hinge-spacer flex-shrink-0 bg-slate-200/80 dark:bg-slate-900 border-slate-300 dark:border-slate-800"
          />
        )}

        {/* Slim Mobile Sheet Handle & Viewport Layout Bar (Clean divider without duplicating Header Load buttons) */}
        <div
          data-testid="mobile-quick-bar"
          className={`${
            isSideBySideLayout ? 'hidden' : 'flex lg:hidden'
          } items-center justify-center sm:justify-between gap-2 px-2.5 py-1 sm:py-1.5 bg-white dark:bg-[#0b101b] border-b border-slate-200 dark:border-slate-800 flex-shrink-0 overflow-x-auto no-scrollbar`}
        >
          {/* Hidden Mobile File Inputs */}
          <input
            ref={mobileBundleInputRef}
            data-testid="mobile-bundle-file-input"
            type="file"
            multiple
            accept=".zip,.stl,.xml,.jpg,.jpeg,.png,.pdf,.html,application/zip,application/x-zip-compressed,model/stl,application/sla,application/vnd.ms-pki.stl,application/octet-stream,image/*,application/pdf,text/xml,application/xml"
            className="hidden"
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                handleImportCaseFiles(e.target.files);
                e.target.value = '';
              }
            }}
          />
          <input
            ref={mobileUpperInputRef}
            data-testid="mobile-upper-file-input"
            type="file"
            accept=".stl,model/stl,application/sla,application/vnd.ms-pki.stl,application/octet-stream"
            className="hidden"
            onChange={(e) => {
              if (e.target.files && e.target.files[0]) {
                handleCustomStlSelected(e.target.files[0], undefined);
                e.target.value = '';
              }
            }}
          />
          <input
            ref={mobileLowerInputRef}
            data-testid="mobile-lower-file-input"
            type="file"
            accept=".stl,model/stl,application/sla,application/vnd.ms-pki.stl,application/octet-stream"
            className="hidden"
            onChange={(e) => {
              if (e.target.files && e.target.files[0]) {
                handleCustomStlSelected(undefined, e.target.files[0]);
                e.target.value = '';
              }
            }}
          />

          {/* Quick per-arch STL upload buttons on Tablet Portrait (sm+); Phones use the Header Upload button to stay decluttered */}
          <div className="hidden sm:flex items-center gap-1 flex-shrink-0">
            <button
              type="button"
              data-testid="mobile-upload-bundle-btn"
              onClick={() => mobileBundleInputRef.current?.click()}
              className="flex items-center gap-1 px-2 py-1 rounded-md bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-medium shadow-sm whitespace-nowrap transition-colors"
            >
              <Upload className="w-3 h-3" />
              <span>{tr(locale, '加載', 'Load')}</span>
            </button>
            <button
              type="button"
              data-testid="mobile-upload-upper-btn"
              onClick={() => mobileUpperInputRef.current?.click()}
              className="flex items-center gap-1 px-2 py-1 rounded-md bg-amber-500/15 dark:bg-amber-950/60 border border-amber-500/40 text-amber-800 dark:text-amber-300 text-[11px] font-medium whitespace-nowrap transition-colors"
            >
              <Upload className="w-3 h-3" />
              <span>{tr(locale, '上顎', 'Upper')}</span>
            </button>
            <button
              type="button"
              data-testid="mobile-upload-lower-btn"
              onClick={() => mobileLowerInputRef.current?.click()}
              className="flex items-center gap-1 px-2 py-1 rounded-md bg-sky-500/15 dark:bg-sky-950/60 border border-sky-500/40 text-sky-800 dark:text-sky-300 text-[11px] font-medium whitespace-nowrap transition-colors"
            >
              <Upload className="w-3 h-3" />
              <span>{tr(locale, '下顎', 'Lower')}</span>
            </button>
          </div>

          {/* Mobile Viewport Height Switcher & Tablet Dual-Pane Toggle */}
          <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-900 p-0.5 rounded-full sm:rounded-md border border-slate-200 dark:border-slate-800 flex-shrink-0">
            {(
              [
                { id: '3d', label: tr(locale, '3D 滿版', '3D') },
                { id: 'split', label: tr(locale, '分割', 'Split') },
                { id: 'panel', label: tr(locale, '面板', 'Panel') },
              ] as { id: MobileLayoutMode; label: string }[]
            ).map((mode) => (
              <button
                key={mode.id}
                type="button"
                data-testid={`mobile-layout-${mode.id}`}
                onClick={() => {
                  setSidebarCollapsed(false);
                  setMobileLayoutMode(mode.id);
                }}
                className={`px-3 sm:px-2 py-0.5 sm:py-1 rounded-full sm:rounded text-[11px] font-medium whitespace-nowrap transition-colors ${
                  !sidebarCollapsed && mobileLayoutMode === mode.id
                    ? 'bg-sky-500 text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {mode.label}
              </button>
            ))}
            {devicePosture.width >= 600 && (
              <button
                type="button"
                data-testid="mobile-dual-pane-toggle-btn"
                onClick={() => {
                  setSidebarCollapsed(false);
                  setSplitOrientationOverride('side');
                }}
                className="flex items-center gap-0.5 px-2 py-1 rounded text-[11px] font-medium text-sky-600 dark:text-sky-400 hover:bg-sky-500/10 whitespace-nowrap transition-colors"
                title={tr(locale, '切換為並排雙屏模式（適合平板與摺疊機）', 'Switch to Side-by-Side Dual-Pane (Tablet / Foldable)')}
              >
                <Columns2 className="w-3 h-3" />
                <span>{tr(locale, '雙屏', 'Dual')}</span>
              </button>
            )}
            <button
              type="button"
              data-testid="mobile-sidebar-toggle-btn"
              onClick={() => setSidebarCollapsed((v) => !v)}
              className={`hidden sm:flex items-center gap-0.5 px-2 py-1 rounded text-[11px] font-medium whitespace-nowrap transition-colors ${
                sidebarCollapsed
                  ? 'bg-sky-500 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
              title={
                sidebarCollapsed
                  ? tr(locale, '展開側欄面板', 'Expand Panel')
                  : tr(locale, '收折側欄面板', 'Collapse Panel')
              }
            >
              {sidebarCollapsed ? (
                <>
                  <ChevronUp className="w-3 h-3" />
                  <span>{tr(locale, '展開', 'Open')}</span>
                </>
              ) : (
                <>
                  <ChevronDown className="w-3 h-3" />
                  <span>{tr(locale, '收折', 'Hide')}</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Resizable Divider between 3D Viewport and Sidebar (Desktop / Side-by-Side Non-Hinge) */}
        {!sidebarCollapsed && isSideBySideLayout && devicePosture.hingeSizePx === 0 && (
          <div
            data-testid="sidebar-resize-handle"
            role="separator"
            aria-orientation="vertical"
            aria-valuenow={effectiveSideSidebarWidth}
            aria-valuemin={MIN_SIDEBAR_WIDTH}
            aria-valuemax={MAX_SIDEBAR_WIDTH}
            tabIndex={0}
            onPointerDown={handleResizeStart}
            onDoubleClick={handleResizeReset}
            onKeyDown={handleResizeKeyDown}
            title={tr(
              locale,
              '拖曳分隔線調整側欄寬度（雙擊重置寬度）',
              'Drag divider to resize sidebar (double-click to reset)'
            )}
            className={`hidden md:flex flex-col justify-center items-center w-2 -mx-1 z-30 cursor-col-resize select-none group transition-colors focus:outline-none focus:ring-1 focus:ring-sky-500 ${
              isResizingSidebar
                ? 'bg-sky-500 text-white'
                : 'hover:bg-sky-500/20 active:bg-sky-500/40 text-slate-400 dark:text-slate-500 hover:text-sky-500 border-x border-slate-200 dark:border-slate-800'
            }`}
          >
            {/* Grip Handle Indicator */}
            <div
              className={`w-0.5 h-8 rounded-full transition-colors ${
                isResizingSidebar
                  ? 'bg-white'
                  : 'bg-slate-300 dark:bg-slate-600 group-hover:bg-sky-500'
              }`}
            />
          </div>
        )}

        {/* Global Active Resizing Overlay to prevent pointer event hijacking */}
        {isResizingSidebar && (
          <div
            className="fixed inset-0 z-50 cursor-col-resize select-none pointer-events-auto"
            aria-hidden="true"
          />
        )}

        {/* Right / Bottom: Clinical Dossier, Articulator, 5-View Gallery, Tools, & XML Tabs */}
        <aside
          data-testid="right-sidebar-panel"
          style={
            !sidebarCollapsed && isSideBySideLayout
              ? ({
                  '--sidebar-width': `${effectiveSideSidebarWidth}px`,
                  width: `${effectiveSideSidebarWidth}px`,
                } as React.CSSProperties)
              : undefined
          }
          className={`${
            sidebarCollapsed
              ? 'hidden'
              : isSideBySideLayout
              ? 'flex-shrink-0 flex flex-col h-full border-l border-slate-200 dark:border-slate-800'
              : 'w-full flex-shrink-0 flex flex-col flex-1'
          } foldable-pane-secondary cad-inspector-container bg-slate-50 dark:bg-[#0c1220] overflow-hidden ${
            isResizingSidebar ? 'select-none transition-none' : 'transition-all'
          }`}
        >
          {/* Tab Selection Bar (Crisp short labels on phones so 5 tabs fit without truncation!) */}
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#090d16] px-1.5 sm:px-2 pt-1 sm:pt-1.5 flex-shrink-0 gap-1 overflow-x-auto no-scrollbar transition-colors">
            <div className="flex items-center gap-0.5 sm:gap-1 overflow-x-auto no-scrollbar min-w-0 flex-1">
              <button
                data-testid="tab-articulator"
                onClick={() => setActiveTab('articulator')}
                className={`flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1.5 sm:py-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap ${
                  activeTab === 'articulator'
                    ? 'border-sky-500 dark:border-sky-400 text-sky-600 dark:text-sky-300 bg-sky-500/5 dark:bg-slate-900/60 rounded-t'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Activity className="w-3.5 h-3.5" />
                <span className="sm:hidden">{tr(locale, '咬合', 'Bite')}</span>
                <span className="hidden sm:inline">{tr(locale, '咬合模擬與熱力圖', 'Articulator & Occlusogram')}</span>
              </button>

              <button
                data-testid="tab-diff"
                onClick={() => setActiveTab('diff')}
                className={`flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1.5 sm:py-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap ${
                  activeTab === 'diff'
                    ? 'border-cyan-500 dark:border-cyan-400 text-cyan-600 dark:text-cyan-300 bg-cyan-500/5 dark:bg-slate-900/60 rounded-t'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <GitCompare className="w-3.5 h-3.5" />
                <span className="sm:hidden">{tr(locale, '比對', 'Diff')}</span>
                <span className="hidden sm:inline">{tr(locale, '3D 差異比對', '3D Model Diff')}</span>
              </button>

              <button
                data-testid="tab-editor"
                onClick={() => {
                  setActiveTab('editor');
                  setViewportSettings((prev) => ({
                    ...prev,
                    modelEdit: {
                      ...(prev.modelEdit || DEFAULT_MODEL_EDIT_SETTINGS),
                      enabled: true,
                    },
                  }));
                }}
                className={`flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1.5 sm:py-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap ${
                  activeTab === 'editor'
                    ? 'border-violet-500 dark:border-violet-400 text-violet-600 dark:text-violet-300 bg-violet-500/5 dark:bg-slate-900/60 rounded-t'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Wand2 className="w-3.5 h-3.5" />
                <span className="sm:hidden">{tr(locale, '編輯', 'Edit')}</span>
                <span className="hidden sm:inline">{tr(locale, '3D 齒列編輯', '3D Tooth Editor')}</span>
              </button>

              <button
                data-testid="tab-gallery"
                onClick={() => setActiveTab('gallery')}
                className={`flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1.5 sm:py-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap ${
                  activeTab === 'gallery'
                    ? 'border-sky-500 dark:border-sky-400 text-sky-600 dark:text-sky-300 bg-sky-500/5 dark:bg-slate-900/60 rounded-t'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <ImageIcon className="w-3.5 h-3.5" />
                <span className="sm:hidden">{tr(locale, '照片', 'Photos')}</span>
                <span className="hidden sm:inline">{tr(locale, '五方位攝影', '5-View Photos')}</span>
              </button>

              <button
                data-testid="tab-tools"
                onClick={() => setActiveTab('tools')}
                className={`flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1.5 sm:py-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap ${
                  activeTab === 'tools'
                    ? 'border-sky-500 dark:border-sky-400 text-sky-600 dark:text-sky-300 bg-sky-500/5 dark:bg-slate-900/60 rounded-t'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Sliders className="w-3.5 h-3.5" />
                <span className="sm:hidden">{tr(locale, '材質', 'Shaders')}</span>
                <span className="hidden sm:inline">{tr(locale, '材質與剖面', 'Shaders & Clipping')}</span>
              </button>

              <button
                data-testid="tab-dossier"
                onClick={() => setActiveTab('dossier')}
                className={`flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1.5 sm:py-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap ${
                  activeTab === 'dossier'
                    ? 'border-sky-500 dark:border-sky-400 text-sky-600 dark:text-sky-300 bg-sky-500/5 dark:bg-slate-900/60 rounded-t'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span className="sm:hidden">{tr(locale, '檔案', 'Specs')}</span>
                <span className="hidden sm:inline">{tr(locale, '規格與歸檔', 'Specs & Archive')}</span>
              </button>

              <button
                data-testid="tab-xml"
                onClick={() => setActiveTab('xml')}
                className={`flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1.5 sm:py-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap ${
                  activeTab === 'xml'
                    ? 'border-sky-500 dark:border-sky-400 text-sky-600 dark:text-sky-300 bg-sky-500/5 dark:bg-slate-900/60 rounded-t'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Code className="w-3.5 h-3.5" />
                <span className="sm:hidden">XML</span>
                <span className="hidden sm:inline">{tr(locale, '原始 XML', 'Raw XML')}</span>
              </button>
            </div>

            {/* Tablet / Foldable Dual-Pane vs Stacked Split Toggle + Collapse Sidebar Button (Hidden on portrait phones to avoid duplication) */}
            <div className="hidden sm:flex items-center gap-0.5 mb-1 ml-1 flex-shrink-0">
              {devicePosture.formFactor !== 'desktop' && (
                <button
                  type="button"
                  data-testid="split-orientation-toggle-btn"
                  onClick={() =>
                    setSplitOrientationOverride((prev) => {
                      const currentlySide =
                        prev === 'side'
                          ? true
                          : prev === 'stack'
                          ? false
                          : devicePosture.preferSideBySide;
                      return currentlySide ? 'stack' : 'side';
                    })
                  }
                  title={
                    isSideBySideLayout
                      ? tr(locale, '切換為上下分割版面', 'Switch to Top/Bottom Stacked Layout')
                      : tr(locale, '切換為左右雙屏並排版面', 'Switch to Side-by-Side Dual-Screen Layout')
                  }
                  className="flex items-center gap-1 px-2 py-1.5 rounded text-xs font-medium text-sky-600 dark:text-sky-400 hover:bg-sky-500/10 transition-colors"
                >
                  {isSideBySideLayout ? (
                    <Rows2 className="w-3.5 h-3.5" />
                  ) : (
                    <Columns2 className="w-3.5 h-3.5" />
                  )}
                  <span className="hidden md:inline">
                    {isSideBySideLayout
                      ? tr(locale, '上下', 'Stack')
                      : tr(locale, '雙屏', 'Dual')}
                  </span>
                </button>
              )}

              <button
                type="button"
                data-testid="sidebar-collapse-btn"
                onClick={() => setSidebarCollapsed(true)}
                title={tr(locale, '收折側欄面板', 'Collapse Sidebar Panel')}
                className="flex items-center gap-1 px-2 py-1.5 rounded text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <PanelRightClose className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{tr(locale, '收折', 'Collapse')}</span>
              </button>
            </div>
          </div>

          {/* Tab Content Panel (Scrollable) */}
          <div className="flex-1 overflow-y-auto p-3 sm:p-5 pb-safe">
            {activeTab === 'dossier' && (
              <CaseDossier
                caseBundle={activeCase}
                meshStats={meshStats}
                anonymizePatient={anonymizePatient}
                onToggleAnonymize={() => setAnonymizePatient((v) => !v)}
                locale={locale}
              />
            )}
            {activeTab === 'articulator' && (
              <ArticulatorPanel
                settings={viewportSettings}
                onSettingsChange={setViewportSettings}
                occlusogramStats={occlusogramStats}
                archMetrics={archMetrics}
                caliperMeasurements={caliperMeasurements}
                onClearCaliperMeasurements={handleClearCaliperMeasurements}
                onAddPresetCaliperMeasurement={handleAddPresetCaliperMeasurement}
                locale={locale}
              />
            )}
            {activeTab === 'diff' && (
              <ModelDiffPanel
                settings={viewportSettings}
                onSettingsChange={setViewportSettings}
                diffStats={modelDiffStats}
                cases={cases}
                activeCaseId={activeCase.id}
                anonymizePatient={anonymizePatient}
                locale={locale}
              />
            )}
            {activeTab === 'editor' && (
              <ModelEditorPanel
                settings={viewportSettings}
                onSettingsChange={setViewportSettings}
                segmentedTeeth={segmentedTeeth}
                onExportEditedStl={handleExportEditedStl}
                locale={locale}
              />
            )}
            {activeTab === 'gallery' && (
              <PentaGallery
                photos={activeCase.photos}
                onSyncCameraPreset={(preset) => {
                  setCameraPreset(preset);
                }}
                photoTextureMapped={viewportSettings.photoTextureMapped}
                onTogglePhotoTexture={() =>
                  setViewportSettings((s) => ({
                    ...s,
                    photoTextureMapped: !s.photoTextureMapped,
                  }))
                }
                onImportCaseFiles={handleImportCaseFiles}
                locale={locale}
              />
            )}
            {activeTab === 'tools' && (
              <CadToolsPanel
                settings={viewportSettings}
                onSettingsChange={setViewportSettings}
                onCustomFilesSelected={handleCustomStlSelected}
                onImportCaseFiles={handleImportCaseFiles}
                cases={cases}
                activeCaseId={activeCase.id}
                onSelectCase={handleSelectCase}
                onDeleteCustomCase={handleDeleteCustomCase}
                anonymizePatient={anonymizePatient}
                locale={locale}
              />
            )}
            {activeTab === 'xml' && (
              <XmlInspector
                caseBundle={activeCase}
                anonymizePatient={anonymizePatient}
                locale={locale}
              />
            )}
          </div>
        </aside>
      </main>

      {/* Ask AI Assistant Slide-Over Drawer (ai-proxy /v1 & MCP Pages) */}
      <AskAiDrawer
        open={askAiOpen}
        onClose={() => setAskAiOpen(false)}
        locale={locale}
        activeCase={activeCase}
        archMetrics={archMetrics}
        occlusogramStats={occlusogramStats}
        viewportSettings={viewportSettings}
        cameraPreset={cameraPreset}
        onApplyViewerControl={handleApplyViewerControl}
      />

      {/* Interactive Feature Showcase & Guided Tour Modal */}
      <FeatureShowcaseModal
        open={showcaseOpen}
        onClose={() => setShowcaseOpen(false)}
        onLaunchScenario={handleLaunchShowcaseScenario}
        locale={locale}
      />
    </div>
  );
};

export default App;
