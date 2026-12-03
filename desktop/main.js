const http = require("http");
const fs = require("fs");
const path = require("path");
const { app, BrowserWindow, shell } = require("electron");

const RENDERER_DIR = path.join(__dirname, "renderer");
const ICON_PATH = path.join(__dirname, "build", process.platform === "win32" ? "icon.ico" : "icon.png");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

let staticServer = null;
let mainWindow = null;

function resolveStaticFile(urlPath) {
  const clean = decodeURIComponent((urlPath || "/").split("?")[0]);
  const safeRelative = path.normalize(clean).replace(/^(\.\.[/\\])+/, "");
  let target = path.join(RENDERER_DIR, safeRelative);

  if (fs.existsSync(target) && fs.statSync(target).isFile()) {
    return target;
  }
  if (fs.existsSync(`${target}.html`) && fs.statSync(`${target}.html`).isFile()) {
    return `${target}.html`;
  }
  const indexInDir = path.join(target, "index.html");
  if (fs.existsSync(indexInDir) && fs.statSync(indexInDir).isFile()) {
    return indexInDir;
  }
  return path.join(RENDERER_DIR, "index.html");
}

function startStaticServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      try {
        const filePath = resolveStaticFile(req.url || "/");
        const ext = path.extname(filePath).toLowerCase();
        res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
        fs.createReadStream(filePath).pipe(res);
      } catch (err) {
        res.writeHead(500);
        res.end(String(err));
      }
    });

    server.on("error", () => {
      // Fallback to any ephemeral local port if 45800 is busy
      server.listen(0, "127.0.0.1", () => resolve(server));
    });
    server.listen(45800, "127.0.0.1", () => resolve(server));
  });
}

function isAuthPopupUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    return (
      u.hostname === "accounts.google.com" ||
      u.hostname.endsWith(".firebaseapp.com") ||
      u.hostname.endsWith(".web.app") ||
      u.hostname === "localhost" ||
      u.hostname === "127.0.0.1"
    );
  } catch {
    return false;
  }
}

async function createWindow() {
  staticServer = await startStaticServer();
  const { port } = staticServer.address();
  const appUrl = `http://localhost:${port}/`;

  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    title: "DevSecOps",
    backgroundColor: "#0b1120",
    autoHideMenuBar: true,
    icon: ICON_PATH,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("vscode:") || !isAuthPopupUrl(url)) {
      shell.openExternal(url);
      return { action: "deny" };
    }
    return {
      action: "allow",
      overrideBrowserWindowOptions: {
        width: 520,
        height: 680,
        autoHideMenuBar: true,
        webPreferences: {
          contextIsolation: true,
          nodeIntegration: false,
        },
      },
    };
  });

  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (url.startsWith("vscode:")) {
      event.preventDefault();
      shell.openExternal(url);
    }
  });

  await mainWindow.loadURL(appUrl);
}

app.whenReady().then(createWindow);

app.on("window-all-closed", () => {
  if (staticServer) {
    staticServer.close();
    staticServer = null;
  }
  if (process.platform !== "darwin") {
    app.quit();
  }
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    void createWindow();
  }
});
