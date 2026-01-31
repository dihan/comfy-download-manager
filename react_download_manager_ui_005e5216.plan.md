---
name: React Download Manager UI
overview: Add a React-based UI that lets users submit a download URL and optional Civitai token (plus folder and filename), running on a dedicated port alongside ComfyUI (8188), JupyterLab (8888), and the Image Browser (8181). The UI will be backed by a small API that updates files.txt and runs the existing download script, with script changes to support Civitai auth.
todos: []
isProject: false
---

# React Download Manager UI for RunPod

## Current state

- **[manage-files/download-files.sh](manage-files/download-files.sh)** reads `/workspace/files.txt` (format: `type|folder|filename|url`), supports `normal` (wget) and `gdrive` (gdown). It does **not** support Civitai API token.
- **Ports in use**: 8188 (ComfyUI), 8888 (JupyterLab), 8181 (Infinite Image Browser). All are started from [scripts/start.sh](scripts/start.sh) and [scripts/post_start.sh](scripts/post_start.sh).
- **Model base path**: Script uses `MODEL_DIR="/ComfyUI/models"`; with the workspace symlink this resolves to `/workspace/ComfyUI/models`. Subfolders include checkpoints, loras, vae, unet, etc. (and `diffusion_models`, `text_encoders` per [manage-files/files.txt](manage-files/files.txt)).

## Architecture

```mermaid
flowchart LR
  subgraph browser [Browser]
    React[React UI]
  end
  subgraph runpod [RunPod container]
    API[Node API on port 3000]
    React -->|POST /api/download| API
    API -->|append + exec| FilesTxt["/workspace/files.txt"]
    API -->|exec with CIVITAI_TOKEN| DownloadScript["download-files.sh"]
    DownloadScript -->|wget with auth header| Civitai[Civitai / HuggingFace]
  end
```



- **New port**: **3000** for the Download Manager app (avoids clashing with 8188, 8888, 8181).
- **Stack**: React (Vite) frontend + Node.js (Express) backend. Dockerfile already has Node/npm; one process serves the API and the built React static files.

## 1. Extend download-files.sh for Civitai token

- **File**: [manage-files/download-files.sh](manage-files/download-files.sh)
- In the `normal` (wget) branch of `download_file`, when the URL contains `civitai.com` and `CIVITAI_TOKEN` is set, call wget with an extra header:
  - `--header "Authorization: Bearer $CIVITAI_TOKEN"`
- No change to the `files.txt` format: keep `type|folder|filename|url`. The token is passed only via environment when the script is invoked (e.g. by the new API).

## 2. Backend API (Node + Express)

- **Location**: e.g. `download-manager/` at repo root (or `manage-files/server/`).
- **Responsibilities**:
  - Serve static files from the built React app (e.g. `dist` or `build`).
  - **POST /api/download** body: `{ url, civitaiToken?: string, folder, filename?: string }`.
    - Validate URL and folder (allowlist: checkpoints, loras, embeddings, controlnet, vae, unet, diffusion_models, text_encoders).
    - If `filename` is missing, derive from URL (e.g. last path segment).
    - Append one line to `/workspace/files.txt`: `normal|folder|filename|url`.
    - Run the download script with env `CIVITAI_TOKEN` set when `civitaiToken` is provided (e.g. `CIVITAI_TOKEN=... /workspace/download-files.sh` or run only the new line via a small wrapper so we don’t re-download everything).
- **Important**: Running the full `download-files.sh` re-processes the entire `files.txt`. Two options:
  - **A)** Always run full script (simplest; may re-verify existing files).
  - **B)** Add a “single-file” mode: e.g. script accepts optional args or a temp one-line file and run only that (faster, no re-processing). Recommendation: start with **A**; optimize with **B** later if needed.
- **GET /api/status** (optional): Return last run log or “idle” so the UI can show progress/success/failure (e.g. tail a log file or store last run result in memory or a small JSON file).

## 3. React UI

- **Location**: e.g. `download-manager/client/` (or `manage-files/ui/`).
- **Setup**: Vite + React, build output to a folder the Node server serves (e.g. `download-manager/dist`).
- **Form fields**:
  - **URL** (required): text input for the file URL (Civitai, Hugging Face, or other).
  - **Civitai token** (optional): password-style input; only sent when user fills it; backend passes it as `CIVITAI_TOKEN` when calling the script.
  - **Folder** (required): dropdown with the same folders as in files.txt (checkpoints, loras, embeddings, controlnet, vae, unet, diffusion_models, text_encoders).
  - **Filename** (optional): override filename; if empty, backend derives from URL.
- **Actions**: “Start download” → POST to `/api/download`; show loading state and a simple success/error message (and optionally poll `/api/status` if implemented).
- **Styling**: Minimal, readable layout (no heavy framework required); ensure it works on RunPod proxy (no hardcoded localhost; use relative `/api/...`).

## 4. Run on RunPod (port 3000)

- **Start the app**: In [scripts/post_start.sh](scripts/post_start.sh), after starting ComfyUI and the Image Browser, start the Download Manager, e.g.:
  - `cd /path/to/download-manager && node server.js &` (or `npm start`), binding to `0.0.0.0:3000` so it’s reachable via RunPod proxy.
- **Process**: Either a single Node process that serves both API and static files, or a small script that runs `node server.js` with the correct `NODE_ENV` and port (3000).

## 5. Dockerfile and docs

- **Dockerfile**:
  - Copy the new `download-manager/` (or equivalent) directory.
  - In the final image: install Node deps for the backend (`npm ci --omit=dev` or equivalent in the server dir), build the React app (e.g. `cd client && npm ci && npm run build`), then the server serves the built assets.
  - No need to expose port in Dockerfile if RunPod exposes it dynamically; for local docker run, document `-p 3000:3000`.
- **readme.md**: Add Download Manager to the list of services: port **3000**, URL pattern `https://your-pod-id-3000.proxy.runpod.net`, and in the “Running locally” section add `-p 3000:3000` and a table row for the Download Manager.

## 6. Security and robustness

- **Token**: Civitai token is sent only in the request body (HTTPS on RunPod); never log it or write it to files.txt. Pass it only via environment to the shell script.
- **Path safety**: Validate `folder` against the allowlist; sanitize `filename` (no path segments, no `..`).
- **Concurrency**: Optionally guard “run download script” with a lock (e.g. a pid file or “running” flag) so two requests don’t run the script at once.

## File and folder summary


| Item                                 | Action                                                                                    |
| ------------------------------------ | ----------------------------------------------------------------------------------------- |
| `manage-files/download-files.sh`     | Add Civitai token support for wget when URL contains civitai.com and CIVITAI_TOKEN is set |
| `download-manager/` (or chosen name) | New directory: Node server (e.g. `server.js` + `package.json`)                            |
| `download-manager/client/`           | New: Vite + React app (form + API client)                                                 |
| `scripts/post_start.sh`              | Start Download Manager on port 3000 (e.g. `node server.js` bound to 0.0.0.0:3000)         |
| `Dockerfile`                         | Copy download-manager, install deps, build React, ensure server and script are executable |
| `readme.md`                          | Document port 3000 and RunPod/local URLs for the Download Manager                         |


## Optional follow-ups

- Single-file download mode to avoid re-running the full files.txt each time.
- Simple download history or log view in the UI (from `/api/status` or a log file).
- Optional: persist Civitai token in browser (e.g. localStorage) so the user doesn’t re-enter it every time (with a clear “Don’t save” option).

