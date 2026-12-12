import { Route, Routes } from "react-router";
import NotFoundPage from "../NotFoundPage";
import { AdminPage } from "./AdminPage";

/** Everything below /admin. */
export default function AdminArea() {
  return (
    <Routes>
      <Route index element={<AdminPage />} />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
