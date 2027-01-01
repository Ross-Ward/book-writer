/** Page regions and the settings that belong to this browser rather than to a book. */
export const $bar = document.getElementById("bar");
export const $main = document.getElementById("main");

/** Reads and writes localStorage as plain properties. */
export const settings = new Proxy({}, {
  get: (_, key) => localStorage.getItem(`setting:${key}`) ?? undefined,
  set: (_, key, value) => {
    localStorage.setItem(`setting:${key}`, value);
    return true;
  },
});
