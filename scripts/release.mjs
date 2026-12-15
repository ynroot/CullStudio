import { spawnSync } from "node:child_process";

const target = process.argv[2];
const expectedPlatforms = {
  mac: "darwin",
  win: "win32",
  linux: "linux",
};

if (!Object.hasOwn(expectedPlatforms, target)) {
  throw new Error("Usage: node scripts/release.mjs <mac|win|linux>");
}
if (process.platform !== expectedPlatforms[target]) {
  throw new Error(
    `Build the ${target} release on ${expectedPlatforms[target]}; native Python dependencies cannot be cross-compiled.`,
  );
}

for (const command of [
  ["npm", ["run", "build:backend"]],
  ["npm", ["run", "build"]],
  ["npx", ["electron-builder", `--${target}`]],
]) {
  const result = spawnSync(command[0], command[1], {
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
