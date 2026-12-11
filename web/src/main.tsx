import { createRoot } from "react-dom/client";
import i18n from "./i18n";
import "./styles/base.css";

createRoot(document.getElementById("root")!).render(<h1>{i18n.t("title")}</h1>);
