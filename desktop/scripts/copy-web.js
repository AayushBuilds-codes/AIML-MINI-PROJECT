const fs = require("fs");
const path = require("path");

const src = path.resolve(__dirname, "..", "..", "frontend", "out");
const dest = path.resolve(__dirname, "..", "renderer");

if (!fs.existsSync(src)) {
  console.error(`Missing frontend static export at ${src}. Run "npm run build" inside frontend/ first.`);
  process.exit(1);
}

fs.rmSync(dest, { recursive: true, force: true });
fs.cpSync(src, dest, { recursive: true });
console.log(`Synced static frontend bundle from ${src} -> ${dest}`);
