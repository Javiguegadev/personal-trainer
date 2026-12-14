/**
 * Knowledge sources the catalog imports from (spec 005 AC3). The attribution is shown in Profile →
 * "Fuentes de datos" and in the README.
 */
export interface KnowledgeSourceDefinition {
  id: string;
  name: string;
  url: string;
  license: string;
  version: string;
  attributionEs: string;
  attributionEn: string;
}

export const CIQUAL_2025: KnowledgeSourceDefinition & {
  /** Recherche Data Gouv file ids of the XML files (dataset doi:10.57745/RDMHWY). */
  files: { alim: string; compo: string };
} = {
  id: 'ciqual-2025',
  name: 'Ciqual 2025 (Anses)',
  url: 'https://doi.org/10.57745/RDMHWY',
  license: 'Licence Ouverte / Etalab 2.0',
  version: '2025-11-03',
  attributionEs:
    'Valores nutricionales: Anses, tabla de composición nutricional de los alimentos Ciqual 2025 (Francia), Licence Ouverte / Etalab 2.0. Nombres en español, sinónimos y raciones: elaboración propia.',
  attributionEn:
    'Nutrition values: Anses, Ciqual 2025 food composition table (France), Licence Ouverte / Etalab 2.0. Spanish names, synonyms and servings: our own work.',
  files: { alim: '666252', compo: '666249' },
};

/** Branded products, read one by one when a user scans a barcode (spec 006). */
export const OPEN_FOOD_FACTS: KnowledgeSourceDefinition = {
  id: 'open-food-facts',
  name: 'Open Food Facts',
  url: 'https://world.openfoodfacts.org',
  license: 'Open Database License (ODbL) 1.0',
  version: 'live',
  attributionEs:
    'Productos con código de barras: contiene datos de Open Food Facts (https://openfoodfacts.org), disponibles bajo la Open Database License (https://opendatacommons.org/licenses/odbl/1-0/). Los escriben voluntarios y pueden tener errores: comprueba siempre el envase.',
  attributionEn:
    'Products with a barcode: contains data from Open Food Facts (https://openfoodfacts.org), available under the Open Database License (https://opendatacommons.org/licenses/odbl/1-0/). It is written by volunteers and may contain errors: always check the package.',
};

/** The exercise catalog (spec 009 AC1, AC2), pinned to one commit of the repository. */
export const FREE_EXERCISE_DB: KnowledgeSourceDefinition & { dataUrl: string } = {
  id: 'free-exercise-db',
  name: 'Free Exercise DB',
  url: 'https://github.com/yuhonas/free-exercise-db',
  license: 'The Unlicense (public domain)',
  version: 'f00c92c (2026-09-27)',
  attributionEs:
    'Ejercicios: categorías, músculos y material de Free Exercise DB (https://github.com/yuhonas/free-exercise-db), de dominio público (The Unlicense). Nombres en español y sinónimos: elaboración propia.',
  attributionEn:
    'Exercises: categories, muscles and equipment from Free Exercise DB (https://github.com/yuhonas/free-exercise-db), public domain (The Unlicense). Spanish names and synonyms: our own work.',
  dataUrl: 'https://raw.githubusercontent.com/yuhonas/free-exercise-db/f00c92c/dist/exercises.json',
};

/** The source of the foods a user creates. It is not a knowledge source and is never listed. */
export const USER_SOURCE: KnowledgeSourceDefinition = {
  id: 'user',
  name: 'User foods',
  url: '',
  license: '',
  version: '',
  attributionEs: '',
  attributionEn: '',
};

/**
 * The dish catalog (spec 025 part a): our own content, written for the app from catalog foods; each
 * variant's values come from its ingredients. `version` changes with the dish CSVs.
 */
export const PT_DISHES: KnowledgeSourceDefinition = {
  id: 'pt-dishes',
  name: 'Personal Trainer dishes',
  url: 'https://personal-trainer-app.es',
  license: 'Own content',
  version: '2026-12-11',
  attributionEs:
    'Platos y sus variantes: elaboración propia. Sus valores nutricionales se calculan con los de sus ingredientes (Ciqual 2025, Anses, Licence Ouverte / Etalab 2.0).',
  attributionEn:
    'Dishes and their variants: our own work. Their nutrition values are computed from their ingredients (Ciqual 2025, Anses, Licence Ouverte / Etalab 2.0).',
};

/**
 * Spec 024: the upper tail of the strength references and the squat/bench and deadlift/bench ratios
 * (D2, D4, D7), from raw full-power meets since 2012. Public domain; attribution suggested.
 */
export const OPENPOWERLIFTING: KnowledgeSourceDefinition = {
  id: 'openpowerlifting',
  name: 'OpenPowerlifting',
  url: 'https://www.openpowerlifting.org',
  license: 'Public domain (all rights waived)',
  version: '2026-12-12',
  attributionEs:
    'Referencias de fuerza: usa datos del proyecto OpenPowerlifting (https://www.openpowerlifting.org), de dominio público. Puedes descargar una copia en https://gitlab.com/openpowerlifting/opl-data.',
  attributionEn:
    'Strength references: this page uses data from the OpenPowerlifting project (https://www.openpowerlifting.org), in the public domain. You may download a copy of the data at https://gitlab.com/openpowerlifting/opl-data.',
};

/**
 * Spec 024: the general-population norms of the bench press and the leg press (D4), quoted with their
 * citation. The license to quote them is pending (spec 024 Open questions).
 */
export const ACSM_COOPER_NORMS: KnowledgeSourceDefinition = {
  id: 'acsm-cooper-norms',
  name: 'The Cooper Institute norms (ACSM)',
  url: 'https://www.acsm.org',
  license: 'Quoted with citation (license check pending)',
  version: 'reproduced tables (check against the book pending)',
  attributionEs:
    'Referencias de fuerza de press banca y prensa: normas de The Cooper Institute, recogidas en ACSM’s Guidelines for Exercise Testing and Prescription (American College of Sports Medicine).',
  attributionEn:
    'Bench press and leg press strength references: The Cooper Institute norms, as published in ACSM’s Guidelines for Exercise Testing and Prescription (American College of Sports Medicine).',
};

/** Spec 024: the ratios of the derived lifts to their anchors (approximate, our own estimates). */
export const PT_STRENGTH_RATIOS: KnowledgeSourceDefinition = {
  id: 'strength-ratios-v1',
  name: 'Personal Trainer strength ratios',
  url: 'https://personal-trainer-app.es',
  license: 'Own content',
  version: 'strength-v1',
  attributionEs:
    'Referencias aproximadas del resto de ejercicios: elaboración propia, a partir de su relación con el press banca, la sentadilla, el peso muerto o la prensa.',
  attributionEn:
    'Approximate references of the other exercises: our own work, from their relation with the bench press, the squat, the deadlift or the leg press.',
};

export const KNOWLEDGE_SOURCES = [
  CIQUAL_2025,
  OPEN_FOOD_FACTS,
  USER_SOURCE,
  FREE_EXERCISE_DB,
  PT_DISHES,
  OPENPOWERLIFTING,
  ACSM_COOPER_NORMS,
  PT_STRENGTH_RATIOS,
] as const;
