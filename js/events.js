// A one-line status channel. Model code reports progress here; the view decides how to show it.
let listener = () => {};
export const onStatus = fn => { listener = fn; };
export const reportStatus = text => listener(text);
export const sleep = ms => new Promise(r => setTimeout(r, ms));
