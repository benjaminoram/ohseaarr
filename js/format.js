export const formatSize = n => n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB";
export const pluralPages = n => `${n} page${n === 1 ? "" : "s"}`;
