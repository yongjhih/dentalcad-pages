# AI Agent Implementation Prompt — DentalCAD Pages

Use this prompt to instruct an autonomous AI coding agent to design, build, or extend **DentalCAD Pages**—a 100% client-side, Zero-PHI **Universal Intraoral Scanner 3D CAD, 6-DOF Virtual Articulator, 3D Model Diff & Interactive Tooth Editor Workstation**.

---

## Context Pointers

Read these documents before making architectural or visual decisions:

1. **Product proposition, users, and positioning** → [`PRODUCT.md`](./PRODUCT.md)
2. **Functional requirements, clinical conventions, and acceptance criteria** → [`SPEC.md`](./SPEC.md)
3. **Visual design principles and workstation aesthetic** → [`DESIGN.md`](./DESIGN.md)

---

## Mission & Technical Freedom

Deliver a complete, production-ready, static client-side web application satisfying every requirement in [`SPEC.md`](./SPEC.md).

**You own the technical implementation.** You are free to choose the frameworks, 3D rendering stack, shader strategy, geometry processing algorithms, state management, and directory layout that best deliver clinical accuracy, maintainability, and 60fps responsiveness—provided all product boundaries and acceptance criteria below are met.

---

## Non-Negotiable Product Invariants

1. **Zero-PHI & Pure Browser Execution**: Never commit or bundle real patient scans, prescriptions, or photos in the repository or production build. Boot into a realistic synthetic dual-arch calibration model, process all user files exclusively in-browser with local persistence, and enable PHI anonymization by default.
2. **Core / UI Separation**: Keep dental math, parsing, biomechanics, geometry analysis, and editing logic decoupled from the UI layer so core logic is independently testable and reusable.
3. **Clinical Accuracy First**:
   - Preserve original scanner occlusion coordinates, anatomical left/right/anterior/posterior orientation, and exact millimeter/degree units.
   - Drive mandibular opening from an anatomically posterior-superior TMJ hinge axis with condylar translation rather than naive center rotation, and keep all lower tooth objects synchronized with the moving mandible.
4. **Intact Anatomical Tooth Selection & Edentulous Handling**:
   - Selecting any physical tooth must encompass the entire anatomical crown smoothly up to the scalloped gingival margin—with no flat horizontal cutoffs, missing halves, floating fragments, or rendering flicker.
   - Adjacent tooth positions must never fight over the same physical cusp; genuine missing/extracted spaces must be recognized as edentulous sites rather than slicing a neighboring tooth.
   - Deleting or displacing a tooth must yield a smooth healed mucosal alveolar ridge without craters or damage to adjacent teeth.
5. **Unobstructed Multi-View Photo Texturing**: Project clinical multi-view photos cleanly across anterior, buccal, and occlusal tooth crowns without masking out crown surfaces, and allow concurrent overlay with occlusal contact heatmaps.
6. **Clinical Workstation Craft**: Follow [`DESIGN.md`](./DESIGN.md)—restraint over marketing fluff, tabular numerals for all measurements, bilingual (`en` / `zh-TW`) support, Dark/Light themes, and responsive desktop/mobile layouts.

---

## Suggested Delivery Milestones

Work iteratively from core foundations to interactive clinical workflows, verifying each milestone before moving on:

### Milestone 1 — Core Domain Engine & Zero-PHI Ingestion
- Establish the decoupled core/UI project structure, static build pipeline, and automated test runner.
- Implement the synthetic dual-arch startup sandbox, multi-vendor scanner bundle parser (`.stl`, `.xml`, clinical photos, `.pdf`, `.zip`), local browser persistence, and default-on PHI anonymization.
- **Done when**: The app boots cleanly with zero external requests, loads local/ZIP bundles client-side, persists across reloads, and passes unit tests for parsing, storage, and anonymization.

### Milestone 2 — 3D Clinical Viewport & Multi-View Photo Projection
- Build the interactive 3D dual-arch viewer with standard orthodontic camera presets, multiple clinical shading modes, independent arch controls, multi-axis cross-section clipping, and synchronized 5-view clinical photo gallery + 3D orthographic texture projection.
- **Done when**: Large real-world STL scans render smoothly, clipping cuts all layers consistently, and 5-view photo textures align naturally across full crowns without blindspots.

### Milestone 3 — 6-DOF Virtual Articulator, Occlusogram & Biometrics
- Implement physiological multi-mode mandibular kinematics (hinge, protrusion, lateral left/right, chewing, parallel, compound mixer) with adjustable biomechanical parameters, curve presets/editor, vertical open-bite seekbar, and direct 2D joystick.
- Implement live dynamic Occlusogram bite-contact heatmap + balance telemetry, automated orthodontic arch metrics, and an interactive 3D point-to-point digital caliper.
- **Done when**: Opening or translating the mandible updates both geometry and occlusal clearances dynamically in real time, and kinematic/occlusogram/measurement unit tests pass.

### Milestone 4 — 3D Model Diff Comparison
- Implement signed surface deviation comparison against other saved cases, ad-hoc STLs, or built-in clinical simulation presets, with heatmap/ghost-overlay/combined modes, auto + manual alignment, and quantitative RMSD/tolerance telemetry.
- **Done when**: Deviation colors, alignment controls, and statistics match [`SPEC.md` §3.7](./SPEC.md) and pass automated tests.

### Milestone 5 — Interactive 3D Tooth & Model Editor
- Implement 28-FDI tooth segmentation (combining 3D geometry and optical photo cues when available), edentulous site recognition, complete anatomical crown extraction, healed alveolar ridge generation, rigid 3D transform/delete/restore, copy/paste, undo/redo, 3D tooth library placement with clinical emergence profiles, and edited STL export.
- **Done when**: Selecting, moving, deleting, restoring, copying, placing, and exporting teeth all pass automated tests AND visual multi-angle open-bite inspection confirms intact crowns, clean healed ridges, and accurate missing-tooth detection.

### Milestone 6 — Shareable State, Showcase, WebMCP & Polish
- Implement shareable URL state synchronization, interactive feature showcase, bilingual EN/`zh-TW` localization, Dark/Light clinical themes, resizable/mobile responsive layout, static WebMCP tool endpoint with live viewer control, and in-app AI assistant drawer.
- **Done when**: Reloading restores URL/saved state accurately, integration tests pass, and static WebMCP validation succeeds.

---

## Final Verification Gate

Before concluding, verify every item below objectively:

1. **Automated Tests**: All unit and integration tests pass with zero failures.
2. **Clean Production Build**: Static production bundle compiles with zero type or build errors.
3. **Zero-PHI Audit**: Confirm the built static output contains zero real patient `.stl`, `.xml`, `.pdf`, or clinical photo files.
4. **Visual Clinical Inspection (Open-Bite Multi-Angle)**: Render a dental scan with the mouth slightly opened (so upper and lower arches do not overlap) and photo texture projection enabled; inspect frontal, buccal, occlusal, and isometric angles across anterior, canine, premolar, molar, and any edentulous sites to confirm complete anatomical crown selection, accurate texture alignment, and clean socket healing.
5. **AI Tool Interoperability**: Verify the static WebMCP endpoint passes compliance checks and communicates with the viewer cleanly.
