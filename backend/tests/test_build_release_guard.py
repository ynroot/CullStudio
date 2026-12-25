import importlib.util
import sys
from pathlib import Path

_spec = importlib.util.spec_from_file_location(
    "build_release", Path(__file__).resolve().parents[1] / "build_release.py"
)
build_release = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(build_release)


class _Version(tuple):
    def __new__(cls, major, minor, micro, releaselevel="final"):
        self = super().__new__(cls, (major, minor, micro, releaselevel, 0))
        self.releaselevel = releaselevel
        return self


def test_rejects_known_bad():
    assert build_release._python_version_problem(_Version(3, 12, 0))
    assert build_release._python_version_problem(_Version(3, 10, 0))


def test_rejects_prerelease():
    assert build_release._python_version_problem(_Version(3, 13, 0, "beta"))


def test_accepts_patched_final():
    assert build_release._python_version_problem(_Version(3, 12, 7)) is None
    assert build_release._python_version_problem(_Version(3, 14, 1)) is None
    assert build_release._python_version_problem(sys.version_info) is None
