import { renderToString } from "react-dom/server";
import { App } from "./App.tsx";

export { ROUTES } from "./routes.ts";
export const render = (path: string) => renderToString(<App path={path} />);
