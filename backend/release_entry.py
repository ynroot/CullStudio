from __future__ import annotations

import multiprocessing
import os
import sys

os.environ["TORCH_COMPILE_DISABLE"] = "1"
os.environ["TORCHDYNAMO_DISABLE"] = "1"

import uvicorn

from app.main import app


if __name__ == "__main__":
    multiprocessing.freeze_support()
    if not os.environ.get("CULLSTUDIO_API_TOKEN") and os.environ.get(
        "CULLSTUDIO_DEV_NO_AUTH"
    ) != "1":
        # Fail closed: the packaged backend must never serve an
        # unauthenticated API on localhost.
        print(
            "Refusing to start: CULLSTUDIO_API_TOKEN is not set. "
            "Launch CullStudio from the app, or set "
            "CULLSTUDIO_DEV_NO_AUTH=1 for local development only.",
            file=sys.stderr,
        )
        raise SystemExit(2)
    uvicorn.run(app, host="127.0.0.1", port=8765, log_level="info")
