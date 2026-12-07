// Coordinate, state and action conventions ported from the original controller.
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export function driveCommand(held, requestedSpeed) {
  const speed = clamp(Number(requestedSpeed) || .4, .1, 1);
  let vx = (Number(held.has('forward')) - Number(held.has('back'))) * speed;
  let vy = (Number(held.has('left')) - Number(held.has('right'))) * speed * .625;
  if (vx < 0) vx *= .75;
  const scale = Math.min(1, speed / (Math.hypot(vx, vy) || 1));
  return { vx: vx * scale, vy: vy * scale, wz: (Number(held.has('turn-left')) - Number(held.has('turn-right'))) * .5 };
}
export function torqueBounds(velocity, params, effort, eps = .01) {
  const [x1, x2, y1, y2] = params;
  const speed = Math.abs(velocity), over = Math.max(speed - x1, 0);
  const high = speed <= eps ? y2 : velocity >= 0 ? y1 : y2;
  const low = speed <= eps ? -y2 : velocity >= 0 ? -y2 : -y1;
  const width = Math.max(x2 - x1, 1e-6);
  return [Math.max(Math.min(low + (-low / width) * over, 0), -effort), Math.min(Math.max(high - high / width * over, 0), effort)];
}
export function postprocessAction(action, previous, q, dq, cfg) {
  const target = new Float64Array(29), p = cfg.policy;
  for (let i = 0; i < 29; i++) {
    let value = previous[i] + p.ema_alpha * (action[i] - previous[i]);
    const [low, high] = torqueBounds(dq[i], p.torque_speed_params_per_joint[i], p.joint_limits.effort[i] * p.torque_target_effort_scale, p.torque_zero_velocity_eps);
    if (cfg.kp[i] > 1e-8) value = clamp(value, (low + cfg.kd[i] * dq[i]) / cfg.kp[i] + q[i], (high + cfg.kd[i] * dq[i]) / cfg.kp[i] + q[i]);
    else value = q[i];
    value = q[i] + clamp(value - q[i], -p.position_error_clip, p.position_error_clip);
    target[i] = clamp(value, p.joint_limits.lower[i], p.joint_limits.upper[i]);
  }
  return target;
}
export function makeRng(seed = 12345) {
  let state = seed >>> 0;
  return () => { state = (Math.imul(1664525, state) + 1013904223) >>> 0; return state / 4294967296; };
}
export function sampleCloud(map, center, random, radius = 1.5) {
  const candidates = [];
  for (let i = 0; i < map.length; i += 3) {
    const x = map[i] - center[0], y = map[i + 1] - center[1];
    if (x * x + y * y <= radius * radius) candidates.push(i);
  }
  if (!candidates.length) throw new Error('The robot has left the mapped area. Reset to return to the course.');
  const indices = new Uint32Array(2048), n = candidates.length;
  if (n >= 2048) {
    for (let i = 0; i < 2048; i++) {
      const j = i + Math.floor(random() * (n - i));
      [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
      indices[i] = candidates[i];
    }
  } else for (let i = 0; i < 2048; i++) indices[i] = candidates[Math.floor(random() * n)];
  // The second 2048-point resample is a permutation, matching the augmap path.
  for (let i = 2047; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [indices[i], indices[j]] = [indices[j], indices[i]];
  }
  const cloud = new Float32Array(2048 * 3);
  for (let i = 0; i < 2048; i++) for (let a = 0; a < 3; a++) cloud[3 * i + a] = map[indices[i] + a];
  return cloud;
}
