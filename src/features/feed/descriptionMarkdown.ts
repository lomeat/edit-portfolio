import { parser, RuleType } from 'markdown-to-jsx';
import type { MarkdownToJSX } from 'markdown-to-jsx';

export const descriptionMarkdownOptions = {
  disableParsingRawHTML: true,
  forceBlock: true,
};

function nodesToText(nodes: MarkdownToJSX.ASTNode[]): string {
  return nodes.map(nodeToText).join('');
}

function nodeToText(node: MarkdownToJSX.ASTNode): string {
  switch (node.type) {
    case RuleType.text:
    case RuleType.codeInline:
    case RuleType.footnoteReference:
      return node.text;
    case RuleType.codeBlock:
      return ` ${node.text} `;
    case RuleType.link:
    case RuleType.textFormatted:
      return nodesToText(node.children);
    case RuleType.heading:
    case RuleType.paragraph:
    case RuleType.blockQuote:
      return ` ${nodesToText(node.children)} `;
    case RuleType.unorderedList:
    case RuleType.orderedList:
      return ` ${node.items.map(nodesToText).join(' ')} `;
    case RuleType.table:
      return ` ${[node.header, ...node.cells].flat().map(nodesToText).join(' ')} `;
    case RuleType.image:
      return node.alt ?? '';
    case RuleType.breakLine:
    case RuleType.breakThematic:
      return ' ';
    default:
      return '';
  }
}

export function descriptionText(markdown: string): string {
  return nodesToText(parser(markdown, descriptionMarkdownOptions)).replace(/\s+/gu, ' ').trim();
}
