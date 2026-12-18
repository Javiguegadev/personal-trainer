import { normalizeSearchText } from './search';

/**
 * Words of an alcoholic drink, without accents (spec 025 D34): a user's recipe or food that names one
 * is never in a proposed menu, nor among the foods the AI menu reads. Cooking with wine or beer counts
 * too: over-excluding is the safe side. Not "anís" (a spice) nor "jerez" (its vinegar).
 */
const ALCOHOL_WORDS = new Set(
  [
    'alcohol',
    'alcoholica',
    'alcoholico',
    'vino',
    'vinos',
    'tinto',
    'cerveza',
    'cervezas',
    'sidra',
    'cava',
    'champan',
    'champagne',
    'prosecco',
    'lambrusco',
    'vermut',
    'vermu',
    'vermouth',
    'sangria',
    'calimocho',
    'kalimotxo',
    'ron',
    'rum',
    'whisky',
    'whiskey',
    'vodka',
    'ginebra',
    'gin',
    'tequila',
    'mezcal',
    'brandy',
    'cognac',
    'cointreau',
    'licor',
    'licores',
    'orujo',
    'pacharan',
    'moscatel',
    'oporto',
    'marsala',
    'sake',
    'mojito',
    'cubata',
    'spritz',
    'aperol',
    'martini',
    'beer',
    'beers',
    'wine',
    'wines',
    'cider',
    'liqueur',
    'ale',
    'lager',
  ].map(normalizeSearchText),
);

/** Whether a name names an alcoholic drink ("Pollo a la cerveza", "Sangría"); vinegar does not. */
export function namesAlcohol(name: string): boolean {
  // "Vinagre de vino" is vinegar, not wine.
  const plain = normalizeSearchText(name)
    .replace(/\bvinagre de (vino|jerez|cava|sidra)\b/g, ' ')
    .replace(/\b(wine|cider|sherry) vinegar\b/g, ' ');
  return plain.split(' ').some((word) => ALCOHOL_WORDS.has(word));
}
