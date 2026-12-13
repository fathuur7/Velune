import React from "react";
import ReactDOM from "react-dom/client";
import "@fontsource/outfit/500.css";
import "@fontsource/outfit/600.css";
import "@fontsource/outfit/700.css";
import "@fontsource/outfit/800.css";
import "@fontsource/dm-sans/400.css";
import "@fontsource/dm-sans/500.css";
import "@fontsource/dm-sans/600.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/500.css";
import { getCurrentWindow } from "@tauri-apps/api/window";
import App from "./App";
import { MiniPlayer } from "./components/MiniPlayer";
import "./index.css";

function detectMiniWindow(): boolean {
  if ((window as unknown as { __VELUNE_MINI__?: boolean }).__VELUNE_MINI__ === true) {
    return true;
  }
  if (new URLSearchParams(window.location.search).get("window") === "mini") {
    return true;
  }
  try {
    return getCurrentWindow().label === "mini-player";
  } catch {
    return false;
  }
}

const isMiniWindow = detectMiniWindow();

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>{isMiniWindow ? <MiniPlayer /> : <App />}</React.StrictMode>
);
