import express from "express";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = __dirname;

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = "0.0.0.0";

app.use(express.json({ limit: "10mb" }));

// SillyTavern host harness entry page
app.get("/", (_req, res) => {
    res.sendFile(path.join(ROOT, "host", "st-host.html"));
});

// SillyTavern core stub modules expected by extension relative imports
app.get("/scripts/st-runtime.js", (_req, res) => {
    res.sendFile(path.join(ROOT, "host", "st-stubs", "runtime.js"));
});
app.get("/scripts/extensions.js", (_req, res) => {
    res.sendFile(path.join(ROOT, "host", "st-stubs", "extensions.js"));
});
app.get("/script.js", (_req, res) => {
    res.sendFile(path.join(ROOT, "host", "st-stubs", "script.js"));
});
app.get("/scripts/macros/macro-system.js", (_req, res) => {
    res.sendFile(path.join(ROOT, "host", "st-stubs", "macro-system.js"));
});
app.get("/scripts/RossAscends-mods.js", (_req, res) => {
    res.sendFile(path.join(ROOT, "host", "st-stubs", "RossAscends-mods.js"));
});
app.get("/scripts/slash-commands/SlashCommandParser.js", (_req, res) => {
    res.sendFile(path.join(ROOT, "host", "st-stubs", "SlashCommandParser.js"));
});
app.get("/scripts/power-user.js", (_req, res) => {
    res.sendFile(path.join(ROOT, "host", "st-stubs", "power-user.js"));
});
app.get("/scripts/world-info.js", (_req, res) => {
    res.sendFile(path.join(ROOT, "host", "st-stubs", "world-info.js"));
});

// Local vendor assets (jQuery + FontAwesome)
app.get("/vendor/jquery.min.js", (_req, res) => {
    res.sendFile(path.join(ROOT, "node_modules", "jquery", "dist", "jquery.min.js"));
});
app.use("/vendor/fontawesome", express.static(path.join(ROOT, "node_modules", "@fortawesome", "fontawesome-free")));

// In-memory avatar file upload/delete stubs for util/avatars.js
const uploadedFiles = new Map();
app.post("/api/files/upload", (req, res) => {
    const name = String(req.body?.name || `avatar_${Date.now()}.png`).replace(/[^a-zA-Z0-9._-]/g, "_");
    const data = String(req.body?.data || "");
    const url = `/user/files/${name}`;
    uploadedFiles.set(url, data);
    res.json({ path: url });
});
app.post("/api/files/delete", (req, res) => {
    const filePath = String(req.body?.path || "");
    uploadedFiles.delete(filePath);
    res.json({ ok: true });
});
app.get("/user/files/:name", (req, res) => {
    const data = uploadedFiles.get(`/user/files/${req.params.name}`);
    if (!data) return res.status(404).end();
    const buf = Buffer.from(data, "base64");
    res.type("image/png").send(buf);
});

// Direct download endpoints for the packaged SillyTavern extension ZIP
const handleZipDownload = (_req, res) => {
    const zipPath = path.join(ROOT, "SAO-Game-Manager-Definitive-Edition.zip");
    res.download(zipPath, "SAO-Game-Manager-Definitive-Edition.zip", (err) => {
        if (err && !res.headersSent) {
            res.status(404).json({ error: "SAO-Game-Manager-Definitive-Edition.zip not found" });
        }
    });
};
app.get("/download/SAO-Game-Manager-Definitive-Edition.zip", handleZipDownload);
app.get("/SAO-Game-Manager-Definitive-Edition.zip", handleZipDownload);

// Mount the SillyTavern extension files at their expected extensionFolderPath
app.use(
    "/scripts/extensions/third-party/SAO-Game-Manager",
    express.static(ROOT, { index: false })
);

app.listen(PORT, HOST, () => {
    console.log(`ST Gamemaster server listening on http://${HOST}:${PORT}`);
});
