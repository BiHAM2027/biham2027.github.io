# Live Bi-HAM demo

This static, self-contained demo runs the original w9yb ONNX policy with ONNX Runtime Web in a dedicated Worker. MuJoCo 3.10.0 advances the G1 model at 400 Hz; the policy supplies absolute joint targets at 50 Hz. Three.js draws the actual MuJoCo geom poses. There is no motion recording, ROS connection, or remote inference service in this runtime.

Launch the website with `python3 site.py preview`, then select **Live demo** and **Launch interactive demo**. A recent desktop browser with WebAssembly and WebGL is recommended. All imports and fetches are relative, including deployments beneath a project subdirectory. The single-threaded WASM configuration does not require cross-origin isolation headers. Simulation slows down when inference or rendering cannot keep up; simulated time is shown separately.

## Controls

Click the scene, then hold W/S for forward/backward, A/D for lateral motion, and Q/E for yaw. R resets; Space toggles pause. On-screen buttons support held pointer/touch input. The Move speed slider sets the forward command from 0.1 to 1.0 m/s (default 0.4); backward and lateral commands retain their reduced scales. Opposing directions cancel and diagonal motion is bounded by the selected speed. The slider updates a held command immediately and does not alter physics or policy update periods. Drag to orbit, scroll to zoom, and use the camera button to recenter. Commands clear on lost focus; simulation pauses when hidden or scrolled out of view.

The terrain selector includes Full course, flat ground, and all eight experimental terrain types: stairs, stepping stones, holes, downslope, limbo, hurdles, pillars, and doorway. The original physical-reference geometry is preserved; the interface displays terrain names only. The policy receives a 2,048-point local crop from the static world-coordinate map around the LiDAR frame at 5 Hz, with the original per-observation noise convention. The optional overlay shows the sampled crop before observation noise. The point maps are bounded; reset if the robot leaves them.

## Controller conventions

- Original ONNX SHA-256: `02d701d8822a3bed06d4552a884d04d0c303c33a8d78e84a7c0b3fdc6ee75dd9` (15,598,091 bytes). No graph rewrite or quantization.
- Pelvis orientation, local angular velocity, LiDAR pose including its frame rotation, recurrent memories, and previous-action features follow the source runtime conventions. Quaternions use WXYZ.
- Action processing: absolute targets, EMA 0.90, velocity-dependent torque envelope, position-error and joint-limit clipping, then PD torque. XML actuator bounds also apply.
- Physics step: 0.0025 s, eight steps per 0.02 s policy update. Time phase continues across standing and walking.
- Reset uses the current runtime home joint pose at each terrain’s own spawn. The convex soles start at support contact (base height 0.7574907477 m above support), all velocities and recurrent states are cleared, and physics stays frozen until the first policy action. No open-loop PD settling or fixed-observation memory warm-up is used. It remains a demo reset rather than a replay of an archived trial’s startup sequence.

The copied scenes and current controller defaults do not establish bit-identical reproduction of historical evaluation runs, whose archives do not retain every tuning setting. Manual driving is separate from the reported automated evaluation protocol.

## Dependencies and assets

Local vendored versions: MuJoCo 3.10.0 (Apache-2.0), ONNX Runtime Web 1.23.2 (MIT, bundled notices), Three.js 0.170.0 and OrbitControls (MIT). License files are beside their libraries. OrbitControls changes only its `three` import to the local relative module. G1 mesh notices are in `scenes/UNITREE_LICENSE`. Project policy, copied scene adaptations, and generated map/render buffers retain their project provenance; no new model license is asserted here.

The interface takes inspiration from the Watch Your Step project demo. Its policy and runtime code are not used.

`assets.json` explicitly enumerates dynamically loaded files for `site.py` preview/export. Update it when adding a runtime dependency or asset. It is not a general filesystem allowlist. The source evaluation code, original models, recorded trajectories, and result aggregates remain outside this package and are unchanged.

## Reset validation

The previous 0.7-second nominal-PD interval advanced the unconstrained base without a policy. At handover it already had 0.586 m/s forward velocity and 0.931 rad/s pitch rate. The revised reset starts from rest with policy control on the first physics step. In an isolated 18-second native run (10 seconds no command, 5 seconds forward, 3 seconds no command), there was no fall. Initial two-second forward displacement dropped from about 0.73 m including the old pre-policy interval to about 0.03 m. This validates initialization and manual control, not the benchmark success rate.

## Full course

The default Full course reuses the original 9 by 2 metre hairpin layout. Its 17 m path connects stairs, stepping stones, holes, downslope, limbo, hurdles, pillars, and doorway in one MuJoCo model. Physics and recurrent policy state continue through the terrain transitions. `course-sections.json` records the source route and terrain sections; these are manual navigation hints rather than an automatic controller.

The map button fits the entire course in view; the recenter button restores robot following. The camera also refits an overview after a viewport change. The four fixed return-lane terrain bodies are tagged `is_robot: false` so they render despite having nonzero body IDs. The robot's body and joint mapping is unchanged. The original course Limbo clearance is 1.0275 m, retained from that course rather than replaced with the separate comparison terrain's clearance.

The copied course matches 467 native array fields against the original generator, with only the name lookup changing for a stable mesh name. Its ramp reuses the existing compiled render mesh. Surface observations use the original obstacle sampling convention. Browser checks covered idle balance, live staircase ascent into the first platform, speed changes while a key is held, course overview/following, and mobile controls. These are functional checks, not a new full-course success-rate measurement.
