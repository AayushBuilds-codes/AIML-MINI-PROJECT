# DevSecOps AI VS Code Extension

Connects VS Code directly to your DevSecOps security workspace (`vscode://devsecops-ai.devsecops-vscode/open`).

## Features
- **Scan Current File**: Runs AuraSAST + Bandit + your dynamically trained rules and highlights vulnerabilities inline with VS Code Diagnostics.
- **Generate & Apply Secure Fixes**: Automatically generates and validates patches via `POST /patches/fix-all` and updates your editor buffer.
- **Compare Old vs New Code**: Opens a native VS Code side-by-side diff (`vscode.diff`) between the vulnerable original code and the hardened code.
- **Train Model Dynamically**: Select any vulnerable snippet in VS Code, run **DevSecOps: Train Model Dynamically**, specify the pattern + secure replacement, and immediately update the live model (`POST /model/train`).

## Development & Install
```bash
cd vscode-extension
npm install
npm run compile
```
Press `F5` in VS Code to launch an Extension Development Host, or package with `npx @vscode/vsce package`.
