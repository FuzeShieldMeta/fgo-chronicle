import type { DefaultTreeAdapterMap } from "parse5";

export type HtmlNode = DefaultTreeAdapterMap["node"];

export const SKIPPED_HTML_ELEMENTS: ReadonlySet<string> = new Set([
  "script",
  "style",
  "template",
  "noscript",
]);

export function htmlAttribute(node: HtmlNode, name: string) {
  return "attrs" in node
    ? node.attrs.find((item) => item.name === name)?.value
    : undefined;
}

export function hasHtmlClass(node: HtmlNode, name: string) {
  return htmlAttribute(node, "class")?.split(/\s+/u).includes(name) ?? false;
}

export function walkHtmlNodes(
  root: HtmlNode,
  options: {
    maxNodes: number;
    limitError: string;
    includeSkippedElements?: boolean;
  },
) {
  const nodes: HtmlNode[] = [];
  const stack: HtmlNode[] = [root];
  while (stack.length) {
    const node = stack.pop()!;
    const isSkipped = SKIPPED_HTML_ELEMENTS.has(node.nodeName);
    if (isSkipped && !options.includeSkippedElements) continue;
    nodes.push(node);
    if (nodes.length > options.maxNodes) throw new Error(options.limitError);
    if (isSkipped) continue;
    if ("childNodes" in node) {
      for (let index = node.childNodes.length - 1; index >= 0; index--)
        stack.push(node.childNodes[index]!);
    }
  }
  return nodes;
}
