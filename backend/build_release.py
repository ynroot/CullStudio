from __future__ import annotations

import subprocess
import sys
from pathlib import Path


BACKEND_DIR = Path(__file__).resolve().parent
ROOT_DIR = BACKEND_DIR.parent


def main() -> None:
    command = [
        sys.executable,
        "-m",
        "PyInstaller",
        "--noconfirm",
        "--clean",
        "--onedir",
        "--name",
        "cullstudio-backend",
        "--distpath",
        str(BACKEND_DIR / "dist"),
        "--workpath",
        str(BACKEND_DIR / "build"),
        "--specpath",
        str(BACKEND_DIR / "build"),
        "--paths",
        str(BACKEND_DIR),
    ]
    for package in (
        "cv2",
        "mediapipe",
        "open_clip",
        "PIL",
        "rawpy",
        "torch",
        "torchvision",
        "uvicorn",
    ):
        command.extend(["--collect-all", package])
    if sys.platform == "win32":
        # Windows packaged torch._dynamo import crashes (NameError);
        # Mac packaged passes without the stub, keep it untouched.
        command.extend(
            [
                "--runtime-hook",
                str(BACKEND_DIR / "hooks" / "rthook_no_torch_dynamo.py"),
            ]
        )
    command.extend(
        [
            "--collect-submodules",
            "app",
            str(BACKEND_DIR / "release_entry.py"),
        ]
    )
    subprocess.run(command, cwd=ROOT_DIR, check=True)


if __name__ == "__main__":
    main()
