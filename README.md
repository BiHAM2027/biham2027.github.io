# Bi-HAM

Project website for *Bilaterally Equivariant and Modular Architecture for Learning General-Terrain Humanoid Locomotion*.

The site accompanies the IJRR manuscript under review by Yoonyoung Cho (KAIST), Dongjae Moon (Seoul National University), and corresponding author Beomjoon Kim (KAIST) and presents Unitree G1 terrain traversal experiments, the Bi-HAM architecture, and analyses of modular routing and bilateral skill transfer.

Simulation results compare matched training checkpoints at approximately 0.16B and 0.5B environment interactions. Figures are taken from the current manuscript; the manuscript itself is excluded from the website export.

The bilateral skill-transfer comparison shows the trained and reflected configurations together, with synchronized playback of all six representative rollouts. Original paper snapshots illustrate transfer between sides. Each recording ends at its original episode boundary.

Simulation clips use a larger two-column layout. The arXiv BibTeX citation is available in the page and as `assets/web/resources/biham.bib`.

## Source

- `index.html` contains the research text, captions, and media references.
- `styles.css` and `script.js` define the layout, video controls, and figure viewer.
- `assets/web/` contains figures, MP4 videos, and poster frames. Skill-transfer clips use the `transfer-` prefix; their burned-in footer bars are removed while preserving source frame counts and playback timing.

## Paper, code and downloads

The header follows the research-resource layout used by [HAMNet](https://unicorn-hamnet.github.io/). Paper opens the [arXiv PDF](https://arxiv.org/pdf/2612.45000), and arXiv opens the [abstract page](https://arxiv.org/abs/2612.45000). Benchmark meshes downloads the scene-and-mesh archive, and Policy (.onnx) downloads the pretrained G1 controller. Code currently opens the unreleased-resource notice at `404.html#code`.

To update a button, find its `data-resource` attribute (`paper`, `arxiv`, `code`, `benchmark`, or `policy`) near the top of `index.html` and replace that anchor's `href` with the real destination. Each URL is independent. To restore the unreleased-resource notice, use `404.html#paper`, `404.html#arxiv` or `404.html#code`, respectively. These are ordinary links and work without JavaScript.

Paper can point to an external PDF or a reviewed local copy such as `assets/web/resources/paper.pdf`; add that public copy before referencing it. arXiv should point to the actual abstract page, and Code to the intended code repository. The static exporter includes referenced local resources and keeps `404.html` even after the three resource URLs have been replaced. The paper is linked from arXiv; the code repository link can be added when available.

## Released assets

- [Benchmark scenes and meshes](assets/web/resources/biham-benchmark.zip): the eight terrain categories at L1–L7, the complete course, and their MuJoCo model dependencies. The archive includes a README and the existing Unitree robot-asset notice; original XML and mesh content is preserved.
- [Bi-HAM G1 policy](assets/web/resources/biham-g1.onnx): the original pretrained ONNX controller, 15,598,091 bytes. It is byte-for-byte identical to the selected native model and the supplied download. The graph expects the original observation preprocessing, recurrent state, and joint-target postprocessing; [archived runtime notes](assets/web/demo/README.md) document these conventions.

Policy SHA-256: `02d701d8822a3bed06d4552a884d04d0c303c33a8d78e84a7c0b3fdc6ee75dd9`.

## Video playback

As on [HAMNet](https://unicorn-hamnet.github.io/), research videos play muted and repeat automatically. The two hardware films and eight individual-terrain simulations start when visible; multiple visible clips play together. They pause outside the viewport, in a hidden tab, or while the figure viewer is open. Native controls remain available, and a visitor's explicit pause is preserved. Reduced-motion and data-saving preferences disable automatic playback.

The six skill-transfer clips start together when their panel enters view. Shorter episodes hold their final frame, and the entire comparison repeats after the longest recording. Shared pause, replay, and timeline controls remain available; the clips never loop independently.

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

The export writes the page and its referenced assets to `dist/` for static hosting. The exporter checks that files are inside the reviewed asset directory.

The MuJoCo comparison evaluates Bi-HAM alongside publicly released locomotion policies on terrain geometries based on the real-world course. Terrain difficulty is varied to assess reliable traversal. The page includes the radar figure and its PDF download. Original evaluation code, results, trajectories, and source model are preserved outside this website package.

## Checks

```sh
python3 -m unittest discover -s tests
python3 site.py export
```

Export checks cover missing dependencies, private-file exclusion, traversal and symlink rejection, and preservation of unrelated output files.

## Publish on GitHub Pages

The repository root already contains the complete static website. No build service or Python process is required for visitors.

1. In the repository’s **Settings → Pages → Build and deployment**, set **Source** to **Deploy from a branch**.
2. Select **main** and **/(root)**, then **Save**.
3. Wait for the Pages deployment to complete. The site address is `https://biham2027.github.io/`.

Future pushes to `main` update the website automatically. The `.nojekyll` marker keeps GitHub from applying Jekyll processing to the static files.

GitHub Free supports Pages from public repositories. To keep this repository private, use a GitHub plan that supports private-repository Pages. Repository visibility is an account setting; these source files do not change it. The original manuscript PDFs and evaluation sources are excluded from the team repository.

The site credits Yoonyoung Cho (KAIST), Dongjae Moon (Seoul National University), and corresponding author Beomjoon Kim (KAIST), in that order. `Under review at IJRR` describes submission status and is not an acceptance or publication claim. Add a publication year, DOI and journal volume/issue only when those details are established.

For a separate reviewed static package, `python3 site.py export` continues to export only referenced web assets to `dist/`.
