# Correction eval (spec 038 AC18)

Sentences that correct a meal draft, with the draft before and what must change. Check the cases with
`pnpm --filter @pt/api eval:meal-correction:check` (free). `eval:meal-correction` calls the real model
and spends API money: ask before running it.

The cases were written by the author of the prompt, so review a sample by hand before trusting the
numbers.

## Format of `cases.jsonl`

- `rows`: the draft. `d-huevo-plancha:1` is one of the food's first serving, `c-pan-integral:60g` a
  quantity.
- `change`: the rows that change, with their new grams, and the accepted `keys` for a swap.
- `remove`: the rows that go. `add`: the foods that come (`*tomate` accepts any key with that word).
- `tolerance`: how far the grams may be (5 % by default). `loose`: only the rows are checked.

## Gate

At least 90 % of the cases end in the expected draft and at most 2 % change a row the sentence does
not name.
