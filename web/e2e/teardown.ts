import { execFileSync } from "node:child_process";

/** The tests' own tusd doesn't stop with the process that started it. */
export default function teardown() {
  execFileSync("docker", ["compose", "-f", "../deploy/docker-compose.e2e.yml", "down"], {
    env: { ...process.env, HOOK_SECRET: "unused" },
    stdio: "ignore",
  });
}
