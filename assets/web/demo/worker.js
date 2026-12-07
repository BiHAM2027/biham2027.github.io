import loadMujoco from './vendor/mujoco/mujoco.js';
import * as ort from './vendor/ort/ort.wasm.min.mjs';
import { clamp, postprocessAction, makeRng, sampleCloud } from './controller.js';

const base = new URL('./', import.meta.url);
let mj, session, cfg, scenes, model, data, map, sceneId, sceneDefinition;
let command = [0, 0, 0, 1], target, memory, cloud, rng;
let running = false, timer, generation = 0, cacheTime = -1, inferenceMs = 0, stepCount = 0;
let epoch = 0, epochSim = 0, validPoints = 0, showCloud = false;
let sceneGeneration = 0;
const status = text => postMessage({ type: 'status', text });
async function fetchOK(path) {
  const response = await fetch(new URL(path, base));
  if (!response.ok) throw new Error(`Could not load ${path} (${response.status}).`);
  return response;
}
function initialMemory() {
  const result = {};
  for (const side of ['l', 'r', 'c']) result['memo0_st_mem_' + side] = new Float32Array(128);
  result.act0_l = new Float32Array(16); result.act0_r = new Float32Array(16);
  result.end0 = new Uint8Array([1]);
  return result;
}
function joints(which) {
  return Float32Array.from(cfg.joints, joint => which === 'q' ? data.qpos[joint.qpos_adr] : data.qvel[joint.qvel_adr]);
}
function pdStep() {
  const q = data.qpos, dq = data.qvel, ctrl = data.ctrl;
  for (let i = 0; i < 29; i++) {
    const joint = cfg.joints[i], bounds = cfg.actuator_ctrlrange[joint.actuator_id];
    ctrl[joint.actuator_id] = clamp(cfg.kp[i] * (target[i] - q[joint.qpos_adr]) - cfg.kd[i] * dq[joint.qvel_adr], bounds[0], bounds[1]);
  }
  mj.mj_step(model, data);
}
function snapshot(emit = true) {
  mj.mj_forward(model, data);
  const root = Array.from(data.qpos.slice(0, 7));
  const state = { type: 'state', scene: sceneId, time: data.time, root, rootVelocity: Array.from(data.qvel.slice(0, 6)), qpos: Array.from(data.qpos), command: command.slice(), inferenceMs, stepCount, validPoints, running };
  if (emit) {
    state.positions = Float32Array.from(data.geom_xpos);
    state.rotations = Float32Array.from(data.geom_xmat);
    if (cloud && showCloud) state.cloud = cloud.slice();
    postMessage(state, [state.positions.buffer, state.rotations.buffer, ...(state.cloud ? [state.cloud.buffer] : [])]);
  }
  return state;
}
function reset() {
  pause();
  command = [0, 0, 0, 1];
  mj.mj_resetData(model, data);
  data.qpos.set(cfg.qpos_home_demo);
  data.qpos.set(sceneDefinition.spawn, 0);
  data.qpos[2] += cfg.reset.base_height_above_support - cfg.reset.nominal_base_height_above_support;
  mj.mj_forward(model, data);
  target = Float64Array.from(joints('q'));
  // Keep physics frozen until the first fresh policy action, as in the native
  // reset handshake. An open-loop PD delay gives the free base forward momentum.
  data.time = 0;
  memory = initialMemory(); rng = makeRng(20261201);
  mj.mj_forward(model, data);
  const lidar = (sceneDefinition.body_ids || cfg.body_ids).mid360_link_frame;
  cloud = sampleCloud(map, data.xpos.slice(lidar * 3, lidar * 3 + 3), rng);
  cacheTime = 0; stepCount = 0; inferenceMs = 0; validPoints = 0;
  snapshot();
}
async function loadScene(id) {
  const request = ++sceneGeneration;
  pause();
  const definition = scenes.find(scene => scene.id === id);
  if (!definition) throw new Error('Unknown terrain.');
  status('Loading terrain…');
  const [xml, points, geoms] = await Promise.all([
    fetchOK('scenes/' + definition.xml).then(r => r.text()),
    fetchOK('scenes/' + definition.cloud).then(r => r.arrayBuffer()),
    fetchOK('scenes/' + id + '-geoms.json').then(r => r.json())
  ]);
  if (request !== sceneGeneration) return false;
  if (data) data.delete();
  if (model) model.delete();
  mj.FS.writeFile('/demo/scene.xml', xml);
  model = mj.MjModel.mj_loadXML('/demo/scene.xml');
  model.opt.timestep = cfg.physics_dt;
  data = new mj.MjData(model);
  map = new Float32Array(points); sceneId = id; sceneDefinition = definition;
  reset();
  postMessage({ type: 'scene', id, geoms, course: definition.course || null });
  status('Ready. Use WASD to move, Q/E to turn.');
  return true;
}
async function initialise() {
  status('Loading Bi-HAM…');
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = new URL('vendor/ort/', base).href;
  [cfg, scenes, mj, session] = await Promise.all([
    fetchOK('runtime.json').then(r => r.json()),
    fetchOK('scenes/scenes.json').then(r => r.json()),
    loadMujoco(),
    ort.InferenceSession.create(new URL('w9yb.onnx', base).href, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' })
  ]);
  mj.FS.mkdir('/demo'); mj.FS.mkdir('/demo/meshes');
  status('Loading the G1 model…');
  await Promise.all(['robot.xml', ...cfg.mesh_files].map(async path => {
    const bytes = new Uint8Array(await (await fetchOK('scenes/' + path)).arrayBuffer());
    mj.FS.writeFile('/demo/' + path, bytes);
  }));
  await loadScene('full-course');
  postMessage({ type: 'ready', scenes: scenes.map(({ id, label }) => ({ id, label })), version: mj.mj_versionString(), hash: cfg.model_sha256 });
}
async function controlStep() {
  mj.mj_forward(model, data);
  const q = joints('q'), dq = joints('dq');
  const lidar = (sceneDefinition.body_ids || cfg.body_ids).mid360_link_frame, p = data.xpos.slice(lidar * 3, lidar * 3 + 3);
  if (!cloud || data.time - cacheTime >= .2) { cloud = sampleCloud(map, p, rng); cacheTime = data.time; }
  const noisyCloud = Float32Array.from(cloud, value => value + (rng() * 2 - 1) * .005);
  const values = {
    joint_pos: q, joint_vel: dq, quat: Float32Array.from(data.qpos.slice(3, 7)), ang_vel: Float32Array.from(data.qvel.slice(3, 6)),
    cmd: Float32Array.from(command), t: new Float32Array([data.time % 1]), raw_point_cloud: noisyCloud,
    odom_pos: Float32Array.from(p), odom_quat: Float32Array.from(data.xquat.slice(lidar * 4, lidar * 4 + 4)), ...memory
  };
  const inputs = {};
  for (const [name, value] of Object.entries(values)) inputs[name] = new ort.Tensor(name === 'end0' ? 'bool' : 'float32', value, name === 'raw_point_cloud' ? [2048, 3] : [value.length]);
  const token = generation, begin = performance.now();
  const outputs = await session.run(inputs);
  if (token !== generation) return false;
  inferenceMs = performance.now() - begin;
  for (const value of outputs.action.data) if (!Number.isFinite(value)) throw new Error('The policy returned a non-finite action. Reset to try again.');
  target = postprocessAction(outputs.action.data, target, q, dq, cfg);
  for (const [input, output] of Object.entries({ act0_l: 'act1_l', act0_r: 'act1_r', memo0_st_mem_l: 'memo1_st_mem_l', memo0_st_mem_r: 'memo1_st_mem_r', memo0_st_mem_c: 'memo1_st_mem_c' })) memory[input] = Float32Array.from(outputs[output].data);
  memory.end0[0] = 0; validPoints = outputs.valid_point_count.data[0];
  for (let i = 0; i < cfg.physics_steps_per_control; i++) pdStep();
  stepCount += 1;
  if (stepCount % 2 === 0) snapshot();
  if (data.qpos[2] < .3 || 1 - 2 * (data.qpos[4] ** 2 + data.qpos[5] ** 2) < Math.cos(70 * Math.PI / 180)) {
    pause(); snapshot(); postMessage({ type: 'fallen', text: 'The robot lost its balance. Press R or Reset to try again.' });
    return false;
  }
  return true;
}
function pause() { running = false; generation += 1; clearTimeout(timer); }
async function loop() {
  if (!running) return;
  const token = generation;
  try {
    await controlStep();
    if (!running || token !== generation) return;
    const targetWall = epoch + (data.time - epochSim) * 1000;
    timer = setTimeout(loop, Math.max(0, targetWall - performance.now()));
  } catch (error) { pause(); postMessage({ type: 'error', text: String(error.message || error) }); }
}
function play() {
  if (running) return;
  running = true; epoch = performance.now(); epochSim = data.time;
  loop();
}
onmessage = async ({ data: event }) => {
  try {
    if (event.type === 'init') await initialise();
    else if (event.type === 'command') command = [clamp(event.vx || 0, -.75, 1), clamp(event.vy || 0, -.625, .625), clamp(event.wz || 0, -.7, .7), 1];
    else if (event.type === 'play') play();
    else if (event.type === 'pause') { pause(); command = [0, 0, 0, 1]; snapshot(); }
    else if (event.type === 'reset') { reset(); postMessage({ type: 'reset' }); if (event.play) play(); }
    else if (event.type === 'scene') { if (await loadScene(event.id) && event.play) play(); }
    else if (event.type === 'inspect') postMessage({ ...snapshot(false), type: 'inspect', request: event.request });
    else if (event.type === 'show-cloud') { showCloud = !!event.value; snapshot(); }
    else if (event.type === 'step') { for (let i = 0; i < Math.min(event.count, 1000); i++) if (!await controlStep()) break; snapshot(); postMessage({ type: 'stepped', request: event.request }); }
  } catch (error) { pause(); postMessage({ type: 'error', text: String(error.message || error), stack: error.stack }); }
};
