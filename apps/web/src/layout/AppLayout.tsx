import {
  AppShell,
  Badge,
  Burger,
  Button,
  Group,
  NavLink,
  ScrollArea,
  SegmentedControl,
  Text,
  Title,
} from '@mantine/core'
import { useDisclosure, useLocalStorage } from '@mantine/hooks'
import {
  IconBriefcase,
  IconBuildingBank,
  IconAddressBook,
  IconAdjustments,
  IconBuildingSkyscraper,
  IconCalendarMonth,
  IconCoin,
  IconFileText,
  IconReceipt,
  IconFlag,
  IconLayoutDashboard,
  IconLayoutKanban,
  IconPigMoney,
  IconReceipt2,
  IconArrowsExchange,
  IconRadar,
  IconReportMoney,
  IconScale,
  IconSearch,
  IconSettings,
  type Icon,
} from '@tabler/icons-react'
import { Link, NavLink as RouterNavLink, Outlet, useLocation, useNavigate } from 'react-router'
import { useCaptureCounts } from '../captures.ts'
import { CampaignSelect } from '../components/CampaignSelect.tsx'
import { NotificationBell } from '../components/NotificationBell.tsx'
import { UserMenu } from '../components/UserMenu.tsx'
import { YearSelect } from '../pages/finance/YearSelect.tsx'
import { useYear } from '../pages/finance/useYear.ts'

type DomainLink = { to: string; label: string; icon: Icon }

/** Domaines de l'application : choisis dans l'en-tête, leurs pages dans le menu de gauche. */
const DOMAINS: { key: string; label: string; icon: Icon; home: string; links: DomainLink[] }[] = [
  {
    key: 'recherche',
    label: 'Recherche',
    icon: IconSearch,
    home: '/',
    links: [
      { to: '/', label: 'Tableau de bord', icon: IconLayoutDashboard },
      { to: '/pistes', label: 'Pistes', icon: IconBriefcase },
      { to: '/reperages', label: 'Repérages', icon: IconRadar },
      { to: '/pipeline', label: 'Pipeline', icon: IconLayoutKanban },
      { to: '/contacts', label: 'Contacts', icon: IconAddressBook },
      { to: '/entreprises', label: 'Entreprises', icon: IconBuildingSkyscraper },
      { to: '/campagnes', label: 'Campagnes', icon: IconFlag },
      { to: '/parametres', label: 'Paramètres', icon: IconSettings },
    ],
  },
  {
    key: 'finances',
    label: 'Finances',
    icon: IconCoin,
    home: '/finances',
    links: [
      { to: '/finances', label: 'Synthèse mensuelle', icon: IconCoin },
      { to: '/finances/annuelle', label: 'Synthèse annuelle', icon: IconReportMoney },
      { to: '/finances/tresorerie', label: 'Trésorerie', icon: IconBuildingBank },
      { to: '/finances/budget', label: 'Budget', icon: IconReceipt2 },
      { to: '/finances/operations', label: 'Opérations', icon: IconArrowsExchange },
      { to: '/finances/caf', label: 'Plafond CAF', icon: IconScale },
      { to: '/finances/calendrier', label: 'Calendrier', icon: IconCalendarMonth },
      { to: '/finances/missions', label: 'Missions', icon: IconFileText },
      { to: '/finances/charges', label: 'Charges et cotisations', icon: IconReceipt },
      { to: '/finances/optimisation', label: 'Optimisation', icon: IconPigMoney },
      { to: '/finances/parametres', label: 'Paramètres', icon: IconAdjustments },
    ],
  },
]

/** Domaine d'une adresse : les pages /finances…, sinon la recherche. */
const domainOf = (path: string) => (path === '/finances' || path.startsWith('/finances/') ? DOMAINS[1] : DOMAINS[0])

export function AppLayout() {
  // Sous md (téléphone, tablette, téléphone en paysage) : menu fermé, ouvert par ☰ et
  // refermé au choix d'une page. À partir de md : ouvert, repliable, état gardé.
  const [opened, { toggle, close }] = useDisclosure()
  const [collapsed, setCollapsed] = useLocalStorage<boolean>({
    key: 'menu-collapsed',
    defaultValue: false,
    getInitialValueInEffect: false,
  })
  const { data: counts } = useCaptureCounts()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const domain = domainOf(pathname)
  const [year, setYear] = useYear()

  return (
    <AppShell
      header={{ height: 56 }}
      navbar={{ width: 240, breakpoint: 'md', collapsed: { mobile: !opened, desktop: collapsed } }}
      padding="md"
    >
      <AppShell.Header>
        <Group h="100%" px="md" justify="space-between" wrap="nowrap">
          <Group gap="sm" wrap="nowrap">
            <Burger
              opened={opened}
              onClick={toggle}
              hiddenFrom="md"
              size="sm"
              aria-label={opened ? 'Fermer le menu' : 'Ouvrir le menu'}
              aria-expanded={opened}
            />
            <Burger
              opened={!collapsed}
              onClick={() => setCollapsed(!collapsed)}
              visibleFrom="md"
              size="sm"
              aria-label={collapsed ? 'Ouvrir le menu' : 'Replier le menu'}
              aria-expanded={!collapsed}
            />
            <Title order={4} visibleFrom="xs" style={{ whiteSpace: 'nowrap' }}>
              Freelance Pilot
            </Title>
            <Group gap={4} wrap="nowrap" visibleFrom="sm" ml="md" component="nav" aria-label="Domaines">
              {DOMAINS.map((d) => (
                <Button
                  key={d.key}
                  component={Link}
                  to={d.home}
                  variant={d === domain ? 'light' : 'subtle'}
                  color={d === domain ? undefined : 'gray'}
                  leftSection={<d.icon size={16} />}
                  aria-current={d === domain ? 'page' : undefined}
                >
                  {d.label}
                </Button>
              ))}
            </Group>
          </Group>
          <Group gap="xs" wrap="nowrap">
            {/* Les campagnes ne concernent que la recherche. */}
            {domain.key === 'recherche' && <CampaignSelect />}
            <NotificationBell />
            <UserMenu />
          </Group>
        </Group>
      </AppShell.Header>

      <AppShell.Navbar p="xs">
        {/* Sur téléphone, l'en-tête n'a pas la place : choix du domaine en haut du menu. */}
        <SegmentedControl
          hiddenFrom="sm"
          fullWidth
          mb="xs"
          value={domain.key}
          onChange={(key) => {
            const d = DOMAINS.find((x) => x.key === key)!
            void navigate(d.home)
          }}
          data={DOMAINS.map((d) => ({ value: d.key, label: d.label }))}
        />
        {/* Année des finances : vaut pour toutes leurs pages, gardée d'une session à l'autre. */}
        {domain.key === 'finances' && (
          <Group
            justify="space-between"
            wrap="nowrap"
            px="sm"
            pb="xs"
            mb="xs"
            style={{ borderBottom: '1px solid var(--mantine-color-default-border)' }}
          >
            <Text size="sm" c="dimmed">
              Année
            </Text>
            <YearSelect year={year} onChange={setYear} />
          </Group>
        )}
        {/* Liste défilante : en paysage, l'écran est trop bas pour tous les liens. */}
        <AppShell.Section grow component={ScrollArea}>
          {domain.links.map(({ to, label, icon: LinkIcon }) => (
            <NavLink
              key={to}
              component={RouterNavLink}
              to={to}
              end={to === domain.home}
              label={label}
              leftSection={<LinkIcon size={18} />}
              rightSection={
                to === '/reperages' && counts?.inbox ? (
                  <Badge size="sm" variant="light" circle={counts.inbox < 10}>
                    {counts.inbox}
                  </Badge>
                ) : undefined
              }
              onClick={close}
            />
          ))}
        </AppShell.Section>
      </AppShell.Navbar>

      <AppShell.Main>
        <Outlet />
      </AppShell.Main>
    </AppShell>
  )
}
