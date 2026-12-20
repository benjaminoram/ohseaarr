// Status channels. Model code reports here; the view decides how to show it.
// reportStatus: the one-line status text.
// reportActivity: shared background work that is not tied to one page, such as a model download, with a fraction.
let listener = () => {};
export const onStatus = fn => { listener = fn; };
export const reportStatus = text => listener(text);

let activityListener = () => {};
export const onActivity = fn => { activityListener = fn; };
/**
 * @param key      stable id, so later reports replace earlier ones
 * @param label    what is happening, e.g. "Downloading TrOCR small"
 * @param fraction 0..1, or null when unknown
 * @param finished true removes it
 */
export const reportActivity = (key, label, fraction, finished = false) => activityListener({ key, label, fraction, finished });

export const sleep = ms => new Promise(r => setTimeout(r, ms));
