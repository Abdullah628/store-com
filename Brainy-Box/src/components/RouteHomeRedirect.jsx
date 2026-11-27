import { Navigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth.jsx';

// Smart "/" redirect: masters with no active company land on /admin/companies
// (they need to pick one). Everyone else goes to the dashboard.
export default function RouteHomeRedirect() {
  const { isMaster, company } = useAuth();
  if (isMaster && !company) {
    return <Navigate to="/admin/companies" replace />;
  }
  return <Navigate to="/dashboard" replace />;
}
