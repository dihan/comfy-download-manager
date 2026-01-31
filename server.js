#!/usr/bin/env node
/**
 * ComfyUI Download Manager API.
 * Serves React app and POST /api/download, GET /api/status.
 * Runs downloads via wget (Civitai Bearer token when provided).
 */

import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import { spawn } from "child_process";
import fs from "fs/promises";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || "0.0.0.0";
const MODEL_DIR = process.env.MODEL_DIR || "/ComfyUI/models";

const ALLOWED_FOLDERS = new Set([
  "checkpoints",
  "loras",
  "embeddings",
  "controlnet",
  "vae",
  "unet",
  "diffusion_models",
  "text_encoders",
]);

let lastStatus = { state: "idle", message: null, at: null };

const app = express();
app.use(express.json());

function sanitizeFilename(name) {
  return name.replace(/[^a-zA-Z0-9._-]/g, "_").replace(/\.{2,}/g, ".");
}

function deriveFilename(url) {
  try {
    const u = new URL(url);
    const segs = u.pathname.split("/").filter(Boolean);
    return segs.length ? sanitizeFilename(segs[segs.length - 1]) : "download";
  } catch {
    return "download";
  }
}

app.post("/api/download", async (req, res) => {
  const { url, civitaiToken, folder, filename: rawFilename } = req.body || {};
  if (!url || typeof url !== "string") {
    return res.status(400).json({ error: "url is required" });
  }
  if (!folder || !ALLOWED_FOLDERS.has(folder)) {
    return res.status(400).json({
      error: "folder must be one of: " + [...ALLOWED_FOLDERS].join(", "),
    });
  }
  let filename = typeof rawFilename === "string" && rawFilename.trim() ? rawFilename.trim() : deriveFilename(url);
  filename = sanitizeFilename(filename);
  if (!filename) filename = "download";

  const outDir = path.join(MODEL_DIR, folder);
  const outPath = path.join(outDir, filename);

  try {
    await fs.mkdir(outDir, { recursive: true });
  } catch (e) {
    lastStatus = { state: "error", message: "Could not create folder: " + e.message, at: new Date().toISOString() };
    return res.status(500).json({ error: lastStatus.message });
  }

  const isCivitai = url.includes("civitai.com");
  const token = civitaiToken && typeof civitaiToken === "string" ? civitaiToken.trim() : "";

  lastStatus = { state: "running", message: "Download started", at: new Date().toISOString() };

  const finalArgs = isCivitai && token
    ? ["--header", `Authorization: Bearer ${token}`, "-q", "--show-progress", "-O", outPath, url]
    : ["-q", "--show-progress", "-O", outPath, url];

  const child = spawn("wget", finalArgs, {
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stderr = "";
  child.stderr?.on("data", (d) => { stderr += d.toString(); });
  child.on("close", (code) => {
    if (code === 0) {
      lastStatus = { state: "idle", message: "Download finished successfully", at: new Date().toISOString() };
    } else {
      lastStatus = { state: "error", message: stderr || "wget exited with code " + code, at: new Date().toISOString() };
    }
  });

  res.json({ ok: true, message: "Download started" });
});

app.get("/api/status", (_req, res) => {
  res.json(lastStatus);
});

const staticDir = path.join(__dirname, "client", "dist");
app.use(express.static(staticDir));
app.get("*", (_req, res) => {
  res.sendFile(path.join(staticDir, "index.html"));
});

app.listen(PORT, HOST, () => {
  console.log("Download Manager listening on http://%s:%s", HOST, PORT);
});
