import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./style.css";
import { installSounds } from "./sound";
installSounds();
// The real window height in CSS pixels, whatever zoom style.css applies on big screens.
function measureViewport() {
  const probe = document.createElement("div");
  probe.style.cssText =
    "position:absolute;visibility:hidden;width:100px;height:100px";
  document.body.appendChild(probe);
  const zoom = probe.getBoundingClientRect().height / 100 || 1;
  probe.remove();
  document.documentElement.style.setProperty(
    "--app-h",
    `${Math.round(innerHeight / zoom)}px`,
  );
}
measureViewport();
addEventListener("resize", measureViewport);
createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
