#!/usr/bin/env python3
"""
accelerator-node-agent - Hardware Telemetry & Strata Engine Manager
Target: accelerator-llm (i5-13500 / 64GB DDR5 / RTX 3090 24GB / 2TB Samsung NVMe)
Legacy compatibility only. Default loopback binding; control requires a private
token and should be reached through the TypeScript node admission bridge.
"""

import glob
import hmac
import http.client
import json
import os
import shutil
import subprocess
import sys
import threading
import time
from http.server import HTTPServer, BaseHTTPRequestHandler
from pathlib import Path
from urllib.parse import urlsplit

PORT = int(os.environ.get("ACCELERATOR_NODE_PORT") or os.environ.get("YED1Z_LIFECYCLE_PORT") or "8090")
BIND = os.environ.get("ACCELERATOR_NODE_BIND") or os.environ.get("YED1Z_NODE_BIND") or "127.0.0.1"
STRATA_PORT = 8080
STRATA_REPO = Path(os.environ.get("YED1Z_ACCELERATOR_ROOT", "/opt/accelerator"))
STRATA_VENV = STRATA_REPO / ".venv" / "bin" / "python"
STRATA_SERVER = STRATA_REPO / "serve" / "server.py"
STRATA_ACTIVE_CONFIG = STRATA_REPO / "strata-active.json"

STATE_LOCK = threading.Lock()
ENGINE_PROCESS: subprocess.Popen | None = None
ACTIVE_MODEL_NAME = "none"

def get_hwmon(name: str) -> str | None:
    for h in glob.glob("/sys/class/hwmon/hwmon*"):
        try:
            with open(os.path.join(h, "name")) as f:
                if name in f.read():
                    return h
        except Exception:
            pass
    return None

def read_float(path: str, div: float = 1.0, default: float = 0.0) -> float:
    try:
        with open(path) as f:
            return round(float(f.read().strip()) / div, 1)
    except Exception:
        return default

def get_hardware_telemetry() -> dict:
    coretemp = get_hwmon("coretemp")
    nvme = get_hwmon("nvme")

    # CPU Temp
    cpu_c = 42.0
    if coretemp:
        inputs = glob.glob(f"{coretemp}/temp*_input")
        temps = [read_float(p, 1000.0) for p in inputs if read_float(p, 1000.0) > 0]
        if temps:
            cpu_c = round(max(temps), 1)

    # NVMe Temp
    nvme_c = read_float(f"{nvme}/temp1_input", 1000.0, 35.0) if nvme else 35.0

    # GPU Telemetry via nvidia-smi
    gpu = {
        "name": "NVIDIA GeForce RTX 3090",
        "temp_c": 45.0,
        "load_pct": 0,
        "mem_used_mib": 0,
        "mem_total_mib": 24576,
        "power_w": 15.0,
        "fan_pct": 40,
        "sclk_mhz": 210,
        "arch": "GA102 / Ampere 24GB"
    }
    try:
        cmd = [
            "nvidia-smi",
            "--query-gpu=temperature.gpu,utilization.gpu,memory.used,memory.total,power.draw,fan.speed,clocks.current.sm,name",
            "--format=csv,noheader,nounits"
        ]
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=2)
        if res.returncode == 0:
            parts = [p.strip() for p in res.stdout.strip().split(",")]
            if len(parts) >= 8:
                gpu["temp_c"] = float(parts[0])
                gpu["load_pct"] = int(parts[1])
                gpu["mem_used_mib"] = int(parts[2])
                gpu["mem_total_mib"] = int(parts[3])
                gpu["power_w"] = float(parts[4])
                gpu["fan_pct"] = int(parts[5])
                gpu["sclk_mhz"] = int(parts[6])
                gpu["name"] = parts[7]
    except Exception:
        pass

    # RAM Telemetry
    mem_tot = 61.6
    mem_avail = 50.0
    try:
        with open("/proc/meminfo") as f:
            for line in f:
                if line.startswith("MemTotal:"):
                    mem_tot = round(int(line.split()[1]) / (1024 * 1024), 1)
                elif line.startswith("MemAvailable:"):
                    mem_avail = round(int(line.split()[1]) / (1024 * 1024), 1)
    except Exception:
        pass
    ram_used = round(mem_tot - mem_avail, 1)
    ram_pct = int(round((ram_used / mem_tot) * 100))

    # Disk Telemetry
    du = shutil.disk_usage("/")
    disk_tot = round(du.total / (1024**3), 1)
    disk_used = round(du.used / (1024**3), 1)
    disk_free = round(du.free / (1024**3), 1)
    disk_pct = int(round((du.used / du.total) * 100))

    alert = "healthy"
    if cpu_c >= 95 or gpu["temp_c"] >= 88 or disk_pct >= 95:
        alert = "crit"
    elif cpu_c >= 85 or gpu["temp_c"] >= 78 or disk_pct >= 85:
        alert = "warn"

    return {
        "hostname": "accelerator-llm",
        "role": "CUDA MoE Accelerator (RTX 3090)",
        "ip": os.environ.get("YED1Z_ADVERTISED_IP", ""),
        "status": "online",
        "alert_level": alert,
        "temps": {
            "cpu_c": cpu_c,
            "gpu_c": gpu["temp_c"],
            "nvme_c": nvme_c
        },
        "gpu": {
            "name": gpu["name"],
            "load_pct": gpu["load_pct"],
            "sclk_mhz": gpu["sclk_mhz"],
            "power_w": gpu["power_w"],
            "vram_used_gb": round(gpu["mem_used_mib"] / 1024.0, 1),
            "vram_total_gb": round(gpu["mem_total_mib"] / 1024.0, 1),
            "fan_pct": gpu["fan_pct"],
            "arch": "GA102 / Ampere 24GB"
        },
        "cooling": {
            "gpu_fan_pct": gpu["fan_pct"],
            "profile": "Dual Axial Dynamic"
        },
        "cpu": {
            "model": "Intel Core i5-13500 (14C/20T)",
            "temp_c": cpu_c
        },
        "ram": {
            "used_gb": ram_used,
            "total_gb": mem_tot,
            "free_gb": mem_avail,
            "pct": ram_pct
        },
        "disk": {
            "used_gb": disk_used,
            "total_gb": disk_tot,
            "free_gb": disk_free,
            "pct": disk_pct
        }
    }


def is_strata_running() -> tuple[str, str, dict, int]:
    """Check if Strata / Maya server is alive on port 8080 or 8085."""
    for port in (8080, 8085):
        try:
            conn = http.client.HTTPConnection("127.0.0.1", port, timeout=1.5)
            conn.request("GET", "/v1/models")
            resp = conn.getresponse()
            data = resp.read().decode("utf-8", errors="ignore")
            conn.close()
            if resp.status == 200:
                parsed = json.loads(data)
                if "glm" in data.lower():
                    active = "glm-5.3-flash"
                elif "qwen" in data.lower():
                    active = "qwen3.8-flash-next-iq3_s"
                elif "deepseek" in data.lower():
                    active = "deepseek-v4.1-flash"
                else:
                    active = "custom"
                return "running", active, parsed, port
        except Exception:
            pass

    p1 = subprocess.run(["pgrep", "-f", "engine/strata"], capture_output=True)
    p2 = subprocess.run(["pgrep", "-f", "strata-dsv41"], capture_output=True)
    p3 = subprocess.run(["pgrep", "-f", "serve/server.py"], capture_output=True)
    p4 = subprocess.run(["pgrep", "-f", "project-maya"], capture_output=True)
    p5 = subprocess.run(["pgrep", "-f", "build/maya"], capture_output=True)
    p6 = subprocess.run(["pgrep", "-f", "maya.py"], capture_output=True)
    if any(p.returncode == 0 for p in (p1, p2, p3, p4, p5, p6)):
        return "starting", f"{ACTIVE_MODEL_NAME} (loading)", {}, 8080

    return "idle", "none", {}, 8080


def stop_strata_engine():
    global ENGINE_PROCESS, ACTIVE_MODEL_NAME
    subprocess.run(["pkill", "-f", "serve/server.py"], capture_output=True)
    subprocess.run(["pkill", "-f", "engine/strata"], capture_output=True)
    subprocess.run(["pkill", "-f", "strata-dsv41"], capture_output=True)
    subprocess.run(["pkill", "-f", "build/maya"], capture_output=True)
    subprocess.run(["pkill", "-f", "maya.py"], capture_output=True)
    if ENGINE_PROCESS:
        try:
            ENGINE_PROCESS.terminate()
            ENGINE_PROCESS.wait(timeout=3)
        except Exception:
            pass
        ENGINE_PROCESS = None
    ACTIVE_MODEL_NAME = "none"
    time.sleep(1)


def start_strata_engine(target_model: str) -> tuple[bool, str]:
    global ENGINE_PROCESS, ACTIVE_MODEL_NAME
    with STATE_LOCK:
        status, active_mod, _, active_port = is_strata_running()
        if status == "running" and target_model in active_mod:
            return True, f"Modello {target_model} già attivo su porta {active_port}"

        stop_strata_engine()

        config_path = None
        if target_model in ("qwen", "qwen38", "iq3_s"):
            config_path = STRATA_REPO / "strata-iq3_s-64gb.json"
            if not config_path.exists():
                config_path = STRATA_REPO / "strata-iq3_s-optimized.json"
            if not config_path.exists():
                config_path = STRATA_REPO / "strata-iq3_s.json"
            ACTIVE_MODEL_NAME = "qwen3.8-flash-next-iq3_s"
        elif target_model in ("deepseek", "deepseek41", "ds41", "iq2_xxs", "kirei"):
            kirei_cfg = Path("/opt/accelerator/config/profile.json")
            if kirei_cfg.exists():
                config_path = kirei_cfg
            else:
                for candidate in STRATA_REPO.glob("strata-*dsv41*.json"):
                    config_path = candidate
                    break
            if not config_path:
                for candidate in STRATA_REPO.glob("strata-*deepseek*.json"):
                    config_path = candidate
                    break
            ACTIVE_MODEL_NAME = "deepseek-v4.1-flash"
        elif target_model in ("glm", "glm5", "glm53", "glm-5.3", "glm-5.3-flash", "glm53-flash", "maya", "maya-xs"):
            maya_repo = Path("/opt/accelerator/alternate")
            maya_cfg = maya_repo / "maya-maya-xs-iq1_s.json"
            if not maya_cfg.exists():
                return False, f"Configurazione Maya GLM per '{target_model}' non trovata in {maya_repo}"

            ACTIVE_MODEL_NAME = "glm-5.3-flash"
            engine_port = STRATA_PORT
            cmd = [
                str(maya_repo / ".venv" / "bin" / "python"),
                str(maya_repo / "maya.py"),
                "--config", str(maya_cfg),
                "--port", str(engine_port),
                "--host", "127.0.0.1",
                "--plain",
            ]
            launch_env = dict(os.environ)
            launch_env["CUDA_VISIBLE_DEVICES"] = "0"
            log_file = open(str(maya_repo / "maya-service.log"), "a")
            ENGINE_PROCESS = subprocess.Popen(
                cmd,
                cwd=str(maya_repo),
                env=launch_env,
                stdout=log_file,
                stderr=log_file,
                start_new_session=True
            )
            return True, f"Avvio di {ACTIVE_MODEL_NAME} su Project Maya in corso (porta {engine_port})"

        if not config_path or not config_path.exists():
            return False, f"Configurazione per '{target_model}' non trovata in {STRATA_REPO}"

        # Copy to active config
        shutil.copy2(config_path, STRATA_ACTIVE_CONFIG)

        # Detect port from config
        engine_port = STRATA_PORT
        try:
            cfg_data = json.loads(config_path.read_text())
            engine_port = cfg_data.get("port", STRATA_PORT)
        except Exception:
            pass

        # Launch server.py binding on 0.0.0.0 in background
        cmd = [
            str(STRATA_VENV),
            str(STRATA_SERVER),
            "--engine", "strata",
            "--config", str(STRATA_ACTIVE_CONFIG),
            "--host", "127.0.0.1",
            "--port", str(engine_port),
        ]
        launch_env = dict(os.environ)
        if any(k in target_model for k in ("deepseek", "ds41", "kirei")):
            launch_env["DS4_STREAM"] = "1"
            launch_env["DS4_STREAM_WIN"] = "1"
            launch_env["DS4_LAND"] = "1"
            launch_env["DS4_STREAM_FORCE"] = "1"
            launch_env["OMP_NUM_THREADS"] = "6"
            launch_env["CUDA_VISIBLE_DEVICES"] = "0"
            cmd = ["taskset", "-c", "0-11"] + cmd

        log_file = open(STRATA_REPO / "strata-server.log", "a")
        ENGINE_PROCESS = subprocess.Popen(
            cmd,
            cwd=str(STRATA_REPO),
            env=launch_env,
            stdout=log_file,
            stderr=log_file,
            start_new_session=True
        )

        return True, f"Avvio di {ACTIVE_MODEL_NAME} su Strata in corso (caricamento asincrono su porta {engine_port})"


class NodeAgentHandler(BaseHTTPRequestHandler):
    # HTTPServer processes one connection at a time. Finish each response so another client can be served.
    protocol_version = "HTTP/1.0"

    def send_json(self, status: int, payload: dict):
        body = json.dumps(payload, ensure_ascii=False, indent=2).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Content-Length", str(len(body)))
        # The legacy server is synchronous. Do not let an idle keep-alive
        # connection monopolize it, especially after rejecting an unread body.
        self.send_header("Connection", "close")
        self.close_connection = True
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Connection", "close")
        self.close_connection = True
        self.end_headers()

    def do_GET(self):
        path = urlsplit(self.path).path
        if path in ("/telemetry", "/api/telemetry"):
            data = get_hardware_telemetry()
            state, active_mod, models_resp, active_port = is_strata_running()
            data["engine"] = {
                "name": "strata",
                "status": state,
                "active_model": active_mod if state != "idle" else None,
                "port": active_port,
                "models": models_resp.get("data", []) if models_resp else []
            }
            self.send_json(200, data)
            return

        if path in ("/health", "/api/health"):
            state, active_mod, _, active_port = is_strata_running()
            self.send_json(200, {
                "status": "healthy",
                "engine": "strata",
                "strata_state": state,
                "active_model": active_mod,
                "port": active_port
            })
            return

        if path in ("/models", "/v1/models"):
            state, _, models_resp, _ = is_strata_running()
            if state == "running" and models_resp:
                self.send_json(200, models_resp)
                return
            # Static list if idle
            self.send_json(200, {
                "object": "list",
                "data": [
                    {
                        "id": "qwen3.8-flash-next-iq3_s",
                        "object": "model",
                        "name": "Qwen 3.8 Flash Next IQ3_S (Strata RTX 3090 @ 100 tok/s)",
                        "status": "available",
                        "context_tokens": 131072
                    },
                    {
                        "id": "deepseek-v4.1-flash",
                        "object": "model",
                        "name": "DeepSeek V4.1 Flash Strata CUDA (RTX 3090 + MoE Resident)",
                        "status": "testing",
                        "context_tokens": 131072
                    },
                    {
                        "id": "glm-5.3-flash",
                        "object": "model",
                        "name": "GLM-5.3-Flash Maya-XS (RTX 3090 @ 32 tok/s · In-Memory 68GB)",
                        "status": "available",
                        "context_tokens": 131072
                    },
                    {
                        "id": "glm53-flash",
                        "object": "model",
                        "name": "GLM-5.3-Flash Maya-XS (Strix Cluster Gateway Alias)",
                        "status": "available",
                        "context_tokens": 131072
                    }
                ]
            })
            return

        self.send_json(404, {"error": "Not Found"})

    def do_POST(self):
        path = urlsplit(self.path).path
        if path not in ("/switch", "/api/switch", "/stop", "/api/stop"):
            self.send_json(404, {"error": "Not Found"})
            return
        token = os.environ.get("ACCELERATOR_NODE_CONTROL_TOKEN") or os.environ.get("YED1Z_LIFECYCLE_TOKEN", "")
        if len(token) < 24:
            self.send_json(503, {"error": "Node control is disabled until a private control token is configured."})
            return
        if not hmac.compare_digest(self.headers.get("Authorization", "").encode("utf-8"), ("Bearer " + token).encode("utf-8")):
            self.send_json(401, {"error": "Node control authorization required."})
            return
        try:
            content_len = int(self.headers.get("Content-Length", 0))
        except ValueError:
            self.send_json(400, {"error": "Invalid content length."})
            return
        if content_len < 0 or content_len > 32768:
            self.send_json(413, {"error": "Control request is too large."})
            return
        raw_body = self.rfile.read(content_len).decode("utf-8", errors="ignore") if content_len > 0 else "{}"
        try:
            body = json.loads(raw_body)
        except Exception:
            self.send_json(400, {"error": "Invalid JSON."})
            return
        if not isinstance(body, dict):
            self.send_json(400, {"error": "Expected an object."})
            return

        if path in ("/switch", "/api/switch"):
            target = body.get("model", "qwen")
            if not isinstance(target, str) or not target or len(target) > 100:
                self.send_json(400, {"error": "Invalid registered model."})
                return
            target = target.lower()
            ok, msg = start_strata_engine(target)
            self.send_json(200 if ok else 500, {"ok": ok, "message": msg, "target": target})
            return

        if path in ("/stop", "/api/stop"):
            stop_strata_engine()
            self.send_json(200, {"ok": True, "message": "Strata engine fermato"})
            return

        self.send_json(404, {"error": "Not Found"})

    def log_message(self, format, *args):
        # Keep logs clean
        pass


if __name__ == "__main__":
    is_probe = (len(sys.argv) > 1 and sys.argv[1] == "probe") or sys.argv[0].endswith("probe")
    if is_probe:
        data = get_hardware_telemetry()
        status, active_mod, _, active_port = is_strata_running()
        data["engine"] = {
            "name": "strata",
            "status": status,
            "active_model": active_mod if status != "idle" else None,
            "port": active_port
        }
        print(json.dumps(data, indent=2))
        sys.exit(0)

    server = HTTPServer((BIND, PORT), NodeAgentHandler)
    print(f"[ACCELERATOR-AGENT] In ascolto su {BIND}:{server.server_port}...", flush=True)
    server.serve_forever()
