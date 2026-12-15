import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const backend = path.join(root, "backend");
const venvPython =
  process.platform === "win32"
    ? path.join(backend, ".venv", "Scripts", "python.exe")
    : path.join(backend, ".venv", "bin", "python");

const candidates = [];
if (process.env.PYTHON) candidates.push([process.env.PYTHON, []]);
candidates.push([venvPython, []]);
if (process.platform === "win32") {
  candidates.push(["py", ["-3"]], ["python", []]);
} else {
  candidates.push(["python3", []], ["python", []]);
}

for (const [executable, prefixArgs] of candidates) {
  const result = spawnSync(
    executable,
    [...prefixArgs, path.join(backend, "build_release.py")],
    { cwd: root, stdio: "inherit" },
  );
  if (result.error?.code === "ENOENT") continue;
  if (result.error) throw result.error;
  process.exit(result.status ?? 1);
}

throw new Error(
  "Python was not found. Set the PYTHON environment variable or install Python 3.",
);
