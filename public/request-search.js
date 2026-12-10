import { requestTextKey } from './request-text.js';

const stopWords = new Set(['mit', 'und', 'in', 'von', 'aus', 'der', 'die', 'das', 'ein', 'eine', 'dazu']);
const digits = /^\d+$/u;
const limit = 30;

function normalize(text) {
  return text.toLowerCase().replaceAll('ß', 'ss').normalize('NFKD').replace(/\p{M}+/gu, '')
    .replace(/(\d)(\p{L})/gu, '$1 $2').replace(/(\p{L})(\d)/gu, '$1 $2')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function tokens(phrase) {
  return phrase ? phrase.split(' ') : [];
}

function germanVariant(text) {
  return text.replace(/([aou])e/gu, '$1');
}

// Levenshtein with adjacent swaps, so typing "bolgonese" costs one edit.
function editDistance(a, b) {
  let older;
  let last = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(row[j - 1] + 1, last[j] + 1, last[j - 1] + Number(a[i - 1] !== b[j - 1]));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        row[j] = Math.min(row[j], older[j - 2] + 1);
      }
    }
    older = last;
    last = row;
  }
  return last[b.length];
}

function wordMatch(term, word, ingredient, distances) {
  if (term === word) return 1;
  if (digits.test(term)) return digits.test(word) && Number(term) === Number(word) ? 0.98 : 0;
  if (digits.test(word)) return 0;
  const folded = germanVariant(term);
  const variant = germanVariant(word);
  if (term.length >= 3 && folded === variant) return 0.97;
  if (word.startsWith(term) || (folded.length >= 3 && variant.startsWith(folded))) {
    return 0.8 + 0.13 * Math.min(1, term.length / word.length);
  }
  if (term.length >= 4 && word.includes(term)) return 0.75;
  if (term.length < (ingredient ? 5 : 4)) return 0;

  const key = term + ' ' + word;
  let distance = distances.get(key);
  if (distance === undefined) {
    // Scale tolerance with query length and keep matches in descriptions tighter.
    distance = Math.abs(term.length - word.length) <= 2 ? editDistance(term, word) : Infinity;
    distances.set(key, distance);
  }
  if (distance === 1) return 0.72;
  if (!ingredient && term.length >= 8 && distance === 2) return 0.60;
  return 0;
}

function indexOption(option) {
  const { item } = option;
  const name = normalize(option.text);
  const aliases = (item?.searchAliases ?? []).map(normalize);
  return {
    option, name, aliases,
    fields: [
      [tokens(name), 100],
      [[...new Set(aliases.flatMap(tokens))], 87],
      [[...new Set(tokens(normalize(item?.description ?? '')).filter((word) => !stopWords.has(word)))], 49, true],
      [item?.menuNumber ? [item.menuNumber] : [], 110],
    ],
  };
}

function score(entry, query, terms, distances) {
  const { option, name, aliases, fields } = entry;
  if (digits.test(query) && option.item?.menuNumber && Number(query) === Number(option.item.menuNumber)) {
    return query === option.item.menuNumber ? 600 : 590;
  }
  if (name === query) return option.item ? 500 : 490;
  if (aliases.includes(query)) return 415;
  let total = 0;
  let weakest = Infinity;
  for (const term of terms) {
    let best = 0;
    for (const [words, weight, ingredient] of fields) {
      if (weight <= best) continue;
      for (const word of words) {
        best = Math.max(best, weight * wordMatch(term, word, ingredient, distances));
      }
    }
    if (!best) return 0;
    total += best;
    weakest = Math.min(weakest, best);
  }
  const phraseBonus = name.startsWith(query) ? 32
    : (' ' + name).includes(' ' + query) ? 25
    : aliases.some((alias) => alias.startsWith(query) || (' ' + alias).includes(' ' + query)) ? 16
    : 0;
  const wholeAliasBonus = !phraseBonus && terms.length === 1 && query.length >= 4
    && aliases.some((alias) => !alias.includes(' ') && wordMatch(query, alias, false, distances) >= 0.72) ? 18 : 0;
  return total / terms.length * 0.8 + weakest * 0.2 + phraseBonus + wholeAliasBonus + (option.item ? 1 : 0);
}

export function createRequestSearch(catalog) {
  const menu = catalog.items.map((item) => indexOption({ text: item.name, item }));
  let cachedRequests;
  let cachedLength = -1;
  let previous = [];

  return function search(rawQuery, requests) {
    if (cachedRequests !== requests || cachedLength !== requests.length) {
      cachedRequests = requests;
      cachedLength = requests.length;
      const seen = new Set();
      previous = [];
      for (const request of [...requests].sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
        const key = requestTextKey(request.text);
        if (seen.has(key) || catalog.byName.get(key) || catalog.byId.has(request.menuItem?.id)) continue;
        seen.add(key);
        previous.push(indexOption({ text: request.text }));
      }
    }
    const query = normalize(rawQuery);
    if (!query) return [...previous.slice(0, 12), ...menu.slice(0, 12)].map(({ option }) => option);
    if (digits.test(query)) {
      const numbered = menu.filter(({ option }) => {
        const number = option.item.menuNumber;
        return number && (number.startsWith(query) || Number(number) === Number(query));
      }).map(({ option }) => option).sort((a, b) => Number(Number(b.item.menuNumber) === Number(query))
        - Number(Number(a.item.menuNumber) === Number(query)));
      if (numbered.length) return numbered.slice(0, limit);
    }
    const words = tokens(query);
    const meaningful = words.filter((term) => !stopWords.has(term));
    const terms = [...new Set(meaningful.length ? meaningful : words)];
    const distances = new Map();
    return [...menu, ...previous].map((entry) => ({ option: entry.option, score: score(entry, query, terms, distances) }))
      .filter((match) => match.score > 0).sort((a, b) => b.score - a.score).slice(0, limit).map(({ option }) => option);
  };
}
