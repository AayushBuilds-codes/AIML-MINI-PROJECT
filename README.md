# AIML-MINI-PROJECT

# Project 22:  A pipeline tool that reduces SAST alert noise by verifying exploitability and automatically generating code patches for legitimate CVEs. 🛡️⚡

[![Code Style](https://img.shields.io/badge/code%20style-standard-brightgreen.svg)](#)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](#)

## 📌 The Problem: Alert Fatigue & Patching Bottlenecks

Static Application Security Testing (SAST) tools (like SonarQube, Semgrep, and Bandit) are critical for secure software development, but they come with a massive operational cost: **Alert Fatigue**.

* **The Noise:** Up to 80% of SAST alerts are false positives or non-exploitable in the actual application context (e.g., a "vulnerable" function that is never reachable by user input).
* **The Fatigue:** Developers are overwhelmed by thousands of alerts per codebase, leading them to ignore security scans altogether.
* **The Bottleneck:** When legitimate vulnerabilities *are* found, security teams must manually write and test code patches for every CVE, severely slowing down release cycles.

## 🚀 Our Solution

Project 22 is an intelligent DevSecOps engine designed to sit between your SAST scanners and your developers. It does two things: **silences the noise** and **fixes the actual problems**.

### Key Features
* **Context-Aware Alert Filtering:** Analyzes the call graph and data flow to determine if a reported vulnerability is actually reachable and exploitable by external inputs.
* **Smart Noise Reduction:** Automatically suppresses false positives and low-priority alerts, surfacing only the critical, exploitable threats to developers.
* **Automated Code Patching:** Leverages [Insert Technology/LLM/Heuristics here] to automatically generate secure, contextual code patches for legitimate vulnerabilities.
* **CI/CD Integration:** Plugs directly into standard GitHub Actions / GitLab CI pipelines to provide continuous, frictionless security.




