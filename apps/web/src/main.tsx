import { createRoot, hydrateRoot } from "react-dom/client";
import { App } from "./App.tsx";
import "./styles/index.css";

const root = document.getElementById("root")!;
const app = <App path={location.pathname} />;
if (root.firstElementChild) hydrateRoot(root, app);
else createRoot(root).render(app);
