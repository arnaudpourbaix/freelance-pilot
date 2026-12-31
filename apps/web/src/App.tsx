import { Alert, Button, Center, Loader, Stack } from '@mantine/core'
import { Navigate, Route, Routes } from 'react-router'
import { useMe } from './auth.ts'
import { AppLayout } from './layout/AppLayout.tsx'
import { DashboardPage } from './pages/DashboardPage.tsx'
import { OpportunitiesPage } from './pages/OpportunitiesPage.tsx'
import { OpportunityDetailPage } from './pages/OpportunityDetailPage.tsx'
import { CampaignsPage } from './pages/CampaignsPage.tsx'
import { CapturesPage } from './pages/CapturesPage.tsx'
import { LoginPage } from './pages/LoginPage.tsx'
import { ContactsPage } from './pages/ContactsPage.tsx'
import { CompaniesPage } from './pages/CompaniesPage.tsx'
import { PipelinePage } from './pages/PipelinePage.tsx'
import { SettingsPage } from './pages/SettingsPage.tsx'
import { CraPage } from './pages/finance/CraPage.tsx'
import { FinanceCalendarPage } from './pages/finance/FinanceCalendarPage.tsx'
import { FinanceSettingsPage } from './pages/finance/FinanceSettingsPage.tsx'
import { FinanceSummaryPage } from './pages/finance/FinanceSummaryPage.tsx'
import { TreasuryPage } from './pages/finance/TreasuryPage.tsx'
import { MonthSummaryPage } from './pages/finance/MonthSummaryPage.tsx'
import { BudgetPage } from './pages/finance/BudgetPage.tsx'
import { OperationsPage } from './pages/finance/OperationsPage.tsx'
import { InvoicesPage } from './pages/finance/InvoicesPage.tsx'
import { MissionsPage } from './pages/finance/MissionsPage.tsx'
import { ChargesPage } from './pages/finance/ChargesPage.tsx'
import { OptimizationPage } from './pages/finance/OptimizationPage.tsx'

export default function App() {
  const { data: me, isPending, isError, error, refetch } = useMe()

  if (isPending) {
    return (
      <Center h="100dvh">
        <Loader />
      </Center>
    )
  }
  if (isError) {
    return (
      <Center h="100dvh" p="md">
        <Stack align="center">
          <Alert color="red" title="Serveur injoignable">
            {error.message}
          </Alert>
          <Button variant="default" onClick={() => void refetch()}>
            Réessayer
          </Button>
        </Stack>
      </Center>
    )
  }
  // Sans session, seule la page de connexion est accessible.
  if (!me) {
    return (
      <Routes>
        <Route path="login" element={<LoginPage />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    )
  }

  return (
    <Routes>
      <Route path="login" element={<Navigate to="/" replace />} />
      <Route element={<AppLayout />}>
        <Route index element={<DashboardPage />} />
        <Route path="pistes" element={<OpportunitiesPage />} />
        <Route path="pistes/:id" element={<OpportunityDetailPage />} />
        <Route path="reperages" element={<CapturesPage />} />
        <Route path="pipeline" element={<PipelinePage />} />
        <Route path="contacts" element={<ContactsPage />} />
        <Route path="entreprises" element={<CompaniesPage />} />
        <Route path="campagnes" element={<CampaignsPage />} />
        <Route path="parametres" element={<SettingsPage />} />
        <Route path="finances" element={<MonthSummaryPage />} />
        <Route path="finances/annuelle" element={<FinanceSummaryPage view="year" />} />
        <Route path="finances/caf" element={<FinanceSummaryPage view="caf" />} />
        <Route path="finances/tresorerie" element={<TreasuryPage />} />
        <Route path="finances/budget" element={<BudgetPage />} />
        <Route path="finances/operations" element={<OperationsPage />} />
        <Route path="finances/factures" element={<InvoicesPage />} />
        <Route path="finances/calendrier" element={<FinanceCalendarPage />} />
        <Route path="finances/missions" element={<MissionsPage />} />
        <Route path="finances/charges" element={<ChargesPage />} />
        <Route path="finances/optimisation" element={<OptimizationPage />} />
        <Route path="finances/cra/:id" element={<CraPage />} />
        <Route path="finances/parametres" element={<FinanceSettingsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}
