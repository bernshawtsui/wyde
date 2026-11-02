import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { DocumentImage, ImageView } from "./ImageView";

vi.mock("@tauri-apps/api/core", () => ({
  convertFileSrc: vi.fn(
    (path: string) => `asset://localhost/${encodeURIComponent(path)}`
  ),
}));

describe("DocumentImage", () => {
  it("serves document-relative local images through the asset protocol", () => {
    render(
      <DocumentImage
        documentPath="/notes/readme.md"
        src="images/photo.png"
        alt="Photo"
        title="A photo"
        width={220}
      />
    );
    expect(convertFileSrc).toHaveBeenCalledWith("/notes/images/photo.png");
    expect(screen.getByRole("img", { name: "Photo" })).toHaveAttribute(
      "src",
      "asset://localhost/%2Fnotes%2Fimages%2Fphoto.png?wyde_revision=0"
    );
    expect(screen.getByRole("img", { name: "Photo" })).toHaveAttribute(
      "title",
      "A photo"
    );
    expect(screen.getByRole("img", { name: "Photo" })).toHaveAttribute(
      "width",
      "220"
    );
  });

  it("does not rewrite remote image URLs", () => {
    const src = "https://example.com/photo.png?v=1";
    render(
      <DocumentImage documentPath="/notes/readme.md" src={src} alt="Remote" />
    );
    expect(screen.getByRole("img", { name: "Remote" })).toHaveAttribute(
      "src",
      src
    );
  });

  it("keeps existing local query parameters and SVG fragments when refreshing", () => {
    render(
      <DocumentImage
        documentPath="/notes/readme.md"
        src="diagram.svg?v=1#overview"
        alt="Diagram"
        revision={2}
      />
    );
    expect(screen.getByRole("img", { name: "Diagram" })).toHaveAttribute(
      "src",
      "asset://localhost/%2Fnotes%2Fdiagram.svg?v=1&wyde_revision=2#overview"
    );
  });

  it("shows a readable fallback for missing images", () => {
    render(
      <DocumentImage
        documentPath="/notes/readme.md"
        src="missing.png"
        alt="Missing"
      />
    );
    fireEvent.error(screen.getByRole("img", { name: "Missing" }));
    expect(screen.getByText("Image could not be loaded.")).toBeInTheDocument();
  });

  it("retries after a disk refresh and resets a previous load error", () => {
    const props = {
      documentPath: "/notes/readme.md",
      src: "photo.png",
      alt: "Photo",
    };
    const { rerender } = render(<DocumentImage {...props} revision={0} />);
    fireEvent.error(screen.getByRole("img", { name: "Photo" }));
    rerender(<DocumentImage {...props} revision={1} />);
    expect(
      screen.queryByText("Image could not be loaded.")
    ).not.toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Photo" })).toHaveAttribute(
      "src",
      "asset://localhost/%2Fnotes%2Fphoto.png?wyde_revision=1"
    );
  });

  it("does not render an executable or non-image source", () => {
    const { container } = render(
      <DocumentImage
        documentPath="/notes/readme.md"
        src="javascript:alert(1)"
        alt="Unsafe"
      />
    );
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText("Image could not be loaded.")).toBeInTheDocument();
  });
});

describe("ImageView", () => {
  it("previews standalone images with special characters in their filenames", () => {
    render(<ImageView path="/notes/my #1 100%.png" />);
    expect(convertFileSrc).toHaveBeenCalledWith("/notes/my #1 100%.png");
    expect(screen.getByRole("img", { name: "my #1 100%.png" })).toHaveAttribute(
      "src",
      "asset://localhost/%2Fnotes%2Fmy%20%231%20100%25.png?wyde_revision=0"
    );
    expect(screen.getByText("my #1 100%.png")).toBeInTheDocument();
  });
});
