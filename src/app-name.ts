// The app's name and icon as shown: LazyPoe2's, or the local version's own, set at build time
// (.env.lazytrader, built with tauri.local.json).
import upstreamIcon from "./assets/app-icon.png";
import localIcon from "./assets/lazytrader-icon.png";
import { version as upstreamVersion } from "../package.json";

export const APP_NAME: string = import.meta.env.VITE_APP_NAME || "LazyPoe2";
/** A local version under its own name: it says what it is based on. */
export const LOCAL_NAME = APP_NAME !== "LazyPoe2";
/** The title bar's icon. */
export const APP_ICON = LOCAL_NAME ? localIcon : upstreamIcon;
/** The LazyPoe2 version this is based on (its package.json, which each merge brings). */
export const BASE_VERSION: string = upstreamVersion;
