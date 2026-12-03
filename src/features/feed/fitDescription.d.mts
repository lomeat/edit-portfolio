export function fitDescription(
  text: string,
  countLines: (prefix: string, withSuffix: boolean) => number,
): { text: string; truncated: boolean };
