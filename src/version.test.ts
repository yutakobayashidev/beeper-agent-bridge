import { expect, test } from "vite-plus/test";
import { bridgeName } from "./version";

test("exposes the package name", () => {
  expect(bridgeName).toBe("beeper-agent-bridge");
});
