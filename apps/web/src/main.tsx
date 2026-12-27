import '@mantine/core/styles.css'
import '@mantine/dates/styles.css'
import '@mantine/notifications/styles.css'

import { MantineProvider } from '@mantine/core'
import { DatesProvider } from '@mantine/dates'
import { ModalsProvider } from '@mantine/modals'
import { Notifications } from '@mantine/notifications'
import { QueryClientProvider } from '@tanstack/react-query'
import dayjs from 'dayjs'
import customParseFormat from 'dayjs/plugin/customParseFormat'
import 'dayjs/locale/fr'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider, createBrowserRouter } from 'react-router'
import App from './App.tsx'
import { setUnauthorizedHandler } from './api.ts'
import { signedOut } from './auth.ts'
import { EnvironmentBadge } from './components/EnvironmentBadge.tsx'
import { queryClient } from './queries.ts'
import { theme } from './theme.ts'

// Dates tapées au clavier : lues selon le format affiché (31/12/2025), pas à l'américaine.
dayjs.extend(customParseFormat)

setUnauthorizedHandler(signedOut)

/**
 * Routeur « data » : les routes restent dans App (Routes), mais useBlocker y est disponible
 * (avertissement avant de quitter une page aux saisies non enregistrées).
 */
const router = createBrowserRouter([
  {
    path: '*',
    element: (
      <ModalsProvider>
        <Notifications position="top-right" />
        <EnvironmentBadge />
        <App />
      </ModalsProvider>
    ),
  },
])

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MantineProvider theme={theme} defaultColorScheme="auto">
      <DatesProvider settings={{ locale: 'fr', firstDayOfWeek: 1 }}>
        <QueryClientProvider client={queryClient}>
          <RouterProvider router={router} />
        </QueryClientProvider>
      </DatesProvider>
    </MantineProvider>
  </StrictMode>,
)
