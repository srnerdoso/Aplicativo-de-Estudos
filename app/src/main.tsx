import React from "react";
import ReactDOM from "react-dom/client";
import "./presentation/styles/tokens.css";
import "./presentation/styles/disciplines.css";
import App from "./App";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
