const { contextBridge } = require("electron");

const apiUrl = process.env.DEVSECOPS_API_URL || "https://aiml-mini-project-ochre.vercel.app/api";

contextBridge.exposeInMainWorld("__DEVSECOPS_DESKTOP_API__", apiUrl);
contextBridge.exposeInMainWorld("__DEVSECOPS_IS_DESKTOP__", true);
