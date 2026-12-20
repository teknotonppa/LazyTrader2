/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** LazyTrader 2: where newer mod data is downloaded from (.env.lazytrader). */
  readonly VITE_MOD_DATA_URL?: string;
}

declare module "*.vue" {
  import type { DefineComponent } from "vue";
  const component: DefineComponent<{}, {}, any>;
  export default component;
}

/** "Beta" when built from the beta branch, "" otherwise (vite.config.ts). */
declare const __EDITION__: string;
