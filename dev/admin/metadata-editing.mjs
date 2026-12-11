function sameAuthor(left, right) {
  return left.normalize('NFC').trim().toLocaleLowerCase('ru') === right.normalize('NFC').trim().toLocaleLowerCase('ru');
}

function normalizedName(value) {
  return value.normalize('NFC').toLocaleLowerCase('ru').replaceAll('ё', 'е').replace(/[^\p{L}\p{N}]/gu, '');
}

const transliteration = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ж: 'zh', з: 'z',
  и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p',
  р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch',
  ш: 'sh', щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
};

function romanizedName(value) {
  return Array.from(normalizedName(value), character => transliteration[character] ?? character).join('');
}

function editDistance(left, right) {
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let row = 1; row <= left.length; row += 1) {
    const current = [row];
    for (let column = 1; column <= right.length; column += 1) {
      current[column] = Math.min(
        current[column - 1] + 1,
        previous[column] + 1,
        previous[column - 1] + (left[row - 1] === right[column - 1] ? 0 : 1),
      );
    }
    previous = current;
  }
  return previous[right.length];
}

function replacementAuthor(author, remaining) {
  const name = normalizedName(author);
  if (!name) return null;
  const exact = remaining.filter(candidate => normalizedName(candidate) === name);
  if (exact.length) return exact.length === 1 ? exact[0] : null;
  const romanized = romanizedName(author);
  const transliterated = remaining.filter(candidate => romanizedName(candidate) === romanized);
  if (transliterated.length) return transliterated.length === 1 ? transliterated[0] : null;

  // A qualified author may fall back to their complete, unqualified base name.
  // The reverse direction is intentionally excluded: choosing a qualifier is guessing.
  const words = author.normalize('NFC').match(/[\p{L}\p{N}]+/gu) ?? [];
  if (words.length > 1 && Array.from(normalizedName(words[0])).length >= 4) {
    const base = romanizedName(words[0]);
    const bases = remaining.filter(candidate => romanizedName(candidate) === base);
    if (bases.length) return bases.length === 1 ? bases[0] : null;
  }
  const characters = Array.from(name);
  if (characters.length < 4) return null;
  const similar = remaining.filter(candidate => {
    const other = Array.from(normalizedName(candidate));
    const shortest = Math.min(characters.length, other.length);
    if (shortest < 4) return false;
    const distance = editDistance(characters, other);
    return distance <= (shortest >= 8 ? 2 : 1) && distance / Math.max(characters.length, other.length) <= .2;
  });
  // More than one plausible person is ambiguous, even if one spelling is closer.
  return similar.length === 1 ? similar[0] : null;
}

/** Remove an author and remap only their works, without changing the input draft. */
export function removeAuthor(portfolio, author) {
  const authors = portfolio.options.authors.filter(candidate => !sameAuthor(candidate, author));
  const replacement = replacementAuthor(author, authors);
  let affected = 0;
  const reels = portfolio.reels.map(reel => {
    if (!author.trim() || !reel.author || !sameAuthor(reel.author, author)) return reel;
    affected += 1;
    return { ...reel, author: replacement ?? '' };
  });
  return {
    portfolio: { ...portfolio, options: { ...portfolio.options, authors }, reels },
    replacement,
    affected,
  };
}
