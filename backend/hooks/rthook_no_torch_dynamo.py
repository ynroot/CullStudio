"""PyInstaller runtime hook (Windows only): stub torch._dynamo.

CullStudio never uses torch.compile. On Windows packaged builds,
importing torch._dynamo (via open_clip) crashes inside
torch._numpy._ufuncs with NameError, killing Scene AI (basic mode),
even on patched Python 3.12.10. Stubbing prevents that import chain.
Mac packaged builds pass without this hook and do not ship it.
"""
import os
import sys
import types

os.environ["TORCH_COMPILE_DISABLE"] = "1"
os.environ["TORCHDYNAMO_DISABLE"] = "1"


class _NoOp:
    def __call__(self, *args, **kwargs):
        if len(args) == 1 and callable(args[0]) and not kwargs:
            return args[0]
        return self

    def __getattr__(self, name):
        return self

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def __bool__(self):
        return False


class _StubModule(types.ModuleType):
    def __getattr__(self, name):
        return _NoOp()


def _make_stub(name):
    module = _StubModule(name)
    module.__path__ = []
    module.optimize = _NoOp()
    module.disable = _NoOp()
    module.reset = _NoOp()
    module.is_compiling = lambda: False
    module.is_dynamo_compiling = lambda: False
    module.config = _NoOp()
    return module


_SUBMODULES = (
    "config", "eval_frame", "decorators", "utils", "exc",
    "variables", "guards", "convert_frame", "polyfills",
)

_stub = _make_stub("torch._dynamo")
sys.modules["torch._dynamo"] = _stub
for _sub in _SUBMODULES:
    _name = f"torch._dynamo.{_sub}"
    sys.modules[_name] = _make_stub(_name)
    setattr(_stub, _sub, sys.modules[_name])

_torch = sys.modules.get("torch")
if _torch is not None:
    _torch._dynamo = _stub
