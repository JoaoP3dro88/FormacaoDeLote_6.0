import React from "react";
import ReactDOM from "react-dom/client";
import { HashRouter, Routes, Route } from "react-router-dom";
import App from "./App";
import Apontamento from "./Windows/Apontamento/Apontamento";
import Ordens from "./Windows/Ordens/Ordens"
import Historico from "./Windows/Historico/Historico";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <HashRouter>
      <Routes>
        <Route path="/" element={<App />} />
        <Route path="/apontamento" element={<Apontamento />} />
        <Route path="/ordens" element={<Ordens/>}/>
        <Route path="/historico" element={<Historico/>}/>
      </Routes>
    </HashRouter>
  </React.StrictMode>
);
