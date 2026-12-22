import React from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { UIProvider } from './context/UIContext';
import { ToastProvider } from './context/ToastContext';
import { SupplierResponseInboxProvider } from './context/SupplierResponseInbox';
import { ConfirmDialogProvider } from './context/ConfirmDialogContext';
import { Spinner } from './components/ui/Spinner';
import { ProtectedRoute } from './components/ProtectedRoute';
import { Login } from './pages/Login';
import { Register } from './pages/Register';
import { Dashboard } from './pages/Dashboard';
import { CrmOverview } from './pages/CrmOverview';
import { BusinessExpensesPage } from './pages/BusinessExpensesPage';
import Orders from './pages/Orders';
import OrderDetails from './pages/OrderDetails';
import { MapPage } from './pages/MapPage';
import { StockDashboard } from './pages/StockDashboard';
import { Categories } from './pages/Categories';
import { CollectorTasks } from './pages/CollectorTasks';
import { WarehouseReceipt } from './pages/WarehouseReceipt';
import { Users } from './pages/Users';
import { ProductsPage } from './pages/ProductsPage';
import { ProductWorkflowPage } from './pages/ProductWorkflowPage';
import { TasksPage } from './pages/TasksPage';
import { DesignerKpiReport } from './pages/DesignerKpiReport';
import { ManagerActivityReport } from './pages/ManagerActivityReport';
import { SuppliersPage } from './pages/SuppliersPage';
import { SupplierDetailsPage } from './pages/SupplierDetailsPage';
import { SupplierPriceRequestsPage } from './pages/SupplierPriceRequestsPage';
import { PriceListPage } from './pages/PriceListPage';
import { ProcurementListPage } from './pages/ProcurementListPage';
import { OrderDraftProvider } from './context/OrderDraftContext';
import CreateOrderModal from './components/CreateOrderModal';
import { SupplierPortalAuthProvider } from './context/SupplierPortalAuthContext';
import { SupplierPortalLogin } from './pages/SupplierPortalLogin';
import { SupplierPortalAccess } from './pages/SupplierPortalAccess';
import { SupplierPortalOrders } from './pages/SupplierPortalOrders';
import { SupplierPortalPriceRequests } from './pages/SupplierPortalPriceRequests';
import { SupplierPortalOrderDetails } from './pages/SupplierPortalOrderDetails';
import { SupplierPortalInfoPage } from './pages/SupplierPortalInfoPage';

/** Уже авторизован — уходим с /login, сохраняя целевой URL после редиректа с защищённой страницы */
const RedirectIfAuthenticated: React.FC = () => {
  const location = useLocation();
  const from = (location.state as { from?: { pathname: string; search?: string; hash?: string } } | null)?.from;
  return <Navigate to={from || '/dashboard'} replace />;
};

const AppRoutes: React.FC = () => {
  const { user, isAuthReady, canAccessBusinessExpenses, businessExpensesAccessReady } = useAuth();

  if (!isAuthReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-surface-muted">
        <Spinner size="lg" color="brand" useLucide />
      </div>
    );
  }

  return (
    <Routes>
      <Route 
        path="/login" 
        element={user ? <RedirectIfAuthenticated /> : <Login />} 
      />
      <Route 
        path="/register" 
        element={user ? <RedirectIfAuthenticated /> : <Register />} 
      />
      
      <Route
        path="/"
        element={
          <ProtectedRoute>
            <Navigate to="/dashboard" replace />
          </ProtectedRoute>
        }
      />
      
      <Route
        path="/dashboard"
        element={
          <ProtectedRoute>
            {user?.role === 'collector' ? <Navigate to="/collector/tasks" replace /> : (
              user?.role === 'admin' || user?.role === 'purchase_manager' ? <CrmOverview /> : <Dashboard />
            )}
          </ProtectedRoute>
        }
      />

      <Route
        path="/business-expenses"
        element={<ProtectedRoute>{!businessExpensesAccessReady ? <Spinner /> : canAccessBusinessExpenses
          ? <BusinessExpensesPage /> : <Navigate to="/dashboard" replace />}</ProtectedRoute>}
      />
      <Route
        path="/procurement-selection"
        element={
          <ProtectedRoute>
            {user?.role === 'collector' ? <Navigate to="/collector/tasks" replace /> : <Dashboard />}
          </ProtectedRoute>
        }
      />
      
      <Route
        path="/orders"
        element={
          <ProtectedRoute>
            {user?.role === 'collector' ? <Navigate to="/collector/tasks" replace /> : <Orders />}
          </ProtectedRoute>
        }
      />
      
      <Route
        path="/orders/:id"
        element={
          <ProtectedRoute>
            {user?.role === 'collector' ? <Navigate to="/collector/tasks" replace /> : <OrderDetails />}
          </ProtectedRoute>
        }
      />

      <Route
        path="/products"
        element={
          <ProtectedRoute>
            <ProductsPage />
          </ProtectedRoute>
        }
      />

      <Route
        path="/workflow"
        element={
          <ProtectedRoute>
            <ProductWorkflowPage />
          </ProtectedRoute>
        }
      />

      <Route
        path="/tasks"
        element={
          <ProtectedRoute>
            <TasksPage />
          </ProtectedRoute>
        }
      />

      <Route
        path="/reports/designer-kpi"
        element={
          <ProtectedRoute>
            <DesignerKpiReport />
          </ProtectedRoute>
        }
      />

      <Route
        path="/reports/manager-activity"
        element={
          <ProtectedRoute>
            <ManagerActivityReport />
          </ProtectedRoute>
        }
      />

      <Route
        path="/suppliers"
        element={
          <ProtectedRoute>
            <SuppliersPage />
          </ProtectedRoute>
        }
      />

      <Route
        path="/suppliers/:id"
        element={
          <ProtectedRoute>
            <SupplierDetailsPage />
          </ProtectedRoute>
        }
      />
      <Route path="/suppliers/:id/price-requests" element={<ProtectedRoute><SupplierPriceRequestsPage /></ProtectedRoute>} />
      <Route path="/suppliers/:id/price-requests/:requestId" element={<ProtectedRoute><SupplierPriceRequestsPage /></ProtectedRoute>} />

      <Route
        path="/price-list"
        element={
          <ProtectedRoute>
            <PriceListPage />
          </ProtectedRoute>
        }
      />

      <Route
        path="/map"
        element={
          <ProtectedRoute>
            <MapPage />
          </ProtectedRoute>
        }
      />
      
      <Route
        path="/procurement-list"
        element={
          <ProtectedRoute>
            <ProcurementListPage />
          </ProtectedRoute>
        }
      />

      <Route
        path="/stock"
        element={
          <ProtectedRoute>
            <StockDashboard />
          </ProtectedRoute>
        }
      />
      
      <Route
        path="/categories"
        element={
          <ProtectedRoute>
            <Categories />
          </ProtectedRoute>
        }
      />
      
      <Route
        path="/collector/tasks"
        element={
          <ProtectedRoute>
            <CollectorTasks />
          </ProtectedRoute>
        }
      />
      
      <Route
        path="/warehouse/receipt"
        element={
          <ProtectedRoute>
            <WarehouseReceipt />
          </ProtectedRoute>
        }
      />
      
      <Route
        path="/users"
        element={
          <ProtectedRoute requireRole="admin">
            <Users />
          </ProtectedRoute>
        }
      />
      
      {/* Редирект неизвестных маршрутов */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
};

function ApplicationSurface() {
  const location = useLocation();
  if (/^\/supplier(?:\/|$)/.test(location.pathname)) {
    return <SupplierPortalAuthProvider><Routes>
      <Route path="/supplier/login" element={<SupplierPortalLogin />} />
      <Route path="/supplier/access" element={<SupplierPortalAccess />} />
      <Route path="/supplier/orders" element={<SupplierPortalOrders />} />
      <Route path="/supplier/orders/:id" element={<SupplierPortalOrderDetails />} />
      <Route path="/supplier/price-requests" element={<SupplierPortalPriceRequests />} />
      <Route path="/supplier/price-requests/:id" element={<SupplierPortalPriceRequests />} />
      <Route path="/supplier/catalog" element={<SupplierPortalInfoPage section="catalog" />} />
      <Route path="/supplier/documents" element={<SupplierPortalInfoPage section="documents" />} />
      <Route path="/supplier/help" element={<SupplierPortalInfoPage section="help" />} />
      <Route path="*" element={<Navigate to="/supplier/orders" replace />} />
    </Routes></SupplierPortalAuthProvider>;
  }
  return (
    <AuthProvider>
      <UIProvider>
        <OrderDraftProvider>
          <SupplierResponseInboxProvider><AppRoutes /></SupplierResponseInboxProvider>
          <CreateOrderModal />
        </OrderDraftProvider>
      </UIProvider>
    </AuthProvider>
  );
}

function App() {
  return <ToastProvider><ConfirmDialogProvider><Router><ApplicationSurface /></Router></ConfirmDialogProvider></ToastProvider>;
}

export default App;
