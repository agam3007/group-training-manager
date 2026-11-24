import { Home, CalendarDays, LayoutGrid, Library as LibraryIcon, Settings as SettingsIcon, Users, Dumbbell, User, UserCog, Folder, LogOut, Shield } from "lucide-react";
import { NavLink, useNavigate } from "react-router-dom";
import "./SideBar.css";
import { useAuth } from "@/auth/AuthContext";
import { useLang } from "@/i18n/LanguageContext";

export default function Sidebar() {
  const { session, profile, logout } = useAuth();
  const { t } = useLang();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate("/login");
  };

  const items = [
    { to: "/", icon: Home, label: t("nav.dashboard") },
    { to: "/board", icon: CalendarDays, label: t("nav.board") },
    { to: "/admin-board", icon: LayoutGrid, label: t("nav.adminBoard") },
    { to: "/library", icon: LibraryIcon, label: t("nav.library") },
    { to: "/groups", icon: Users, label: t("nav.groups") },
    { to: "/athletes", icon: User, label: t("nav.athletes") },
    { to: "/staff", icon: UserCog, label: t("nav.staff") },
    { to: "/training-plans", icon: Folder, label: t("nav.trainingPlans") },
    { to: "/settings", icon: SettingsIcon, label: t("nav.settings") },
    ...(profile?.isPlatformAdmin
      ? [{ to: "/admin", icon: Shield, label: t("nav.admin") }]
      : []),
  ];

  return (
    <div className="sidebar">
      <div className="sidebar-logo">
        <Dumbbell size={28}/>
      </div>

      <div className="sidebar-menu">
        {items.map(item => (
          <NavLink
            key={item.to}
            to={item.to}
            className={({isActive}) =>
              isActive ? "sidebar-item active" : "sidebar-item"
            }
          >
            <item.icon size={22}/>
            <span className="tooltip">{item.label}</span>
          </NavLink>
        ))}
      </div>

      <div className="sidebar-user">
        <div className="sidebar-user-email" title={session?.user?.email ?? ""}>
          {session?.user?.email}
        </div>
        <button className="sidebar-logout" onClick={handleLogout} title={t("nav.signOut")}>
          <LogOut size={18}/>
        </button>
      </div>
    </div>
  );
}