# run_app.py
import atexit
import os
import sys
import time
import socket
import subprocess
import webbrowser
import urllib.error
import urllib.request
from typing import Optional


def wait_for_url(
    url: str,
    timeout: int = 60,
    process: Optional[subprocess.Popen] = None,
):
    """Wait until a local app URL responds successfully or its process exits."""
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if process is not None and process.poll() is not None:
            return False
        try:
            with urllib.request.urlopen(url, timeout=2) as response:
                if response.status == 200:
                    return True
        except (urllib.error.URLError, TimeoutError, OSError):
            pass
        time.sleep(1)
    return False


def _can_bind(host: str, port: int) -> bool:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        if os.name == "nt" and hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        try:
            sock.bind((host, port))
            return True
        except OSError:
            return False


def find_available_port(preferred: int = 3000, max_offset: int = 20) -> int:
    """Bind-test preferred port (and nearby ports), falling back to an ephemeral port if occupied."""
    for port in range(preferred, preferred + max_offset):
        if _can_bind("127.0.0.1", port):
            return port
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as server:
        server.bind(("127.0.0.1", 0))
        return server.getsockname()[1]


def resolve_python_executable(root_dir: str, env: dict) -> str:
    venv_scripts_win = os.path.join(root_dir, "venv", "Scripts")
    venv_python_win = os.path.join(venv_scripts_win, "python.exe")
    venv_python_mac = os.path.join(root_dir, "venv", "bin", "python")

    for candidate, scripts_dir in [(venv_python_win, venv_scripts_win), (venv_python_mac, None)]:
        if os.path.exists(candidate):
            try:
                probe = subprocess.run([candidate, "--version"], capture_output=True, timeout=5)
                if probe.returncode == 0:
                    if scripts_dir:
                        env["PATH"] = scripts_dir + os.pathsep + env.get("PATH", "")
                    return candidate
            except Exception:
                pass
    return sys.executable


def _terminate_tree(proc: Optional[subprocess.Popen]):
    if proc is None or proc.poll() is not None:
        return
    try:
        if os.name == "nt":
            subprocess.run(
                ["taskkill", "/PID", str(proc.pid), "/T", "/F"],
                capture_output=True,
                timeout=5,
            )
        else:
            proc.terminate()
    except Exception:
        pass


def main():
    root_dir = os.path.dirname(os.path.abspath(__file__))
    backend_dir = os.path.join(root_dir, "backend")
    frontend_dir = os.path.join(root_dir, "frontend")

    backend_port = find_available_port(preferred=8000)
    frontend_port = find_available_port(preferred=3000)
    backend_url = f"http://127.0.0.1:{backend_port}"
    app_url = f"http://localhost:{frontend_port}"

    env = os.environ.copy()
    env["NEXT_PUBLIC_API_URL"] = backend_url
    python_exec = resolve_python_executable(root_dir, env)
    npm_cmd = "npm.cmd" if os.name == "nt" else "npm"

    print("====================================================")
    print("Starting Aura DevSecOps AI Engine (Full Stack)")
    print(f"Backend : {backend_url}")
    print(f"Frontend: {app_url}")
    print("====================================================")

    print(f"[1/2] Launching FastAPI Backend on {backend_url} ...")
    backend_proc = subprocess.Popen(
        [
            python_exec,
            "-m",
            "uvicorn",
            "main:app",
            "--host",
            "127.0.0.1",
            "--port",
            str(backend_port),
            "--reload",
        ],
        cwd=backend_dir,
        env=env,
    )

    print(f"[2/2] Launching Next.js Frontend on {app_url} ...")
    frontend_proc = subprocess.Popen(
        [
            npm_cmd,
            "run",
            "dev",
            "--",
            "--hostname",
            "localhost",
            "--port",
            str(frontend_port),
        ],
        cwd=frontend_dir,
        env=env,
    )

    atexit.register(_terminate_tree, backend_proc)
    atexit.register(_terminate_tree, frontend_proc)

    frontend_ready = wait_for_url(app_url, timeout=60, process=frontend_proc)
    if frontend_ready:
        print(f"Opening {app_url} in browser...")
        webbrowser.open_new_tab(app_url)
    else:
        print(f"Frontend did not become ready. Open {app_url} manually.")

    backend_ready = wait_for_url(f"{backend_url}/health/db", timeout=60, process=backend_proc)
    if backend_ready:
        print("Backend AI Engine is ready.")
    else:
        print("Backend did not become ready. Check its terminal logs.")

    try:
        while backend_proc.poll() is None and frontend_proc.poll() is None:
            time.sleep(1)
    except KeyboardInterrupt:
        print("\nShutting down servers...")
    finally:
        _terminate_tree(frontend_proc)
        _terminate_tree(backend_proc)


if __name__ == "__main__":
    main()
