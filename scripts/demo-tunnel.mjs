// Opens a Cloudflare quick tunnel to the demo preview (npm run demo).
// Finds cloudflared even when the terminal's PATH predates its installation.
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

const target = process.env.DEMO_URL || "http://localhost:4173";

const candidates = ["cloudflared"];
if (process.platform === "win32") {
  for (const base of [process.env["ProgramFiles(x86)"], process.env.ProgramFiles]) {
    if (base) candidates.push(path.join(base, "cloudflared", "cloudflared.exe"));
  }
  if (process.env.LOCALAPPDATA) {
    candidates.push(path.join(process.env.LOCALAPPDATA, "Microsoft", "WinGet", "Links", "cloudflared.exe"));
  }
}

const bin = candidates.find((c) =>
  c === "cloudflared" ? !spawnSync(c, ["--version"], { stdio: "ignore" }).error : existsSync(c),
);

if (!bin) {
  console.error("cloudflared not found. Install it with: winget install Cloudflare.cloudflared");
  process.exit(1);
}

console.log(`Tunnel -> ${target}  (look for the https://*.trycloudflare.com link below)\n`);
const child = spawn(bin, ["tunnel", "--url", target], { stdio: "inherit" });
child.on("exit", (code) => process.exit(code ?? 0));
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => child.kill(sig));
