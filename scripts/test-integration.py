"""Run API tests against disposable local services, independent of development data."""
from contextlib import contextmanager
from pathlib import Path
from tempfile import TemporaryDirectory
import os
import re
import secrets
import socket
import subprocess
import sys
import time
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
BACKEND = ROOT / "backend"
AI = ROOT / "ai-service"


def free_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return str(sock.getsockname()[1])


@contextmanager
def container(image, port, **variables):
    args = ["docker", "run", "--rm", "--detach", "--publish", f"127.0.0.1::{port}"]
    for name in variables:
        args.extend(["--env", name])
    cid = subprocess.check_output(args + [image], env={**os.environ, **variables}, text=True).strip()
    try:
        address = subprocess.check_output(["docker", "port", cid, str(port)], text=True)
        yield address.strip().split(":")[-1]
    finally:
        subprocess.run(["docker", "stop", "-t", "3", cid], check=True, stdout=subprocess.DEVNULL)


@contextmanager
def server(args, cwd, env, health, headers=None):
    process = subprocess.Popen(args, cwd=cwd, env=env, stdout=subprocess.DEVNULL)
    try:
        endpoint = urllib.request.Request(health, headers=headers or {})
        for _ in range(100):
            if process.poll() is not None:
                raise RuntimeError(f"Server in {cwd.name} exited early")
            try:
                with urllib.request.urlopen(endpoint, timeout=1) as response:
                    if response.status == 200:
                        break
            except OSError:
                time.sleep(0.15)
        else:
            raise RuntimeError(f"Server in {cwd.name} never became ready")
        yield
    finally:
        process.terminate()
        try:
            process.wait(timeout=6)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()


def run(home, pg, redis, password):
    ai_port = free_port()
    key = secrets.token_hex(32)
    bridge = Path(home) / ".fleetmind-ai"
    bridge.mkdir(mode=0o700)
    (bridge / "command-bridge.key").write_text(key)
    (bridge / "command-bridge.key").chmod(0o600)
    env = dict(PATH=os.environ["PATH"], HOME=home, NODE_ENV="test",
               DOTENV_CONFIG_PATH=os.devnull, DOTENV_CONFIG_QUIET="true", PYTHON_DOTENV_DISABLED="1",
               FLEETMIND_JWT_SECRET=secrets.token_hex(32), FLEETMIND_AI_PORT=ai_port,
               DATABASE_URL=f"postgresql://postgres:{password}@127.0.0.1:{pg}/postgres",
               REDIS_URL=f"redis://127.0.0.1:{redis}")
    prisma = ["node_modules/.bin/prisma", "migrate", "deploy"]
    for _ in range(30):
        result = subprocess.run(prisma, cwd=BACKEND, env=env, capture_output=True, text=True)
        if not result.returncode:
            break
        if not any(code in result.stderr + result.stdout for code in ("P1001", "P1017", "P1002")):
            break
        time.sleep(1)
    if result.returncode:
        raise RuntimeError(result.stderr.replace(password, "[redacted]"))
    failures = []
    with server([sys.executable, "-B", "-m", "uvicorn", "fleetmind_command:app",
                 "--port", ai_port, "--log-level", "warning"], AI, env,
                f"http://127.0.0.1:{ai_port}/health", {"Authorization": "Bearer " + key}):
        tests = sorted((BACKEND / "tests/integration").glob("*.test.js"))
        if not tests:
            raise RuntimeError("No API tests found")
        for test in tests:
            # Each server gets fresh rate-limit counters without disabling middleware.
            port = free_port()
            flag = re.search(r"process\.env\.(FLEETMIND_\w+_TEST)", test.read_text())[1]
            test_env = {**env, "PORT": port, "FLEETMIND_TEST_PORT": port, flag: "1"}
            with server(["node", "--import", "tsx", "src/server.js"], BACKEND, test_env,
                        f"http://127.0.0.1:{port}/api/v1/health"):
                result = subprocess.run(["node", "--import", "tsx", "--test", "--test-reporter=tap",
                                         str(test)], cwd=BACKEND, env=test_env, capture_output=True, text=True)
                if result.returncode or "# skipped 0" not in result.stdout:
                    failures.append(test.name)
                    print(result.stdout, result.stderr)
                else:
                    print("PASS", test.name, flush=True)
    if failures:
        raise SystemExit("Failed or skipped: " + ", ".join(failures))


if __name__ == "__main__":
    secret = secrets.token_hex(20)
    with TemporaryDirectory() as temp, container("postgres:17-alpine", 5432, POSTGRES_PASSWORD=secret) as db, container("redis:7-alpine", 6379) as cache:
        run(temp, db, cache, secret)
