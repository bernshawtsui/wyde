import GithubSlugger from "github-slugger";

function headingText(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";
  if (node instanceof HTMLImageElement) return node.alt;
  return Array.from(node.childNodes, headingText).join("");
}

/** Find targets inside this tab, including GitHub-style duplicate headings. */
export function scrollToDocumentHash(
  container: HTMLElement,
  hash: string
): boolean {
  let fragment: string;
  try {
    fragment = decodeURIComponent(hash.replace(/^#/, ""));
  } catch {
    return false;
  }

  if (!fragment) {
    container.scrollTop = 0;
    return true;
  }

  // rehype-sanitize prefixes HTML ids/names to prevent DOM clobbering.
  const explicit = Array.from(
    container.querySelectorAll<HTMLElement>("[id], a[name]")
  ).find((el) =>
    [el.id, el.getAttribute("name")].some(
      (id) => id === fragment || id === `user-content-${fragment}`
    )
  );
  if (explicit) {
    explicit.scrollIntoView({ block: "start", inline: "nearest" });
    return true;
  }

  const slugger = new GithubSlugger();
  for (const heading of container.querySelectorAll<HTMLElement>(
    "h1, h2, h3, h4, h5, h6"
  )) {
    const slug = slugger.slug(headingText(heading));
    if (slug === fragment || `user-content-${slug}` === fragment) {
      heading.scrollIntoView({ block: "start", inline: "nearest" });
      return true;
    }
  }

  if (fragment.toLowerCase() === "top") {
    container.scrollTop = 0;
    return true;
  }
  return false;
}
