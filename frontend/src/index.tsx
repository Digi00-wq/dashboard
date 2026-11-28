/* @refresh reload */
// Entry point: loads fonts + global CSS, mounts <App/> into #root (index.html) and starts the
// auto-update check (update.ts).

import { render } from "solid-js/web";
import "@fontsource/roboto/400.css";
import "@fontsource/roboto/500.css";
import "@fontsource/roboto/700.css";
import "./index.css";
import App from "./App.tsx";
import { startAutoUpdate } from "./update";

render(() => <App />, document.getElementById("root")!);
startAutoUpdate();
