import React, { useEffect, useState, useRef } from 'react';
import * as THREE from 'three';
import {
  ViewportSettings,
  SegmentedToothInfo,
} from '../types/dental';
import { MandibularKinematicsResult } from '../utils/articulatorKinematics';
import { LoadedPentaTextures } from '../utils/pentaTextureShader';
import {
  DEFAULT_MODEL_EDIT_SETTINGS,
  isNativeToothMoved,
  computeToothTransformQuaternion,
  segmentArchGeometryTeeth,
  restoreNativeGeometryBeforeEdits,
  extractToothCrownGeometry,
  createGingivaBaseGeometry,
  createLibraryToothGeometry,
  SegmentArchOptions,
} from '../utils/modelEditor';

export interface UseModelEditorEffectParams {
  settings: ViewportSettings;
  sceneRef: React.MutableRefObject<THREE.Scene | null>;
  upperMeshRef: React.MutableRefObject<THREE.Mesh | null>;
  lowerMeshRef: React.MutableRefObject<THREE.Mesh | null>;
  nativeUpperGroupRef: React.MutableRefObject<THREE.Group | null>;
  nativeLowerGroupRef: React.MutableRefObject<THREE.Group | null>;
  placedUpperGroupRef: React.MutableRefObject<THREE.Group | null>;
  placedLowerGroupRef: React.MutableRefObject<THREE.Group | null>;
  editorGizmoGroupRef: React.MutableRefObject<THREE.Group | null>;
  clippingPlaneRef: React.MutableRefObject<THREE.Plane | null>;
  mapsReady: boolean;
  currentKinematics: MandibularKinematicsResult;
  createDentalMaterial: (isUpper: boolean, geometry?: THREE.BufferGeometry) => THREE.Material;
  onSegmentedTeethComputed?: (teeth: SegmentedToothInfo[]) => void;
  pentaTextures?: LoadedPentaTextures | null;
  upperBox?: THREE.Box3 | null;
  lowerBox?: THREE.Box3 | null;
  combinedBox?: THREE.Box3 | null;
}

export function useModelEditorEffect({
  settings,
  upperMeshRef,
  lowerMeshRef,
  nativeUpperGroupRef,
  nativeLowerGroupRef,
  placedUpperGroupRef,
  placedLowerGroupRef,
  editorGizmoGroupRef,
  clippingPlaneRef,
  mapsReady,
  currentKinematics,
  createDentalMaterial,
  onSegmentedTeethComputed,
  pentaTextures,
  upperBox,
  lowerBox,
  combinedBox,
}: UseModelEditorEffectParams): SegmentedToothInfo[] {
  const [segmentedTeeth, setSegmentedTeeth] = useState<SegmentedToothInfo[]>([]);
  const modelEdit = settings.modelEdit || DEFAULT_MODEL_EDIT_SETTINGS;

  // Geometry caches for discrete tooth crown objects & per-arch gingiva signature guards (60 FPS drag!)
  const upperCrownCacheRef = useRef<Map<number, THREE.BufferGeometry>>(new Map());
  const lowerCrownCacheRef = useRef<Map<number, THREE.BufferGeometry>>(new Map());
  const lastUpperGingivaSigRef = useRef<string>('');
  const lastLowerGingivaSigRef = useRef<string>('');
  const lastUpperMatModeRef = useRef<string>('');
  const lastLowerMatModeRef = useRef<string>('');

  const upperOptsRef = useRef<SegmentArchOptions>({});
  upperOptsRef.current = {
    pentaTextures,
    archBox: upperBox || null,
    combinedBox: combinedBox || null,
  };

  const lowerOptsRef = useRef<SegmentArchOptions>({});
  lowerOptsRef.current = {
    pentaTextures,
    archBox: lowerBox || null,
    combinedBox: combinedBox || null,
  };

  // 1. Automatically segment 28 FDI teeth across Upper & Lower arches when STL meshes are ready
  useEffect(() => {
    if (!mapsReady) return;
    const upperGeom = upperMeshRef.current?.geometry;
    const lowerGeom = lowerMeshRef.current?.geometry;
    if (!upperGeom || !lowerGeom) return;

    // Reset caches on fresh mesh load or new texture data
    upperCrownCacheRef.current.clear();
    lowerCrownCacheRef.current.clear();
    lastUpperGingivaSigRef.current = '';
    lastLowerGingivaSigRef.current = '';
    lastUpperMatModeRef.current = '';
    lastLowerMatModeRef.current = '';

    restoreNativeGeometryBeforeEdits(upperGeom);
    restoreNativeGeometryBeforeEdits(lowerGeom);

    const upperTeeth = segmentArchGeometryTeeth(upperGeom, true, upperOptsRef.current);
    const lowerTeeth = segmentArchGeometryTeeth(lowerGeom, false, lowerOptsRef.current);
    const allTeeth = [...upperTeeth, ...lowerTeeth];
    setSegmentedTeeth(allTeeth);
    onSegmentedTeethComputed?.(allTeeth);
  }, [
    mapsReady,
    upperMeshRef,
    lowerMeshRef,
    onSegmentedTeethComputed,
    pentaTextures,
    upperBox,
    lowerBox,
    combinedBox,
  ]);

  // 2. Build and update Discrete Native Tooth Objects & Gingiva Base Mesh
  useEffect(() => {
    if (!mapsReady || segmentedTeeth.length === 0) return;
    const upperMesh = upperMeshRef.current;
    const lowerMesh = lowerMeshRef.current;
    const nativeUpperGroup = nativeUpperGroupRef.current;
    const nativeLowerGroup = nativeLowerGroupRef.current;
    if (!upperMesh || !lowerMesh || !nativeUpperGroup || !nativeLowerGroup) return;

    const clearGroup = (group: THREE.Group) => {
      while (group.children.length > 0) {
        const child = group.children[0] as THREE.Mesh;
        group.remove(child);
        if (child.material) {
          if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
          else child.material.dispose();
        }
      }
    };

    if (!modelEdit.enabled) {
      clearGroup(nativeUpperGroup);
      clearGroup(nativeLowerGroup);
      if (lastUpperGingivaSigRef.current !== 'DISABLED') {
        restoreNativeGeometryBeforeEdits(upperMesh.geometry);
        lastUpperGingivaSigRef.current = 'DISABLED';
        lastUpperMatModeRef.current = '';
      }
      if (lastLowerGingivaSigRef.current !== 'DISABLED') {
        restoreNativeGeometryBeforeEdits(lowerMesh.geometry);
        lastLowerGingivaSigRef.current = 'DISABLED';
        lastLowerMatModeRef.current = '';
      }
      upperMesh.visible = settings.showUpper;
      lowerMesh.visible = settings.showLower;
      return;
    }

    // A. Gingiva Base Mesh setup (Per-arch signature caching -> 0ms work on selection clicks & 60 FPS tooth dragging!)
    const forceAllRecessed = modelEdit.showToothObjects === false;
    const showGingiva = modelEdit.showGingivaBase !== false;
    upperMesh.visible = settings.showUpper && showGingiva;
    lowerMesh.visible = settings.showLower && showGingiva;

    const buildArchGingivaSig = (isUpperArch: boolean) => {
      const nativeParts: string[] = [];
      for (const t of segmentedTeeth) {
        if (t.isUpper !== isUpperArch) continue;
        const op = modelEdit.nativeEdits[t.fdi];
        if (op?.deleted) nativeParts.push(`${t.fdi}:D`);
        else if (isNativeToothMoved(op)) nativeParts.push(`${t.fdi}:M`);
      }
      const placedParts = (modelEdit.placedTeeth || [])
        .filter((p) => p.isUpper === isUpperArch)
        .map(
          (p) =>
            `${p.id}:${p.morphology}:${Math.round(p.position.x * 2)},${Math.round(
              p.position.y * 2
            )},${Math.round(p.position.z * 2)},${Math.round(p.scale * 20)},${
              p.emergenceProfile || 'a'
            },${Math.round((p.gingivalAdaptation ?? 1) * 10)}`
        );
      const texKey = pentaTextures ? 'tex' : 'notex';
      return `${forceAllRecessed ? 'F' : 'N'}|${texKey}|${nativeParts.join(',')}|${placedParts.join(';')}`;
    };

    const upperSig = buildArchGingivaSig(true);
    const lowerSig = buildArchGingivaSig(false);

    const applyGingivaGeometryInPlace = (
      targetGeom: THREE.BufferGeometry,
      nextGeom: THREE.BufferGeometry
    ) => {
      const nextPos = nextGeom.getAttribute('position') as THREE.BufferAttribute | undefined;
      const nextCol = nextGeom.getAttribute('color') as THREE.BufferAttribute | undefined;
      if (nextPos) {
        const curPos = targetGeom.getAttribute('position') as THREE.BufferAttribute | undefined;
        if (curPos && curPos.array.length === nextPos.array.length) {
          (curPos.array as Float32Array).set(nextPos.array as Float32Array);
          curPos.needsUpdate = true;
        } else {
          targetGeom.setAttribute('position', nextPos);
        }
      }
      if (nextCol) {
        const curCol = targetGeom.getAttribute('color') as THREE.BufferAttribute | undefined;
        if (curCol && curCol.array.length === nextCol.array.length) {
          (curCol.array as Float32Array).set(nextCol.array as Float32Array);
          curCol.needsUpdate = true;
        } else {
          targetGeom.setAttribute('color', nextCol);
        }
      }
      targetGeom.computeVertexNormals();
      nextGeom.dispose();
    };

    if (upperSig !== lastUpperGingivaSigRef.current) {
      const gingivaUpper = createGingivaBaseGeometry(
        upperMesh.geometry,
        segmentedTeeth,
        true,
        modelEdit.nativeEdits,
        forceAllRecessed,
        modelEdit.placedTeeth,
        upperOptsRef.current
      );
      if (upperMesh.geometry) {
        applyGingivaGeometryInPlace(upperMesh.geometry, gingivaUpper);
      }
      lastUpperGingivaSigRef.current = upperSig;
    }

    if (lowerSig !== lastLowerGingivaSigRef.current) {
      const gingivaLower = createGingivaBaseGeometry(
        lowerMesh.geometry,
        segmentedTeeth,
        false,
        modelEdit.nativeEdits,
        forceAllRecessed,
        modelEdit.placedTeeth,
        lowerOptsRef.current
      );
      if (lowerMesh.geometry) {
        applyGingivaGeometryInPlace(lowerMesh.geometry, gingivaLower);
      }
      lastLowerGingivaSigRef.current = lowerSig;
    }

    // Refresh gingiva material ONLY when the material mode/edit-status/wireframe/clipping changes
    if (!settings.modelDiff?.enabled) {
      const hasArchEdits = (isUpperArch: boolean) => {
        const hasNativeMod = segmentedTeeth.some((t) => {
          if (t.isUpper !== isUpperArch) return false;
          const op = modelEdit.nativeEdits[t.fdi];
          return Boolean(op?.deleted) || isNativeToothMoved(op);
        });
        const hasPlacedMod = (modelEdit.placedTeeth || []).some((p) => p.isUpper === isUpperArch);
        return hasNativeMod || hasPlacedMod || forceAllRecessed;
      };

      const makeEditedGingivaMat = (geom: THREE.BufferGeometry) => {
        const mat = new THREE.MeshPhysicalMaterial({
          color: 0xffffff,
          vertexColors: Boolean(geom.getAttribute('color')),
          roughness: 0.34,
          metalness: 0.02,
          clearcoat: 0.35,
          clearcoatRoughness: 0.24,
          ior: 1.48,
          side: THREE.DoubleSide,
          wireframe: settings.wireframeOverlay || settings.shadingMode === 'wireframe',
        });
        mat.clippingPlanes =
          settings.clippingEnabled && clippingPlaneRef.current ? [clippingPlaneRef.current] : [];
        return mat;
      };

      const wfKey = `${settings.wireframeOverlay ? 1 : 0}:${settings.shadingMode}:${settings.clippingEnabled ? 1 : 0}:${settings.photoTextureMapped ? 1 : 0}:${settings.archDistinction ? 1 : 0}`;
      const upperMatMode = `${hasArchEdits(true) ? 'E' : 'O'}:${wfKey}`;
      const lowerMatMode = `${hasArchEdits(false) ? 'E' : 'O'}:${wfKey}`;

      if (upperMatMode !== lastUpperMatModeRef.current) {
        const prevUpperMat = upperMesh.material;
        upperMesh.material = hasArchEdits(true)
          ? makeEditedGingivaMat(upperMesh.geometry)
          : createDentalMaterial(true, upperMesh.geometry);
        if (prevUpperMat && !Array.isArray(prevUpperMat)) prevUpperMat.dispose();
        lastUpperMatModeRef.current = upperMatMode;
      }

      if (lowerMatMode !== lastLowerMatModeRef.current) {
        const prevLowerMat = lowerMesh.material;
        lowerMesh.material = hasArchEdits(false)
          ? makeEditedGingivaMat(lowerMesh.geometry)
          : createDentalMaterial(false, lowerMesh.geometry);
        if (prevLowerMat && !Array.isArray(prevLowerMat)) prevLowerMat.dispose();
        lastLowerMatModeRef.current = lowerMatMode;
      }
    }

    // B. Discrete Native Tooth Objects setup (Lazy on-demand extraction + 6-DOF orthodontic rotation!)
    const clippingPlanes =
      settings.clippingEnabled && clippingPlaneRef.current ? [clippingPlaneRef.current] : [];
    const showTeeth = modelEdit.showToothObjects !== false;

    const syncArchTeeth = (isUpper: boolean, group: THREE.Group) => {
      const archTeeth = segmentedTeeth.filter((t) => t.isUpper === isUpper);
      const cache = isUpper ? upperCrownCacheRef.current : lowerCrownCacheRef.current;
      const origMesh = isUpper ? upperMeshRef.current : lowerMeshRef.current;
      const origGeom = origMesh?.geometry;

      for (const t of archTeeth) {
        const edit = modelEdit.nativeEdits[t.fdi];
        const isDeleted = Boolean(edit?.deleted);
        const isSelected =
          modelEdit.selectedTarget?.kind === 'native' &&
          modelEdit.selectedTarget.fdi === t.fdi;
        const isMoved = isNativeToothMoved(edit);

        const shouldBeVisible =
          showTeeth &&
          !isDeleted &&
          t.presentInBaseline &&
          (isMoved || isSelected || !showGingiva);

        let toothMesh = group.children.find(
          (c) => (c as THREE.Mesh).userData?.fdi === t.fdi
        ) as THREE.Mesh | undefined;

        if (!shouldBeVisible) {
          if (toothMesh) toothMesh.visible = false;
          continue;
        }

        let crownGeom = cache.get(t.fdi);
        if (!crownGeom && origGeom) {
          // Extract on-demand ONLY for teeth that are actually selected/moved/shown
          crownGeom = extractToothCrownGeometry(
            origGeom,
            t,
            isUpper ? upperOptsRef.current : lowerOptsRef.current
          );
          cache.set(t.fdi, crownGeom);
        }
        if (!crownGeom) continue;

        if (!toothMesh) {
          const mat = new THREE.MeshPhysicalMaterial({
            color: 0xffffff,
            emissive: isSelected ? 0x8b5cf6 : 0x000000,
            emissiveIntensity: isSelected ? 0.32 : 0,
            vertexColors: true,
            roughness: 0.22,
            metalness: 0.04,
            clearcoat: 0.55,
            clearcoatRoughness: 0.16,
            ior: 1.54,
            side: THREE.DoubleSide,
            wireframe: settings.wireframeOverlay || settings.shadingMode === 'wireframe',
            polygonOffset: true,
            polygonOffsetFactor: -4,
            polygonOffsetUnits: -8,
          });
          mat.clippingPlanes = clippingPlanes;

          toothMesh = new THREE.Mesh(crownGeom, mat);
          toothMesh.renderOrder = 2;
          toothMesh.name = `tooth-${t.fdi}`;
          toothMesh.userData = {
            isNativeTooth: true,
            fdi: t.fdi,
            isUpper: t.isUpper,
            labelZh: t.labelZh,
            labelEn: t.labelEn,
          };
          group.add(toothMesh);
        } else {
          if (toothMesh.geometry !== crownGeom) {
            toothMesh.geometry = crownGeom;
          }
          const mat = toothMesh.material as THREE.MeshPhysicalMaterial;
          mat.color.setHex(0xffffff);
          mat.emissive.setHex(isSelected ? 0x8b5cf6 : 0x000000);
          mat.emissiveIntensity = isSelected ? 0.35 : 0;
          mat.wireframe = settings.wireframeOverlay || settings.shadingMode === 'wireframe';
          mat.clippingPlanes = clippingPlanes;
          mat.polygonOffset = true;
          mat.polygonOffsetFactor = -6;
          mat.polygonOffsetUnits = -12;
          toothMesh.renderOrder = 2;
        }

        const ox = edit && !isDeleted ? edit.offsetMm.x : 0;
        const oy = edit && !isDeleted ? edit.offsetMm.y : 0;
        const oz = edit && !isDeleted ? edit.offsetMm.z : 0;
        const rotDeg = edit && !isDeleted ? edit.rotationDeg : 0;
        const tipDeg = edit && !isDeleted ? edit.tipDeg || 0 : 0;
        const torqueDeg = edit && !isDeleted ? edit.torqueDeg || 0 : 0;
        const scale = edit && !isDeleted ? edit.scale : 1.0;

        toothMesh.position.set(t.center.x + ox, t.center.y + oy, t.center.z + oz);
        toothMesh.quaternion.copy(
          computeToothTransformQuaternion({
            archAngleDeg: t.angleDeg,
            rotationDeg: rotDeg,
            tipDeg,
            torqueDeg,
            isUpper: t.isUpper,
            isLibraryLocal: false,
          })
        );
        // Subtle 1.8% shell lift ONLY when highlighting an unmoved tooth over the textured base arch
        const highlightLift = isSelected && !isMoved && !isDeleted && showGingiva ? 1.018 : 1.0;
        toothMesh.scale.setScalar(scale * highlightLift);
        toothMesh.visible = true;
      }
    };

    syncArchTeeth(true, nativeUpperGroup);
    syncArchTeeth(false, nativeLowerGroup);
  }, [
    mapsReady,
    segmentedTeeth,
    modelEdit.enabled,
    modelEdit.selectedTarget,
    modelEdit.nativeEdits,
    modelEdit.placedTeeth,
    modelEdit.showToothObjects,
    modelEdit.showGingivaBase,
    settings.showUpper,
    settings.showLower,
    settings.modelDiff?.enabled,
    settings.wireframeOverlay,
    settings.shadingMode,
    settings.clippingEnabled,
    upperMeshRef,
    lowerMeshRef,
    nativeUpperGroupRef,
    nativeLowerGroupRef,
    clippingPlaneRef,
    createDentalMaterial,
  ]);

  // 3. Render Placed / Pasted Library Teeth in Upper & Lower groups (in-place mesh reuse for 60 FPS drag!)
  useEffect(() => {
    const upperGroup = placedUpperGroupRef.current;
    const lowerGroup = placedLowerGroupRef.current;
    if (!upperGroup || !lowerGroup) return;

    const placedTeeth = modelEdit.placedTeeth || [];
    const activeIds = new Set(placedTeeth.map((p) => p.id));

    const pruneGroup = (group: THREE.Group) => {
      for (let i = group.children.length - 1; i >= 0; i--) {
        const child = group.children[i] as THREE.Mesh;
        if (!activeIds.has(child.userData?.placedToothId)) {
          group.remove(child);
          child.geometry?.dispose();
          if (child.material) {
            if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
            else child.material.dispose();
          }
        }
      }
    };
    pruneGroup(upperGroup);
    pruneGroup(lowerGroup);

    if (placedTeeth.length === 0) return;

    const clippingPlanes =
      settings.clippingEnabled && clippingPlaneRef.current ? [clippingPlaneRef.current] : [];

    for (const item of placedTeeth) {
      const targetGroup = item.isUpper ? upperGroup : lowerGroup;
      const geomKey = `${item.morphology}:${item.isUpper ? 'u' : 'l'}:${item.emergenceProfile || 'anatomical'}:${item.shadeHex || ''}`;
      const isSelected =
        modelEdit.enabled &&
        modelEdit.selectedTarget?.kind === 'placed' &&
        modelEdit.selectedTarget.placedId === item.id;

      let mesh = targetGroup.children.find(
        (c) => (c as THREE.Mesh).userData?.placedToothId === item.id
      ) as THREE.Mesh | undefined;

      if (!mesh) {
        const baseGeom = createLibraryToothGeometry(
          item.morphology,
          item.isUpper,
          item.emergenceProfile,
          item.shadeHex
        );
        const mat = new THREE.MeshPhysicalMaterial({
          color: 0xffffff,
          emissive: isSelected ? 0x0284c7 : 0x000000,
          emissiveIntensity: isSelected ? 0.06 : 0,
          vertexColors: true,
          roughness: 0.24,
          metalness: 0.04,
          clearcoat: 0.55,
          clearcoatRoughness: 0.16,
          ior: 1.55,
          side: THREE.DoubleSide,
          wireframe: settings.wireframeOverlay || settings.shadingMode === 'wireframe',
        });
        mat.clippingPlanes = clippingPlanes;
        mesh = new THREE.Mesh(baseGeom, mat);
        mesh.userData = {
          placedToothId: item.id,
          isUpper: item.isUpper,
          geomKey,
        };
        targetGroup.add(mesh);
      } else {
        if (mesh.userData.geomKey !== geomKey) {
          mesh.geometry?.dispose();
          mesh.geometry = createLibraryToothGeometry(
            item.morphology,
            item.isUpper,
            item.emergenceProfile,
            item.shadeHex
          );
          mesh.userData.geomKey = geomKey;
        }
        const mat = mesh.material as THREE.MeshPhysicalMaterial;
        mat.emissive.setHex(isSelected ? 0x0284c7 : 0x000000);
        mat.emissiveIntensity = isSelected ? 0.06 : 0;
        mat.wireframe = settings.wireframeOverlay || settings.shadingMode === 'wireframe';
        mat.clippingPlanes = clippingPlanes;
      }

      const subgingivalOffsetZ = (item.isUpper ? 1 : -1) * (item.subgingivalDepthMm || 0);
      mesh.position.set(item.position.x, item.position.y, item.position.z + subgingivalOffsetZ);
      mesh.quaternion.copy(
        computeToothTransformQuaternion({
          rotationDeg: item.rotationDeg || 0,
          tipDeg: item.tipDeg || 0,
          torqueDeg: item.torqueDeg || 0,
          isUpper: item.isUpper,
          isLibraryLocal: true,
        })
      );
      mesh.scale.setScalar(item.scale);
    }
  }, [
    modelEdit.placedTeeth,
    modelEdit.enabled,
    modelEdit.selectedTarget,
    settings.wireframeOverlay,
    settings.shadingMode,
    settings.clippingEnabled,
    placedUpperGroupRef,
    placedLowerGroupRef,
    clippingPlaneRef,
  ]);

  // 4. Synchronize Native Teeth, Placed Teeth & Selection Gizmo with 6-DOF Mandibular Kinematics
  useEffect(() => {
    const nativeUpper = nativeUpperGroupRef.current;
    const nativeLower = nativeLowerGroupRef.current;
    const upperGroup = placedUpperGroupRef.current;
    const lowerGroup = placedLowerGroupRef.current;
    const gizmoGroup = editorGizmoGroupRef.current;

    if (nativeUpper) {
      nativeUpper.visible = settings.showUpper && modelEdit.enabled;
      nativeUpper.position.set(
        currentKinematics.upperPosition.x,
        currentKinematics.upperPosition.y,
        currentKinematics.upperPosition.z
      );
      nativeUpper.rotation.set(
        currentKinematics.upperRotation.x,
        currentKinematics.upperRotation.y,
        currentKinematics.upperRotation.z
      );
    }

    if (nativeLower) {
      nativeLower.visible = settings.showLower && modelEdit.enabled;
      nativeLower.position.set(
        currentKinematics.lowerPosition.x,
        currentKinematics.lowerPosition.y,
        currentKinematics.lowerPosition.z
      );
      nativeLower.rotation.set(
        currentKinematics.lowerRotation.x,
        currentKinematics.lowerRotation.y,
        currentKinematics.lowerRotation.z
      );
    }

    if (upperGroup) {
      upperGroup.visible = settings.showUpper;
      upperGroup.position.set(
        currentKinematics.upperPosition.x,
        currentKinematics.upperPosition.y,
        currentKinematics.upperPosition.z
      );
      upperGroup.rotation.set(
        currentKinematics.upperRotation.x,
        currentKinematics.upperRotation.y,
        currentKinematics.upperRotation.z
      );
    }

    if (lowerGroup) {
      lowerGroup.visible = settings.showLower;
      lowerGroup.position.set(
        currentKinematics.lowerPosition.x,
        currentKinematics.lowerPosition.y,
        currentKinematics.lowerPosition.z
      );
      lowerGroup.rotation.set(
        currentKinematics.lowerRotation.x,
        currentKinematics.lowerRotation.y,
        currentKinematics.lowerRotation.z
      );
    }

    if (!gizmoGroup) return;
    while (gizmoGroup.children.length > 0) {
      const child = gizmoGroup.children[0] as THREE.Mesh | THREE.Line;
      gizmoGroup.remove(child);
      child.geometry?.dispose();
      if (child.material) {
        if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
        else child.material.dispose();
      }
    }

    if (!modelEdit.enabled || !modelEdit.selectedTarget) {
      gizmoGroup.visible = false;
      return;
    }

    let localPos: THREE.Vector3 | null = null;
    let radius = 4.6;
    let isUpper = true;
    let isDeleted = false;

    if (modelEdit.selectedTarget.kind === 'placed') {
      const targetPlacedId = modelEdit.selectedTarget.placedId;
      const placed = modelEdit.placedTeeth.find((p) => p.id === targetPlacedId);
      if (placed) {
        // Place selection indicator at the occlusal table (consistent with native teeth)
        const cuspZ = placed.position.z + (placed.isUpper ? -3.4 : 3.4) * placed.scale;
        localPos = new THREE.Vector3(placed.position.x, placed.position.y, cuspZ);
        radius = 4.5 * placed.scale;
        isUpper = placed.isUpper;
      }
    } else if (modelEdit.selectedTarget.kind === 'native' && modelEdit.selectedTarget.fdi) {
      const fdi = modelEdit.selectedTarget.fdi;
      const seg = segmentedTeeth.find((t) => t.fdi === fdi);
      if (seg) {
        const edit = modelEdit.nativeEdits[fdi];
        const dx = edit?.offsetMm.x || 0;
        const dy = edit?.offsetMm.y || 0;
        const dz = edit?.offsetMm.z || 0;
        localPos = new THREE.Vector3(
          seg.center.x + dx,
          seg.center.y + dy,
          seg.zOcclusal + dz
        );
        radius = Math.max(seg.radiusXY.rx, seg.radiusXY.ry) * (edit?.scale || 1) * 0.92;
        isUpper = seg.isUpper;
        isDeleted = Boolean(edit?.deleted);
      }
    }

    if (!localPos) {
      gizmoGroup.visible = false;
      return;
    }

    gizmoGroup.visible = isUpper ? settings.showUpper : settings.showLower;

    const worldPos = localPos.clone();
    if (isUpper) {
      worldPos.z += currentKinematics.upperPosition.z;
    } else {
      const lowerMat = new THREE.Matrix4().fromArray(currentKinematics.lowerMatrixElements);
      worldPos.applyMatrix4(lowerMat);
    }

    const ringColor = isDeleted ? 0xf43f5e : 0x8b5cf6;

    // Transform Gizmo container aligned with jaw articulation & tooth centroid
    const gizmoContainer = new THREE.Group();
    gizmoContainer.position.copy(worldPos);
    if (!isUpper) {
      gizmoContainer.rotation.set(
        currentKinematics.lowerRotation.x,
        currentKinematics.lowerRotation.y,
        currentKinematics.lowerRotation.z
      );
    }
    gizmoGroup.add(gizmoContainer);

    // Selection Torus Ring around the tooth crown
    const ringGeom = new THREE.TorusGeometry(radius, 0.28, 12, 36);
    const ringMat = new THREE.MeshBasicMaterial({
      color: ringColor,
      transparent: true,
      opacity: 0.92,
    });
    const ringMesh = new THREE.Mesh(ringGeom, ringMat);
    gizmoContainer.add(ringMesh);

    // Center indicator sphere
    const centerSphere = new THREE.Mesh(
      new THREE.SphereGeometry(0.65, 12, 12),
      new THREE.MeshBasicMaterial({ color: ringColor })
    );
    gizmoContainer.add(centerSphere);

    // X / Y / Z mini drag axis crossbars relative to tooth centroid
    const axisLen = radius + 2.2;
    const xLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(-axisLen, 0, 0),
        new THREE.Vector3(axisLen, 0, 0),
      ]),
      new THREE.LineBasicMaterial({ color: 0xef4444 })
    );
    const yLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, -axisLen, 0),
        new THREE.Vector3(0, axisLen, 0),
      ]),
      new THREE.LineBasicMaterial({ color: 0x10b981 })
    );
    const zLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0, -3.5),
        new THREE.Vector3(0, 0, 3.5),
      ]),
      new THREE.LineBasicMaterial({ color: 0x38bdf8 })
    );
    gizmoContainer.add(xLine, yLine, zLine);
  }, [
    modelEdit.enabled,
    modelEdit.selectedTarget,
    modelEdit.placedTeeth,
    modelEdit.nativeEdits,
    segmentedTeeth,
    settings.showUpper,
    settings.showLower,
    currentKinematics,
    nativeUpperGroupRef,
    nativeLowerGroupRef,
    placedUpperGroupRef,
    placedLowerGroupRef,
    editorGizmoGroupRef,
  ]);

  return segmentedTeeth;
}
