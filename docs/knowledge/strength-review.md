# Strength references review (spec 024)

The reference distributions behind the percentile and the leagues (spec 024 AC7, AC7b), imported by
`pnpm --filter @pt/db import:strength` from `packages/db/src/knowledge/strength/`. Every value is a
ratio: the estimated one-rep max divided by the body weight. **Nothing here is reviewed yet**: the
professional checks every number, ratio and rule, and the legal check covers the norms' quotation.

## Sources

- **The Cooper Institute norms, reproduced in ACSM's Guidelines for Exercise Testing and
  Prescription** (`norms.ts`): bench press and leg press, by sex and age decade, the 10th to the 90th
  percentile. **Typed from reproduced tables, not from the book: check every value against the
  edition at hand, and the license to quote them** (spec Open questions). They were measured on
  machines (Universal bench press and seated leg press); a machine bench press may run higher than a
  free barbell one.
- **OpenPowerlifting** (`opl-summary.json`, from the 2026-12-12 dump, public domain): raw full-power
  (SBD) meets since 2012, lifters 18 or older, one entry per lifter and age band (their best), 863,357
  results. Regenerate with `pnpm --filter @pt/db strength:opl` (downloads ~170 MB to `.cache/`).
- **Our own ratio table** (`derived.csv`): the derived lifts, approximate.

## How the curves are drawn (decisions D2, D6, D7)

- **Bench press**: the norm from the 10th to the 90th percentile. Above it (D7), the shape of the
  upper half of raw powerlifters of the same sex and age band, scaled to meet the norm at the 90th:
  with `k = norm P90 / OPL P50`, the 95th is `k × OPL P75` and the 99th `k × OPL P95`. The two curves
  meet well: OPL's median bench of men 18–29 (1.49) is the norm's 90th (1.48); women 18–29, 0.93
  against 0.90.
- **Squat and deadlift** (D2): no general-population norm exists. The bench press norm times
  OpenPowerlifting's median squat/bench (men 1.507, women 1.80) and deadlift/bench (men 1.739, women
  2.18) ratios, then the same tail. Approximate.
- **Leg press** (D6): the seated-machine norm times a **sled factor of 1.5** for the 45° sled of most
  gyms. **A placeholder with no published source**: the professional sets it. Tail with the bench
  press's shape. Approximate.
- **Derived lifts**: the anchor's curve times the ratio (per sex where a female ratio is given).
  Dumbbell ratios are **per dumbbell** (D8). Only `accepted` rows are imported; `pending` rows
  (machines, cables, loaded bodyweight) wait for the professional, as the spec says.
- Percentiles between the points are interpolated on a log scale; outside them the app says "menos
  del 10 %" or "más del 99 %".

## Questions for the professional

1. Every value of the norms against the book; the license to quote them.
2. The join of D7, the squat/deadlift model of D2 and the sled factor of D6.
3. Each ratio of the derived table (most are `low` confidence: coaching references, not studies),
   and which `pending` machine or cable lifts get one.
4. Epley up to 10 reps overestimates the leg press and small isolation lifts at higher reps (Hoeger
   1990; Shimano 2006): should those use a lower rep cap (5–6)?
5. The top of the curve comes from competitive lifters: most gym-goers will be in Bronce or Plata.
   Is that motivating or harmful for beginners (spec Open questions)?
6. The plain ratio to body weight favours lighter people (strength grows about with BW^0.67, Jaric
   2002). Is it acceptable for v1, given that users with `low_bmi` or `low_target_bmi` are never
   compared?

## Anchor curves

| Sex   | Age   | Lift        | P10  | P20  | P30  | P40  | P50  | P60  | P70  | P80  | P90  | P95  | P99  |
| ----- | ----- | ----------- | ---- | ---- | ---- | ---- | ---- | ---- | ---- | ---- | ---- | ---- | ---- |
| Women | 18-29 | press-banca | 0.48 | 0.51 | 0.56 | 0.59 | 0.65 | 0.70 | 0.74 | 0.80 | 0.90 | 1.07 | 1.37 |
| Women | 18-29 | sentadilla  | 0.86 | 0.92 | 1.01 | 1.06 | 1.17 | 1.26 | 1.33 | 1.44 | 1.62 | 1.89 | 2.30 |
| Women | 18-29 | peso-muerto | 1.05 | 1.11 | 1.22 | 1.29 | 1.42 | 1.53 | 1.61 | 1.74 | 1.96 | 2.27 | 2.73 |
| Women | 18-29 | prensa      | 1.53 | 1.70 | 1.84 | 1.88 | 1.98 | 2.04 | 2.13 | 2.49 | 3.08 | 3.66 | 4.67 |
| Women | 30-39 | press-banca | 0.42 | 0.47 | 0.51 | 0.53 | 0.57 | 0.60 | 0.63 | 0.70 | 0.76 | 0.91 | 1.19 |
| Women | 30-39 | sentadilla  | 0.76 | 0.85 | 0.92 | 0.95 | 1.03 | 1.08 | 1.13 | 1.26 | 1.37 | 1.62 | 2.03 |
| Women | 30-39 | peso-muerto | 0.92 | 1.02 | 1.11 | 1.16 | 1.24 | 1.31 | 1.37 | 1.53 | 1.66 | 1.95 | 2.40 |
| Women | 30-39 | prensa      | 1.41 | 1.64 | 1.74 | 1.81 | 1.89 | 1.98 | 2.21 | 2.25 | 2.60 | 3.12 | 4.06 |
| Women | 40-49 | press-banca | 0.38 | 0.43 | 0.47 | 0.50 | 0.52 | 0.54 | 0.57 | 0.62 | 0.71 | 0.86 | 1.11 |
| Women | 40-49 | sentadilla  | 0.68 | 0.77 | 0.85 | 0.90 | 0.94 | 0.97 | 1.03 | 1.12 | 1.28 | 1.53 | 1.93 |
| Women | 40-49 | peso-muerto | 0.83 | 0.94 | 1.02 | 1.09 | 1.13 | 1.18 | 1.24 | 1.35 | 1.55 | 1.83 | 2.27 |
| Women | 40-49 | prensa      | 1.33 | 1.46 | 1.62 | 1.68 | 1.78 | 1.89 | 2.02 | 2.19 | 2.44 | 2.96 | 3.82 |
| Women | 50-59 | press-banca | 0.37 | 0.39 | 0.42 | 0.44 | 0.46 | 0.48 | 0.52 | 0.55 | 0.61 | 0.74 | 0.96 |
| Women | 50-59 | sentadilla  | 0.67 | 0.70 | 0.76 | 0.79 | 0.83 | 0.86 | 0.94 | 0.99 | 1.10 | 1.33 | 1.68 |
| Women | 50-59 | peso-muerto | 0.81 | 0.85 | 0.92 | 0.96 | 1.00 | 1.05 | 1.13 | 1.20 | 1.33 | 1.57 | 1.96 |
| Women | 50-59 | prensa      | 1.16 | 1.27 | 1.43 | 1.54 | 1.64 | 1.77 | 1.86 | 1.95 | 2.27 | 2.76 | 3.58 |
| Women | 60+   | press-banca | 0.33 | 0.38 | 0.40 | 0.43 | 0.45 | 0.47 | 0.51 | 0.54 | 0.64 | 0.79 | 1.02 |
| Women | 60+   | sentadilla  | 0.59 | 0.68 | 0.72 | 0.77 | 0.81 | 0.85 | 0.92 | 0.97 | 1.15 | 1.45 | 1.88 |
| Women | 60+   | peso-muerto | 0.72 | 0.83 | 0.87 | 0.94 | 0.98 | 1.02 | 1.11 | 1.18 | 1.40 | 1.65 | 2.09 |
| Women | 60+   | prensa      | 1.30 | 1.40 | 1.47 | 1.56 | 1.62 | 1.73 | 1.77 | 1.88 | 2.10 | 2.60 | 3.36 |
| Men   | 18-29 | press-banca | 0.80 | 0.88 | 0.93 | 0.99 | 1.06 | 1.14 | 1.22 | 1.32 | 1.48 | 1.67 | 1.98 |
| Men   | 18-29 | sentadilla  | 1.21 | 1.33 | 1.40 | 1.49 | 1.60 | 1.72 | 1.84 | 1.99 | 2.23 | 2.52 | 2.96 |
| Men   | 18-29 | peso-muerto | 1.39 | 1.53 | 1.62 | 1.72 | 1.84 | 1.98 | 2.12 | 2.29 | 2.57 | 2.89 | 3.38 |
| Men   | 18-29 | prensa      | 2.27 | 2.44 | 2.61 | 2.75 | 2.87 | 2.96 | 3.08 | 3.19 | 3.40 | 3.85 | 4.55 |
| Men   | 30-39 | press-banca | 0.71 | 0.78 | 0.83 | 0.88 | 0.93 | 0.98 | 1.04 | 1.12 | 1.24 | 1.41 | 1.68 |
| Men   | 30-39 | sentadilla  | 1.07 | 1.18 | 1.25 | 1.33 | 1.40 | 1.48 | 1.57 | 1.69 | 1.87 | 2.13 | 2.54 |
| Men   | 30-39 | peso-muerto | 1.24 | 1.36 | 1.44 | 1.53 | 1.62 | 1.70 | 1.81 | 1.95 | 2.16 | 2.44 | 2.90 |
| Men   | 30-39 | prensa      | 2.15 | 2.28 | 2.38 | 2.48 | 2.56 | 2.65 | 2.77 | 2.90 | 3.10 | 3.54 | 4.20 |
| Men   | 40-49 | press-banca | 0.65 | 0.72 | 0.76 | 0.80 | 0.84 | 0.88 | 0.93 | 1.00 | 1.10 | 1.25 | 1.48 |
| Men   | 40-49 | sentadilla  | 0.98 | 1.08 | 1.15 | 1.21 | 1.27 | 1.33 | 1.40 | 1.51 | 1.66 | 1.90 | 2.28 |
| Men   | 40-49 | peso-muerto | 1.13 | 1.25 | 1.32 | 1.39 | 1.46 | 1.53 | 1.62 | 1.74 | 1.91 | 2.18 | 2.59 |
| Men   | 40-49 | prensa      | 2.02 | 2.16 | 2.27 | 2.35 | 2.43 | 2.52 | 2.61 | 2.73 | 2.88 | 3.28 | 3.88 |
| Men   | 50-59 | press-banca | 0.57 | 0.63 | 0.68 | 0.71 | 0.75 | 0.79 | 0.84 | 0.90 | 0.97 | 1.11 | 1.32 |
| Men   | 50-59 | sentadilla  | 0.86 | 0.95 | 1.02 | 1.07 | 1.13 | 1.19 | 1.27 | 1.36 | 1.46 | 1.69 | 2.02 |
| Men   | 50-59 | peso-muerto | 0.99 | 1.10 | 1.18 | 1.24 | 1.30 | 1.37 | 1.46 | 1.56 | 1.69 | 1.93 | 2.30 |
| Men   | 50-59 | prensa      | 1.83 | 1.98 | 2.08 | 2.19 | 2.28 | 2.37 | 2.46 | 2.56 | 2.70 | 3.08 | 3.69 |
| Men   | 60+   | press-banca | 0.53 | 0.57 | 0.63 | 0.66 | 0.68 | 0.72 | 0.77 | 0.82 | 0.89 | 1.03 | 1.26 |
| Men   | 60+   | sentadilla  | 0.80 | 0.86 | 0.95 | 0.99 | 1.02 | 1.08 | 1.16 | 1.24 | 1.34 | 1.61 | 1.98 |
| Men   | 60+   | peso-muerto | 0.92 | 0.99 | 1.10 | 1.15 | 1.18 | 1.25 | 1.34 | 1.43 | 1.55 | 1.80 | 2.18 |
| Men   | 60+   | prensa      | 1.74 | 1.88 | 1.95 | 2.07 | 2.15 | 2.23 | 2.34 | 2.43 | 2.60 | 3.02 | 3.67 |

## Derived lifts

| Lift                            | Anchor      | Men  | Women | Load            | Confidence | Status   | Note                                    |
| ------------------------------- | ----------- | ---- | ----- | --------------- | ---------- | -------- | --------------------------------------- |
| press-banca-inclinado           | press-banca | 0.8  | 0.8   | bar             | medium     | accepted |                                         |
| press-banca-declinado           | press-banca | 1.05 | 1.05  | bar             | medium     | accepted |                                         |
| press-banca-agarre-cerrado      | press-banca | 0.9  | 0.9   | bar             | medium     | accepted |                                         |
| press-banca-agarre-ancho        | press-banca | 0.97 | 0.97  | bar             | low        | accepted |                                         |
| press-banca-mancuernas          | press-banca | 0.37 | 0.37  | per_dumbbell    | medium     | accepted |                                         |
| press-inclinado-mancuernas      | press-banca | 0.32 | 0.32  | per_dumbbell    | medium     | accepted |                                         |
| press-declinado-mancuernas      | press-banca | 0.38 | 0.38  | per_dumbbell    | low        | accepted |                                         |
| press-suelo-mancuernas          | press-banca | 0.35 | 0.35  | per_dumbbell    | low        | accepted |                                         |
| press-militar                   | press-banca | 0.62 | 0.66  | bar             | medium     | accepted |                                         |
| press-militar-sentado           | press-banca | 0.6  | 0.64  | bar             | low        | accepted |                                         |
| press-hombros-mancuernas        | press-banca | 0.26 | 0.28  | per_dumbbell    | low        | accepted |                                         |
| press-arnold                    | press-banca | 0.23 | 0.25  | per_dumbbell    | low        | accepted |                                         |
| push-press                      | press-banca | 0.8  | 0.85  | bar             | low        | accepted |                                         |
| cargada-press                   | press-banca | 0.58 | 0.62  | bar             | low        | accepted |                                         |
| aperturas-mancuernas            | press-banca | 0.17 | 0.17  | per_dumbbell    | low        | accepted |                                         |
| aperturas-inclinadas-mancuernas | press-banca | 0.15 | 0.15  | per_dumbbell    | low        | accepted |                                         |
| pullover-mancuerna              | press-banca | 0.33 | 0.33  | one_weight      | low        | accepted |                                         |
| elevaciones-laterales           | press-banca | 0.12 | 0.13  | per_dumbbell    | low        | accepted |                                         |
| elevaciones-frontales           | press-banca | 0.14 | 0.15  | per_dumbbell    | low        | accepted |                                         |
| elevacion-frontal-disco         | press-banca | 0.25 | 0.27  | one_weight      | low        | accepted |                                         |
| pajaros                         | press-banca | 0.11 | 0.12  | per_dumbbell    | low        | accepted |                                         |
| remo-menton                     | press-banca | 0.5  | 0.53  | bar             | low        | accepted |                                         |
| remo-menton-mancuernas          | press-banca | 0.21 | 0.23  | per_dumbbell    | low        | accepted |                                         |
| curl-barra                      | press-banca | 0.47 | 0.52  | bar             | medium     | accepted |                                         |
| curl-barra-z                    | press-banca | 0.47 | 0.52  | bar             | medium     | accepted |                                         |
| curl-mancuernas                 | press-banca | 0.21 | 0.23  | per_dumbbell    | medium     | accepted |                                         |
| curl-alterno                    | press-banca | 0.21 | 0.23  | per_dumbbell    | medium     | accepted |                                         |
| curl-martillo                   | press-banca | 0.23 | 0.25  | per_dumbbell    | medium     | accepted |                                         |
| curl-concentrado                | press-banca | 0.18 | 0.2   | per_dumbbell    | low        | accepted |                                         |
| curl-predicador                 | press-banca | 0.4  | 0.44  | bar             | low        | accepted |                                         |
| curl-inclinado                  | press-banca | 0.17 | 0.19  | per_dumbbell    | low        | accepted |                                         |
| curl-inverso                    | press-banca | 0.37 | 0.4   | bar             | low        | accepted |                                         |
| curl-zottman                    | press-banca | 0.17 | 0.19  | per_dumbbell    | low        | accepted |                                         |
| curl-arana                      | press-banca | 0.35 | 0.38  | bar             | low        | accepted |                                         |
| press-frances                   | press-banca | 0.4  | 0.42  | bar             | low        | accepted |                                         |
| press-frances-mancuernas        | press-banca | 0.17 | 0.18  | per_dumbbell    | low        | accepted |                                         |
| triceps-tras-nuca               | press-banca | 0.3  | 0.32  | one_weight      | low        | accepted |                                         |
| patada-triceps                  | press-banca | 0.1  | 0.11  | per_dumbbell    | low        | accepted |                                         |
| remo-barra                      | press-banca | 0.85 | 0.9   | bar             | medium     | accepted |                                         |
| remo-barra-supino               | press-banca | 0.85 | 0.9   | bar             | low        | accepted |                                         |
| remo-mancuerna                  | press-banca | 0.45 | 0.48  | per_dumbbell    | medium     | accepted |                                         |
| remo-dos-mancuernas             | press-banca | 0.33 | 0.35  | per_dumbbell    | low        | accepted |                                         |
| remo-pecho-apoyado              | press-banca | 0.3  | 0.32  | per_dumbbell    | low        | accepted |                                         |
| sentadilla-frontal              | sentadilla  | 0.82 | 0.82  | bar             | medium     | accepted |                                         |
| sentadilla-profunda             | sentadilla  | 0.95 | 0.95  | bar             | low        | accepted |                                         |
| sentadilla-cajon                | sentadilla  | 0.95 | 0.95  | bar             | low        | accepted |                                         |
| sentadilla-goblet               | sentadilla  | 0.33 | 0.33  | one_weight      | low        | accepted |                                         |
| sentadilla-mancuernas           | sentadilla  | 0.28 | 0.28  | per_dumbbell    | low        | accepted |                                         |
| sentadilla-sumo                 | sentadilla  | 0.38 | 0.38  | one_weight      | low        | accepted |                                         |
| sentadilla-bulgara              | sentadilla  | 0.24 | 0.24  | per_dumbbell    | low        | accepted |                                         |
| zancadas                        | sentadilla  | 0.24 | 0.24  | per_dumbbell    | low        | accepted |                                         |
| zancadas-barra                  | sentadilla  | 0.55 | 0.55  | bar             | low        | accepted |                                         |
| zancada-atras                   | sentadilla  | 0.24 | 0.24  | per_dumbbell    | low        | accepted |                                         |
| subida-cajon                    | sentadilla  | 0.22 | 0.22  | per_dumbbell    | low        | accepted |                                         |
| buenos-dias                     | sentadilla  | 0.45 | 0.45  | bar             | low        | accepted |                                         |
| hip-thrust                      | sentadilla  | 1.25 | 1.25  | bar             | low        | accepted |                                         |
| puente-gluteo-barra             | sentadilla  | 1.1  | 1.1   | bar             | low        | accepted |                                         |
| peso-muerto-sumo                | peso-muerto | 1    | 1     | bar             | medium     | accepted |                                         |
| peso-muerto-rumano              | peso-muerto | 0.75 | 0.75  | bar             | medium     | accepted |                                         |
| peso-muerto-piernas-rigidas     | peso-muerto | 0.7  | 0.7   | bar             | low        | accepted |                                         |
| peso-muerto-rumano-mancuernas   | peso-muerto | 0.3  | 0.3   | per_dumbbell    | low        | accepted |                                         |
| peso-muerto-hexagonal           | peso-muerto | 1.05 | 1.05  | bar             | medium     | accepted |                                         |
| peso-muerto-parcial             | peso-muerto | 1.15 | 1.15  | bar             | low        | accepted |                                         |
| encogimientos-barra             | peso-muerto | 0.85 | 0.85  | bar             | low        | accepted |                                         |
| encogimientos-mancuernas        | peso-muerto | 0.4  | 0.4   | per_dumbbell    | low        | accepted |                                         |
| cargada-potencia                | peso-muerto | 0.55 | 0.55  | bar             | low        | accepted |                                         |
| arrancada                       | peso-muerto | 0.42 | 0.42  | bar             | low        | accepted |                                         |
| dos-tiempos                     | peso-muerto | 0.55 | 0.55  | bar             | low        | accepted |                                         |
| prensa-pies-juntos              | prensa      | 0.85 | 0.85  | sled            | low        | accepted |                                         |
| press-pecho-maquina             | press-banca | 0.9  | 0.9   | machine         | low        | pending  | machine: varies by brand                |
| press-pecho-hammer              | press-banca | 1    | 1     | machine         | low        | pending  | machine: plate-loaded                   |
| press-inclinado-hammer          | press-banca | 0.85 | 0.85  | machine         | low        | pending  | machine: plate-loaded                   |
| press-banca-multipower          | press-banca | 1    | 1     | machine         | low        | pending  | Smith machine: bar weight varies        |
| press-inclinado-multipower      | press-banca | 0.82 | 0.82  | machine         | low        | pending  | Smith machine                           |
| press-hombros-maquina           | press-banca | 0.6  | 0.6   | machine         | low        | pending  | machine                                 |
| press-hombros-multipower        | press-banca | 0.62 | 0.62  | machine         | low        | pending  | Smith machine                           |
| jalon-pecho                     | press-banca | 0.75 | 0.85  | cable           | low        | pending  | cable: pulley ratio varies              |
| jalon-agarre-cerrado            | press-banca | 0.75 | 0.85  | cable           | low        | pending  | cable                                   |
| jalon-triangulo                 | press-banca | 0.75 | 0.85  | cable           | low        | pending  | cable                                   |
| jalon-supino                    | press-banca | 0.75 | 0.85  | cable           | low        | pending  | cable                                   |
| remo-polea-baja                 | press-banca | 0.8  | 0.85  | cable           | low        | pending  | cable                                   |
| remo-t                          | press-banca | 0.9  | 0.9   | machine         | low        | pending  | lever or landmine                       |
| remo-maquina                    | press-banca | 0.85 | 0.85  | machine         | low        | pending  | machine                                 |
| sentadilla-hack                 | sentadilla  | 1    | 1     | machine         | low        | pending  | machine: sled angle varies              |
| sentadilla-multipower           | sentadilla  | 1    | 1     | machine         | low        | pending  | Smith machine                           |
| dominadas-lastradas             | press-banca | 0.35 | 0.35  | bodyweight_plus | low        | pending  | added load only: depends on body weight |

## OpenPowerlifting summary (ratio to body weight)

| Sex   | Age   | Lifters | Lift     | P5   | P25  | P50  | P75  | P95  | P99  |
| ----- | ----- | ------- | -------- | ---- | ---- | ---- | ---- | ---- | ---- |
| Women | 18-29 | 60617   | bench    | 0.58 | 0.77 | 0.93 | 1.10 | 1.41 | 1.65 |
| Women | 18-29 | 60617   | squat    | 1.07 | 1.45 | 1.72 | 2.00 | 2.44 | 2.78 |
| Women | 18-29 | 60617   | deadlift | 1.32 | 1.74 | 2.04 | 2.37 | 2.85 | 3.21 |
| Women | 30-39 | 27837   | bench    | 0.55 | 0.73 | 0.89 | 1.07 | 1.39 | 1.67 |
| Women | 30-39 | 27837   | squat    | 0.95 | 1.33 | 1.61 | 1.91 | 2.38 | 2.76 |
| Women | 30-39 | 27837   | deadlift | 1.22 | 1.63 | 1.94 | 2.29 | 2.82 | 3.22 |
| Women | 40-49 | 12541   | bench    | 0.53 | 0.69 | 0.84 | 1.02 | 1.31 | 1.58 |
| Women | 40-49 | 12541   | squat    | 0.84 | 1.20 | 1.48 | 1.77 | 2.23 | 2.60 |
| Women | 40-49 | 12541   | deadlift | 1.14 | 1.53 | 1.83 | 2.17 | 2.69 | 3.09 |
| Women | 50-59 | 5154    | bench    | 0.50 | 0.66 | 0.79 | 0.96 | 1.25 | 1.50 |
| Women | 50-59 | 5154    | squat    | 0.74 | 1.08 | 1.34 | 1.63 | 2.06 | 2.40 |
| Women | 50-59 | 5154    | deadlift | 1.11 | 1.46 | 1.74 | 2.06 | 2.56 | 2.90 |
| Women | 60+   | 2188    | bench    | 0.45 | 0.58 | 0.69 | 0.86 | 1.11 | 1.35 |
| Women | 60+   | 2188    | squat    | 0.55 | 0.89 | 1.13 | 1.42 | 1.85 | 2.15 |
| Women | 60+   | 2188    | deadlift | 1.00 | 1.33 | 1.61 | 1.90 | 2.40 | 2.74 |
| Men   | 18-29 | 144600  | bench    | 1.03 | 1.30 | 1.49 | 1.69 | 1.99 | 2.23 |
| Men   | 18-29 | 144600  | squat    | 1.57 | 2.00 | 2.28 | 2.57 | 3.02 | 3.35 |
| Men   | 18-29 | 144600  | deadlift | 1.85 | 2.32 | 2.64 | 2.96 | 3.46 | 3.85 |
| Men   | 30-39 | 45426   | bench    | 0.99 | 1.29 | 1.50 | 1.71 | 2.02 | 2.28 |
| Men   | 30-39 | 45426   | squat    | 1.46 | 1.90 | 2.19 | 2.50 | 2.98 | 3.36 |
| Men   | 30-39 | 45426   | deadlift | 1.71 | 2.19 | 2.52 | 2.85 | 3.38 | 3.80 |
| Men   | 40-49 | 17080   | bench    | 0.93 | 1.22 | 1.42 | 1.62 | 1.92 | 2.17 |
| Men   | 40-49 | 17080   | squat    | 1.30 | 1.73 | 2.02 | 2.32 | 2.79 | 3.14 |
| Men   | 40-49 | 17080   | deadlift | 1.56 | 2.01 | 2.33 | 2.66 | 3.15 | 3.58 |
| Men   | 50-59 | 8245    | bench    | 0.86 | 1.15 | 1.33 | 1.52 | 1.82 | 2.01 |
| Men   | 50-59 | 8245    | squat    | 1.13 | 1.58 | 1.87 | 2.16 | 2.59 | 2.89 |
| Men   | 50-59 | 8245    | deadlift | 1.44 | 1.90 | 2.20 | 2.51 | 2.99 | 3.35 |
| Men   | 60+   | 4850    | bench    | 0.71 | 0.97 | 1.16 | 1.35 | 1.65 | 1.84 |
| Men   | 60+   | 4850    | squat    | 0.83 | 1.29 | 1.60 | 1.92 | 2.36 | 2.71 |
| Men   | 60+   | 4850    | deadlift | 1.26 | 1.68 | 2.00 | 2.33 | 2.81 | 3.19 |
