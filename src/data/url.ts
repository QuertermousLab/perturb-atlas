/** A path inside this site (adds the /perturb-atlas base). */
export const u = (path = '') => `${import.meta.env.BASE_URL.replace(/\/$/, '')}/${path.replace(/^\//, '')}`;
