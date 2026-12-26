import { strToU8, zipSync } from "fflate";
import type { CiFile } from "@devdigest/shared";

export function buildZip(files: CiFile[]) {
  return zipSync(Object.fromEntries(files.map((f) => [f.path, strToU8(f.contents)])));
}

export function downloadZip(files: CiFile[], name: string): void {
  const url = URL.createObjectURL(new Blob([new Uint8Array(buildZip(files))], { type: "application/zip" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}
