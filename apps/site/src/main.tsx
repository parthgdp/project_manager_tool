import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { PRODUCT_NAME } from "@crewline/shared";
import "./index.css";
import App from "./App";

document.title = `${PRODUCT_NAME}: project management with one flat price`;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
