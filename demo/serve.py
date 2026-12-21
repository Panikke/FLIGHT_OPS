"""Run the built game and an isolated MongoDB on local-only ports."""

import argparse
import os
from pathlib import Path
import subprocess
import sys

from fastapi.staticfiles import StaticFiles
from pymongo import MongoClient
from pymongo.errors import AutoReconnect
import uvicorn

ROOT = Path(__file__).resolve().parents[1]
RUNTIME = ROOT / ".codex-runtime" / "first-recovery"
MONGO_URL = "mongodb://127.0.0.1:27028"


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("mongod", type=Path)
    args = parser.parse_args()

    build = RUNTIME / "site"
    if not (build / "index.html").is_file():
        raise SystemExit("The demo frontend is missing. Run demo/play.ps1 to build it.")

    data = RUNTIME / "demo-db"
    data.mkdir(parents=True, exist_ok=True)
    mongo = subprocess.Popen([
        str(args.mongod), "--bind_ip", "127.0.0.1", "--port", "27028",
        "--dbpath", str(data), "--logpath", str(RUNTIME / "demo-db.log"), "--logappend",
    ])
    client = MongoClient(MONGO_URL, serverSelectionTimeoutMS=8000)
    owns_database = False
    try:
        owns_database = client.admin.command("serverStatus").get("pid") == mongo.pid
        if not owns_database:
            raise SystemExit("The isolated MongoDB could not start. See demo-db.log.")

        os.environ["MONGO_URL"] = MONGO_URL
        os.environ["DB_NAME"] = "flight_ops_first_recovery"
        os.environ["ANTHROPIC_API_KEY"] = ""
        sys.path.insert(0, str(ROOT / "backend"))
        from server import app

        app.mount("/", StaticFiles(directory=build, html=True), name="demo")
        print("Play at http://127.0.0.1:3101. Keep this terminal open while you play.", flush=True)
        uvicorn.run(app, host="127.0.0.1", port=3101)
    finally:
        try:
            if mongo.poll() is None:
                if owns_database:
                    try:
                        client.admin.command("shutdown")
                    except AutoReconnect:
                        pass  # MongoDB closes the connection during shutdown.
                else:
                    mongo.terminate()
        finally:
            client.close()
            try:
                mongo.wait(timeout=5)
            except subprocess.TimeoutExpired:
                mongo.terminate()
                mongo.wait()


if __name__ == "__main__":
    main()
