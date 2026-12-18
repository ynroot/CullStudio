# CullStudio

CullStudio is a desktop app for AI-assisted photo culling. Import a shoot, let the local AI analyze every photo, review the keeper/reject suggestions, and export your selection to Lightroom Classic or Capture One — all on your own computer. Your photos never leave your machine: no uploads, no account.

It combines an Electron desktop shell, a React interface, and a local FastAPI/Python backend.

**Current version:** `1.0.1` (keep this in sync with the root `package.json` version).

## Features

### Cull faster

- Import RAW and common image formats from a folder or selected files; paired RAW+JPEG files are handled together.
- AI analysis, 100% local: sharpness, faces, closed eyes, scene category and duplicate detection. For portraits with detected faces, eye sharpness takes priority over overall frame sharpness, so soft backgrounds do not alone cause an out-of-focus rejection.
- In AI-Assisted mode, CullStudio shows keeper/reject recommendations while leaving every final decision to the photographer.
- Built for large albums: thousands of photos stay smooth during analysis and browsing, with photos appearing in batches while the AI works.
- Review in grid, loupe and compare views with professional keyboard shortcuts (P/X, stars, color labels). Select up to 10 photos for synchronized comparison and remove individual photos from the comparison.
- Filter by AI status, scene category, rating and other metadata; filter all rejected photos (duplicates, AI rejects and manual rejects); browse scene categories and step through detected face crops to their photos. Face identity grouping is not implemented yet.
- Remove photos matching the current filters, choosing whether to keep the originals or send them (including paired RAW files) to the system Trash. Files referenced by another catalog entry are protected.

### Learn from your corrections

- Correct a photo's scene category or person/face presence; corrections are stored locally and used to suggest labels for highly similar photos.
- Corrections are example-based local learning, not fine-tuning of the bundled AI models. CullStudio compares analyzed photo embeddings with your corrected examples and only surfaces suggestions above a high similarity threshold; review suggestions before applying them. Correcting a photo as having no people makes culling ignore its detected faces, while retaining the original detections for reference. Corrections persist in the local database and are removed if their album is deleted.
- Reanalyze existing albums to refresh scene, face and photo-quality analysis without replacing ratings or manual flags.
- Automatic scene detection compares multiple text descriptions per category; its displayed confidence is a relative model score, not a calibrated probability.

### Export your way

- Export XMP sidecars for Lightroom Classic or Capture One, or copy/move selected photos, optionally preserving their source subfolder structure.
- Export is blocked with a clear message while that album is still being analyzed, so files are never moved mid-analysis.

### Reliability, safety and privacy

- The photo catalog and processing stay on the local computer. AI model files may download the first time the app prepares its models; after they are cached, the app can work offline.
- Interrupted analysis recovers itself when you reopen the app, with the analyzed photos visible.
- Automatic database backup before internal upgrades; deleting an album also deletes its cache (thumbnails, previews, face crops) from disk.
- Original photo files are never modified by the analysis.
- The packaged app only trusts its own local backend, with a per-launch token.

### Interface

- Choose Portuguese, English or French; by default the interface follows the system language.
- The matching light/dark CullStudio icon is used in the home screen and desktop window/dock as the operating system appearance changes.
- Use the native macOS menu for About, Preferences, and manual update checks. Preferences persist local defaults for culling, workflow, privacy, language, and reopening the last album.

## AI and computer vision technologies

Some components are AI models or machine-learning frameworks, while others are classical computer vision or numerical computing libraries used alongside AI:

- **OpenCLIP / CLIP — AI / multimodal models:** [OpenCLIP](https://github.com/mlfoundations/open_clip) and [CLIP](https://huggingface.co/docs/transformers/model_doc/clip) are open implementations of models that match images with text descriptions. CullStudio uses `ViT-B-32` with OpenAI pretrained weights for scene classification and image embeddings.
- **MediaPipe Face Landmarker — AI / machine learning:** [Google MediaPipe Face Landmarker](https://developers.google.com/edge/mediapipe/solutions/vision/face_landmarker) uses trained neural networks to detect faces, facial landmarks, expressions, and blendshapes on the local computer.
- **PyTorch — AI / deep-learning framework:** [PyTorch](https://docs.pytorch.org/docs/stable/) runs the neural-network tensors used by OpenCLIP and provides CPU or Apple Silicon GPU (`MPS`) execution.
- **HOG Person Detection — classical computer vision:** [Histogram of Oriented Gradients](https://docs.opencv.org/4.x/d2/d92/classcv_1_1HOGDescriptor.html) extracts shape features for person detection and normally uses a classifier such as a linear SVM; it is not a deep neural network.
- **OpenCV — computer vision library:** [OpenCV](https://docs.opencv.org/4.x/) provides image filtering, sharpness, exposure, composition, accidental-frame checks, face fallback detection, HOG person detection, and dHash preprocessing.
- **NumPy — numerical computing library:** [NumPy](https://numpy.org/doc/stable/) provides arrays and linear algebra used by PyTorch, OpenCV, embeddings, duplicate similarity, and the local learning engine. NumPy is not AI by itself.

CullStudio also includes custom local logic for duplicate grouping, score calculation, culling decisions, dHash visual comparison, and corrections-based nearest-example learning. These components do not upload photos to a cloud AI service.

The desktop app switches between `icon/darkMode.png` and `icon/clairMode.png` when the operating system appearance changes. The packaged installer icon uses the light variant as its static default; the running window and macOS Dock icon follow the current system appearance.

When launched from source with `npm start` or `npm run dev`, macOS may label the Dock item `Electron` because it is running inside Electron's development app bundle. The packaged macOS app is named `CullStudio`.

## Requirements

For running from source:

- Node.js 22.12 or newer and npm.
- macOS 13 (Ventura) or later on Mac — Electron 45 no longer supports macOS 12 or older; 64-bit Windows/Linux.
- Python 3.12 recommended, with pip.
- Internet access on first use if the AI model files are not already cached.

The AI dependencies (especially PyTorch and MediaPipe) are large. Windows and Linux currently use CPU inference; Apple Silicon Macs can use MPS acceleration.

## Run from source

Clone the repository, open a terminal in the project root, and install the JavaScript dependencies:

```sh
npm ci
npm ci --prefix frontend
```

### macOS and Linux

```sh
python3 -m venv backend/.venv
backend/.venv/bin/python -m pip install --upgrade pip
backend/.venv/bin/python -m pip install -r backend/requirements.txt
npm run build
npm start
```

### Windows PowerShell

```powershell
py -3.12 -m venv backend\.venv
backend\.venv\Scripts\python.exe -m pip install --upgrade pip
backend\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
npm run build
npm start
```

`npm run build` compiles the frontend and Electron code. `npm start` opens the desktop app and starts its local backend. The backend listens on `127.0.0.1:8765`.

## AI models and local data

Use **Preload AI** in the app to download/load model files before importing a large shoot. Model files and the local database are stored under the current user's `.cullstudio` directory. The first model download requires an internet connection.

Set `CULLSTUDIO_OFFLINE=1` to prevent model downloads; the app then uses its available fallbacks.

### Evaluate and calibrate scene confidence

Scene confidence can be calibrated against photos labeled by a person. Prepare two CSV files using the format in [`backend/tools/scene_labels.example.csv`](./backend/tools/scene_labels.example.csv). `image_path` may be absolute or relative to the CSV file; `true_label` must be `portrait`, `wedding_event`, `landscape`, `sports_action`, or `product`. `has_person` is optional and helps interpret images where CLIP predicts an accidental capture.

Use one CSV to fit the temperature and a separate, representative holdout CSV to measure it:

```sh
cd backend
.venv/bin/python -m tools.evaluate_scene_classifier /path/to/fit-labels.csv \
  --validation-csv /path/to/holdout-labels.csv \
  --output /path/to/scene-report.json \
  --apply
```

On Windows PowerShell, run the same command with `.\.venv\Scripts\python.exe` instead of `.venv/bin/python`.

The report includes a confusion matrix, per-class precision/recall, top-label expected calibration error, and before/after metrics. `--apply` stores the fitted temperature in the local `.cullstudio/scene_calibration.json`; omit it to evaluate without changing app behavior. This adjusts confidence only, not the predicted category. Results are only meaningful when the labeled images represent the albums and difficult/ambiguous cases you expect to process.

## Tests

Install the development dependencies (runtime dependencies plus `pytest`/`httpx`), then run the backend tests with the project's Python environment:

```sh
# macOS/Linux
backend/.venv/bin/python -m pip install -r backend/requirements-dev.txt
```

```powershell
# Windows
backend\.venv\Scripts\python.exe -m pip install -r backend\requirements-dev.txt
```

```sh
# macOS/Linux
backend/.venv/bin/python -m pytest -q
```

```powershell
# Windows
backend\.venv\Scripts\python.exe -m pytest -q
```

Run the frontend and Electron build checks with:

```sh
npm run build
```

## Build installers

Build each installer on the target operating system. PyInstaller packages native Python/AI dependencies, so macOS, Windows, and Linux must be built on their respective platforms; native dependencies cannot be reliably cross-compiled.

Prerequisites:

- Node.js 22 and npm
- Python 3.12
- Git
- macOS: Xcode Command Line Tools
- Windows: Python on `PATH`, PowerShell, and Microsoft Visual C++ build tools
- Linux: build tools and FUSE/AppImage libraries

The installers are written to `release/`:

- macOS: `.dmg` and `.zip`
- Windows: NSIS `.exe`
- Linux: `.AppImage` and `.deb`

The installers are currently unsigned/notarized. macOS Gatekeeper and Windows SmartScreen may show security warnings. Code signing and notarization are required for public distribution without warnings. A local macOS build targets the architecture of the build machine (`arm64` on Apple Silicon or `x64` on Intel).

The **Open in Lightroom Classic/Capture One** action is macOS-only.

### macOS step by step

1. Clone or update the project and open it in Terminal:

   ```sh
   cd /path/to/CullStudio
   git switch main
   git pull --rebase
   ```

2. Install Node dependencies:

   ```sh
   npm ci
   npm ci --prefix frontend
   ```

3. Create the Python environment only if `backend/.venv` does not exist:

   ```sh
   python3 -m venv backend/.venv
   ```

4. Install the runtime and build dependencies:

   ```sh
   backend/.venv/bin/python -m pip install --upgrade pip
   backend/.venv/bin/python -m pip install -r backend/requirements.txt -r backend/requirements-build.txt
   ```

5. Run tests and build checks:

   ```sh
   backend/.venv/bin/python -m pytest -q
   npm run build
   ```

6. Generate the macOS DMG and ZIP:

   ```sh
   npm run release:mac
   ```

7. Open the artifact matching the machine architecture:

   ```sh
   ls -lh release/CullStudio-*-mac-*.dmg release/CullStudio-*-mac-*.zip
   open release/CullStudio-1.0.1-mac-arm64.dmg
   ```

   Replace the example filename with the arm64 or x64 artifact for the machine. Drag CullStudio into **Applications**. Because the build is unsigned, right-click and choose **Open** if macOS asks for confirmation on first launch.

### Windows step by step

1. Clone or update the repository and open PowerShell in the project root.
2. Install Node dependencies:

   ```powershell
   npm ci
   npm ci --prefix frontend
   ```

3. Create the Python environment and install dependencies:

   ```powershell
   py -3.12 -m venv backend\.venv
   backend\.venv\Scripts\python.exe -m pip install --upgrade pip
   backend\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt -r backend\requirements-build.txt
   ```

4. Run tests and build checks:

   ```powershell
   backend\.venv\Scripts\python.exe -m pytest -q
   npm run build
   ```

5. Generate the NSIS installer:

   ```powershell
   npm run release:win
   ```

6. Run the `.exe` installer from `release/`. Unsigned installers may trigger Windows SmartScreen.

### Linux step by step

Ubuntu/Debian example:

1. Install system build support:

   ```sh
   sudo apt-get update
   sudo apt-get install -y python3.12 python3.12-venv python3-pip libfuse2 build-essential
   ```

2. Install project dependencies:

   ```sh
   npm ci
   npm ci --prefix frontend
   python3.12 -m venv backend/.venv
   backend/.venv/bin/python -m pip install --upgrade pip
   backend/.venv/bin/python -m pip install -r backend/requirements.txt -r backend/requirements-build.txt
   ```

3. Run tests and build checks:

   ```sh
   backend/.venv/bin/python -m pytest -q
   npm run build
   ```

4. Generate the AppImage and Debian package:

   ```sh
   npm run release:linux
   ```

5. Install or run the generated files from `release/`.

## Version and releases

The root `package.json` version is the source of truth for the app version and installer filenames. Use semantic versioning: increment the patch for fixes (`1.0.0` to `1.0.1`), minor for backwards-compatible features (`1.0.0` to `1.1.0`), and major for breaking changes (`1.0.0` to `2.0.0`).

Before each release:

1. Update the root and frontend versions, together with both lockfiles. For example, for a patch release:

   ```sh
   npm version patch --no-git-tag-version
   npm --prefix frontend version patch --no-git-tag-version
   ```

   Use `minor` or `major` instead of `patch` in both commands when appropriate.

2. Update the **Current version** line near the top of this README to the same version.
3. Run the complete backend tests, frontend/Electron build, and inspect `git diff`.
4. Commit and push the version changes to `main`.

### Build an installer locally

Follow the OS-specific instructions in [Build installers](#build-installers), then run the matching command from the project root:

```sh
npm run release:mac    # macOS
npm run release:linux  # Linux
```

```powershell
npm run release:win    # Windows
```

Do not run a release command on a different operating system: the native Python dependencies and Electron installer format require the matching platform. The installers are created in `release/` and remain unsigned unless signing and notarization are configured.

### Publish a GitHub Release

The workflow in `.github/workflows/release.yml` builds macOS, Windows, and Linux installers and publishes them as release assets when a `v*` tag is pushed. Push the version-matched tag after the version update has been committed and pushed:

```sh
git tag v1.0.1
git push origin v1.0.1
```

Replace `v1.0.1` with the version in `package.json`, prefixed with `v`. The tag must point to the commit containing the updated package files and README version. GitHub Actions then builds and publishes the installers; the local `release/` folder is not committed to Git.
