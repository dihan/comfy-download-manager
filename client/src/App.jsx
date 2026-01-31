import { useState, useEffect, useCallback } from "react";
import "./App.css";

const FOLDERS = [
  "checkpoints",
  "loras",
  "embeddings",
  "controlnet",
  "vae",
  "unet",
  "diffusion_models",
  "text_encoders",
];

const STORAGE_KEY = "comfy-download-queue";
const TOKEN_KEY = "comfy-civitai-token";

function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function deriveFilename(url) {
  try {
    const u = new URL(url);
    const segs = u.pathname.split("/").filter(Boolean);
    return segs.length ? segs[segs.length - 1] : "download";
  } catch {
    return "download";
  }
}

export default function App() {
  const [queue, setQueue] = useState([]);
  const [urlInput, setUrlInput] = useState("");
  const [folder, setFolder] = useState("checkpoints");
  const [civitaiToken, setCivitaiToken] = useState("");
  const [showSettings, setShowSettings] = useState(false);
  const [downloading, setDownloading] = useState(null);
  const [bulkMode, setBulkMode] = useState(false);

  // Load from localStorage
  useEffect(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        setQueue(parsed.map((item) => ({ ...item, status: item.status === "downloading" ? "pending" : item.status })));
      } catch {}
    }
    const token = localStorage.getItem(TOKEN_KEY);
    if (token) setCivitaiToken(token);
  }, []);

  // Save queue to localStorage
  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(queue));
  }, [queue]);

  // Save token
  useEffect(() => {
    if (civitaiToken) {
      localStorage.setItem(TOKEN_KEY, civitaiToken);
    } else {
      localStorage.removeItem(TOKEN_KEY);
    }
  }, [civitaiToken]);

  const addToQueue = useCallback(() => {
    const urls = bulkMode
      ? urlInput.split("\n").map((u) => u.trim()).filter(Boolean)
      : [urlInput.trim()].filter(Boolean);

    if (urls.length === 0) return;

    const newItems = urls.map((url) => ({
      id: generateId(),
      url,
      folder,
      filename: deriveFilename(url),
      status: "pending",
      error: null,
    }));

    setQueue((prev) => [...prev, ...newItems]);
    setUrlInput("");
  }, [urlInput, folder, bulkMode]);

  const removeFromQueue = useCallback((id) => {
    setQueue((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const updateItem = useCallback((id, updates) => {
    setQueue((prev) => prev.map((item) => (item.id === id ? { ...item, ...updates } : item)));
  }, []);

  const clearCompleted = useCallback(() => {
    setQueue((prev) => prev.filter((item) => item.status !== "done"));
  }, []);

  const clearAll = useCallback(() => {
    setQueue([]);
  }, []);

  const downloadItem = useCallback(
    async (item) => {
      if (downloading) return;
      setDownloading(item.id);
      updateItem(item.id, { status: "downloading", error: null });

      try {
        const res = await fetch("/api/download", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            url: item.url,
            civitaiToken: civitaiToken || undefined,
            folder: item.folder,
            filename: item.filename,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          updateItem(item.id, { status: "error", error: data.error || "Failed" });
        } else {
          // Poll status until done
          await pollUntilDone(item.id);
        }
      } catch (err) {
        updateItem(item.id, { status: "error", error: err.message });
      } finally {
        setDownloading(null);
      }
    },
    [downloading, civitaiToken, updateItem]
  );

  const pollUntilDone = async (itemId) => {
    const maxAttempts = 600; // 10 minutes max
    for (let i = 0; i < maxAttempts; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      try {
        const res = await fetch("/api/status");
        const data = await res.json();
        if (data.state === "idle") {
          if (data.message?.includes("successfully")) {
            updateItem(itemId, { status: "done", error: null });
          } else {
            updateItem(itemId, { status: "done", error: null });
          }
          return;
        } else if (data.state === "error") {
          updateItem(itemId, { status: "error", error: data.message });
          return;
        }
      } catch {}
    }
    updateItem(itemId, { status: "error", error: "Timeout" });
  };

  const downloadAll = useCallback(async () => {
    const pending = queue.filter((item) => item.status === "pending" || item.status === "error");
    for (const item of pending) {
      await downloadItem(item);
    }
  }, [queue, downloadItem]);

  const pendingCount = queue.filter((item) => item.status === "pending").length;
  const doneCount = queue.filter((item) => item.status === "done").length;

  return (
    <div className="app">
      <header className="header">
        <div className="header-row">
          <div>
            <h1 className="title">ComfyUI Download Manager</h1>
            <p className="subtitle">Queue and download models to your ComfyUI folder</p>
          </div>
          <button
            className="btn btn-icon"
            onClick={() => setShowSettings(!showSettings)}
            title="Settings"
          >
            <SettingsIcon />
          </button>
        </div>
      </header>

      {showSettings && (
        <div className="panel settings-panel">
          <h2 className="panel-title">Settings</h2>
          <div className="form-row">
            <label className="label" htmlFor="token">
              Civitai API Token <span className="muted">(saved locally)</span>
            </label>
            <input
              id="token"
              type="password"
              className="input"
              placeholder="For private / gated models"
              value={civitaiToken}
              onChange={(e) => setCivitaiToken(e.target.value)}
            />
          </div>
        </div>
      )}

      <main className="main">
        {/* Add to Queue */}
        <div className="panel add-panel">
          <div className="add-header">
            <h2 className="panel-title">Add to Queue</h2>
            <label className="toggle-label">
              <input
                type="checkbox"
                checked={bulkMode}
                onChange={(e) => setBulkMode(e.target.checked)}
              />
              <span>Bulk mode</span>
            </label>
          </div>

          <div className="add-form">
            {bulkMode ? (
              <textarea
                className="input textarea"
                placeholder="Paste multiple URLs (one per line)"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                rows={4}
              />
            ) : (
              <input
                type="url"
                className="input"
                placeholder="Paste URL (Civitai, Hugging Face, direct link)"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && addToQueue()}
              />
            )}

            <div className="add-row">
              <select
                className="select"
                value={folder}
                onChange={(e) => setFolder(e.target.value)}
              >
                {FOLDERS.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
              <button className="btn btn-primary" onClick={addToQueue} disabled={!urlInput.trim()}>
                Add to queue
              </button>
            </div>
          </div>
        </div>

        {/* Download Queue */}
        <div className="panel queue-panel">
          <div className="queue-header">
            <h2 className="panel-title">
              Download Queue
              {queue.length > 0 && (
                <span className="queue-count">
                  {pendingCount} pending · {doneCount} done
                </span>
              )}
            </h2>
            <div className="queue-actions">
              {pendingCount > 0 && (
                <button
                  className="btn btn-primary"
                  onClick={downloadAll}
                  disabled={!!downloading}
                >
                  {downloading ? "Downloading…" : `Download all (${pendingCount})`}
                </button>
              )}
              {doneCount > 0 && (
                <button className="btn btn-secondary" onClick={clearCompleted}>
                  Clear done
                </button>
              )}
              {queue.length > 0 && (
                <button className="btn btn-ghost" onClick={clearAll}>
                  Clear all
                </button>
              )}
            </div>
          </div>

          {queue.length === 0 ? (
            <p className="empty-state">No items in queue. Add URLs above to get started.</p>
          ) : (
            <ul className="queue-list">
              {queue.map((item) => (
                <QueueItem
                  key={item.id}
                  item={item}
                  onDownload={() => downloadItem(item)}
                  onRemove={() => removeFromQueue(item.id)}
                  onUpdate={(updates) => updateItem(item.id, updates)}
                  isDownloading={downloading === item.id}
                  disabled={!!downloading && downloading !== item.id}
                />
              ))}
            </ul>
          )}
        </div>
      </main>

      <footer className="footer">
        <span>Runs alongside ComfyUI on port 3000</span>
      </footer>
    </div>
  );
}

function QueueItem({ item, onDownload, onRemove, onUpdate, isDownloading, disabled }) {
  const [editing, setEditing] = useState(false);
  const [filename, setFilename] = useState(item.filename);
  const [folder, setFolder] = useState(item.folder);

  const saveEdit = () => {
    onUpdate({ filename, folder });
    setEditing(false);
  };

  const statusColor = {
    pending: "status-pending",
    downloading: "status-downloading",
    done: "status-done",
    error: "status-error",
  };

  return (
    <li className={`queue-item ${statusColor[item.status]}`}>
      <div className="queue-item-main">
        <div className="queue-item-info">
          <span className={`status-dot ${statusColor[item.status]}`} />
          <div className="queue-item-details">
            {editing ? (
              <div className="edit-row">
                <input
                  type="text"
                  className="input input-sm"
                  value={filename}
                  onChange={(e) => setFilename(e.target.value)}
                  placeholder="Filename"
                />
                <select
                  className="select select-sm"
                  value={folder}
                  onChange={(e) => setFolder(e.target.value)}
                >
                  {FOLDERS.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
                <button className="btn btn-sm btn-primary" onClick={saveEdit}>
                  Save
                </button>
                <button className="btn btn-sm btn-ghost" onClick={() => setEditing(false)}>
                  Cancel
                </button>
              </div>
            ) : (
              <>
                <span className="queue-item-filename">{item.filename}</span>
                <span className="queue-item-folder">{item.folder}</span>
                <span className="queue-item-url" title={item.url}>
                  {item.url.length > 60 ? item.url.slice(0, 60) + "…" : item.url}
                </span>
              </>
            )}
            {item.error && <span className="queue-item-error">{item.error}</span>}
          </div>
        </div>

        {!editing && (
          <div className="queue-item-actions">
            {item.status === "pending" && (
              <>
                <button
                  className="btn btn-sm btn-primary"
                  onClick={onDownload}
                  disabled={disabled}
                >
                  Download
                </button>
                <button className="btn btn-sm btn-ghost" onClick={() => setEditing(true)}>
                  Edit
                </button>
              </>
            )}
            {item.status === "downloading" && (
              <span className="downloading-indicator">
                <Spinner /> Downloading…
              </span>
            )}
            {item.status === "error" && (
              <button
                className="btn btn-sm btn-primary"
                onClick={onDownload}
                disabled={disabled}
              >
                Retry
              </button>
            )}
            {item.status === "done" && <span className="done-check">✓ Done</span>}
            <button className="btn btn-sm btn-ghost btn-danger" onClick={onRemove}>
              Remove
            </button>
          </div>
        )}
      </div>
    </li>
  );
}

function SettingsIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <circle cx="12" cy="12" r="3" />
      <path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42" />
    </svg>
  );
}

function Spinner() {
  return (
    <svg className="spinner" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <circle cx="12" cy="12" r="10" opacity="0.25" />
      <path d="M12 2a10 10 0 0 1 10 10" strokeLinecap="round" />
    </svg>
  );
}
