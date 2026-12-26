import sanitizeHtml from "sanitize-html"

/**
 * Broadcast HTML allowlist (Unit 27D, Part A).
 *
 * Applied on save (draft create/update, template save) — never re-authored
 * at dispatch. The literal {{salutation}} is plain text and survives.
 * Part B extends img[src] to allow cid: for inline images (Part A: excluded).
 */
const OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: [
    "p", "br", "strong", "b", "em", "i", "u", "s",
    "a", "ul", "ol", "li", "h2", "h3", "blockquote", "hr",
    "span", "div", "img",
  ],
  allowedAttributes: {
    a: ["href", "title", "target", "rel"],
    img: ["src", "alt", "width", "height", "cid"],
  },
  allowedSchemes: ["http", "https", "mailto"],
  allowedSchemesByTag: { img: ["http", "https", "cid"] },
  allowProtocolRelative: false,
}

export function sanitizeBroadcastHtml(html: string): string {
  return sanitizeHtml(html, OPTIONS)
}