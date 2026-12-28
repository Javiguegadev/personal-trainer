import { MOCK_BACKEND } from './backend';

/**
 * "Corregir" (spec 038 AC18) stays hidden until its eval passes against the real model; the mock build
 * shows it, so the E2E covers it. Set it to `true` with the eval's result in the spec.
 */
const CORRECTION_EVAL_PASSED: boolean = false;
export const SHOWS_MEAL_CORRECTION = CORRECTION_EVAL_PASSED || MOCK_BACKEND;
