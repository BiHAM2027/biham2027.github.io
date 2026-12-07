import * as THREE from './vendor/three/three.module.js';
import { OrbitControls } from './vendor/three/OrbitControls.js';
import { driveCommand } from './controller.js';

export async function startDemo(root, onStatus) {
  const base = new URL('./', import.meta.url);
  const canvas = root.querySelector('canvas');
  const status = root.querySelector('[data-demo-status]');
  const notice = root.querySelector('[data-demo-notice]');
  const sceneSelect = root.querySelector('[data-demo-scene]');
  const playButton = root.querySelector('[data-demo-play]');
  const resetButton = root.querySelector('[data-demo-reset]');
  const cloudToggle = root.querySelector('[data-demo-cloud]');
  const speedSlider = root.querySelector('[data-demo-speed]');
  const speedValue = root.querySelector('[data-demo-speed-value]');
  const overviewButton = root.querySelector('[data-demo-overview]');
  const courseRoute = root.querySelector('[data-demo-course-route]');
  const scene = new THREE.Scene(); scene.background = new THREE.Color('#e7edf1');
  scene.fog = new THREE.Fog('#e7edf1', 12, 35);
  const camera = new THREE.PerspectiveCamera(45, 1, .03, 120); camera.up.set(0, 0, 1);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  const worker = new Worker(new URL('./worker.js', base), { type: 'module' });
  const events = new AbortController();
  const listen = (target, type, callback) => target.addEventListener(type, callback, { signal: events.signal });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true; controls.minDistance = 1; controls.maxDistance = 40;
  controls.maxPolarAngle = Math.PI * .49;
  scene.add(new THREE.HemisphereLight(0xffffff, 0x87949e, 2.5));
  const sun = new THREE.DirectionalLight(0xffffff, 2.2); sun.position.set(-3, -4, 9);
  sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: .1, far: 25 });
  sun.shadow.bias = -.0003; sun.shadow.normalBias = .008;
  scene.add(sun, sun.target);
  const groundTextureCanvas = document.createElement('canvas'); groundTextureCanvas.width = groundTextureCanvas.height = 64;
  const ctx = groundTextureCanvas.getContext('2d');
  ctx.fillStyle = '#bfcbd3'; ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = '#cbd6de'; ctx.fillRect(0, 0, 32, 32); ctx.fillRect(32, 32, 32, 32);
  const texture = new THREE.CanvasTexture(groundTextureCanvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping; texture.repeat.set(120, 120); texture.colorSpace = THREE.SRGBColorSpace;
  const groundMaterial = new THREE.MeshStandardMaterial({ map: texture, roughness: 1 });
  let drawObjects = [], meshes, pendingGeoms, latest, renderedState, cameraReady = false;
  let ready = false, paused = true, stopped = false, hidden = false, sceneBusy = false, animation, lastRoot = [0, 0, 0];
  let activeCourse, cameraMode = 'follow';
  let requestedCommand = { vx: 0, vy: 0, wz: 0 }, lastTelemetry = 0;
  const keys = new Set(), pointers = new Map();
  const arrow = new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), new THREE.Vector3(), .6, 0xab6138); arrow.visible = false; scene.add(arrow);
  const cloudGeometry = new THREE.BufferGeometry();
  cloudGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6144), 3));
  const cloudPoints = new THREE.Points(cloudGeometry, new THREE.PointsMaterial({ size: .018, color: 0x245f86, transparent: true, opacity: .7 })); cloudPoints.visible = false; scene.add(cloudPoints);
  const send = message => worker.postMessage(message);
  function info(text) { status.textContent = text; onStatus?.(text); }
  function banner(text) { notice.textContent = text; notice.hidden = !text; }
  function setSceneBusy(busy) { sceneBusy = busy; [sceneSelect, playButton, resetButton, speedSlider, ...root.querySelectorAll('[data-drive]')].forEach(control => { control.disabled = busy; }); }
  function halt(text) { paused = true; setSceneBusy(false); root.dataset.demoState = 'paused'; playButton.textContent = 'Resume'; clearCommands(); banner(text); }
  async function json(path) { const response = await fetch(new URL(path, base)); if (!response.ok) throw new Error(`Could not load ${path}.`); return response.json(); }
  async function loadMeshes() {
    const result = new Map();
    await Promise.all(['render-meshes', 'extra-render-meshes'].map(async name => {
      const [metadata, response] = await Promise.all([json('scenes/' + name + '.json'), fetch(new URL('scenes/' + name + '.bin', base))]);
      if (!response.ok) throw new Error('The visual model could not be loaded.');
      const buffer = await response.arrayBuffer();
      for (const mesh of metadata.meshes) {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(buffer, mesh.vertex_offset_bytes, mesh.vertex_count * 3), 3));
        geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(buffer, mesh.face_offset_bytes, mesh.face_count * 3), 1));
        geometry.computeVertexNormals(); result.set(mesh.id, geometry); result.set(mesh.name, geometry);
      }
    }));
    return result;
  }
  function buildScene(geoms) {
    if (!meshes) { pendingGeoms = geoms; return; }
    for (const object of drawObjects) { scene.remove(object); if (!object.userData.sharedGeometry) object.geometry.dispose(); if (object.material !== groundMaterial) object.material.dispose(); }
    drawObjects = [];
    for (const geom of geoms) {
      const isRobot = geom.is_robot ?? geom.body_id > 0;
      if (geom.rgba[3] === 0 || (isRobot && (geom.group !== 1 || geom.type !== 7)) || (!isRobot && !geom.contype && !geom.conaffinity)) continue;
      let geometry, shared = false;
      const s = geom.size;
      if (geom.type === 7) { geometry = meshes.get(geom.mesh_name) || meshes.get(geom.data_id); shared = true; }
      else if (geom.type === 6) geometry = new THREE.BoxGeometry(s[0] * 2, s[1] * 2, s[2] * 2);
      else if (geom.type === 0) geometry = new THREE.PlaneGeometry(120, 120);
      else if (geom.type === 2) geometry = new THREE.SphereGeometry(s[0], 12, 8);
      else if (geom.type === 3) geometry = new THREE.CapsuleGeometry(s[0], s[1] * 2, 4, 12).rotateX(Math.PI / 2);
      else if (geom.type === 5) geometry = new THREE.CylinderGeometry(s[0], s[0], s[1] * 2, 12).rotateX(Math.PI / 2);
      if (!geometry) continue;
      const color = isRobot ? new THREE.Color(...geom.rgba.slice(0, 3)) : new THREE.Color('#839dad');
      const material = geom.type === 0 ? groundMaterial : new THREE.MeshStandardMaterial({ color, roughness: .65, metalness: .08 });
      const object = new THREE.Mesh(geometry, material); object.matrixAutoUpdate = false;
      object.castShadow = geom.type !== 0; object.receiveShadow = true;
      object.userData.geom = geom.id; object.userData.sharedGeometry = shared;
      scene.add(object); drawObjects.push(object);
    }
    cameraReady = false; renderedState = null;
  }
  function resize() {
    const box = canvas.getBoundingClientRect();
    if (box.width && box.height) { renderer.setSize(box.width, box.height, false); camera.aspect = box.width / box.height; camera.updateProjectionMatrix(); if (cameraMode === 'overview') cameraReady = false; }
  }
  function frameCamera(rootPos) {
    if (cameraMode === 'overview' && activeCourse?.bounds) {
      const { min, max } = activeCourse.bounds;
      const center = new THREE.Vector3(...min).add(new THREE.Vector3(...max)).multiplyScalar(.5);
      const direction = new THREE.Vector3(-.15, 1, 1.2).normalize();
      const right = new THREE.Vector3(0, 0, 1).cross(direction).normalize();
      const up = direction.clone().cross(right);
      const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)), tanH = tanV * camera.aspect;
      let distance = 1;
      for (const x of [min[0], max[0]]) for (const y of [min[1], max[1]]) for (const z of [min[2], max[2]]) {
        const offset = new THREE.Vector3(x, y, z).sub(center), depth = offset.dot(direction);
        distance = Math.max(distance, Math.abs(offset.dot(right)) / tanH + depth, Math.abs(offset.dot(up)) / tanV + depth);
      }
      controls.target.copy(center); camera.position.copy(center).addScaledVector(direction, distance * 1.18);
    } else {
      controls.target.set(rootPos[0] + .4, rootPos[1], rootPos[2] - .05);
      camera.position.set(rootPos[0] - 2.7, rootPos[1] - 3.3, rootPos[2] + 1.5);
    }
    lastRoot = rootPos.slice(0, 3); cameraReady = true;
  }
  const resizeObserver = new ResizeObserver(resize); resizeObserver.observe(canvas);
  function clearCommands() { keys.clear(); pointers.clear(); root.querySelectorAll('[data-drive]').forEach(b => b.classList.remove('is-held')); updateCommand(); }
  function updateCommand() {
    const held = new Set([...keys, ...pointers.values()]);
    requestedCommand = driveCommand(held, speedSlider.value);
    send({ type: 'command', ...requestedCommand });
  }
  function resume() { if (!ready || sceneBusy) return; paused = false; banner(''); playButton.textContent = 'Pause'; root.dataset.demoState = 'running'; send({ type: 'play' }); }
  function pause() { paused = true; clearCommands(); send({ type: 'pause' }); playButton.textContent = 'Resume'; root.dataset.demoState = 'paused'; }
  function reset() { clearCommands(); banner(''); send({ type: 'reset', play: !paused }); cameraReady = false; }
  const keyMap = { KeyW: 'forward', KeyS: 'back', KeyA: 'left', KeyD: 'right', KeyQ: 'turn-left', KeyE: 'turn-right' };
  function keydown(event) {
    if (!root.contains(document.activeElement) || !ready || sceneBusy || /INPUT|SELECT|TEXTAREA/.test(event.target.tagName)) return;
    if (keyMap[event.code]) { event.preventDefault(); keys.add(keyMap[event.code]); updateCommand(); if (paused && !event.repeat) resume(); }
    else if (event.code === 'KeyR' && !event.repeat) { event.preventDefault(); reset(); }
    else if (event.code === 'Space' && event.target === canvas) { event.preventDefault(); paused ? resume() : pause(); }
  }
  function keyup(event) { if (keyMap[event.code] && keys.delete(keyMap[event.code])) { event.preventDefault(); updateCommand(); } }
  listen(window, 'keydown', keydown); listen(window, 'keyup', keyup); listen(window, 'blur', clearCommands);
  listen(root, 'focusout', event => { if (!root.contains(event.relatedTarget)) clearCommands(); });
  listen(document, 'visibilitychange', () => { if (document.hidden) { pause(); } });
  for (const button of root.querySelectorAll('[data-drive]')) {
    listen(button, 'pointerdown', event => {
      event.preventDefault(); canvas.focus({ preventScroll: true }); button.setPointerCapture(event.pointerId);
      pointers.set(event.pointerId, button.dataset.drive); button.classList.add('is-held'); updateCommand();
      if (paused) resume();
    });
    const release = event => { pointers.delete(event.pointerId); button.classList.remove('is-held'); updateCommand(); };
    listen(button, 'pointerup', release); listen(button, 'pointercancel', release); listen(button, 'lostpointercapture', release);
  }
  listen(playButton, 'click', () => { paused ? resume() : pause(); canvas.focus({ preventScroll: true }); });
  listen(resetButton, 'click', () => { reset(); canvas.focus({ preventScroll: true }); });
  listen(sceneSelect, 'change', () => { setSceneBusy(true); clearCommands(); banner(''); send({ type: 'scene', id: sceneSelect.value, play: !paused }); info('Loading terrain…'); });
  listen(cloudToggle, 'change', () => { cloudPoints.visible = cloudToggle.checked; send({ type: 'show-cloud', value: cloudToggle.checked }); });
  listen(speedSlider, 'input', () => { speedValue.value = Number(speedSlider.value).toFixed(1) + ' m/s'; updateCommand(); });
  listen(overviewButton, 'click', () => { cameraMode = cameraMode === 'overview' ? 'follow' : 'overview'; overviewButton.setAttribute('aria-pressed', String(cameraMode === 'overview')); cameraReady = false; });
  listen(root.querySelector('[data-demo-camera]'), 'click', () => { cameraMode = 'follow'; overviewButton.setAttribute('aria-pressed', 'false'); cameraReady = false; });
  listen(root.querySelector('[data-demo-fullscreen]'), 'click', () => {
    if (document.fullscreenElement) document.exitFullscreen(); else root.querySelector('.live-demo-stage').requestFullscreen?.();
  });
  let resolveReady, rejectReady;
  const workerReady = new Promise((resolve, reject) => { resolveReady = resolve; rejectReady = reject; });
  worker.onmessage = ({ data: event }) => {
    if (event.type === 'status') info(event.text);
    else if (event.type === 'scene') {
      activeCourse = event.course; cameraMode = 'follow'; overviewButton.hidden = !activeCourse; overviewButton.setAttribute('aria-pressed', 'false'); courseRoute.hidden = !activeCourse;
      setSceneBusy(false); buildScene(event.geoms); info('Use WASD to move · Q/E to turn · R to reset');
    }
    else if (event.type === 'state') { latest = event; api.state = event; }
    else if (event.type === 'ready') {
      ready = true;
      for (const item of event.scenes) { const option = document.createElement('option'); option.value = item.id; option.textContent = item.id === 'flat' ? 'Flat ground' : item.label; sceneSelect.append(option); }
      sceneSelect.value = latest?.scene || event.scenes[0].id;
      root.dataset.policyHash = event.hash; root.dataset.physicsVersion = event.version;
      resolveReady();
    } else if (event.type === 'fallen') halt(event.text);
    else if (event.type === 'error') { halt(event.text); rejectReady(new Error(event.text)); }
  };
  worker.onerror = event => { const error = new Error(event.message || 'The simulation worker stopped.'); halt(error.message); rejectReady(error); };
  let visibilityObserver;
  const api = { pause, resume, reset, worker, state: null, dispose() { stopped = true; events.abort(); visibilityObserver?.disconnect(); cancelAnimationFrame(animation); worker.terminate(); resizeObserver.disconnect(); controls.dispose(); renderer.dispose(); for (const mesh of drawObjects) { if (!mesh.userData.sharedGeometry) mesh.geometry.dispose(); mesh.material.dispose(); } if (meshes) new Set(meshes.values()).forEach(geometry => geometry.dispose()); texture.dispose(); cloudGeometry.dispose(); cloudPoints.material.dispose(); } };
  send({ type: 'init' });
  try { [meshes] = await Promise.all([loadMeshes(), workerReady]); } catch (error) { api.dispose(); throw error; }
  if (pendingGeoms) { buildScene(pendingGeoms); pendingGeoms = null; }
  root.querySelector('[data-demo-tools]').hidden = false;
  resize();
  function render(now) {
    if (stopped) return;
    animation = requestAnimationFrame(render);
    if (hidden) return;
    if (latest) {
      const p = latest.positions, r = latest.rotations, rootPos = latest.root;
      if (!cameraReady) frameCamera(rootPos);
      if (latest !== renderedState) {
        for (const object of drawObjects) {
          const id = object.userData.geom, i = id * 9, j = id * 3;
          object.matrix.set(r[i], r[i + 1], r[i + 2], p[j], r[i + 3], r[i + 4], r[i + 5], p[j + 1], r[i + 6], r[i + 7], r[i + 8], p[j + 2], 0, 0, 0, 1); object.matrixWorldNeedsUpdate = true;
        }
        const delta = new THREE.Vector3(rootPos[0] - lastRoot[0], rootPos[1] - lastRoot[1], 0);
        if (cameraMode === 'follow') { camera.position.add(delta); controls.target.add(delta); }
        lastRoot = rootPos.slice(0, 3); renderedState = latest;
        sun.position.set(rootPos[0] - 3, rootPos[1] - 4, 9); sun.target.position.set(rootPos[0], rootPos[1], 0);
        if (latest.cloud && cloudToggle.checked) { cloudGeometry.attributes.position.array.set(latest.cloud); cloudGeometry.attributes.position.needsUpdate = true; cloudGeometry.computeBoundingSphere(); }
        const length = Math.hypot(...latest.command.slice(0, 2)); arrow.visible = length > .01;
        if (arrow.visible) {
          const [w, x, y, z] = rootPos.slice(3); const yaw = Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z));
          const vx = latest.command[0] * Math.cos(yaw) - latest.command[1] * Math.sin(yaw), vy = latest.command[0] * Math.sin(yaw) + latest.command[1] * Math.cos(yaw);
          arrow.position.set(rootPos[0], rootPos[1], .06); arrow.setDirection(new THREE.Vector3(vx, vy, 0).normalize()); arrow.setLength(.4 + length, .15, .08);
        }
      }
      if (now - lastTelemetry > 300) {
        root.querySelector('[data-demo-time]').textContent = latest.time.toFixed(1) + ' s';
        root.querySelector('[data-demo-inference]').textContent = latest.stepCount ? Math.round(latest.inferenceMs) + ' ms' : '— ms';
        lastTelemetry = now;
      }
    }
    controls.update(); renderer.render(scene, camera);
  }
  animation = requestAnimationFrame(render);
  visibilityObserver = new IntersectionObserver(([entry]) => { hidden = !entry.isIntersecting; if (hidden) pause(); }, { threshold: .02 });
  visibilityObserver.observe(root);
  listen(canvas, 'pointerdown', () => canvas.focus({ preventScroll: true }));
  resume();
  return api;
}
