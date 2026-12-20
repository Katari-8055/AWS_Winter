import { Snowflake } from 'lucide-react';
import { Link, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/AppShell.jsx';
import { HOME_FOR, RequireAuth, RequireRole } from './auth/guards.jsx';
import { useAuth } from './auth/AuthContext.jsx';
import LoginPage from './pages/LoginPage.jsx';
import TaskBoardPage from './pages/TaskBoardPage.jsx';
import MyDeliveriesPage from './pages/MyDeliveriesPage.jsx';
import ShelterRequestsPage from './pages/ShelterRequestsPage.jsx';
import ShelterRequestDetailPage from './pages/ShelterRequestDetailPage.jsx';
import NewRequestPage from './pages/NewRequestPage.jsx';
import CentreStockPage from './pages/CentreStockPage.jsx';
import CentreClaimsPage from './pages/CentreClaimsPage.jsx';
import CentreLedgerPage from './pages/CentreLedgerPage.jsx';
import AdminPage from './pages/AdminPage.jsx';
import AdminStockPage from './pages/AdminStockPage.jsx';
import AdminDeliveriesPage from './pages/AdminDeliveriesPage.jsx';
import AdminOrgsPage from './pages/AdminOrgsPage.jsx';
import AdminToolsPage from './pages/AdminToolsPage.jsx';
import ProofLabPage from './pages/ProofLabPage.jsx';
import HealthPage from './pages/HealthPage.jsx';
import SignUpPage from './pages/SignUpPage.jsx';
import PendingPage from './pages/PendingPage.jsx';
import AdminRegistrationsPage from './pages/AdminRegistrationsPage.jsx';

/**
 * Sends a signed-in user to their own home, a user waiting for approval to the
 * waiting screen, and everyone else to sign in.
 */
function HomeRedirect() {
  const { session, pending, restoring } = useAuth();
  if (restoring) return null;
  if (session) return <Navigate to={HOME_FOR[session.role]} replace />;
  return <Navigate to={pending ? '/pending' : '/login'} replace />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/signup" element={<SignUpPage />} />
      <Route path="/pending" element={<PendingPage />} />
      <Route path="/health" element={<HealthPage />} />

      <Route
        element={
          <RequireAuth>
            <AppShell />
          </RequireAuth>
        }
      >
        <Route
          path="/volunteer"
          element={
            <RequireRole role="volunteer">
              <TaskBoardPage />
            </RequireRole>
          }
        />
        <Route
          path="/volunteer/deliveries"
          element={
            <RequireRole role="volunteer">
              <MyDeliveriesPage />
            </RequireRole>
          }
        />

        {/*
          An admin reads every shelter's requests here: GET /requests answers an
          admin with `scope: 'all'`. Raising one is still shelter-only, because
          a request belongs to a shelter and an admin account has no org.
        */}
        <Route
          path="/shelter"
          element={
            <RequireRole role={['shelter', 'admin']}>
              <ShelterRequestsPage />
            </RequireRole>
          }
        />
        <Route
          path="/shelter/new"
          element={
            <RequireRole role="shelter">
              <NewRequestPage />
            </RequireRole>
          }
        />
        <Route
          path="/shelter/requests/:id"
          element={
            <RequireRole role={['shelter', 'admin']}>
              <ShelterRequestDetailPage />
            </RequireRole>
          }
        />

        <Route
          path="/centre"
          element={
            <RequireRole role="centre">
              <CentreStockPage />
            </RequireRole>
          }
        />
        <Route
          path="/centre/claims"
          element={
            <RequireRole role="centre">
              <CentreClaimsPage />
            </RequireRole>
          }
        />
        <Route
          path="/centre/ledger"
          element={
            <RequireRole role="centre">
              <CentreLedgerPage />
            </RequireRole>
          }
        />

        <Route
          path="/admin"
          element={
            <RequireRole role="admin">
              <AdminPage />
            </RequireRole>
          }
        />
        {(
          [
            ['/admin/stock', <AdminStockPage key="stock" />],
            ['/admin/deliveries', <AdminDeliveriesPage key="deliveries" />],
            ['/admin/registrations', <AdminRegistrationsPage key="registrations" />],
            ['/admin/organisations', <AdminOrgsPage key="orgs" />],
            ['/admin/tools', <AdminToolsPage key="tools" />],
          ] as const
        ).map(([path, page]) => (
          <Route key={path} path={path} element={<RequireRole role="admin">{page}</RequireRole>} />
        ))}
        {/*
          The Proof Lab is open to an admin and a volunteer: it is the demo of
          the concurrency guarantee, and a volunteer is the person the
          guarantee protects.
        */}
        <Route
          path="/proof-lab"
          element={
            <RequireRole role={['admin', 'volunteer']}>
              <ProofLabPage />
            </RequireRole>
          }
        />
      </Route>

      <Route path="/" element={<HomeRedirect />} />
      <Route
        path="*"
        element={
          <div className="mx-auto max-w-md px-6 py-20 text-center">
            <p className="wr-figure text-7xl text-ink/15" aria-hidden="true">
              404
            </p>
            <Snowflake
              className="wr-spin-slow mx-auto -mt-4 h-10 w-10 text-accent-blue/60"
              aria-hidden="true"
            />
            <h1 className="wr-display mt-4 text-2xl text-ink">That page does not exist</h1>
            <p className="mt-2 text-sm leading-relaxed text-ink-soft">
              Check the address, or go back a step.
            </p>
            <Link
              to="/"
              className="mt-6 inline-flex min-h-[44px] items-center justify-center rounded-control bg-amber px-5 text-sm font-bold text-navy shadow-card transition hover:bg-amber/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-blue"
            >
              Back to the start
            </Link>
          </div>
        }
      />
    </Routes>
  );
}
