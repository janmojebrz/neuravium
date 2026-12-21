"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { contours } from "d3-contour";
import type { AtlasField } from "@/lib/observatory/types";
import { densityAt, terrainHeight } from "@/lib/observatory/model";

type Props = { fields: AtlasField[]; selected: string | null; onSelect: (id: string) => void; elevation: number; reset: number; zoom: number };
export default function Terrain({ fields, selected, onSelect, elevation, reset, zoom }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const labels = useRef(new Map<string, HTMLButtonElement>());
  const refs = useRef({ onSelect, selected, elevation });
  const controlsRef = useRef<{ reset: () => void; zoom: (sign: number) => void } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { refs.current = { onSelect, selected, elevation }; }, [onSelect, selected, elevation]);
  useEffect(() => { controlsRef.current?.reset(); }, [reset]);
  useEffect(() => { if (zoom) controlsRef.current?.zoom(Math.sign(zoom)); }, [zoom]);
  useEffect(() => {
    if (!container.current) return;
    const host = container.current;
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: "high-performance" }); }
    catch { queueMicrotask(() => setError("3D terrain is unavailable. Explore the same disciplines using the region list.")); return; }
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.65)); renderer.setClearColor(0x090d10, 0);
    renderer.domElement.setAttribute("aria-label", "Topographic research density. Rotate by dragging; select a labeled region to inspect its source publications.");
    host.prepend(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, 1, 1, 4000);
    camera.position.set(440, 530, 710);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true; controls.dampingFactor = 0.08;
    controls.minDistance = 310; controls.maxDistance = 1700;
    controls.minPolarAngle = 0.15; controls.maxPolarAngle = 1.4;
    controls.target.set(0, 18, 0);
    const earth = new THREE.Group(); scene.add(earth);
    scene.add(new THREE.AmbientLight(0xc8d8d2, 0.85));
    const key = new THREE.DirectionalLight(0xffe9c4, 1.65); key.position.set(-120, 600, 230); scene.add(key);
    const edgeLight = new THREE.DirectionalLight(0x769c99, 1.1); edgeLight.position.set(200, 160, -300); scene.add(edgeLight);
    const nx = 161, ny = 109, width = 880, depth = 600;
    const values: number[] = [];
    const meshGeometry = new THREE.PlaneGeometry(width, depth, nx - 1, ny - 1); meshGeometry.rotateX(-Math.PI / 2);
    const positions = meshGeometry.getAttribute("position");
    const vertexColors = new Float32Array(nx * ny * 4);
    const low = new THREE.Color("#162320"), mid = new THREE.Color("#41564b"), high = new THREE.Color("#b3a78b");
    for (let i = 0; i < positions.count; i++) {
      const intensity = densityAt(positions.getX(i), positions.getZ(i), fields);
      values.push(intensity); const h = terrainHeight(intensity); positions.setY(i, h);
      const c = h < 35 ? low.clone().lerp(mid, h / 35) : mid.clone().lerp(high, Math.min(1, (h - 35) / 50));
      vertexColors.set([c.r, c.g, c.b, Math.min(1, Math.max(0, (intensity - 0.1) / 0.25))], i * 4);
    }
    meshGeometry.setAttribute("color", new THREE.BufferAttribute(vertexColors, 4)); meshGeometry.computeVertexNormals();
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0.06, transparent: true, alphaTest: 0.02, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(meshGeometry, material); mesh.renderOrder = 1; earth.add(mesh);
    const contourCoordinates: number[] = [];
    const generated = contours().size([nx, ny]).thresholds([0.22, 0.5, 1, 1.7, 2.6, 3.8, 5.4, 7.5, 10, 14, 19, 26, 36])(values);
    for (const c of generated) for (const polygon of c.coordinates) for (const ring of polygon) {
      for (let i = 1; i < ring.length; i++) for (const point of [ring[i - 1], ring[i]]) {
        contourCoordinates.push((point[0] - 0.5) / (nx - 1) * width - width / 2, terrainHeight(c.value) + 0.65, (point[1] - 0.5) / (ny - 1) * depth - depth / 2);
      }
    }
    const contourGeometry = new THREE.BufferGeometry(); contourGeometry.setAttribute("position", new THREE.Float32BufferAttribute(contourCoordinates, 3));
    const contourMaterial = new THREE.LineBasicMaterial({ color: "#e0c592", transparent: true, opacity: 0.43, depthWrite: false });
    const isolines = new THREE.LineSegments(contourGeometry, contourMaterial); isolines.renderOrder = 2; earth.add(isolines);
    const grid = new THREE.GridHelper(880, 22, 0x34413a, 0x25302c); grid.scale.z = depth / width; grid.position.y = -0.6;
    (grid.material as THREE.Material).transparent = true; (grid.material as THREE.Material).opacity = 0.25; scene.add(grid);
    const borderGeometry = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-440, -1, -300), new THREE.Vector3(440, -1, -300), new THREE.Vector3(440, -1, 300), new THREE.Vector3(-440, -1, 300), new THREE.Vector3(-440, -1, -300)]);
    const borderMaterial = new THREE.LineBasicMaterial({ color: "#627165", transparent: true, opacity: 0.3 }); scene.add(new THREE.Line(borderGeometry, borderMaterial));
    const highlightGeometry = new THREE.RingGeometry(1, 1.025, 96); highlightGeometry.rotateX(-Math.PI / 2);
    const highlightMaterial = new THREE.MeshBasicMaterial({ color: "#edd19a", transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthTest: false });
    const highlight = new THREE.Mesh(highlightGeometry, highlightMaterial); scene.add(highlight); highlight.visible = false;
    let dirty = true;
    const change = () => { dirty = true; }; controls.addEventListener("change", change);
    const resize = new ResizeObserver(() => { camera.aspect = host.clientWidth / Math.max(1, host.clientHeight); camera.updateProjectionMatrix(); renderer.setSize(host.clientWidth, host.clientHeight); dirty = true; });
    resize.observe(host);
    const ray = new THREE.Raycaster(), pointer = new THREE.Vector2(); let down = { x: 0, y: 0 };
    const start = (e: PointerEvent) => { down = { x: e.clientX, y: e.clientY }; destination = null; };
    const pick = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
      const r = renderer.domElement.getBoundingClientRect(); pointer.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1);
      ray.setFromCamera(pointer, camera); const hit = ray.intersectObject(mesh)[0]; if (!hit) return;
      const nearest = [...fields].sort((a, b) => Math.hypot(a.x - hit.point.x, a.y - hit.point.z) - Math.hypot(b.x - hit.point.x, b.y - hit.point.z))[0];
      if (nearest && Math.hypot(nearest.x - hit.point.x, nearest.y - hit.point.z) < nearest.radius + 30) refs.current.onSelect(nearest.id);
    };
    renderer.domElement.addEventListener("pointerdown", start); renderer.domElement.addEventListener("pointerup", pick);
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let destination: { target: THREE.Vector3; position: THREE.Vector3 } | null = null;
    let lastSelected: string | null = null, lastElevation = elevation;
    controlsRef.current = { reset() { destination = { position: new THREE.Vector3(440, 530, 710), target: new THREE.Vector3(0, 18, 0) }; dirty = true; },
      zoom(sign) { camera.position.sub(controls.target).multiplyScalar(sign > 0 ? 0.82 : 1.22).add(controls.target); dirty = true; } };
    let frame = 0;
    const projected = new THREE.Vector3();
    function animate() {
      frame = requestAnimationFrame(animate); if (document.hidden) return;
      if (lastSelected !== refs.current.selected) {
        lastSelected = refs.current.selected;
        const selectedField = fields.find(f => f.id === lastSelected);
        highlight.visible = !!selectedField;
        if (selectedField) {
          const height = terrainHeight(densityAt(selectedField.x, selectedField.y, fields)) * refs.current.elevation;
          highlight.position.set(selectedField.x, height + 3, selectedField.y); highlight.scale.setScalar(selectedField.radius * 0.7);
          destination = { target: new THREE.Vector3(selectedField.x * 0.6, 20, selectedField.y * 0.6), position: camera.position.clone() };
        }
        dirty = true;
      }
      if (lastElevation !== refs.current.elevation) {
        lastElevation = refs.current.elevation; earth.scale.y = lastElevation;
        const field = fields.find(f => f.id === lastSelected);
        if (field) highlight.position.y = terrainHeight(densityAt(field.x, field.y, fields)) * lastElevation + 3;
        dirty = true;
      }
      if (destination) {
        camera.position.lerp(destination.position, reduced ? 1 : 0.08); controls.target.lerp(destination.target, reduced ? 1 : 0.08);
        if (camera.position.distanceTo(destination.position) < 0.2 && controls.target.distanceTo(destination.target) < 0.2) destination = null;
        dirty = true;
      }
      controls.update();
      if (!dirty) return;
      const boxes: { x: number; y: number; width: number }[] = [];
      fields.forEach((field, i) => {
        const label = labels.current.get(field.id); if (!label) return;
        const show = i < 9 || field.id === refs.current.selected || camera.position.distanceTo(controls.target) < 650;
        const h = terrainHeight(densityAt(field.x, field.y, fields)) * refs.current.elevation;
        projected.set(field.x, h + 12, field.y).project(camera);
        const x = (projected.x / 2 + 0.5) * host.clientWidth, y = (-projected.y / 2 + 0.5) * host.clientHeight;
        const width = Math.min(170, field.short.length * 7 + 25);
        const collides = boxes.some(b => Math.abs(b.x - x) < (b.width + width) / 2 && Math.abs(b.y - y) < 40);
        label.hidden = !show || projected.z > 1 || x < 50 || x > host.clientWidth - 45 || y < 20 || y > host.clientHeight - 50 || collides;
        if (!label.hidden) boxes.push({ x, y, width });
        const labelWidth = label.offsetWidth || width;
        label.style.transform = `translate(${Math.min(Math.max(x - labelWidth / 2, 8), host.clientWidth - labelWidth - 8)}px,${y}px)`;
      });
      renderer.render(scene, camera); dirty = false;
    }
    earth.scale.y = elevation; frame = requestAnimationFrame(animate);
    return () => { cancelAnimationFrame(frame); resize.disconnect(); controls.removeEventListener("change", change); controls.dispose(); controlsRef.current = null;
      renderer.domElement.removeEventListener("pointerdown", start); renderer.domElement.removeEventListener("pointerup", pick);
      meshGeometry.dispose(); material.dispose(); contourGeometry.dispose(); contourMaterial.dispose(); grid.geometry.dispose(); (grid.material as THREE.Material).dispose(); borderGeometry.dispose(); borderMaterial.dispose(); highlightGeometry.dispose(); highlightMaterial.dispose(); renderer.dispose(); renderer.domElement.remove(); };
    // Mutable selection/elevation flow through refs; camera and geometry survive panel interactions.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fields]);
  return <div className="terrain-host" ref={container}>
    {fields.map(f => <button key={f.id} ref={el => { if (el) labels.current.set(f.id, el); else labels.current.delete(f.id); }} className={`terrain-label ${selected === f.id ? "selected" : ""}`} onClick={() => onSelect(f.id)} aria-label={`Explore ${f.name} terrain`}><span>{f.short}</span><small>{f.count} publications</small></button>)}
    {error && <p className="terrain-fallback" role="status">{error}</p>}
  </div>;
}
