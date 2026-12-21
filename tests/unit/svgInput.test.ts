import { describe, expect, it } from "vitest";
import { readSvgSize } from "@/lib/svgInput";

describe("readSvgSize", () => {
  it("reads width and height attributes, including units", () => {
    expect(readSvgSize('<svg width="120" height="80"></svg>')).toEqual({
      width: 120,
      height: 80,
    });
    expect(
      readSvgSize('<svg width="25.4mm" height="12.7mm" viewBox="0 0 10 5"/>')
    ).toEqual({ width: 96, height: 48 });
    expect(readSvgSize("<svg width='2in' height='1in'>")).toEqual({
      width: 192,
      height: 96,
    });
  });

  it("falls back to the viewBox when width/height are missing or percentages", () => {
    expect(readSvgSize('<svg viewBox="0 0 300 150"></svg>')).toEqual({
      width: 300,
      height: 150,
    });
    expect(
      readSvgSize('<svg width="100%" height="100%" viewBox="10 -5 40 20"></svg>')
    ).toEqual({ width: 40, height: 20 });
  });

  it("uses a single dimension as a square and rejects unusable documents", () => {
    expect(readSvgSize('<svg width="64" height="100%">')).toEqual({
      width: 64,
      height: 64,
    });
    expect(readSvgSize("<svg></svg>")).toBeNull();
    expect(readSvgSize('<svg viewBox="0 0 0 0"></svg>')).toBeNull();
    expect(readSvgSize("not an svg")).toBeNull();
    expect(readSvgSize('<svg width="0" height="0">')).toBeNull();
  });

  it("handles a namespaced / attributed opening tag", () => {
    const svg = `<?xml version="1.0"?>
      <svg xmlns="http://www.w3.org/2000/svg" data-name="x"
           viewBox="0,0,512,256" width="512px" height="256px">
        <rect width="512" height="256"/>
      </svg>`;
    expect(readSvgSize(svg)).toEqual({ width: 512, height: 256 });
  });
});
