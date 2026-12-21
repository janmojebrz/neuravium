"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import type { Graph, Group } from "@/lib/genome/types";
import { AXON_SEGMENTS, identitySeed, neuronRadius, sampleAxon, type Point3 } from "@/lib/genome/connectome";
import { CAMERA_SETTLE_MS, nextFrameDeadline, renderQuality, wheelZoomDistance } from "@/lib/genome/render-policy";
import { connectomeBloom, glowExposure, localHaloDensity } from "@/lib/genome/glow-policy";

type Props = { graph: Graph; groups: Group[]; selected: string | null; onSelect: (id: string) => void;
  paused: boolean; signals: boolean; reset: number; zoom: number; onProgress: (progress: number) => void };

export default function Network({ graph, groups, selected, onSelect, paused, signals, reset, zoom, onProgress }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const controller = useRef<{ select: (id: string | null) => void; reset: () => void; zoom: (direction: number) => void; invalidate: () => void; paused: boolean; signals: boolean } | null>(null);
  const callbacks = useRef({ onSelect, onProgress });
  const [error, setError] = useState("");
  useEffect(() => { callbacks.current = { onSelect, onProgress }; }, [onSelect, onProgress]);
  useEffect(() => { if (controller.current) { controller.current.paused = paused; controller.current.signals = signals; controller.current.invalidate(); } }, [paused, signals]);
  useEffect(() => { controller.current?.reset(); }, [reset]);
  useEffect(() => { if (zoom) controller.current?.zoom(Math.sign(zoom)); }, [zoom]);

  useEffect(() => {
    if (!host.current || !graph.nodes.length) return;
    const container = host.current;
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false, powerPreference: "high-performance" }); }
    catch { queueMicrotask(() => setError("3D is unavailable. Enable hardware acceleration, or use search, the researcher list, and profiles to explore the same pilot.")); return; }
    const pixelRatio = Math.min(window.devicePixelRatio || 1, graph.nodes.length > 500 ? 1.25 : 1.5);
    renderer.setPixelRatio(pixelRatio); renderer.setClearColor(0x000000, 1);
    renderer.domElement.setAttribute("aria-label", "Interactive research connectome. Curved branches represent observed coauthorship. Search and the researcher list provide keyboard exploration.");
    container.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(44, 1, 1, 4000);
    camera.position.set(35, 25, 780);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true; controls.dampingFactor = 0.075;
    controls.minDistance = 65; controls.maxDistance = 1800;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const composer = new EffectComposer(renderer);
    const renderPass = new RenderPass(scene, camera);
    const bloomPolicy = connectomeBloom(graph.nodes.length);
    const bloom = new UnrealBloomPass(new THREE.Vector2(800, 600), bloomPolicy.strength, bloomPolicy.radius, bloomPolicy.threshold);
    const output = new OutputPass();
    composer.addPass(renderPass); composer.addPass(bloom); composer.addPass(output);

    const count = graph.nodes.length, index = new Map(graph.nodes.map((n, i) => [n.id, i]));
    const fieldColors = new Map(groups.map(g => [g.id, g.color]));
    const positions = new Float32Array(count * 3), target = new Float32Array(count * 3);
    const baseColors = graph.nodes.map(n => new THREE.Color(fieldColors.get(n.group) || "#8c93b5"));
    const exposure = baseColors.map(c => glowExposure(c.r, c.g, c.b));
    const haloGains = new Float32Array(graph.nodes.length).fill(1);
    const radii = graph.nodes.map(n => neuronRadius(n.publications.length, n.connections));
    const seeds = graph.nodes.map(n => identitySeed(n.id));
    const nodeColors = new Float32Array(count * 3), sizes = new Float32Array(count), vu = new Float32Array(count), visibility = new Float32Array(count).fill(1);
    const somaGeometry = new THREE.IcosahedronGeometry(1, 2);
    const somaVertices = somaGeometry.getAttribute("position");
    for (let i = 0; i < somaVertices.count; i++) {
      const x = somaVertices.getX(i), y = somaVertices.getY(i), z = somaVertices.getZ(i);
      const r = 1 + Math.sin(x * 6) * Math.sin(y * 5) * Math.cos(z * 7) * 0.08;
      somaVertices.setXYZ(i, x * r, y * r, z * r);
    }
    const somaMaterial = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.95 });
    const somas = new THREE.InstancedMesh(somaGeometry, somaMaterial, count); somas.frustumCulled = false; somas.renderOrder = 3;
    somas.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(somas);
    const object = new THREE.Object3D();
    graph.nodes.forEach((n, i) => {
      const a = i * 2.399963, r = Math.sqrt(i / count) * 235;
      positions.set([Math.cos(a) * r * 1.4, Math.sin(a) * r, Math.sin(i * 0.6) * 100], i * 3);
      nodeColors.set(baseColors[i].toArray(), i * 3); sizes[i] = radii[i] * 25; vu[i] = n.affiliation === "vu" ? 1 : 0;
    });
    target.set(positions);
    const glowGeometry = new THREE.BufferGeometry();
    glowGeometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    glowGeometry.setAttribute("nodeColor", new THREE.BufferAttribute(nodeColors, 3));
    glowGeometry.setAttribute("nodeSize", new THREE.BufferAttribute(sizes, 1));
    glowGeometry.setAttribute("isVu", new THREE.BufferAttribute(vu, 1));
    glowGeometry.setAttribute("visibility", new THREE.BufferAttribute(visibility, 1));
    glowGeometry.setAttribute("haloGain", new THREE.BufferAttribute(haloGains, 1));
    const glowMaterial = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.NormalBlending,
      vertexShader: `attribute vec3 nodeColor; attribute float nodeSize; attribute float isVu; attribute float visibility;attribute float haloGain;
        varying vec3 vColor; varying float vVu; varying float vAlpha; varying float vGain;
        void main(){vColor=nodeColor;vVu=isVu;vAlpha=visibility;vGain=haloGain;vec4 p=modelViewMatrix*vec4(position,1.0);
        gl_Position=projectionMatrix*p;gl_PointSize=clamp(nodeSize*330.0*(0.65+0.35*haloGain)/-p.z,7.0,74.0);}`,
      fragmentShader: `varying vec3 vColor;varying float vVu;varying float vAlpha;varying float vGain;
        void main(){vec2 q=gl_PointCoord-0.5;float r=length(q)*2.0;if(r>1.0)discard;
        float halo=exp(-r*r*12.0)*0.23+exp(-r*r*42.0)*0.32;
        float core=exp(-r*r*150.0)*0.12;
        float badge=(1.0-smoothstep(0.022,0.06,length(q-vec2(0.0,0.2))))*vVu;
        vec3 c=mix(mix(vColor,vec3(0.65,0.76,1.0),core),vec3(0.7,0.5,0.2),badge);
        gl_FragColor=vec4(c,clamp(((halo+core)*vGain+badge*0.45)*vAlpha,0.0,0.65));}`,
    });
    const glow = new THREE.Points(glowGeometry, glowMaterial); glow.frustumCulled = false; scene.add(glow);

    // One indexed ribbon buffer per observed edge set; both layers share the geometry.
    const verticesPerEdge = (AXON_SEGMENTS + 1) * 2, vertexCount = graph.links.length * verticesPerEdge;
    const pathPositions = new Float32Array(vertexCount * 3), tangents = new Float32Array(vertexCount * 3);
    const sides = new Float32Array(vertexCount), along = new Float32Array(vertexCount), edgeColors = new Float32Array(vertexCount * 3);
    const weights = new Float32Array(vertexCount), emphasis = new Float32Array(vertexCount).fill(1), phases = new Float32Array(vertexCount);
    const radiance = new Float32Array(vertexCount).fill(1);
    const indices = new Uint32Array(graph.links.length * AXON_SEGMENTS * 6);
    const endpoints = graph.links.map(e => [index.get(e.source)!, index.get(e.target)!] as const);
    graph.links.forEach((e, k) => {
      const [a, b] = endpoints[k], c = baseColors[a].clone().lerp(baseColors[b], 0.5);
      for (let j = 0; j <= AXON_SEGMENTS; j++) for (let side = 0; side < 2; side++) {
        const v = k * verticesPerEdge + j * 2 + side;
        sides[v] = side ? 1 : -1; along[v] = j / AXON_SEGMENTS; phases[v] = seeds[a];
        weights[v] = Math.min(2, Math.sqrt(e.weight)); edgeColors.set(c.toArray(), v * 3);
      }
      for (let j = 0; j < AXON_SEGMENTS; j++) {
        const v = k * verticesPerEdge + j * 2;
        indices.set([v, v + 1, v + 2, v + 2, v + 1, v + 3], (k * AXON_SEGMENTS + j) * 6);
      }
    });
    const axonGeometry = new THREE.BufferGeometry(); axonGeometry.setIndex(new THREE.BufferAttribute(indices, 1));
    for (const [name, array, size] of [["position", pathPositions, 3], ["tangent", tangents, 3], ["side", sides, 1], ["along", along, 1], ["axonColor", edgeColors, 3], ["weight", weights, 1], ["emphasis", emphasis, 1], ["phase", phases, 1], ["radiance", radiance, 1]] as const)
      axonGeometry.setAttribute(name, new THREE.BufferAttribute(array, size));
    const uniforms = { resolution: { value: new THREE.Vector2(1000, 800) }, time: { value: 0 }, pulses: { value: 0 }, selected: { value: 0 } };
    const ribbonVertex = `attribute vec3 tangent;attribute float side;attribute float along;attribute vec3 axonColor;
      attribute float weight;attribute float emphasis;attribute float phase;attribute float radiance;uniform vec2 resolution;uniform float widthScale;
      varying float vRadiance;
      varying vec3 vColor;varying float vSide;varying float vAlong;varying float vEmphasis;varying float vPhase;varying float vDepth;
      void main(){vec4 p=modelViewMatrix*vec4(position,1.0);vec4 clip=projectionMatrix*p;
      vec4 next=projectionMatrix*modelViewMatrix*vec4(position+tangent,1.0);
      vec2 direction=(next.xy/next.w-clip.xy/clip.w)*resolution;float len=max(length(direction),0.0001);
      vec2 normal=vec2(-direction.y,direction.x)/len;
      float taper=0.7+4.0*(exp(-along*9.0)+exp(-(1.0-along)*9.0));
      clip.xy+=normal*side*taper*widthScale*min(1.4,weight)*2.0/resolution*clip.w;
      gl_Position=clip;vRadiance=radiance;vColor=axonColor;vSide=side;vAlong=along;vEmphasis=emphasis;vPhase=phase;vDepth=clamp(1.3-(-p.z)/1200.0,0.3,1.0);}`;
    const ribbonFragment = `uniform float opacity;uniform float time;uniform float pulses;uniform float selected;
      varying vec3 vColor;varying float vSide;varying float vAlong;varying float vEmphasis;varying float vPhase;varying float vDepth;varying float vRadiance;
      void main(){float edge=1.0-smoothstep(0.15,1.0,abs(vSide));
      float isFocused=step(1.5,vEmphasis);float head=fract(time*0.19+vPhase);
      float signal=(exp(-pow((vAlong-head)*28.0,2.0))+exp(-pow((vAlong-(1.0-head))*28.0,2.0)))*isFocused*pulses;
      vec3 color=vColor*(0.75+isFocused*0.75)+vec3(0.65,0.85,1.0)*signal*2.4;
      gl_FragColor=vec4(color,min(0.85,edge*opacity*min(vEmphasis,1.0)*vDepth*(1.0+signal))*vRadiance);}`;
    const coreMaterial = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide, blending: THREE.NormalBlending,
      uniforms: { ...uniforms, widthScale: { value: 0.75 }, opacity: { value: 0.65 } }, vertexShader: ribbonVertex, fragmentShader: ribbonFragment });
    const haloMaterial = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide, blending: THREE.NormalBlending,
      uniforms: { ...uniforms, widthScale: { value: 2.3 }, opacity: { value: 0.085 } }, vertexShader: ribbonVertex, fragmentShader: ribbonFragment });
    const axonHalo = new THREE.Mesh(axonGeometry, haloMaterial), axonCore = new THREE.Mesh(axonGeometry, coreMaterial);
    axonHalo.frustumCulled = axonCore.frustumCulled = false; axonHalo.renderOrder = 1; axonCore.renderOrder = 2;
    scene.add(axonHalo, axonCore);
    const ringGeometry = new THREE.RingGeometry(1, 1.025, 64);
    const ringMaterial = new THREE.MeshBasicMaterial({ color: "#c5c3ff", transparent: true, opacity: 0.65, side: THREE.DoubleSide, depthTest: false });
    const ring = new THREE.Mesh(ringGeometry, ringMaterial); ring.visible = false; scene.add(ring);

    let selectedId: string | null = null, hovered: number | null = null;
    let moving = true, geometryDirty = true, nodesDirty = true, renderDirty = true, autoFit = true;
    let frame = 0, lastFrame = 0, deadline = 0, signalTime = 0, lastPulseState = -1, disposed = false;
    let gesture = false, cameraUntil = 0, activeRatio = pixelRatio, bloomScale = 1, pressure = 0, slowFrames = 0;
    let lastWidth = 0, lastHeight = 0;
    let zoomDistance: number | null = null, followSelected = false;
    const somaColors = baseColors.map(c => c.clone().lerp(new THREE.Color("#dce7ff"), 0.2));
    const scratchColor = new THREE.Color();
    let easing: { position: THREE.Vector3; target: THREE.Vector3; remaining: number } | null = null;
    const label = document.createElement("div"); label.className = "node-label"; label.hidden = true; container.appendChild(label);
    const clusterLabels = groups.map(g => ({ group: g, members: graph.nodes.flatMap((n, i) => n.group === g.id ? [i] : []) })).filter(g => g.members.length).map(({ group: g, members }) => {
      const el = document.createElement("div"); el.className = "neural-cluster-label"; el.setAttribute("aria-hidden", "true");
      const name = document.createElement("span"); name.textContent = g.name === "Biochemistry, Genetics and Molecular Biology" ? "Molecular biology" : g.name;
      const number = document.createElement("small"); number.textContent = `${members.length} in view`;
      el.append(name, number); container.appendChild(el); return { el, members };
    }).sort((a, b) => b.members.length - a.members.length);
    const fitPose = (values: Float32Array) => {
      const bounds = new THREE.Box3();
      for (let i = 0; i < count; i++) bounds.expandByPoint(new THREE.Vector3().fromArray(values, i * 3));
      const center = bounds.getCenter(new THREE.Vector3()), size = bounds.getSize(new THREE.Vector3());
      const tangent = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      const distance = Math.min(1650, Math.max(350, Math.max(size.y, size.x / camera.aspect) / (2 * tangent) * 1.08 + size.z * 0.45));
      return { position: center.clone().add(new THREE.Vector3(0.025, 0.015, 1).normalize().multiplyScalar(distance)), target: center, remaining: reduced ? 1 : 40 };
    };
    const worker = new Worker(new URL("../../lib/genome/force.worker.ts", import.meta.url));
    worker.onmessage = ({ data }: MessageEvent<{ positions: Float32Array; progress: number }>) => {
      if (!reduced || data.progress >= 1) {
        for (let i = 0; i < count; i++) { target[i * 3] = data.positions[i * 3] * (container.clientWidth < 700 ? 0.82 : 1.45); target[i * 3 + 1] = data.positions[i * 3 + 1] * (container.clientWidth < 700 ? 1.22 : 1.13); target[i * 3 + 2] = data.positions[i * 3 + 2] * 1.3; }
        const density = localHaloDensity(target);
        for (let i = 0; i < count; i++) haloGains[i] = density[i] * exposure[i];
        endpoints.forEach(([a, b], k) => radiance.fill(Math.max(0.4, (haloGains[a] + haloGains[b]) * 0.5), k * verticesPerEdge, (k + 1) * verticesPerEdge));
        glowGeometry.attributes.haloGain.needsUpdate = true; axonGeometry.attributes.radiance.needsUpdate = true;
        moving = true;
      }
      if (data.progress >= 1 && autoFit) { easing = fitPose(target); autoFit = false; }
      if (data.progress >= 1) {
        // A fast search may select before the worker reaches its final layout.
        // Follow the actual final node, unless the user has taken over the camera.
        const i = selectedId ? index.get(selectedId) : undefined;
        if (followSelected && i !== undefined) {
          const p = new THREE.Vector3().fromArray(controller.current?.paused ? positions : target, i * 3);
          const direction = camera.position.clone().sub(controls.target).normalize();
          easing = { position: p.clone().addScaledVector(direction, 380), target: p.clone().add(new THREE.Vector3(55, 0, 0)), remaining: reduced ? 1 : 40 };
        }
        followSelected = false; worker.terminate();
      }
      callbacks.current.onProgress(data.progress);
      wake();
    };
    worker.onerror = () => { callbacks.current.onProgress(1); setError("The layout worker stopped. Search and profiles remain available. Reload to retry."); };
    worker.postMessage({ nodes: graph.nodes, links: graph.links, groups: groups.map(g => g.id) });
    controller.current = {
      paused, signals,
      invalidate() { renderDirty = true; wake(); },
      select(id) {
        if (id) autoFit = false;
        if (selectedId === id) return;
        followSelected = !!id;
        zoomDistance = null;
        selectedId = id; nodesDirty = true; renderDirty = true;
        const i = id ? index.get(id) : undefined;
        const neighbors = new Set<number>();
        endpoints.forEach(([a, b], k) => {
          const active = i !== undefined && (a === i || b === i);
          emphasis.fill(id ? active ? 2 : 0.12 : 1, k * verticesPerEdge, (k + 1) * verticesPerEdge);
          if (active) { neighbors.add(a); neighbors.add(b); }
        });
        axonGeometry.attributes.emphasis.needsUpdate = true;
        graph.nodes.forEach((_, n) => { visibility[n] = !id || neighbors.has(n) || n === i ? 1 : 0.16; });
        glowGeometry.attributes.visibility.needsUpdate = true;
        ring.visible = i !== undefined;
        uniforms.selected.value = id ? 1 : 0;
        if (i !== undefined) {
          const p = new THREE.Vector3().fromArray(positions, i * 3);
          const direction = camera.position.clone().sub(controls.target).normalize();
          easing = { position: p.clone().addScaledVector(direction, 380), target: p.clone().add(new THREE.Vector3(55, 0, 0)), remaining: reduced ? 1 : 40 };
        }
        wake();
      },
      reset() { autoFit = false; followSelected = false; zoomDistance = null; easing = fitPose(positions); wake(); },
      zoom(direction) {
        autoFit = false; followSelected = false; easing = null;
        zoomDistance = THREE.MathUtils.clamp((zoomDistance ?? camera.position.distanceTo(controls.target)) * (direction > 0 ? 0.83 : 1.2), controls.minDistance, controls.maxDistance);
        wake();
      },
    };
    const raycaster = new THREE.Raycaster(), pointer = new THREE.Vector2(); let pointerDown = { x: 0, y: 0 };
    function hit(e: PointerEvent) {
      const bounds = renderer.domElement.getBoundingClientRect(); pointer.set((e.clientX - bounds.left) / bounds.width * 2 - 1, -(e.clientY - bounds.top) / bounds.height * 2 + 1);
      raycaster.setFromCamera(pointer, camera); return raycaster.intersectObject(somas)[0]?.instanceId;
    }
    const down = (e: PointerEvent) => { pointerDown = { x: e.clientX, y: e.clientY }; easing = null; zoomDistance = null; autoFit = false; followSelected = false; };
    const up = (e: PointerEvent) => { if (Math.hypot(e.clientX - pointerDown.x, e.clientY - pointerDown.y) > 5) return; const i = hit(e); if (i !== undefined) callbacks.current.onSelect(graph.nodes[i].id); };
    let lastHover = 0;
    const move = (e: PointerEvent) => { if (performance.now() - lastHover < 60 || e.buttons) return; lastHover = performance.now(); hovered = hit(e) ?? null; renderer.domElement.style.cursor = hovered === null ? "grab" : "pointer"; wake(); };
    const leave = () => { hovered = null; wake(); };
    const lost = (e: Event) => { e.preventDefault(); setError("The graphics context was lost. Reload to restore the connectome; search and profiles remain available."); };
    const wheel = (e: WheelEvent) => {
      if (!controls.enabled || !controls.enableZoom || gesture) return;
      e.preventDefault(); e.stopImmediatePropagation(); autoFit = false; followSelected = false; easing = null;
      zoomDistance = wheelZoomDistance(zoomDistance ?? camera.position.distanceTo(controls.target), e.deltaY, e.deltaMode, e.ctrlKey, controls.minDistance, controls.maxDistance);
      wake();
    };
    renderer.domElement.addEventListener("wheel", wheel, { capture: true, passive: false });
    renderer.domElement.addEventListener("pointerdown", down); renderer.domElement.addEventListener("pointerup", up);
    renderer.domElement.addEventListener("pointermove", move); renderer.domElement.addEventListener("pointerleave", leave); renderer.domElement.addEventListener("webglcontextlost", lost);
    function configureQuality(cameraMoving: boolean) {
      const w = container.clientWidth, h = Math.max(1, container.clientHeight);
      const quality = renderQuality(w, h, pixelRatio, cameraMoving, pressure);
      const resized = w !== lastWidth || h !== lastHeight;
      if (resized) {
        renderer.setSize(w, h); uniforms.resolution.value.set(w, h);
        camera.aspect = w / h; camera.updateProjectionMatrix(); lastWidth = w; lastHeight = h;
      }
      if (resized || quality.ratio !== activeRatio || quality.bloomScale !== bloomScale) {
        if (resized) composer.setSize(w, h);
        if (quality.ratio !== activeRatio) composer.setPixelRatio(quality.ratio);
        bloom.setSize(w * quality.ratio * quality.bloomScale, h * quality.ratio * quality.bloomScale);
        activeRatio = quality.ratio; bloomScale = quality.bloomScale; renderDirty = true;
        container.dataset.renderScale = String(activeRatio); container.dataset.bloomScale = String(bloomScale);
      }
    }
    const cameraChanged = () => { cameraUntil = performance.now() + CAMERA_SETTLE_MS; renderDirty = true; wake(); };
    const cameraStart = () => { gesture = true; hovered = null; cameraChanged(); };
    const cameraEnd = () => { gesture = false; wake(); };
    controls.addEventListener("change", cameraChanged); controls.addEventListener("start", cameraStart); controls.addEventListener("end", cameraEnd);
    const visible = () => { if (document.hidden) { cancelAnimationFrame(frame); frame = 0; } else { renderDirty = true; lastFrame = 0; deadline = 0; wake(); } };
    document.addEventListener("visibilitychange", visible);
    const resize = new ResizeObserver(() => { configureQuality(gesture || performance.now() < cameraUntil); renderDirty = true; wake(); }); resize.observe(container);
    const sample = new Float32Array((AXON_SEGMENTS + 1) * 3), projected = new THREE.Vector3();
    function wake() { if (!disposed && !document.hidden && !frame) frame = requestAnimationFrame(animate); }
    function animate(time: number) {
      frame = 0;
      if (document.hidden || disposed) return;
      if (time < deadline - 0.75) { wake(); return; }
      const elapsed = time - lastFrame;
      const dt = Math.min(0.05, elapsed / 1000); lastFrame = time;
      deadline = nextFrameDeadline(time, deadline);
      const cameraMoving = gesture || time < cameraUntil || !!easing || zoomDistance !== null;
      if (cameraMoving && elapsed > 24 && elapsed < 150) slowFrames++;
      else slowFrames = Math.max(0, slowFrames - 1);
      if (slowFrames >= 10 && pressure < 2) { pressure++; slowFrames = 0; }
      if (!cameraMoving) { pressure = 0; slowFrames = 0; }
      configureQuality(cameraMoving);
      if (!controller.current?.paused && moving) {
        let delta = 0;
        for (let i = 0; i < positions.length; i++) { delta = Math.max(delta, Math.abs(target[i] - positions[i])); positions[i] += (target[i] - positions[i]) * (reduced ? 1 : 0.14); }
        moving = delta > 0.025; geometryDirty = true;
      }
      if (geometryDirty || nodesDirty) {
        graph.nodes.forEach((n, i) => {
          object.position.fromArray(positions, i * 3); object.scale.setScalar(radii[i] * (n.id === selectedId ? 1.35 : 1)); object.updateMatrix(); somas.setMatrixAt(i, object.matrix);
          somas.setColorAt(i, scratchColor.copy(somaColors[i]).multiplyScalar(visibility[i] * 0.95));
        });
        somas.instanceMatrix.needsUpdate = true; if (somas.instanceColor) somas.instanceColor.needsUpdate = true; somas.boundingSphere = null;
        nodesDirty = false; renderDirty = true;
      }
      if (geometryDirty) {
        endpoints.forEach(([a, b], k) => {
          const source: Point3 = [positions[a * 3], positions[a * 3 + 1], positions[a * 3 + 2]];
          const destination: Point3 = [positions[b * 3], positions[b * 3 + 1], positions[b * 3 + 2]];
          sampleAxon(source, destination, seeds[a], seeds[b], sample);
          for (let j = 0; j <= AXON_SEGMENTS; j++) {
            const prev = Math.max(0, j - 1) * 3, next = Math.min(AXON_SEGMENTS, j + 1) * 3;
            for (let side = 0; side < 2; side++) {
              const v = (k * verticesPerEdge + j * 2 + side) * 3;
              for (let axis = 0; axis < 3; axis++) { pathPositions[v + axis] = sample[j * 3 + axis]; tangents[v + axis] = sample[next + axis] - sample[prev + axis]; }
            }
          }
        });
        axonGeometry.attributes.position.needsUpdate = true; axonGeometry.attributes.tangent.needsUpdate = true;
        glowGeometry.attributes.position.needsUpdate = true; geometryDirty = false; renderDirty = true;
      }
      const selectedIndex = selectedId ? index.get(selectedId) : undefined;
      if (selectedIndex !== undefined) { ring.position.fromArray(positions, selectedIndex * 3); ring.quaternion.copy(camera.quaternion); ring.scale.setScalar(radii[selectedIndex] * 3); }
      if (easing) { const factor = easing.remaining === 1 ? 1 : 0.1; camera.position.lerp(easing.position, factor); controls.target.lerp(easing.target, factor); if (--easing.remaining <= 0) easing = null; renderDirty = true; }
      if (zoomDistance !== null) {
        const distance = camera.position.distanceTo(controls.target);
        const next = THREE.MathUtils.lerp(distance, zoomDistance, reduced ? 1 : 1 - Math.exp(-dt * 18));
        camera.position.sub(controls.target).multiplyScalar(next / Math.max(distance, 0.001)).add(controls.target);
        if (Math.abs(next - zoomDistance) < 0.02) zoomDistance = null;
        renderDirty = true;
      }
      if (controls.update()) renderDirty = true;
      const activePulses = !!selectedId && !!controller.current?.signals && !controller.current?.paused && !reduced;
      if (activePulses) { signalTime += dt; uniforms.time.value = signalTime; renderDirty = true; }
      if (lastPulseState !== Number(activePulses)) { uniforms.pulses.value = Number(activePulses); lastPulseState = Number(activePulses); renderDirty = true; }
      const labelIndex = hovered ?? selectedIndex;
      if (labelIndex !== undefined && labelIndex !== null) {
        projected.fromArray(positions, labelIndex * 3).project(camera); label.textContent = graph.nodes[labelIndex].name;
        const x = (projected.x * 0.5 + 0.5) * container.clientWidth, y = (-projected.y * 0.5 + 0.5) * container.clientHeight;
        label.style.transform = `translate(${Math.max(8, Math.min(container.clientWidth - 240, x + 16))}px,${y - 20}px)`; label.hidden = Math.abs(projected.z) > 1;
      } else label.hidden = true;
      if (renderDirty) {
        const placed: { x: number; y: number }[] = [];
        clusterLabels.forEach((g, i) => {
          projected.set(0, 0, 0); for (const j of g.members) { projected.x += positions[j * 3]; projected.y += positions[j * 3 + 1]; projected.z += positions[j * 3 + 2]; } projected.divideScalar(g.members.length); projected.y += 45; projected.project(camera);
          const x = (projected.x * 0.5 + 0.5) * container.clientWidth, y = (-projected.y * 0.5 + 0.5) * container.clientHeight;
          g.el.hidden = !!selectedId || i >= 4 || container.clientWidth < 700 || Math.abs(projected.z) > 1 || x < 150 || x > container.clientWidth - 170 || y < 50 || y > container.clientHeight - 130 || placed.some(p => Math.abs(p.x - x) < 180 && Math.abs(p.y - y) < 55);
          if (!g.el.hidden) placed.push({ x, y }); g.el.style.transform = `translate(${x}px,${y}px)`;
        });
        composer.render(); renderDirty = false;
      }
      if ((!controller.current?.paused && moving) || easing || zoomDistance !== null || gesture || time < cameraUntil || activePulses || renderDirty) wake();
    }
    wake();
    return () => {
      disposed = true; cancelAnimationFrame(frame); resize.disconnect(); worker.terminate();
      controls.removeEventListener("change", cameraChanged); controls.removeEventListener("start", cameraStart); controls.removeEventListener("end", cameraEnd);
      document.removeEventListener("visibilitychange", visible); controls.dispose(); controller.current = null;
      renderer.domElement.removeEventListener("pointerdown", down); renderer.domElement.removeEventListener("pointerup", up); renderer.domElement.removeEventListener("pointermove", move); renderer.domElement.removeEventListener("pointerleave", leave); renderer.domElement.removeEventListener("webglcontextlost", lost);
      renderer.domElement.removeEventListener("wheel", wheel, true);
      somaGeometry.dispose(); somaMaterial.dispose(); somas.dispose(); glowGeometry.dispose(); glowMaterial.dispose(); axonGeometry.dispose(); coreMaterial.dispose(); haloMaterial.dispose(); ringGeometry.dispose(); ringMaterial.dispose(); bloom.dispose(); output.dispose(); composer.dispose(); renderer.dispose(); renderer.domElement.remove(); label.remove(); clusterLabels.forEach(g => g.el.remove());
    };
    // Scene geometry follows the bounded graph; interaction state uses the controller.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graph, groups]);
  useEffect(() => { controller.current?.select(selected); }, [graph, selected]);
  return <div className="network-layer" ref={host} role="group" aria-label="Interactive research connectome">{error && <div className="graphics-error" role="status">{error}</div>}</div>;
}
