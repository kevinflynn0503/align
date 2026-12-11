import { msg } from "./i18n.js";

/** Every "new app" entry opens the coordinator chat with this sentence started for the person. */
export const newAppDraft = () => msg("我想新建一个应用：");

let importRequested = false;
/** The sidebar's "import a plugin" asks the apps page to open with its import form showing. */
export const requestAppImport = () => {
  importRequested = true;
};
/** Read once: the apps page takes the request when it shows, and nobody else sees it. */
export const takeAppImport = () => {
  const requested = importRequested;
  importRequested = false;
  return requested;
};
