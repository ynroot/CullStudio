from __future__ import annotations

import subprocess
import sys
from pathlib import Path


BACKEND_DIR = Path(__file__).resolve().parent
ROOT_DIR = BACKEND_DIR.parent


_KNOWN_BAD_PYTHON = {(3, 10, 0), (3, 12, 0)}


def _python_version_problem(version_info) -> str | None:
    """Return why this interpreter must not build a release, or None.

    Python 3.12.0 has a code.replace() bug (gh-110543) that corrupts
    bytecode PyInstaller rewrites, causing bizarre NameErrors in the
    frozen bundle (e.g. torch._numpy._ufuncs). 3.10.0 is likewise
    documented by PyInstaller as unsupportable. Prerelease interpreters
    lag native-dependency support. Fail fast instead of silently
    shipping a broken packaged backend.
    """
    version = tuple(version_info[:3])
    if version in _KNOWN_BAD_PYTHON:
        return f"Python {'.'.join(map(str, version))} corrupts PyInstaller bytecode"
    if getattr(version_info, "releaselevel", "final") != "final":
        return "prerelease Python interpreters are not supported for release builds"
    return None


def _guard_python_version() -> None:
    problem = _python_version_problem(sys.version_info)
    if problem:
        raise SystemExit(
            f"Refusing to build: {problem}. Install a patched final Python "
            "(latest 3.12.x recommended), recreate the venv, reinstall "
            "dependencies, delete backend/dist, backend/build and release, "
            "then rebuild."
        )


def main() -> None:
    _guard_python_version()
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
