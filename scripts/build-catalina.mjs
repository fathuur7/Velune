import { spawnSync } from "node:child_process";

const env = { ...process.env, VELUNE_CATALINA: "1" };

function runStep(cmd, args) {
  const res =
    process.platform === "win32"
      ? spawnSync("cmd.exe", ["/c", cmd, ...args], { stdio: "inherit", env })
      : spawnSync(cmd, args, { stdio: "inherit", env });
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

runStep("npx", ["tsc"]);
runStep("npx", ["vite", "build"]);
