/** Registry sentences mark code with backticks; on screen that is code, not punctuation. */
export function InlineCode({ text }: { text: string }) {
  return text.split(/`([^`]+)`/).map((part, index) =>
    // Odd pieces sit between two backticks; a sentence never reorders its pieces.
    // biome-ignore lint/suspicious/noArrayIndexKey: fixed sequence
    index % 2 === 1 ? <code key={index}>{part}</code> : part
  );
}
