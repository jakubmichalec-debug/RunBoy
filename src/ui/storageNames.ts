/**
 * Where the app keeps its data. With the `?today=` test override everything goes to
 * separate test storage, so trying future days never touches real training data.
 */
export const isTestMode = new URLSearchParams(window.location.search).has('today');
export const DB_NAME = isTestMode ? 'runboy-test' : 'runboy';
export const WORKOUT_KEY = `${DB_NAME}.activeWorkout`;
