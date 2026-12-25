from __future__ import annotations

import logging
import logging.handlers
import multiprocessing
import os
import sys

os.environ["TORCH_COMPILE_DISABLE"] = "1"
os.environ["TORCHDYNAMO_DISABLE"] = "1"

import uvicorn

from app import config
from app.main import app


def _configure_logging() -> None:
    """Persist backend logs locally so packaged failures are diagnosable.

    GUI-launched Electron does not persist backend stderr anywhere a
    user can retrieve. Rotating file under the private data dir,
    bounded size, never blocks startup on failure.
    """
    handlers: list[logging.Handler] = [logging.StreamHandler()]
    try:
        config.DATA_DIR.mkdir(parents=True, exist_ok=True)
        handlers.append(
            logging.handlers.RotatingFileHandler(
                config.DATA_DIR / "backend.log",
                maxBytes=1_000_000,
                backupCount=2,
                encoding="utf-8",
            )
        )
    except OSError:
        pass
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
        handlers=handlers,
    )



if __name__ == "__main__":
    multiprocessing.freeze_support()
    _configure_logging()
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
