# AI Agent Implementation Prompt — DentalCAD Pages

Use this prompt to instruct an autonomous coding agent (Claude Code, Antigravity, Cursor, Codex, etc.) to build or extend **DentalCAD Pages**—a 100% client-side, Zero-PHI **Universal Intraoral Scanner 3D CAD, 6-DOF Virtual Articulator, 3D Model Diff & Tooth Editor Workstation**.

---

## Context Pointers (Read Before Acting)

Reach for these authoritative files on demand—do not guess contracts or visual tokens they already define:

1. **Product scope, users, and Zero-PHI goals** → read [`PRODUCT.md`](./PRODUCT.md) before designing features or copy.
2. **Exact algorithms, coordinate frames, TypeScript types, URL params, and acceptance bar** → read [`SPEC.md`](./SPEC.md) before implementing any module.
3. **Color palette, typography (`tabular-nums`), spacing, and Impeccable visual craft rules** → read [`DESIGN.md`](./DESIGN.md) before writing or styling UI components.

---

## Mission

Implement **DentalCAD Pages** (`dentalcad-pages`) as a static, zero-backend React 18 + TypeScript + Vite + Tailwind CSS + Three.js web application structured as an npm workspaces monorepo (`@dentalcad-pages/core` and `@dentalcad-pages/viewer`), deployable to GitHub Pages with full unit/integration test coverage and a compliant static WebMCP endpoint (`mcp.html`).

---

## Non-Negotiable Invariants

Enforce every invariant below across all phases:

1. **Zero-PHI by Construction**: Bundle zero real patient `.stl`, `.xml`, `.pdf`, or clinical photo files in the repository or `dist/`. Boot into an in-memory procedural 14-tooth full-arch calibration sandbox (`DEMO-ARCH-01`). Persist user-uploaded scans strictly in local browser `IndexedDB` (`DentalCAD_CaseDB`) and default the PHI anonymization mask to **ON**.
2. **Headless Core Separation**: Keep `packages/core` (`@dentalcad-pages/core`) 100% free of React imports so every dental math, shader, parser, diff, and editor engine runs headless in Vitest and external frameworks.
3. **Canonical Anatomical Coordinate Frame (`mm`)**:
   - `+X` = Patient Left (Q2/Q3), `-X` = Patient Right (Q1/Q4), Midline `X ≈ 0`
   - `-Y` = Anterior Incisors (`≈ -43 to -47 mm`), `+Y` = Posterior Molars (`≈ +5 to +11 mm`)
   - `+Z` = Superior (Maxilla), `-Z` = Inferior (Mandible), Occlusal Plane `Z ≈ 0`
   - TMJ Intercondylar Hinge Axis = `(Y = +42 mm, Z = +28 mm)` (posterior to molars, superior to occlusal plane)
4. **Anatomically Intact 3D Tooth Segmentation**:
   - Segment 28 FDI teeth (`#11–#17`, `#21–#27`, `#31–#37`, `#41–#47`) with **Spatial Peak Exclusion** (`>= 4.8 mm` minimum distance between claimed summits) so neighboring FDI seeds never split one physical tooth into two halves, and edentulous/extracted gaps are accurately flagged `presentInBaseline = false`.
   - Extract native tooth crowns via **surface manifold connected region growing** from the coronal summit, stopping optically at gingival mucosa (`pEnamel < 0.22 && redness > 0.12`). Emit only the anatomical crown shell (no flat horizontal floor caps).
   - Render discrete native crowns with `polygonOffset: true`, `polygonOffsetFactor: -2`, `polygonOffsetUnits: -4`, `renderOrder: 2` and mount lower native/placed teeth inside the articulated mandibular transform group so picking and rendering stay locked when the bite opens.
5. **Unobstructed 5-View Photo Projection**: Weight Front, Right Buccal, Left Buccal, Upper Occlusal, and Lower Occlusal photo projections strictly by surface normal alignment after automatic white-background silhouette cropping—apply no `archZMask` cutoff that blanks out tooth crowns.
6. **GPU Resource Hygiene**: Cache unedited source positions in `geometry.userData.origEditPos`, cache mesh adjacency and extracted crowns per arch/case, and dispose every replaced `BufferGeometry`, `Material`, `Texture`, and object URL.
7. **Clinical Visual Craft**: Follow [`DESIGN.md`](./DESIGN.md)—use `tabular-nums` for all numeric readouts, clean high-contrast Dark/Light themes, and bilingual `en` / `zh-TW` copy via `tr(locale, zh, en)`.

---

## Ordered Implementation Phases

Execute phases in order. Finish every item in a phase's completion criterion before advancing to the next phase.

### Phase 1 — Monorepo Scaffold, Canonical Types & Zero-PHI Data Layer
- Configure Vite + React 18 + TypeScript + Tailwind CSS + Vitest (`happy-dom` / `jsdom`) and npm workspaces (`packages/core`, `packages/viewer`).
- Define all domain contracts in `src/types/dental.ts` per [`SPEC.md` §2–§3](./SPEC.md).
- Implement:
  - Procedural 14-tooth upper & lower arch generator (`src/utils/proceduralArch.ts`) with distinct tooth morphologies, continuous Hermite CEJ transitions, scalloped interdental papillae, and clamped *juga alveolaria* (`sinAngle >= 0`).
  - Browser-native ZIP extractor (`src/utils/zipExtractor.ts`) using Central Directory parsing + `DecompressionStream('deflate-raw')` with multi-ZIP deduplication.
  - Multi-vendor scanner parser (`src/data/caseData.ts`), `IndexedDB` persistence (`src/utils/caseStorage.ts`), PHI anonymizer (`src/utils/anonymize.ts`), and EN/`zh-TW` i18n (`src/utils/i18n.ts`).
- **Completion Criterion**: `DEMO-ARCH-01` builds in memory with 0 network calls; ZIP extraction, vendor detection, IndexedDB CRUD, and PHI anonymization pass unit tests.

### Phase 2 — 3D Clinical Viewport & 5-View Photo Projection Shader
- Build `DentalViewer3D.tsx` + `meshLoader.ts` with 6 shading modes (`texture`, `enamel`, `plaster`, `normal`, `wireframe`, `translucent`), 6 orthodontic camera presets (`front`, `upper`, `lower`, `right`, `left`, `isometric`), multi-axis clipping planes (`x/y/z`), independent arch toggles, and live FPS/triangle telemetry.
- Implement `src/utils/pentaTextureShader.ts`: offscreen silhouette crop (`computeImageContentInfo`), normal-weighted 5-view WebGL shader, and matching CPU `samplePentaTextureColor()`.
- **Completion Criterion**: 5-view photo projection renders cleanly across anterior, buccal, and occlusal crowns with zero Z-mask blindspots; `pentaTextureShader.test.ts` passes.

### Phase 3 — 6-DOF Virtual Articulator, Occlusogram & Digital Caliper
- Implement `src/utils/articulatorKinematics.ts`: all 7 modes (`hinge`, `protrusion`, `lateral_left`, `lateral_right`, `chewing`, `parallel`, `compound`), 4 Posselt/guidance presets + custom cubic Bezier solver, and `CompoundStrokeMixer` UI + left vertical seekbar + spring-back 2D mandibular joystick + 3D trajectory gizmo.
- Implement `src/utils/occlusogram.ts`: `96×96` upper/lower elevation maps, live clearance under 6-DOF transforms, clinical Red–Orange–Yellow–Green–Cyan shader (composable on top of photo textures), and `OcclusogramStats` telemetry.
- Implement `src/utils/archMeasurements.ts`: automated U3–U3, L3–L3, U6–U6, L6–L6, Overjet, Overbite, midline deviation, and interactive 3D point-to-point digital caliper with ΔX/ΔY/ΔZ readout.
- **Completion Criterion**: `articulatorKinematics.test.ts`, `occlusogram.test.ts`, and `archMeasurements.test.ts` pass; opening the bite moves the lower arch smoothly around `(Y=+42, Z=+28)` and dynamically clears occlusal contact heatmaps.

### Phase 4 — 3D Model Diff Comparison
- Implement `src/utils/modelDiff.ts`, `src/hooks/useModelDiffEffect.ts`, `ModelDiffPanel.tsx`, and `ViewportDiffBanner.tsx`: signed surface deviation heatmap, ghost overlay (`heatmap | overlay | both`), centroid auto-alignment + manual ΔX/ΔY/ΔZ offset, 3 simulated clinical presets, saved-case & custom STL comparison, and `ModelDiffStats` telemetry.
- **Completion Criterion**: `modelDiff.test.ts` passes; RMSD, tolerance percentages, and signed color mapping match [`SPEC.md` §3.7](./SPEC.md).

### Phase 5 — 3D Tooth & Model Editor (Discrete Native Teeth + Healed Gingiva Base)
- Implement `src/utils/modelEditor.ts`, `src/hooks/useModelEditorEffect.ts`, `ModelEditorPanel.tsx`, and `ViewportEditorBanner.tsx`:
  - 28-FDI segmentation with `4.8 mm` spatial peak exclusion and optical enamel edentulous detection.
  - Surface manifold region growing crown extraction with optical scalloped CEJ stopping and zero flat floor caps.
  - Anatomical gingiva base with healed mucosal alveolar ridge saddle on deleted/displaced sites and intact neighbor protection.
  - Full interactive editing: 3D raycast picking, 28-FDI odontogram, rigid drag/rotate/scale, Delete/Restore (`Delete`/`Backspace`), Copy/Paste (`Ctrl/Cmd+C`, `Ctrl/Cmd+V`), Undo/Redo stack (`Ctrl/Cmd+Z`, `Ctrl/Cmd+Shift+Z`), 6-morphology 3D Tooth Library with 3 clinical emergence profiles (`anatomical`, `ovate`, `implant`), and binary STL export.
- **Completion Criterion**: `modelEditor.test.ts` passes; selecting any native tooth highlights the complete anatomical crown without Z-fighting or horizontal cutoffs; deleting a tooth produces a smooth healed mucosal ridge; edentulous gaps do not split adjacent teeth.

### Phase 6 — URL State Sync, Feature Showcase & Workstation Polish
- Implement `src/utils/urlState.ts` and `src/utils/showcasePresets.ts` with full query-param parsing/serialization, `localStorage` fallback, `FeatureShowcaseModal` (`?showcase=1`), and standalone `public/features.html`.
- Implement resizable desktop split sidebar (`320–880 px`), mobile `split | 3d | panel` layout, `Header`, `CaseDossier`, `PentaGallery`, `CadToolsPanel`, and `XmlInspector`.
- **Completion Criterion**: `urlState.test.ts` and `DentalCADIntegration.test.tsx` pass; reloading preserves camera, active tab, theme, locale, and editor/diff/articulator states.

### Phase 7 — WebMCP (`mcp.html`), `AskAiDrawer` & CI/CD
- Author `mcp.html` (and sync `public/mcp.html`) with vendored `web/*.mjs` exposing the 5 WebMCP tools in [`SPEC.md` §3.10](./SPEC.md) and live `BroadcastChannel('dentalcad_mcp_channel')` control.
- Wire `AskAiDrawer.tsx` to `127.0.0.1:8788` (`ai-proxy`) and handle incoming `DENTALCAD_MCP_CONTROL` events in `App.tsx`.
- Configure `.github/workflows/deploy.yml` to run tests with LCOV coverage (`covpages`), build `dist/`, and deploy to GitHub Pages.
- **Completion Criterion**: `npx ai-proxy doctor --dir .` passes with zero errors; WebMCP tools execute cleanly in browser.

### Phase 8 — End-to-End Verification Gate
Run every check below and fix all failures before declaring completion:

```bash
# 1. All unit & integration tests (zero failures)
npm run test:coverage

# 2. Strict TypeScript check + production bundle build
npm run build

# 3. Verify zero real patient PHI in production output
find dist -type f \( -name "*.stl" -o -name "*.xml" -o -name "*.pdf" \)

# 4. Visual self-test in headless/live Chrome (when real or procedural scan is available):
#    - Open the bite (~38% excursion) so maxillary and mandibular arches separate cleanly
#    - Enable 3D photo texture projection + 3D Model Editor
#    - Select anterior (#11), canine (#23), premolar (#34), edentulous site (if any), and molar (#36/#46)
#    - Inspect Frontal, Buccal, Occlusal, and Isometric snapshots to verify complete intact crowns and smooth healed sockets
```

**Definition of Done**: Every automated test passes (`npm test`), `npm run build` exits `0`, `dist/` contains zero patient PHI files, every WebMCP check passes, and visual inspection confirms intact 3D tooth crowns, aligned textures, responsive 6-DOF articulation, and faithful adherence to [`DESIGN.md`](./DESIGN.md).
