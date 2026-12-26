# Product Proposition — DentalCAD Pages

<!-- impeccable:product-schema 1 -->

## 1. Platform & Deployment

- **Platform**: Web (100% client-side SPA, zero backend, static deployment on GitHub Pages)
- **Live URL**: `https://yongjhih.github.io/dentalcad-pages/`
- **Stack**: React 18 + TypeScript 5 + Vite 5 + Tailwind CSS + Lucide Icons + Three.js (`STLLoader`, `OrbitControls`, custom GLSL shaders) + Vitest / Testing Library
- **Monorepo Workspaces**:
  - `@dentalcad-pages/core`: Framework-agnostic 3D dental CAD engine, biomechanics, shaders, parsers, and IndexedDB storage
  - `@dentalcad-pages/viewer`: Reusable React 3D viewport and clinical workstation UI panels

## 2. Target Users

- **Orthodontists & General Dentists**: Reviewing intraoral scans, evaluating dynamic bite contacts (Occlusogram), simulating mandibular excursion (6-DOF virtual articulator), comparing treatment stages (3D Model Diff), and planning extractions or restorative tooth placements.
- **Dental Lab Technicians & CAD/CAM Specialists**: Inspecting dual-arch STL occlusion transforms, cross-sectional clearances, emergence profiles, and exporting modified arch STLs.
- **Clinical Consultants & Patients**: Visual chairside communication using realistic 5-view clinical photo texture projection, interactive open-bite inspection, and shareable URL states—without exposing PHI.
- **Dental Software Engineers & AI Agents**: Consuming modular headless dental CAD packages (`@dentalcad-pages/core`) or invoking clinical tools via WebMCP (`mcp.html` + `ai-proxy`).

## 3. Product Purpose & Value Proposition (產品訴求)

**DentalCAD Pages** 是一個**跨品牌口掃機通用、純瀏覽器端執行、零病患隱私外洩（Zero-PHI）的臨床級 3D 牙科 CAD、虛擬咬合器與齒列編輯工作站**。

### 核心解決的痛點
1. **擺脫封閉桌面軟體與廠牌綁定**：傳統牙科 CAD（如 OrthoCAD、3Shape Dental System、Medit Link）需要安裝龐大桌面軟體且綁定單一硬體廠牌。DentalCAD Pages 直接在瀏覽器開啟即可解析 **3Shape TRIOS、Medit、Shining 3D、Carestream** 與標準 `.stl`/`.zip` 檔案包。
2. **零伺服器上傳與預設去識別化（HIPAA-Ready Zero-PHI）**：病患口掃與處方資料絕不離開本地瀏覽器，透過 `IndexedDB` 離線保存，且預設啟用病患姓名、醫師、診所與 XML 隱私遮罩。
3. **從靜態檢視升級為動態生物力學與互動編修**：不只「看 STL」，更整合 6-DOF 生理咬合運動、即時 Occlusogram 接觸熱力圖、五方口內照片 3D 正交投影貼圖、3D 數位游標尺測距、跨階段 3D 模型差異比對，以及可獨立選取、搬移、拔除、癒合齒槽脊與排牙匯出的 3D 齒列編輯器。
4. **AI-Native 與可二次開發架構**：提供無 UI 依賴的 `@dentalcad-pages/core` SDK，並內建靜態 WebMCP 端點（`mcp.html`）與 `Ask AI` 側欄，讓本地 AI Agent 可直接計算咬合參數、分析牙弓指標並即時控制 3D 檢視視角。

## 4. Competitive Positioning

| Dimension | Generic 3D STL Viewers | Proprietary Desktop Dental CAD | DentalCAD Pages |
| :--- | :--- | :--- | :--- |
| Installation | Browser | Heavy OS-specific installer | Zero-install static web app |
| Scanner Lock-in | None (no dental metadata) | Single-vendor ecosystem | Multi-vendor auto-detection + ZIP |
| Clinical Privacy | Often cloud-uploaded | Local / proprietary cloud | 100% local browser + IndexedDB + PHI mask |
| Dental Biomechanics | None | Full | 6-DOF Articulator + Occlusogram + Model Diff + Tooth Editor |
| Modularity & AI | Closed | Closed | Workspace SDK (`core`/`viewer`) + WebMCP (`mcp.html`) |

## 5. Core Capabilities Overview

1. **Zero-PHI Browser-Only Ingestion**: Procedural 14-tooth full-arch calibration sandbox (`DEMO-ARCH-01`) on startup; local drag-and-drop / file picker / multi-ZIP extraction / `?url=` loading; persistent `IndexedDB` (`DentalCAD_CaseDB`); default-on PHI anonymization.
2. **3D Clinical Viewport**: 6 rendering shaders (`texture`, `enamel`, `plaster`, `normal`, `wireframe`, `translucent`), 6 orthodontic camera presets, multi-axis cross-section clipping, independent arch visibility & distinction.
3. **5-View Clinical Photo 3D Texture Projection**: Automatic neutral-background silhouette cropping and normal-weighted multi-view orthographic projection onto 3D tooth crowns and gingiva.
4. **6-DOF Virtual Articulator & Compound Stroke Mixer**: 7 articulation modes (`hinge`, `protrusion`, `lateral_left`, `lateral_right`, `chewing`, `parallel`, `compound`), Posselt envelope & custom cubic Bezier editor, vertical seekbar, and spring-back 2D mandibular joystick.
5. **Real-Time Occlusogram Heatmap**: Dynamic inter-arch clearance calculation transformed live under mandibular excursion, with clinical Red–Orange–Yellow–Green–Cyan scale and L/R & Anterior/Posterior contact distribution telemetry.
6. **Orthodontic Arch Biometrics & 3D Digital Caliper**: Automated U3–U3, L3–L3, U6–U6, L6–L6, Overjet, Overbite, and midline deviation metrics plus interactive 3D point-to-point measurements.
7. **3D Model Diff Comparison**: Signed surface deviation heatmap, ghost overlay, centroid/ICP auto-alignment + manual offset, RMSD & tolerance telemetry, simulated treatment presets, and multi-case / custom STL comparison.
8. **3D Tooth & Model Editor**: 28-FDI discrete native tooth segmentation (surface manifold region growing guided by optical enamel probability & spatial peak exclusion), edentulous site detection, anatomical healed alveolar ridge saddle on extraction/movement, rigid 3D drag/rotate/scale, Copy/Paste, Undo/Redo, 3D Tooth Library placement with clinical emergence profiles, and edited STL export.
9. **Shareable URL State, Bilingual i18n & Clinical Themes**: Full query-string state sync, Interactive Feature Showcase (`?showcase=1` & `features.html`), EN / `zh-TW` toggle, Dark / Light clinical modes, resizable split workstation & mobile responsive layouts.
10. **WebMCP & `ai-proxy` Integration**: Static `mcp.html` exposing 5 WebMCP tools with live `BroadcastChannel` viewer control and in-app `Ask AI` drawer.

## 6. Product Principles & Craft Commitments

1. **Clinical Accuracy First**: Faithful scanner orientation, anatomically sound tooth crowns (no flat cylindrical cutoffs or neighbor peak collisions), smooth scalloped gingival margins, and exact biometric units (`mm`, `°`, `mm²`).
2. **Zero-PHI by Construction**: No patient `.stl`, `.xml`, `.pdf`, or photos ever committed to source or bundled in `dist/`.
3. **Diagnostic Restraint (Impeccable Craft Floor)**: Medical CAD workstation aesthetic (`DESIGN.md`)—no marketing fluff, no gradient text, crisp tabular numerals (`tabular-nums`) for all spatial metrics and counters, smooth 60fps interactions.
4. **Open Portability**: 100% static bundle under Apache-2.0, cleanly split into reusable packages with automated unit/integration test coverage (`covpages`).
