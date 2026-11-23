import { useEffect } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { getLoadMethodSetting } from "@/api/orgSettings";
import { setActiveLoadMethod } from "@/load/loadEngine";
import Sidebar from "../sideBar/SideBar";
import AppHeader from "../header/AppHeader";
import "./AppLayout.css";

export default function AppLayout() {
  const location = useLocation();

  // the organisation's load method is read once; the load engine uses it everywhere
  useEffect(() => {
    getLoadMethodSetting()
      .then((m) => setActiveLoadMethod(m.method))
      .catch(() => undefined);
  }, []);

  const isNoPaddingPage = location.pathname.startsWith("/schedule") || location.pathname.startsWith("/training-plans/");

  return (
    <div className="app-layout">
      <Sidebar />

      <div className="app-main">
        <AppHeader />
        <div className={`app-content ${isNoPaddingPage ? "no-padding" : ""}`}>
          <Outlet />
        </div>
      </div>
    </div>
  );
}