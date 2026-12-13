import { copyFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const packageEntry = fileURLToPath(import.meta.resolve("maplibre-gl"));
const packageDirectory = dirname(packageEntry);
const publicDirectory = join(process.cwd(), "public");

await mkdir(publicDirectory, { recursive: true });
await copyFile(join(packageDirectory, "maplibre-gl-worker.mjs"), join(publicDirectory, "maplibre-gl-worker.mjs"));
