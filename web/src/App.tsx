import { useEffect } from "react";
import { Route, Routes, useLocation, useNavigationType } from "react-router";
import GalleryPage from "./pages/GalleryPage";
import CatPage from "./pages/CatPage";
import LoginPage from "./pages/LoginPage";
import AskPage from "./pages/AskPage";
import { RequireLogin } from "./components/RequireLogin";
import ThreadsPage from "./pages/ThreadsPage";
import ThreadPage from "./pages/ThreadPage";
import AccountPage from "./pages/AccountPage";
import NotFoundPage from "./pages/NotFoundPage";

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
  return (
    <>
      <ScrollToTop />
      <Routes>
        <Route path="/" element={<GalleryPage />} />
        <Route path="/cats/:id" element={<CatPage />} />
        <Route path="/cats/:id/ask" element={<AskPage />} />
        <Route path="/login" element={<LoginPage />} />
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
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </>
  );
}
