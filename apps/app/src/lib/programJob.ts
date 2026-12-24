import { createFollowedJob } from './followedJob';

/** The AI program this device asked for and has not shown yet (spec 030 AC8): see `createFollowedJob`. */
const programJob = createFollowedJob();

export const followProgramJob = programJob.follow;
export const forgetProgramJob = programJob.forget;
export const useFollowedProgramJob = programJob.useFollowed;
