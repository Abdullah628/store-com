import { Routes, Route, Navigate } from 'react-router-dom';
import Layout from './components/Layout.jsx';
import RequireAuth from './components/RequireAuth.jsx';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Products from './pages/Products.jsx';
import Orders from './pages/Orders.jsx';
import Deliveries from './pages/Deliveries.jsx';
import DeliveryDetail from './pages/DeliveryDetail.jsx';
import Invoices from './pages/Invoices.jsx';
import Expenses from './pages/Expenses.jsx';
import Lots from './pages/Lots.jsx';
import Companies from './pages/Companies.jsx';
import Finance from './pages/Finance.jsx';
import Users from './pages/Users.jsx';
import Purchases from './pages/Purchases.jsx';
import Email from './pages/Email.jsx';
import Messaging from './pages/Messaging.jsx';
import Customers from './pages/Customers.jsx';
import Coupons from './pages/Coupons.jsx';
import PopupCampaigns from './pages/PopupCampaigns.jsx';
import Carts from './pages/Carts.jsx';
import MarketingDashboard from './pages/MarketingDashboard.jsx';
import Children from './pages/Children.jsx';
import Calendar from './pages/Calendar.jsx';
import ActivityLog from './pages/ActivityLog.jsx';
import Automations from './pages/Automations.jsx';
import AutomationLogs from './pages/AutomationLogs.jsx';
import AutomationAnalytics from './pages/AutomationAnalytics.jsx';
import AutomationFlowBuilder from './pages/AutomationFlowBuilder.jsx';
import Appearance from './pages/Appearance.jsx';
import CompanyProfile from './pages/CompanyProfile.jsx';
import StorefrontSettings from './pages/StorefrontSettings.jsx';
import StorefrontPageEditor from './pages/StorefrontPageEditor.jsx';
import Blog from './pages/Blog.jsx';
import AiAnalysis from './pages/AiAnalysis.jsx';
import Settings from './pages/Settings.jsx';
import ChangePassword from './pages/ChangePassword.jsx';
import Developers from './pages/Developers.jsx';
import RouteHomeRedirect from './components/RouteHomeRedirect.jsx';
import PublicTracking from './pages/PublicTracking.jsx';

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      {/* Public customer-facing tracking page. Outside RequireAuth so
          the merchant can share the link with their customers without
          forcing them to log in. The `companyId` segment scopes the
          link to a specific tenant so we can render the matching
          company's logo, favicon, and title — without it, customers
          across all merchants would see the same generic branding. */}
      <Route
        path="/:companyId/track/:consignmentId"
        element={<PublicTracking />}
      />
      <Route
        element={
          <RequireAuth>
            <Layout />
          </RequireAuth>
        }
      >
        <Route path="/" element={<RouteHomeRedirect />} />
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/products" element={<Products />} />
        <Route path="/orders" element={<Orders />} />
        <Route path="/carts" element={<Carts />} />
        <Route path="/marketing" element={<MarketingDashboard />} />
        <Route path="/coupons" element={<Coupons />} />
        <Route path="/popup-campaigns" element={<PopupCampaigns />} />
        <Route path="/deliveries" element={<Deliveries />} />
        <Route path="/deliveries/:id" element={<DeliveryDetail />} />
        <Route path="/invoices" element={<Invoices />} />
        <Route path="/expenses" element={<Expenses />} />
        <Route path="/lots" element={<Lots />} />
        <Route path="/finance" element={<Finance />} />
        <Route path="/users" element={<Users />} />
        <Route path="/purchases" element={<Purchases />} />
        <Route path="/email" element={<Email />} />
        <Route path="/messaging" element={<Messaging />} />
        <Route path="/customers" element={<Customers />} />
        <Route path="/children" element={<Children />} />
        <Route path="/calendar" element={<Calendar />} />
        <Route path="/activity-log" element={<ActivityLog />} />
        <Route path="/automations" element={<Automations />} />
        <Route path="/automations/logs" element={<AutomationLogs />} />
        <Route path="/automations/flow/new" element={<AutomationFlowBuilder />} />
        <Route path="/automations/flow/:id/edit" element={<AutomationFlowBuilder />} />
        <Route path="/automations/:id" element={<AutomationAnalytics />} />
        <Route path="/admin/companies" element={<Companies />} />
        <Route path="/appearance" element={<Appearance />} />
        <Route path="/profile" element={<CompanyProfile />} />
        <Route path="/storefront-settings" element={<StorefrontSettings />} />
        {/* Pages grid lives as a tab inside StorefrontSettings; this is
            the per-page editor reached from that grid. */}
        <Route path="/storefront-pages/:slug" element={<StorefrontPageEditor />} />
        <Route path="/blog" element={<Blog />} />
        <Route path="/ai-analysis" element={<AiAnalysis />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/developers" element={<Developers />} />
        <Route path="/change-password" element={<ChangePassword />} />
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Route>
    </Routes>
  );
}
