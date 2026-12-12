import { lazy, useEffect } from "react";
import { Route, Routes, useLocation, useNavigationType } from "react-router";
import GalleryPage from "./pages/GalleryPage";
import CatPage from "./pages/CatPage";
import LoginPage from "./pages/LoginPage";
import AskPage from "./pages/AskPage";
import { TopBar } from "./components/TopBar";
import { ConsentBanner } from "./components/ConsentBanner";
import { LoadedLater } from "./components/LoadedLater";
import { RequireLogin } from "./components/RequireLogin";
import ThreadsPage from "./pages/ThreadsPage";
import ThreadPage from "./pages/ThreadPage";
import MyCatsPage from "./pages/MyCatsPage";
import NewCatPage from "./pages/NewCatPage";
import EditCatPage from "./pages/EditCatPage";
import AccountPage from "./pages/AccountPage";
import NotFoundPage from "./pages/NotFoundPage";
import PrivacyPage from "./pages/PrivacyPage";
import AdoptionPage from "./pages/AdoptionPage";
import { useTrail } from "./lib/back";
import { useRunner } from "./uploads/useUploads";

// Adopters and rescuers never need it, so they don't download it either.
const AdminArea = lazy(() => import("./pages/admin/AdminArea"));

/** New pages start at the top. Going back keeps the browser's scroll position. */
function ScrollToTop() {
  const { pathname } = useLocation();
  const type = useNavigationType();
  useEffect(() => {
    if (type !== "POP") window.scrollTo(0, 0);
  }, [pathname, type]);
  return null;
}

export default function App() {
  useRunner();
  useTrail();
  return (
    <>
      <ScrollToTop />
      <TopBar />
      <Routes>
        <Route path="/" element={<GalleryPage />} />
        <Route path="/cats/:id" element={<CatPage />} />
        <Route path="/cats/:id/ask" element={<AskPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/datenschutz" element={<PrivacyPage />} />
        <Route path="/adoption" element={<AdoptionPage />} />
        <Route
          path="/threads"
          element={
            <RequireLogin>
              <ThreadsPage />
            </RequireLogin>
          }
        />
        <Route
          path="/threads/:id"
          element={
            <RequireLogin>
              <ThreadPage />
            </RequireLogin>
          }
        />
        <Route
          path="/account"
          element={
            <RequireLogin>
              <AccountPage />
            </RequireLogin>
          }
        />
        <Route
          path="/my/cats"
          element={
            <RequireLogin only="keeper">
              <MyCatsPage key="mine" list="mine" />
            </RequireLogin>
          }
        />
        <Route
          path="/my/cats/all"
          element={
            <RequireLogin only="keeper">
              <MyCatsPage key="all" list="all" />
            </RequireLogin>
          }
        />
        <Route
          path="/my/cats/archive"
          element={
            <RequireLogin only="keeper">
              <MyCatsPage key="archive" list="archive" />
            </RequireLogin>
          }
        />
        <Route
          path="/my/cats/new"
          element={
            <RequireLogin only="keeper">
              <NewCatPage />
            </RequireLogin>
          }
        />
        <Route
          path="/my/cats/:id"
          element={
            <RequireLogin only="keeper">
              <EditCatPage />
            </RequireLogin>
          }
        />
        <Route
          path="/admin/*"
          element={
            <RequireLogin only="staff">
              <LoadedLater>
                <AdminArea />
              </LoadedLater>
            </RequireLogin>
          }
        />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
      <ConsentBanner />
    </>
  );
}
