import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import Dropzone from "@/components/Dropzone";

function imageFile(name = "photo.png", type = "image/png") {
  return new File([new Uint8Array([1, 2, 3])], name, { type });
}

describe("Dropzone", () => {
  it("hands a picked image to onFile", async () => {
    const onFile = vi.fn();
    const { container } = render(
      <Dropzone onFile={onFile} fileName={null} />
    );
    const input = container.querySelector(
      'input[type="file"]'
    ) as HTMLInputElement;
    const file = imageFile();
    await userEvent.upload(input, file);
    expect(onFile).toHaveBeenCalledTimes(1);
    expect(onFile.mock.calls[0][0].name).toBe("photo.png");
  });

  it("rejects a non-image drop with an inline error", async () => {
    const onFile = vi.fn();
    const { container } = render(
      <Dropzone onFile={onFile} fileName={null} />
    );
    const zone = container.querySelector('[role="button"]') as HTMLElement;
    const pdf = new File(["%PDF"], "notes.pdf", { type: "application/pdf" });
    fireEvent.drop(zone, { dataTransfer: { files: [pdf] } });
    expect(onFile).not.toHaveBeenCalled();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "isn't an image"
    );
  });

  it("rejects an image over the 20 MB limit before loading it", async () => {
    const onFile = vi.fn();
    const { container } = render(
      <Dropzone onFile={onFile} fileName={null} />
    );
    const zone = container.querySelector('[role="button"]') as HTMLElement;
    const big = imageFile("huge.png");
    Object.defineProperty(big, "size", { value: 50 * 1024 * 1024 });
    fireEvent.drop(zone, { dataTransfer: { files: [big] } });
    expect(onFile).not.toHaveBeenCalled();
    expect(await screen.findByRole("alert")).toHaveTextContent("the limit is 20.0 MB");
  });

  it("opens the file picker from the keyboard", async () => {
    const { container } = render(<Dropzone onFile={() => {}} fileName={null} />);
    const zone = container.querySelector('[role="button"]') as HTMLElement;
    const input = container.querySelector(
      'input[type="file"]'
    ) as HTMLInputElement;
    const click = vi.spyOn(input, "click").mockImplementation(() => {});
    zone.focus();
    await userEvent.keyboard("{Enter}");
    expect(click).toHaveBeenCalled();
  });

  it("shows the error passed by the page (e.g. too many pixels)", () => {
    render(
      <Dropzone
        onFile={() => {}}
        fileName={null}
        error="“x.png” is 48.0 megapixels — resize it to under 40 MP and try again."
      />
    );
    expect(screen.getByRole("alert")).toHaveTextContent("48.0 megapixels");
  });
});
