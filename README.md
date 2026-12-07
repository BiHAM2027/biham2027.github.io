# Bi-HAM

Project website for *Bilaterally Equivariant and Modular Architecture for Learning General-Terrain Humanoid Locomotion*.

The site accompanies the IJRR manuscript under review by Jamie Cho (KAIST), Dongjae Moon (Seoul National University), and corresponding author Beomjoon Kim (KAIST) and presents Unitree G1 terrain traversal experiments, the Bi-HAM architecture, and analyses of modular routing and bilateral skill transfer.

Simulation results compare matched training checkpoints at approximately 0.16B and 0.5B environment interactions. Figures are taken from the current manuscript; the manuscript itself is excluded from the website export.

The bilateral skill-transfer comparison shows the trained and reflected configurations together, with synchronized playback of all six representative rollouts. Original paper snapshots illustrate transfer between sides. Each recording ends at its original episode boundary.

Simulation clips use a larger two-column layout. A manuscript BibTeX entry is available in the page and as `assets/web/resources/biham.bib`; publication metadata can be added when finalized.

## Source

- `index.html` contains the research text, captions, and media references.
- `styles.css` and `script.js` define the layout, video controls, and figure viewer.
- `assets/web/` contains figures, MP4 videos, poster frames, and the self-contained live demo runtime. Skill-transfer clips use the `transfer-` prefix; their burned-in footer bars are removed while preserving source frame counts and playback timing.

## Paper, arXiv and Code links

The header follows the research-resource layout used by [HAMNet](https://unicorn-hamnet.github.io/). All three buttons are clickable and currently open `404.html`, which explains that the resource is not available yet and links back to the project.

To update a button, find its `data-resource="paper"`, `data-resource="arxiv"` or `data-resource="code"` attribute near the top of `index.html` and replace that anchor's `href` with the real destination. Each URL is independent. To restore the unreleased-resource notice, use `404.html#paper`, `404.html#arxiv` or `404.html#code`, respectively. These are ordinary links and work without JavaScript.

Paper can point to an external PDF or a reviewed local copy such as `assets/web/resources/paper.pdf`; add that public copy before referencing it. arXiv should point to the actual abstract page, and Code to the intended code repository. The static exporter includes referenced local resources and keeps `404.html` even after the three resource URLs have been replaced. No manuscript PDF or code repository is linked by default.

## Video playback

As on [HAMNet](https://unicorn-hamnet.github.io/), research videos play muted and repeat automatically. The two hardware films and eight individual-terrain simulations start when visible; multiple visible clips play together. They pause outside the viewport, in a hidden tab, or while the figure viewer is open. Native controls remain available, and a visitor's explicit pause is preserved. Reduced-motion and data-saving preferences disable automatic playback.

The six skill-transfer clips start together when their panel enters view. Shorter episodes hold their final frame, and the entire comparison repeats after the longest recording. Shared pause, replay, and timeline controls remain available; the clips never loop independently. The live MuJoCo policy demo retains its explicit launch control.

## Local preview

The preview server uses the Python standard library and requires Python 3.9 or later.

```sh
python3 site.py preview
```

The site is served at [localhost:8000](http://localhost:8000/).

## Static export

```sh
python3 site.py export
```

The export writes the page and its referenced assets to `dist/` for static hosting. Dynamic demo dependencies are enumerated in `assets/web/demo/assets.json`; update it when adding a runtime asset. The exporter continues to exclude manuscript/source files and rejects files outside the reviewed asset directory.


## Interactive policy demo

Open [Live demo](http://localhost:8000/#demo) and select **Launch interactive demo**. The original Bi-HAM ONNX policy runs with ONNX Runtime Web, and MuJoCo 3.10.0 advances actual G1 physics in a dedicated Worker. Three.js renders the resulting body geometry. All dependencies are local static assets; no ROS process or inference server is required. First launch downloads about 65 MB.

Click the scene and hold WASD to move or Q/E to turn; R resets and Space pauses. Held on-screen buttons also work. Full course is the default; flat ground and all eight individual terrain types remain available. Use the Move speed slider for forward commands from 0.1 to 1.0 m/s. Changes apply while a control is held, without changing simulation timing. The interface shows terrain names without internal difficulty or checkpoint identifiers. Camera orbit, zoom, recenter, full screen, and a terrain-point overlay are available. Commands clear on lost focus and simulation pauses off screen.

The controller uses 50 Hz policy updates and 400 Hz physics, with recurrent state, coordinate frames, PD gains, action smoothing, torque-envelope and joint-limit handling ported from the current native runtime. Each terrain has its own spawn. Reset places the convex feet at support contact with zero velocities and fresh policy state; physics starts only after the first policy action, following the native reset handshake. Device speed determines wall-clock playback speed. The demo's reset and manual commands are separate from the recorded evaluation protocol. See [runtime details and licenses](assets/web/demo/README.md).

The MuJoCo comparison evaluates Bi-HAM alongside publicly released locomotion policies on terrain geometries based on the real-world course. Terrain difficulty is varied to assess reliable traversal. The page includes the radar figure and results CSV; recorded evaluation clips are excluded. Original evaluation code, results, trajectories, and source model are preserved outside this website package.

## Checks

```sh
python3 -m unittest discover -s tests
python3 site.py export
```

Export checks cover dynamic binary dependencies, missing dependencies, private-file exclusion, traversal/symlink rejection, and preservation of unrelated output files. Browser QA also exercised live forward/turn control, reset, lost-focus handling, held pointer input, terrain switching, point-cloud display, and static hosting beneath a project subdirectory. Four chained synthetic ONNX observations matched CPU action outputs within 2.2e-6 rad; three action postprocessing fixtures matched within 1e-7 rad. These are numerical checks, not a new benchmark evaluation.

The initial 0.7-second interval under nominal PD alone has been removed: it created forward momentum before policy control began. The new reset was checked with 10 seconds idle, 5 seconds forward, and 3 seconds idle in native MuJoCo, as well as browser startup checks on every terrain. The two auxiliary Results panels for joint training and layerwise gating are excluded from the page; their source images are retained.


The Full course keeps the original 17 m, two-row hairpin in one physics scene: stairs → stepping stones → holes → downslope → limbo → hurdles → pillars → doorway. The map icon shows the entire course and the recenter icon restores robot following. Source route metadata and the point-cloud map ship with the static site; no remote simulator is needed. The renderer distinguishes fixed terrain bodies from the robot so the return-lane obstacles remain visible. Original evaluation code, models, and data remain unchanged.


## Publish on GitHub Pages

The repository root already contains the complete static website. No build service or Python process is required for visitors.

1. In the repository’s **Settings → Pages → Build and deployment**, set **Source** to **Deploy from a branch**.
2. Select **main** and **/(root)**, then **Save**.
3. Wait for the Pages deployment to complete. The site address is `https://biham2027.github.io/`.

Future pushes to `main` update the website automatically. The `.nojekyll` marker keeps GitHub from applying Jekyll processing to the static files. The browser demo's ONNX, WASM, scenes and meshes are already tracked in `assets/web/`.

GitHub Free supports Pages from public repositories. To keep this repository private, use a GitHub plan that supports private-repository Pages. Repository visibility is an account setting; these source files do not change it. The original manuscript PDFs and evaluation sources are excluded from the team repository.

The site credits Jamie Cho (KAIST), Dongjae Moon (Seoul National University), and corresponding author Beomjoon Kim (KAIST), in that order. `Under review at IJRR` describes submission status and is not an acceptance or publication claim. Add a publication year, DOI and journal volume/issue only when those details are established.

For a separate reviewed static package, `python3 site.py export` continues to export only referenced web assets to `dist/`.
