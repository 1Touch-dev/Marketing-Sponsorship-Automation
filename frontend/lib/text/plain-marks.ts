/** Model text sometimes carries markdown marks (**bold**, __x__). A page that shows plain paragraphs must not show them. */
export function withoutMarkdownMarks(text: string): string {
  return text.replace(/\*\*(.+?)\*\*/gs, "$1").replace(/__(.+?)__/gs, "$1").replace(/\*\*|__/g, "");
}
