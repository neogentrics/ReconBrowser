// Linux builds: a Fedora .rpm beside the .deb, and an AppImage that needs no libfuse2 installed by hand.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = path.join(import.meta.dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("the Linux build makes an AppImage with the static runtime, a .deb and an .rpm, and the release uploads them", () => {
  const { build, homepage } = JSON.parse(read("package.json"));
  assert.deepEqual(build.linux.target, ["AppImage", "deb", "rpm"]);
  assert.match(build.toolsets.appimage, /^1\./, "the old runtime needs libfuse2 on the system");
  assert.ok(homepage, "the .deb and .rpm are refused without one");
  const release = read(".github/workflows/release.yml");
  assert.match(release, /release\/\*\.rpm/);
  assert.match(release, /apt-get install -y rpm/);
});

test("the script the release runs asks for every Linux target (naming targets overrides the list above)", () => {
  const { build, scripts } = JSON.parse(read("package.json"));
  assert.ok(scripts["dist:linux"].includes("--linux " + build.linux.target.join(" ") + " "), scripts["dist:linux"]);
});
