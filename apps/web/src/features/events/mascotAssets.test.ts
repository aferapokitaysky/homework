import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

type Sprite = { name: string; src: string; width: number; height: number };
type Manifest = { atlases: { id: string; source: string; sprites: Sprite[] }[] };

const publicDirectory = resolve(process.cwd(), "public");
const manifest = JSON.parse(readFileSync(resolve(publicDirectory, "brand/mascots/cutouts/manifest.json"), "utf8")) as Manifest;

describe("вырезки маскотов", () => {
  it("содержит рисунки всех четырёх атласов", () => {
    expect(manifest.atlases.map(atlas => atlas.id)).toEqual(["01", "02", "03", "04"]);
    for (const atlas of manifest.atlases) expect(atlas.sprites.length).toBeGreaterThan(0);
  });

  it("сохраняет размеры и прозрачный формат каждого PNG", () => {
    for (const atlas of manifest.atlases) {
      for (const sprite of atlas.sprites) {
        const png = readFileSync(resolve(publicDirectory, `.${sprite.src}`));
        expect(png.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
        expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([sprite.width, sprite.height]);
        expect(png[25]).toBe(6);
      }
    }
  });
});
