import { describe, expect, it } from "vitest";
import {
  checkFontFile,
  checkImageFile,
  checkImagePixels,
  checkImageType,
  MAX_FONT_BYTES,
  MAX_IMAGE_BYTES,
  MAX_IMAGE_PIXELS,
} from "@/lib/uploadGuard";

const file = (name: string, type: string, size: number) =>
  ({ name, type, size }) as unknown as File;

describe("uploadGuard", () => {
  it("accepts a normal image and rejects one over the size limit", () => {
    expect(checkImageFile(file("ok.png", "image/png", 1024))).toBeNull();
    const msg = checkImageFile(file("big.png", "image/png", MAX_IMAGE_BYTES + 1));
    expect(msg).toContain("big.png");
    expect(msg).toContain("20.0 MB");
  });

  it("rejects a non-image file type", () => {
    expect(checkImageType(file("notes.txt", "text/plain", 10))).toContain(
      "isn't an image"
    );
    expect(checkImageType(file("ok.webp", "image/webp", 10))).toBeNull();
  });

  it("rejects an unreadable, oversized or acceptable pixel count", () => {
    expect(
      checkImagePixels("x.png", { naturalWidth: 0, naturalHeight: 0 })
    ).toContain("Couldn’t read");
    const tooMany = checkImagePixels("huge.png", {
      naturalWidth: 8000,
      naturalHeight: 6000,
    });
    expect(tooMany).toContain("48.0 megapixels");
    expect(tooMany).toContain("40 MP");
    expect(
      checkImagePixels("fine.png", { naturalWidth: 4000, naturalHeight: 3000 })
    ).toBeNull();
    expect(MAX_IMAGE_PIXELS).toBe(40_000_000);
  });

  it("rejects an oversized font file", () => {
    expect(checkFontFile(file("ok.ttf", "font/ttf", 1024))).toBeNull();
    expect(checkFontFile(file("big.ttf", "font/ttf", MAX_FONT_BYTES + 1))).toContain(
      "5.0 MB"
    );
  });
});
