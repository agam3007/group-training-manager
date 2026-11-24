import { BrowserRouter, Routes, Route, Navigate, useParams } from "react-router-dom"

import Dashboard from "./pages/Dashboard/Dashboard"
import Board from "./pages/Board/Board"
import AdminBoard from "./pages/AdminBoard/AdminBoard"
import AthleteWeek from "./pages/AthleteWeek/AthleteWeek"
import Settings from "./pages/Settings/Settings"
import LibraryPage from "./pages/Library/LibraryPage"

import AppLayout from "./components/layout/appLayout/AppLayout"
import AthletesPage from "./pages/Athletes/Athlete"
import GroupsPage from "./pages/Groups/Group"
import GroupDetails from "./pages/GroupDetails/GroupDetails"
import AthleteDetails from "./pages/AthleteDetails/AthleteDetails"
import TrainingPlan from "./pages/TrainingPlan/TrainingPlan"
import ProgramCalendarPage from "./pages/TrainingPlan/ProgramCalendarPage"
import Login from "./pages/Login/Login"
import Admin from "./pages/Admin/Admin"
import StaffPage from "./pages/Staff/Staff"
import StaffDetails from "./pages/StaffDetails/StaffDetails"
import { RequireAuth } from "./auth/AuthContext"

// The old weekly calendar was replaced by the training board; old links keep working.
function ToBoard({ by }: { by: "group" | "athlete" }) {
  const { groupId, athleteId } = useParams()
  return <Navigate to={`/board?${by}=${encodeURIComponent((by === "group" ? groupId : athleteId) ?? "")}`} replace />
}

function App(){

  return(

    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<Login/>} />
        <Route element={<RequireAuth><AppLayout /></RequireAuth>}>
          <Route path="/" element={<Dashboard/>} />
          <Route path="/board" element={<Board/>} />
          <Route path="/admin-board" element={<AdminBoard/>} />
          <Route path="/schedule" element={<Navigate to="/board" replace />} />
          <Route path="/schedule/group/:groupId" element={<ToBoard by="group" />} />
          <Route path="/schedule/athlete/:athleteId" element={<ToBoard by="athlete" />} />
          <Route path="/athletes" element={<AthletesPage/>} />
          <Route path="/athletes/:id" element={<AthleteDetails />} />
          <Route path="/athletes/:id/week" element={<AthleteWeek />} />
          <Route path="/groups" element={<GroupsPage/>} />
          <Route path="/groups/:id" element={<GroupDetails/>} />
          <Route path="/training-plans" element={<TrainingPlan/>} />
          <Route path="/training-plans/calendar" element={<ProgramCalendarPage/>} />
          <Route path="/staff" element={<StaffPage/>} />
          <Route path="/staff/:id" element={<StaffDetails/>} />
          <Route path="/library" element={<LibraryPage/>} />
          <Route path="/settings" element={<Settings/>} />
          <Route path="/admin" element={<Admin/>} />
        </Route>
      </Routes>
    </BrowserRouter>

  )

}

export default App