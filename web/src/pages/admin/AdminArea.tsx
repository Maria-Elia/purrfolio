import { Route, Routes } from "react-router";
import NotFoundPage from "../NotFoundPage";
import { AdminPage } from "./AdminPage";
import { AdoptersPage } from "./AdoptersPage";
import { CatHistoryPage, HistoryPage } from "./HistoryPage";
import { InvitePage } from "./InvitePage";
import { PersonPage } from "./PersonPage";
import { SettingsPage } from "./SettingsPage";
import { TeamPage } from "./TeamPage";

/** Everything below /admin. */
export default function AdminArea() {
  return (
    <Routes>
      <Route index element={<AdminPage />} />
      <Route path="team" element={<TeamPage />} />
      <Route path="team/invite" element={<InvitePage />} />
      <Route path="adopters" element={<AdoptersPage />} />
      <Route path="people/:id" element={<PersonPage />} />
      <Route path="history" element={<HistoryPage />} />
      <Route path="cats/:id/history" element={<CatHistoryPage />} />
      <Route path="settings" element={<SettingsPage />} />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
