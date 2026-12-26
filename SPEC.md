# DentalCAD Pages — Product & Technical Specification (`SPEC.md`)

> Authoritative functional, mathematical, architectural, and verification specification for **DentalCAD Pages** (`dentalcad-pages`).
> - Product proposition & positioning: [`PRODUCT.md`](./PRODUCT.md)
> - Visual design system & tokens: [`DESIGN.md`](./DESIGN.md)
> - AI agent build instructions: [`prompt.md`](./prompt.md)

---

## 1. System Architecture & Workspace Layout

DentalCAD Pages is a **100% client-side, zero-backend** TypeScript + React 18 + Three.js application organized as an npm workspaces monorepo:

```text
dentalcad-pages/
├── packages/
│   ├── core/                     # @dentalcad-pages/core (ZERO React dependency)
│   │   └── src/index.ts          # Re-exports types, kinematics, occlusogram, shaders, parsers, editor, diff, storage
│   └── viewer/                   # @dentalcad-pages/viewer (React + Three.js workstation UI)
│       └── src/index.ts          # Re-exports DentalViewer3D, panels, HUD banners, hooks
├── src/
│   ├── App.tsx                   # Host SPA shell, URL/storage state sync, split layout, modal/drawer wiring
│   ├── types/dental.ts           # Canonical TypeScript data contracts
│   ├── components/               # React workstation UI + DentalViewer3D + viewport/ HUD components
│   ├── hooks/                    # useModelDiffEffect, useModelEditorEffect
│   ├── utils/                    # Core algorithms (kinematics, occlusogram, modelEditor, modelDiff, shaders, zip, urlState...)
│   ├── data/                     # Procedural fallback case registry & baked demo views
│   └── __tests__/                # Integration & real-scan verification suites
├── public/
│   ├── features.html             # Standalone Feature Showcase landing page
│   ├── mcp.html                  # Mirror of WebMCP endpoint for static build output
│   ├── demo/                     # Procedural baked demo PNG assets (zero patient PHI)
│   └── covpages/                 # Published LCOV coverage dashboard & badge
├── mcp.html                      # Root WebMCP endpoint + vendored web/ modules
├── web/                          # Vendored WebMCP runtime modules (client, dispatch, handshake, ui, url, model-context)
└── .github/workflows/deploy.yml  # CI test + coverage + Vite build + GitHub Pages deploy
```

### Key Architectural Boundaries
- **`@dentalcad-pages/core`** must have **zero React imports** so it can run headless in Node/Vitest, Vue, Svelte, or vanilla Three.js.
- **Single-source geometry caching**: Raw loaded `BufferGeometry` positions are preserved untouched in `geometry.userData.origEditPos` (Float32Array) before any editing deformation; extracted tooth crowns and mesh adjacency tables are cached per arch/case and invalidated on mesh or texture change.
- **Deterministic cleanup**: Every dynamically created `THREE.BufferGeometry`, `THREE.Material`, `THREE.Texture`, and object URL (`URL.createObjectURL`) must be explicitly disposed on case switch, clear, or unmount.

---

## 2. Coordinate System & Dental Anatomical Conventions

All 3D algorithms share a single canonical right-handed millimeter (`mm`) coordinate system matching standard orthodontic occlusion exports:

| Axis / Convention | Positive (`+`) | Negative (`-`) | Notes |
| :--- | :--- | :--- | :--- |
| **X (Transverse / Mediolateral)** | Patient Left (Q2 `#21–#27`, Q3 `#31–#37`) | Patient Right (Q1 `#11–#17`, Q4 `#41–#47`) | Midline at `X ≈ 0 mm` |
| **Y (Anteroposterior / Sagittal)** | Posterior (Molars, `Y ≈ +5 to +11 mm`) | Anterior (Incisors, `Y ≈ -43 to -47 mm`) | TMJ Intercondylar Hinge Axis is posterior at `Y = +42 mm` |
| **Z (Vertical / Superoinferior)** | Superior (Maxillary base / Palate, `Z > 0`) | Inferior (Mandibular base, `Z < 0`) | Occlusal plane near `Z ≈ 0 mm`; TMJ Hinge Axis at `Z = +28 mm` |

### FDI Tooth Numbering (28 Permanent Teeth, 7 per Quadrant)
- **Maxillary Right (Q1)**: `#17, #16, #15, #14, #13, #12, #11` (`sParam` from `-0.92` to `-0.065`)
- **Maxillary Left (Q2)**: `#21, #22, #23, #24, #25, #26, #27` (`sParam` from `+0.065` to `+0.92`)
- **Mandibular Right (Q4)**: `#47, #46, #45, #44, #43, #42, #41` (`sParam` from `-0.92` to `-0.065`)
- **Mandibular Left (Q3)**: `#31, #32, #33, #34, #35, #36, #37` (`sParam` from `+0.065` to `+0.92`)
- **Morphology Classes**: `'central' | 'lateral' | 'canine' | 'premolar' | 'molar1' | 'molar2'`
- **Theoretical Arch Centerline**:
  $$x(s) = \text{centerX} + \operatorname{sign}(s)\cdot |s|^{0.78}\cdot \text{halfWidth}, \quad y(s) = \text{minY} + |s|^{1.55}\cdot \text{spanY}$$
  Calibrated from the coronal occlusal horizon (`bMinZ + 4.5mm` for upper, `bMaxZ - 4.5mm` for lower) so scan skirts and palates do not distort arch bounds.

---

## 3. Core Functional Subsystems

### 3.1 Zero-PHI Browser Ingestion, Multi-Vendor Parser & Persistence
- **Procedural Startup Sandbox (`DEMO-ARCH-01`)**:
  - No real patient `.stl`, `.xml`, `.pdf`, or clinical photos are bundled in the repo or `dist/`.
  - `createProceduralDentalArchGeometry(isUpper)` generates high-density 14-tooth maxillary & mandibular arches with distinct tooth morphology (flat incisors, pointed canines, bicuspids, multi-cusp molars), continuous Hermite CEJ transitions, scalloped interdental papillae, and *juga alveolaria* root prominences (with clamped `sinAngle >= 0` to avoid NaN).
- **Client-Side File & Archive Ingestion**:
  - Accepts `.stl` (binary & ASCII), `.xml`, `.jpg/.jpeg/.png/.webp`, `.pdf`, `.html`, and `.zip` via file picker, drag-and-drop onto the 3D canvas, or `?url=` query parameter.
  - **Browser-Native ZIP Extractor (`zipExtractor.ts`)**: Parses ZIP End of Central Directory (`0x06054b50`) and Central Directory entries (`0x02014b50`) using native Web `DecompressionStream('deflate-raw')` (zero external ZIP library), ignoring `__MACOSX` / `._*` artifacts, and supporting multi-ZIP upload with deduplication into separate cases.
  - **Multi-Vendor Auto-Detection (`detectScannerVendor`)**: Identifies `3shape`, `medit`, `shining3d`, `carestream`, `scanner_a`, or `generic` from XML schema / file naming conventions, pairing Upper (`_u`, `upper`, `maxilla`) and Lower (`_l`, `lower`, `mandible`) STLs and matching 5-view clinical photos (`front`, `upper`, `lower`, `patientright`/`right`, `patientleft`/`left`).
- **Persistence (`caseStorage.ts`)**:
  - Stores uploaded binary `Blob`s and metadata in local browser `IndexedDB` (`DentalCAD_CaseDB`, version `1`, store `cases`), remembering `dentalcad_last_active_case_id` in `localStorage`.
  - Supports deleting individual stored cases or clearing all stored archives cleanly.
- **Privacy Anonymizer (`anonymize.ts`)**:
  - Enabled by default (`privacyMode = true`). Masks Patient Name, Practitioner Name, Clinic Name/Address, and sensitive XML PHI tags (`<Patient>`, `<Doctor>`, `<PracticeShipToAddress>`, `<UniquePatientIdentifier>`, etc.) while preserving non-PHI diagnostic fields. Toggleable in the Header.

### 3.2 3D Clinical Viewport & Rendering Pipeline
- **Shading Modes (`ShadingMode`)**: `texture`, `enamel` (subsurface pearlescent `MeshPhysicalMaterial` with clearcoat & IOR 1.54), `plaster` (diagnostic matte bone), `normal`, `wireframe`, `translucent`.
- **Camera Presets (`CameraPreset`)**: `front` (Frontal Occlusion), `upper` (Maxillary Occlusal), `lower` (Mandibular Occlusal), `right` (Right Buccal), `left` (Left Buccal), `isometric` (3D Isometric).
- **Arch & Inspection Controls**:
  - Independent Upper (`U`) and Lower (`L`) visibility toggles.
  - Arch distinction tint toggle (subtle warm maxilla `#fed7aa` vs cool mandible `#93c5fd`).
  - Wireframe overlay toggle, lighting intensity slider, auto-rotate toggle.
  - Multi-axis cross-section clipping plane (`x | y | z` + offset slider) applied consistently to arches, native tooth objects, placed library teeth, and diff overlays.
  - Real-time HUD telemetry: upper/lower triangle counts, bounding dimensions (`mm`), and FPS.

### 3.3 5-View Clinical Photo 3D Orthographic Texture Projection
- **Silhouette Cropping (`computeImageContentInfo`)**: Scans each uploaded 5-view photo on an offscreen `480px`-wide canvas to detect the normalized WebGL UV bounding box `[uMin, uMax, vMin, vMax]` of non-white dental pixels (`a > 20 && (r < 245 || g < 245 || b < 245)`), capturing both the crop rect and raw `Uint8ClampedArray` pixel buffer for CPU texture sampling.
- **Multi-View Normal-Weighted Blending (`pentaTextureShader.ts`)**:
  - Projects Front (`-Y`), Right Buccal (`-X`), Left Buccal (`+X`), Upper Occlusal (`-Z` on maxilla), and Lower Occlusal (`+Z` on mandible) views onto 3D vertices/fragments weighted strictly by surface normal alignment—**without** `archZMask` crown cutoffs that would black out anterior/buccal tooth crowns.
  - Supports concurrent rendering with the **Occlusogram heatmap** (blending occlusal clearance colors on top of the photorealistic projected texture).
  - Exposes CPU-side `samplePentaTextureColor()` using the identical projection math so tooth segmentation and crown extraction can read optical enamel vs gingival mucosa color at any 3D triangle.

### 3.4 6-DOF Virtual Articulator & Compound Stroke Mixer
- **Articulation Modes (`ArticulationMode`)**:
  1. `hinge` — Physiological TMJ hinge opening + condylar anterior-inferior translation
  2. `protrusion` — Sagittal anterior protrusion along condylar & incisal guidance
  3. `lateral_left` — Left working / right balancing excursion with Bennett angle
  4. `lateral_right` — Right working / left balancing excursion with Bennett angle
  5. `chewing` — Cyclic functional masticatory tear-drop envelope
  6. `parallel` — Pure vertical arch separation (exploded occlusion view)
  7. `compound` — Free simultaneous combination of independent strokes (`hinge [0..1]`, `protrusion [0..1]`, `lateral [-1..+1]`, `parallel [0..1]`) via `CompoundStrokeMixer`
- **Biomechanical Parameters & Bezier Curve Editor**:
  - `maxOpeningAngleDeg` (`5°–32°`, default `22°`), `condylarGuidanceAngleDeg` (`10°–60°`, default `33°`), `incisalGuidanceAngleDeg` (`10°–65°`, default `40°`), `bennettAngleDeg` (`0°–35°`, default `15°`), `hingeAxisY` (`42 mm`), `hingeAxisZ` (`28 mm`).
  - 4 Curve Presets (`posselt`, `pure_hinge`, `early_translation`, `steep_guidance`) + interactive `custom` cubic Bezier `(p1x, p1y, p2x, p2y)` editor governing rotation-to-translation coupling.
- **Viewport Direct Controls**:
  - Left-side vertical **Articulation Seekbar** (`0% CO` to `100%`) with Play/Pause (`0.5x–2.0x`).
  - Spring-back 2D **6-DOF Mandibular Joystick** (`manualExcursion: { x, y }`) for direct lateral/protrusive/opening exploration.
  - Toggleable 3D **Trajectory Gizmo** (condylar hinge axis bar + incisal Posselt envelope curve).
- **Kinematic Alignment Guarantee**: Whenever the mandible moves under any articulation state, both the lower gingiva mesh AND all lower discrete native/placed tooth objects inherit the exact same mandibular transform group so picking and visualization remain 100% aligned when the mouth is opened.

### 3.5 Real-Time Occlusogram (Bite Contact Heatmap)
- **Elevation Maps (`buildOcclusalElevationMap`)**: Rasterizes upper (minimum `Z` per cell, occlusal-facing normal `nz <= 0.25`) and lower (maximum `Z` per cell, `nz >= -0.25`) arches into `96 × 96` `Float32Array` grids over `[-36, 36] × [-50, 14] mm`.
- **Dynamic Clearance & Color Scale (`clearanceToOcclusogramRGB`)**:
  - Evaluates inter-arch clearance in `mm` dynamically as the lower arch transforms under the active 6-DOF kinematics.
  - Clinical stops (default `maxRangeMm = 1.6 mm`):
    - `<= 0.00 mm`: Red `#ef2e38` (Heavy collision / penetration)
    - `0.25 mm`: Orange (Tight contact)
    - `0.55 mm`: Yellow (Moderate contact)
    - `0.95 mm`: Green (Functional contact)
    - `1.60 mm`: Cyan-Blue (Light clearance); `> maxRangeMm`: transparent / underlying tooth shader
- **Live Telemetry (`OcclusogramStats`)**: `minClearanceMm`, `meanContactClearanceMm`, `contactAreaMm2`, `heavyCollisionAreaMm2`, `leftContactPercent` / `rightContactPercent`, `anteriorContactPercent` / `posteriorContactPercent`, `totalContactPoints`.

### 3.6 Automated Orthodontic Arch Biometrics & 3D Digital Caliper
- **Automated Arch Metrics (`computeOrthoArchMetrics`)**:
  - Computes `upperIntercanineWidthMm` (`U3–U3`), `lowerIntercanineWidthMm` (`L3–L3`), `upperIntermolarWidthMm` (`U6–U6`), `lowerIntermolarWidthMm` (`L6–L6`), `upperArchDepthMm`, `lowerArchDepthMm`, `overjetMm`, `overbiteMm`, `midlineDeviationMm`, and `archFormRatio`.
- **3D Digital Caliper**:
  - Toggleable click-to-place 2-point 3D raycast measurement on either arch (`createCaliperMeasurement`), showing Euclidean distance (`mm`) and component deltas (`ΔX, ΔY, ΔZ`), live badge in viewport, visibility toggle (`showMeasurements`), and direct clear buttons.

### 3.7 3D Model Diff Comparison
- **Comparison Targets**:
  - Any other case saved in IndexedDB / registry
  - 3 built-in clinical simulation presets (`simulated:ortho_alignment`, `simulated:arch_expansion`, `simulated:occlusal_wear`)
  - Ad-hoc uploaded comparison Upper/Lower STLs (`custom_stl`)
- **Display Modes**: `'heatmap' | 'overlay' | 'both'` with configurable `overlayOpacity` (`0.15–0.85`), `overlayWireframe`, `maxRangeMm` (`0.5–3.0 mm`), and `toleranceMm` (`0.05–0.50 mm`).
- **Registration**: Automatic centroid alignment (`autoAlignCentroids`) plus manual fine translation offset `offsetMm: { x, y, z }`.
- **Signed Deviation Color Map (`deviationToDiffRGB`)**:
  - `|d| <= toleranceMm`: Clinical Green (`#22c55e`)
  - `d > +toleranceMm`: Green → Yellow → Orange → Red (outward / expansion / buccal movement)
  - `d < -toleranceMm`: Green → Cyan → Cobalt → Deep Blue (inward / wear / retraction)
- **Telemetry (`ModelDiffStats`)**: `rmsdMm`, `meanAbsDiffMm`, `signedMeanDiffMm`, `maxPositiveMm`, `maxNegativeMm`, `inTolerancePercent`, `positivePercent`, `negativePercent`, `upperRmsdMm`, `lowerRmsdMm`, `comparedVertexCount`.

### 3.8 3D Tooth & Model Editor (Discrete Native Teeth + Gingiva Base)
Designed around true **Discrete Tooth Object + Gingiva Base** separation so editing never tears or distorts adjacent teeth:

1. **28-FDI Segmentation with Spatial Peak Exclusion (`segmentArchGeometryTeeth`)**:
   - Samples coronal occlusal vertices within `4.5 mm` of the arch occlusal extremum.
   - Iterates FDI seeds in arch order, maintaining an `assignedTeeth` list and excluding coronal vertices within **`4.8 mm`** of already claimed neighboring tooth summits (**Spatial Peak Exclusion / Non-Maximum Suppression**) so two adjacent FDI labels never grab the same physical cusp.
   - Verifies summit elevation (within `4.0 mm` of arch coronal extremum) and optical enamel probability (`computeEnamelProbability`, `maxEnamel >= 0.20` when penta textures are loaded). Sites lacking a distinct enamel crown peak are marked `presentInBaseline = false` (edentulous / extracted space) and displayed dashed in the odontogram.
2. **Surface Manifold Region Growing Crown Extraction (`extractToothCrownGeometry`)**:
   - For edentulous sites (`!tooth.presentInBaseline`), returns an empty `BufferGeometry` (never generates a broken half-tooth).
   - For dense scanned arches (`origPos.length >= 9000` non-indexed), builds/caches a triangle edge adjacency graph (`getOrBuildMeshAdjacency`), locates the seed triangle nearest the tooth coronal summit, and performs **connected manifold BFS/DFS region growing**:
     - Generous anatomical XY radius (`molar >= 8.2 mm`, `premolar >= 6.8 mm`, anterior `>= 6.2 mm` or `1.35 * max(rx, ry)`) and Z depth (`max(clinicalCrownH + 1.2, 7.5) mm`).
     - **Optical Scalloped CEJ Stopping Rule**: For `depthZ > 0.45 * clinicalCrownH`, samples vertex color or 5-view projected texture color using the triangle's true surface normal and stops growing when pink gingival mucosa is detected (`pEnamel < 0.22 && (r - (g + b) * 0.5) > 0.12`).
     - **No Artificial Floor Cap**: Emits only the true anatomical crown shell—never appends flat horizontal triangular fan floor caps.
   - Renders selected discrete crowns with violet emissive highlight (`0x8b5cf6`, intensity `0.35`), `polygonOffset: true`, `polygonOffsetFactor: -2`, `polygonOffsetUnits: -4`, and `renderOrder: 2` to prevent Z-fighting against the gingiva base.
3. **Anatomical Gingiva Base & Healed Alveolar Saddle (`createGingivaBaseGeometry`)**:
   - Leaves intact teeth untouched and protects vertices inside intact neighboring teeth (`u² + v² <= 0.98`).
   - For deleted or significantly moved teeth (`offset > 0.35 mm`, `rot > 0.5°`, `|scale - 1| > 0.05`) not occupied by a placed tooth, smoothly recesses the site into a convex/continuous **healed mucosal alveolar ridge saddle** tinted with healthy coral-rose gingiva—avoiding sunken craters, sharp cliffs, or bone hollows.
4. **Interactive Editing Operations & Shortcuts**:
   - **Tools**: `select` (3D raycast picking + 28-FDI odontogram click) and `drag` (rigid 3D translation gizmo + fine `X/Y/Z` offset, Z-rotation, and uniform scale sliders).
   - **Delete / Restore**: `Delete` / `Backspace` key or UI button deletes a native tooth (or removes a placed tooth); native teeth can be restored individually or via Reset All.
   - **Copy / Paste**: `Ctrl/Cmd+C` copies selected native or placed tooth morphology/orientation/emergence settings to clipboard; `Ctrl/Cmd+V` pastes as a new placed tooth.
   - **Undo / Redo**: Full immutable snapshot stack (`history: { past, future }`) bound to `Ctrl/Cmd+Z` and `Ctrl/Cmd+Shift+Z` / `Ctrl+Y`.
   - **3D Tooth Library & Clinical Emergence Profiles**: Auto-match placement at selected FDI site (especially edentulous gaps) or manual selection of 6 tooth morphologies with 3 emergence profiles (`anatomical`, `ovate`, `implant`), `subgingivalDepthMm`, and `gingivalAdaptation` (`0–1`) soft-tissue cuff blending.
   - **STL Export**: Exports edited Upper or Lower arch (merged gingiva base + visible transformed native teeth + placed library teeth) as standard binary `.stl` downloads.

### 3.9 URL State Synchronization, Feature Showcase & Responsive UX
- **URL Query Parameters (`urlState.ts`)**:
  - `case` (case ID), `url` (remote HTTP(S) `.zip`/`.stl` or local file guidance prompt), `view` (`CameraPreset`), `cam` (`px,py,pz,tx,ty,tz`), `shading` (`ShadingMode`), `tex` (`1|0`), `upper` (`1|0`), `lower` (`1|0`), `sep` (mm), `occ` (`1|0`), `diff` (`1|0`), `diffMode` (`heatmap|overlay|both`), `diffTarget`, `tab` (`dossier|articulator|diff|editor|gallery|tools|xml`), `edit` (`1|0`), `theme` (`dark|light`), `lang` (`en|zh-TW`), `mode` (`ArticulationMode`), `strokes` (`h0.3,p0.5,l-0.2,s0.1`), `showcase` (`1`).
  - Bi-directional sync with `history.replaceState` and `localStorage` (`dentalcad_viewer_url_state`) fallback when URL has no search params.
- **Feature Showcase (`FeatureShowcaseModal` & `public/features.html`)**:
  - Interactive modal (`?showcase=1`) + standalone static page featuring 10 one-click live scenarios (`editor`, `articulator`, `occlusogram`, `diff_both`, `diff_heatmap`, `diff_overlay`, `texture`, `caliper`, `clipping`, `ask_ai`) resolved purely by `resolveShowcaseScenarioState()`.
- **Workstation Layout & Localization**:
  - Desktop: Resizable dual-pane split (3D viewport left, 7-tab inspector drawer right, width `320–880 px` persisted in `localStorage`, collapsible).
  - Mobile: Switchable `split | 3d | panel` modes + mobile upload actions.
  - Bilingual (`en` / `zh-TW`) via `tr(locale, zh, en)` with browser locale auto-detection (default `en` for non-Chinese locales).
  - Clinical Dark (`#090d16` ground) and Light themes following [`DESIGN.md`](./DESIGN.md).

### 3.10 WebMCP (`mcp.html`), `ai-proxy` Ask AI & CI/CD
- **WebMCP Endpoint (`mcp.html` + `web/*.mjs`)**:
  - Compliant with `ai-proxy` static MCP Pages specification (`npx ai-proxy doctor --dir .`).
  - Exposes 5 WebMCP tools:
    1. `dentalcad_site_info` (capabilities & endpoint summary)
    2. `dentalcad_list_cases` (reads `DentalCAD_CaseDB` IndexedDB + built-in sandbox)
    3. `dentalcad_compute_articulation` (6-DOF mandibular kinematics solver)
    4. `dentalcad_analyze_arch_metrics` (arch form classification, transverse diff, overjet/overbite clinical assessment)
    5. `dentalcad_control_viewer` (live cross-tab control via `BroadcastChannel('dentalcad_mcp_channel')` + `localStorage` fallback)
- **In-App Ask AI Drawer (`AskAiDrawer.tsx`)**: Connects to local `ai-proxy` relay (`127.0.0.1:8788`), displays clinical context, and applies viewer control payloads live.
- **CI/CD (`.github/workflows/deploy.yml`)**: On push to `main`, runs Node 22 `npm ci`, `npm run test:coverage` (copying `coverage/lcov.info` to `public/covpages/lcov.info`), `npm run build` (`tsc && vite build`), and deploys `./dist` to GitHub Pages.

---

## 4. Non-Functional Requirements & Verification Bar

| Category | Requirement | Verification Method |
| :--- | :--- | :--- |
| **Type Safety** | Zero TypeScript errors across app & workspace packages | `npm run build` (`tsc && vite build`) |
| **Automated Tests** | Unit tests for kinematics, occlusogram, arch metrics, model diff, model editor, texture shader, URL state, anonymizer + React integration tests | `npm test` (`vitest run`) & `npm run test:coverage` |
| **Real-Scan Tooth Accuracy** | Complete anatomical crown selection (no horizontal cutoffs, no neighbor peak collisions, edentulous site detection) verified on real patient STL+photo scans in open-bite multi-angle views | `orthocadCase297077963.test.ts` + headless Chrome WebGL open-bite multi-angle snapshots |
| **Zero-PHI Guarantee** | `dist/` contains zero real patient STL/XML/JPG/PDF files; privacy mask enabled by default | Static bundle inspection + integration test |
| **Performance** | Smooth 60fps orbit/articulation; handles 15 MB+ (~300k–900k vertex) STLs without UI freeze via adjacency/crown caching and strided sampling | Performance profiling & cached geometry verification |
| **WebMCP Compliance** | `mcp.html` & `public/mcp.html` pass static validation | `npx ai-proxy doctor --dir .` |
