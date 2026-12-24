import { createFollowedJob } from './followedJob';

/** The AI menu this device asked for and has not shown yet (spec 025 part c): see `createFollowedJob`. */
const mealPlanJob = createFollowedJob();

export const followMealPlanJob = mealPlanJob.follow;
export const forgetMealPlanJob = mealPlanJob.forget;
export const useFollowedMealPlanJob = mealPlanJob.useFollowed;
