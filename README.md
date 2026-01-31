# ComfyUI Download Manager

A React app for managing model downloads inside a RunPod ComfyUI container. Your external Docker build copies this repo in; you install deps, build the client, and run the app from the **repo root**. The server serves the React UI and runs downloads via `wget` (Civitai Bearer token when provided). No `scripts` or `manage-files` folder.

## Test locally

From the repo root:

```bash
npm install
npm run build
npm start
```

Then open **http://localhost:3000**. The UI is served by the same server; downloads go to `MODEL_DIR` (default `/ComfyUI/models`). To save to a local folder instead, run:

```bash
MODEL_DIR=./downloads npm start
```

You need `wget` installed for downloads to work.

## Run from root (Docker / RunPod)

Your Docker build can do the same after copying this repo:

```dockerfile
COPY comfy-download-manager /workspace/comfy-download-manager
WORKDIR /workspace/comfy-download-manager
RUN npm install && npm run build
# In your startup script: cd /workspace/comfy-download-manager && node server.js &
```

## Ports

| Service            | Port  |
|--------------------|-------|
| Download Manager   | 3000  |

Expose port 3000 in RunPod so the UI is reachable (e.g. `https://<pod-id>-3000.proxy.runpod.net`).

## Layout

- **Root** – `package.json`, `server.js` (Node API + serves `client/dist`), `client/` (Vite React app).
- **`npm start`** – runs `node server.js`; serve the built React app and handle `/api/download` and `/api/status`.
- Downloads go to `MODEL_DIR/<folder>/<filename>` (default `MODEL_DIR` is `/ComfyUI/models`). The server uses `wget`; for Civitai URLs with a token it adds `Authorization: Bearer <token>`.

## UI Features

- **Add to Queue** – Paste a URL (or multiple in bulk mode), select folder, add to queue. Items are saved in localStorage and persist across page refreshes.
- **Bulk mode** – Toggle to paste multiple URLs at once (one per line).
- **Download Queue** – See all queued items with status (pending, downloading, done, error). Edit filename/folder before downloading.
- **Download all** – Start downloading all pending items sequentially.
- **Civitai token** – Set once in Settings; saved in localStorage. Used automatically for civitai.com URLs.
- **Folders** – `checkpoints`, `loras`, `embeddings`, `controlnet`, `vae`, `unet`, `diffusion_models`, `text_encoders`.

## Dev

- **Backend**: `npm start` (port 3000).
- **Frontend**: `cd client && npm install && npm run dev` (Vite with proxy to `/api`).

## Environment

| Variable    | Default           | Description        |
|------------|-------------------|--------------------|
| `PORT`     | `3000`            | HTTP port          |
| `HOST`     | `0.0.0.0`         | Bind address       |
| `MODEL_DIR`| `/ComfyUI/models`| ComfyUI models base|
