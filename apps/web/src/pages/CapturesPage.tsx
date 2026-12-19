import {
  Alert,
  Anchor,
  Badge,
  Button,
  Card,
  Center,
  Group,
  Loader,
  SegmentedControl,
  Select,
  Stack,
  Text,
  Title,
  Tooltip,
} from '@mantine/core'
import { modals } from '@mantine/modals'
import { notifications } from '@mantine/notifications'
import {
  IconArchive,
  IconArrowBackUp,
  IconBuilding,
  IconCalendar,
  IconClock,
  IconCurrencyEuro,
  IconExternalLink,
  IconHome,
  IconMapPin,
  IconPlus,
  IconSparkles,
  IconStarFilled,
  IconTrash,
  IconUser,
  IconUsers,
} from '@tabler/icons-react'
import { useMemo, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import { OpportunityModal } from '../components/OpportunityModal.tsx'
import type { OpportunityPrefill } from '../components/OpportunityForm.tsx'
import {
  useCaptureCounts,
  useCaptureMutations,
  useCaptures,
  type Capture,
  type CaptureStatus,
  type Extraction,
} from '../captures.ts'
import { formatDay, localDay } from '../format.ts'
import { useTransitHint } from '../maps.ts'
import { useMe } from '../auth.ts'
import { TransitBadge } from '../components/TransitBadge.tsx'

const STATUS_LABELS: Record<CaptureStatus, string> = {
  inbox: 'À trier',
  pending: 'En attente',
  starred: 'Ajoutés',
  linked: 'En piste',
  dismissed: 'Écartés',
}

const HOUR = 3_600_000
const DAY = 24 * HOUR

/** Fraîcheur maximale affichée : repérages reçus depuis moins de… (null : tous). */
const FRESHNESS_FILTERS = [
  { value: 'all', label: 'Tous', ms: null },
  { value: '1d', label: 'Moins de 24 h', ms: DAY },
  { value: '7d', label: 'Moins de 7 jours', ms: 7 * DAY },
  { value: '14d', label: 'Moins de 14 jours', ms: 14 * DAY },
] as const
type FreshnessFilter = (typeof FRESHNESS_FILTERS)[number]['value']

/** Ordre de la liste. « seen » : celui de l'API (ajoutés d'abord, puis vus récemment). */
const SORTS = [
  { value: 'seen', label: 'Vus récemment' },
  { value: 'newest', label: 'Plus frais' },
  { value: 'oldest', label: 'Moins frais' },
] as const
type Sort = (typeof SORTS)[number]['value']

/** Âge depuis la réception : « il y a 25 min », « il y a 5 h », « il y a 3 j ». */
function formatFreshness(ms: number): string {
  if (ms < HOUR) return `il y a ${Math.max(1, Math.floor(ms / 60_000))} min`
  if (ms < DAY) return `il y a ${Math.floor(ms / HOUR)} h`
  return `il y a ${Math.floor(ms / DAY)} j`
}

/** Vert sous 24 h, bleu sous 7 jours, jaune sous 14 jours, gris au-delà. */
const freshnessColor = (ms: number) =>
  ms < DAY ? 'green' : ms < 7 * DAY ? 'blue' : ms < 14 * DAY ? 'yellow' : 'gray'

/** Âge d'un repérage : temps écoulé depuis sa première réception. */
const ageOf = (c: Capture, now: number) => now - Date.parse(c.firstSeenAt)

const EMPTY: Record<CaptureStatus, string> = {
  inbox: "Rien à trier. Les posts repérés par l'extension dans ton fil LinkedIn arrivent ici.",
  pending:
    'Aucune offre en attente. Les offres LinkedIn reçues par mail attendent ici que leur page soit lue (une par minute), puis passent à trier.',
  starred: "Aucun post ajouté avec le bouton de l'extension.",
  linked: 'Aucun repérage transformé en piste.',
  dismissed: 'Aucun repérage écarté.',
}

/** Formulaire de piste prérempli, quand la création automatique n'aboutit pas. */
function prefillOf(c: Capture): OpportunityPrefill {
  const e = c.extraction
  const author = [c.author, c.authorTitle].filter(Boolean).join(' — ')
  const facts = [
    e?.intermediary && `Société : ${e.intermediary}`,
    e?.client && `Client : ${e.client}`,
    e?.start && `Démarrage : ${e.start}`,
    e?.remote && `Télétravail : ${e.remote}`,
    e?.contactEmail && `Email : ${e.contactEmail}`,
    e?.contactPhone && `Téléphone : ${e.contactPhone}`,
  ].filter(Boolean)
  return {
    platform: c.source,
    url: c.url,
    title: e?.title ?? '',
    contractType: e?.contractType ?? '',
    location: e?.location ?? '',
    remoteDays: e?.remoteDays ?? '',
    duration: e?.duration ?? '',
    tjmMin: e?.tjmMin ?? '',
    tjmMax: e?.tjmMax ?? '',
    salaryMin: e?.salaryMin ?? '',
    salaryMax: e?.salaryMax ?? '',
    tags: e?.techs ?? [],
    notes: [
      ...facts,
      facts.length ? '' : null,
      author && `Post de ${author}`,
      c.authorUrl,
      '',
      c.text,
    ]
      .filter((line) => line !== null && line !== undefined)
      .join('\n')
      .trim(),
  }
}

const formatTjm = (e: Extraction) =>
  e.tjmMin && e.tjmMax && e.tjmMin !== e.tjmMax
    ? `${e.tjmMin}–${e.tjmMax} €/j`
    : `${e.tjmMin ?? e.tjmMax} €/j${!e.tjmMin ? ' max' : ''}`

/** « 45–55 k€/an », « 50 k€/an ». */
const formatSalary = (e: Extraction) => {
  const k = (n: number) => `${Math.round(n / 1000)}`
  const [min, max] = [e.salaryMin, e.salaryMax]
  if (min && max && min !== max) return `${k(min)}–${k(max)} k€/an`
  return `${k((min ?? max)!)} k€/an`
}

const remoteOf = (e: Extraction) =>
  e.remoteDays !== null
    ? e.remoteDays === 5
      ? 'Full remote'
      : e.remoteDays === 0
        ? 'Sur site'
        : `${e.remoteDays} j/sem de télétravail`
    : e.remote

function Fact({
  icon,
  strong,
  children,
}: {
  icon: ReactNode
  /** Info qui décide (TJM, lieu) : plus grande, en gras. */
  strong?: boolean
  children: ReactNode
}) {
  return (
    <Group gap={4} wrap="nowrap">
      {icon}
      <Text size={strong ? 'md' : 'sm'} fw={strong ? 600 : undefined}>
        {children}
      </Text>
    </Group>
  )
}

/** Minuscules sans accents, pour comparer une techno aux mots exclus. */
const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim()

/**
 * Technos exigées (pleines) puis optionnelles (contour) : ce que l'offre demande se voit
 * d'un coup d'œil. Un mot exclu est en rouge.
 */
function Techs({ techs, optional }: { techs: string[]; optional: string[] }) {
  const excluded = new Set((useMe().data?.excludedKeywords ?? []).map(fold))
  const isOptional = new Set(optional.map(fold))
  const required = techs.filter((t) => !isOptional.has(fold(t)))
  const others = techs.filter((t) => isOptional.has(fold(t)))
  const row = (label: string, list: string[], variant: 'filled' | 'outline') =>
    list.length > 0 && (
      <Group gap={4}>
        <Text size="xs" c="dimmed" w={70}>
          {label}
        </Text>
        {list.map((t) => (
          <Badge
            key={t}
            size="sm"
            variant={variant}
            color={excluded.has(fold(t)) ? 'red' : variant === 'filled' ? 'blue' : 'gray'}
          >
            {t}
          </Badge>
        ))}
      </Group>
    )
  return (
    <>
      {row('Exigé', required, 'filled')}
      {row('Optionnel', others, 'outline')}
    </>
  )
}

/**
 * Synthèse de l'offre, sous l'intitulé : d'abord ce qui décide (contrat, TJM ou salaire,
 * lieu et trajet), puis le reste en plus discret, et les technos.
 */
function Synthesis({
  e,
  optionalTechs,
  transitMinutes,
}: {
  e: Extraction
  /** Technos citées seulement comme optionnelles ou en exemple. */
  optionalTechs: string[]
  transitMinutes: number | null
}) {
  const size = 15
  const transitHint = useTransitHint()
  const color = 'var(--mantine-color-dimmed)'
  const contact = [e.contactName, e.contactEmail, e.contactPhone].filter(Boolean).join(' · ')
  return (
    <Stack gap={6} mb="xs">
      <Group gap="md">
        {e.contractType && (
          <Badge size="lg" variant="filled" color="dark">
            {e.contractType}
          </Badge>
        )}
        {(e.tjmMin || e.tjmMax) && (
          <Fact strong icon={<IconCurrencyEuro size={size} color={color} />}>
            {formatTjm(e)}
          </Fact>
        )}
        {(e.salaryMin || e.salaryMax) && (
          <Fact strong icon={<IconCurrencyEuro size={size} color={color} />}>
            {formatSalary(e)}
          </Fact>
        )}
        {e.location && (
          <Fact strong icon={<IconMapPin size={size} color={color} />}>
            {e.location}
          </Fact>
        )}
        {transitMinutes !== null && (
          <Tooltip label={transitHint}>
            <div>
              <TransitBadge minutes={transitMinutes} size="md" />
            </div>
          </Tooltip>
        )}
      </Group>
      <Group gap="md">
        {remoteOf(e) && <Fact icon={<IconHome size={size} color={color} />}>{remoteOf(e)}</Fact>}
        {e.duration && <Fact icon={<IconClock size={size} color={color} />}>{e.duration}</Fact>}
        {e.start && <Fact icon={<IconCalendar size={size} color={color} />}>{e.start}</Fact>}
        {e.intermediary && e.intermediary !== e.client && (
          <Fact icon={<IconBuilding size={size} color={color} />}>{e.intermediary}</Fact>
        )}
        {contact && <Fact icon={<IconUser size={size} color={color} />}>{contact}</Fact>}
        {e.applicants && (
          <Tooltip label="Candidats déjà sur l'offre, selon LinkedIn">
            <div>
              <Fact icon={<IconUsers size={size} color={color} />}>{e.applicants}</Fact>
            </div>
          </Tooltip>
        )}
      </Group>
      {e.techs.length > 0 && <Techs techs={e.techs} optional={optionalTechs} />}
    </Stack>
  )
}

/**
 * Client final, quand l'offre le nomme : info capitale, en vedette sous l'intitulé, avec
 * les pistes et les autres repérages chez lui.
 */
function ClientLine({ client, same }: { client: string; same: Capture['sameClient'] }) {
  const others = same?.captures ?? []
  return (
    <Group gap={6} mt={6}>
      <Badge
        size="lg"
        variant="light"
        color="grape"
        tt="none"
        leftSection={<IconBuilding size={16} />}
      >
        Client : {client}
      </Badge>
      {/* Pistes d'autres offres chez ce client : à ne pas confondre avec celle du repérage. */}
      {!!same?.opportunities.length && (
        <Text size="sm" c="dimmed">
          Déjà chez ce client :
        </Text>
      )}
      {same?.opportunities.map((o) => (
        <Tooltip key={o.id} label={`Autre offre chez ce client, en piste (étape « ${o.stage} »)`}>
          <Badge
            component={Link}
            to={`/pistes/${o.id}`}
            size="lg"
            variant="outline"
            color={o.color}
            tt="none"
            style={{ cursor: 'pointer' }}
          >
            {o.title ?? `Piste n° ${o.id}`} · {o.stage}
          </Badge>
        </Tooltip>
      ))}
      {others.length > 0 && (
        <Tooltip
          multiline
          maw={400}
          label={others.map((c) => c.title ?? `Repérage n° ${c.id}`).join(' · ')}
        >
          <Badge size="lg" variant="outline" color="grape" tt="none">
            {others.length > 1
              ? `${others.length} autres repérages chez ce client`
              : '1 autre repérage chez ce client'}
          </Badge>
        </Tooltip>
      )}
    </Group>
  )
}

function CaptureCard({
  capture: c,
  ai,
  onCreate,
  creating,
}: {
  capture: Capture
  /** Claude est configuré côté API. */
  ai: boolean
  onCreate: () => void
  creating: boolean
}) {
  const { update, remove, extract } = useCaptureMutations()
  const seen = formatDay(localDay(c.lastSeenAt))
  const age = ageOf(c, Date.now())
  const received = new Date(c.firstSeenAt).toLocaleString('fr-FR', {
    dateStyle: 'short',
    timeStyle: 'short',
  })

  return (
    <Card withBorder>
      <Group justify="space-between" align="flex-start" wrap="nowrap" mb="xs">
        <div>
          <Group gap={6} wrap="nowrap">
            {c.starred && (
              <Tooltip label="Ajouté avec le bouton de l'extension">
                <IconStarFilled size={16} color="var(--mantine-color-yellow-6)" />
              </Tooltip>
            )}
            <Anchor href={c.url} target="_blank" rel="noreferrer" fw={700} size="lg" c="inherit">
              {c.extraction?.title ?? c.author ?? `Offre ${c.source}`}
            </Anchor>
          </Group>
          {/* L'auteur du post, en second : la page entreprise ou la recruteuse. */}
          {c.extraction?.title && c.author && (
            <Text size="xs" c="dimmed" lineClamp={1}>
              {c.authorUrl ? (
                <Anchor href={c.authorUrl} target="_blank" rel="noreferrer" size="xs" c="dimmed">
                  {c.author}
                </Anchor>
              ) : (
                c.author
              )}
              {c.authorTitle && ` · ${c.authorTitle}`}
            </Text>
          )}
          {!c.extraction?.title && c.authorTitle && (
            <Text size="sm" c="dimmed" lineClamp={1}>
              {c.authorTitle}
            </Text>
          )}
          {c.extraction?.client && <ClientLine client={c.extraction.client} same={c.sameClient} />}
        </div>
        <Stack gap={4} align="flex-end">
          <Group gap={6} wrap="nowrap">
            <Tooltip label={`Reçu le ${received}`}>
              <Badge size="sm" variant="light" color={freshnessColor(age)}>
                {formatFreshness(age)}
              </Badge>
            </Tooltip>
            <Text size="xs" c="dimmed" style={{ whiteSpace: 'nowrap' }}>
              {c.source} · vu le {seen}
            </Text>
          </Group>
          {c.pageStatus === 'pending' && (
            <Tooltip label="La page de l'offre sera lue sous peu (une offre par minute) : intitulé, candidats, description">
              <Badge size="sm" variant="light" leftSection={<Loader size={10} />}>
                Lecture de l'offre…
              </Badge>
            </Tooltip>
          )}
          {c.pageStatus === 'failed' && (
            <Tooltip label="Offre disparue, ou LinkedIn a refusé la lecture : infos du mail seulement">
              <Badge size="sm" variant="light" color="gray">
                Page de l'offre non lue
              </Badge>
            </Tooltip>
          )}
        </Stack>
      </Group>

      {c.extraction && (
        <Synthesis
          e={c.extraction}
          optionalTechs={c.optionalTechs ?? []}
          transitMinutes={c.transitMinutes}
        />
      )}

      {c.dismissedAt && c.dismissReason && (
        <Alert color="gray" variant="light" p="xs" mb="xs">
          <Text size="sm">Écarté d'office : {c.dismissReason}</Text>
        </Alert>
      )}

      {c.promoteError && !c.opportunity && (
        <Alert color="orange" variant="light" p="xs" mb="xs">
          <Text size="sm">Piste non créée : {c.promoteError}</Text>
        </Alert>
      )}

      <Group gap="xs" mt="sm">
        <Button
          component="a"
          href={c.url}
          target="_blank"
          rel="noreferrer"
          variant="light"
          size="xs"
          leftSection={<IconExternalLink size={14} />}
        >
          Voir l'offre
        </Button>
        {c.opportunity ? (
          <Button component={Link} to={`/pistes/${c.opportunity.id}`} variant="light" size="xs">
            Piste : {c.opportunity.title ?? `n° ${c.opportunity.id}`}
          </Button>
        ) : (
          <Button
            size="xs"
            leftSection={<IconPlus size={14} />}
            onClick={onCreate}
            loading={creating}
          >
            Créer la piste
          </Button>
        )}
        {((ai && c.extractedBy !== 'ai') || !c.extraction) && !c.opportunity && (
          <Tooltip
            label={
              ai
                ? 'Compléter la synthèse avec Claude (lieu, TJM, société…)'
                : 'Extraire lieu, TJM, télétravail… du post'
            }
          >
            <Button
              size="xs"
              variant="subtle"
              leftSection={<IconSparkles size={14} />}
              loading={extract.isPending}
              onClick={() =>
                extract.mutate(c.id, {
                  onSuccess: (updated) => {
                    if (updated.dismissReason)
                      notifications.show({
                        color: 'gray',
                        title: 'Repérage écarté',
                        message: updated.dismissReason,
                      })
                  },
                })
              }
            >
              Analyser
            </Button>
          </Tooltip>
        )}
        {c.dismissedAt ? (
          <Button
            size="xs"
            variant="subtle"
            leftSection={<IconArrowBackUp size={14} />}
            onClick={() => update.mutate({ id: c.id, dismissed: false })}
          >
            Remettre à trier
          </Button>
        ) : (
          !c.opportunity && (
            <Button
              size="xs"
              variant="subtle"
              color="gray"
              leftSection={<IconArchive size={14} />}
              onClick={() => update.mutate({ id: c.id, dismissed: true })}
            >
              Écarter
            </Button>
          )
        )}
        {c.dismissedAt && (
          <Button
            size="xs"
            variant="subtle"
            color="red"
            leftSection={<IconTrash size={14} />}
            onClick={() => remove.mutate(c.id)}
          >
            Supprimer
          </Button>
        )}
      </Group>
    </Card>
  )
}

/** Posts repérés par l'extension navigateur, à trier ou à transformer en pistes. */
export function CapturesPage() {
  const [status, setStatus] = useState<CaptureStatus>('inbox')
  const { data, isPending, isError, error } = useCaptures(status)
  const { data: counts } = useCaptureCounts()
  const { update, promote, removeDismissed } = useCaptureMutations()
  const navigate = useNavigate()
  /** Repérage dont la piste se crée à la main (création automatique impossible). */
  const [creating, setCreating] = useState<Capture | null>(null)
  const [freshness, setFreshness] = useState<FreshnessFilter>('all')
  const [sort, setSort] = useState<Sort>('seen')

  /** Repérages de l'onglet, filtrés et triés selon leur fraîcheur. */
  const shown = useMemo(() => {
    if (!data) return []
    const now = Date.now()
    const max = FRESHNESS_FILTERS.find((f) => f.value === freshness)?.ms ?? null
    const kept = max === null ? data : data.filter((c) => ageOf(c, now) < max)
    if (sort === 'seen') return kept
    const sign = sort === 'newest' ? 1 : -1
    return [...kept].sort((a, b) => sign * (ageOf(a, now) - ageOf(b, now)))
  }, [data, freshness, sort])

  /** Crée la piste et l'ouvre ; à défaut, ouvre le formulaire prérempli. */
  const create = (c: Capture) =>
    promote.mutate(c.id, {
      onSuccess: ({ opportunityId }) => {
        notifications.show({ color: 'green', message: 'Piste créée' })
        void navigate(`/pistes/${opportunityId}`)
      },
      onError: (error) => {
        notifications.show({
          color: 'orange',
          title: 'Piste à compléter',
          message: error.message,
        })
        setCreating(c)
      },
    })

  const confirmRemoveDismissed = () =>
    modals.openConfirmModal({
      title: 'Supprimer tous les repérages écartés ?',
      children: (
        <Text size="sm">
          Tous les repérages écartés seront supprimés définitivement. Un post revu ensuite (fil
          LinkedIn, alerte) reviendra dans « À trier ».
        </Text>
      ),
      labels: { confirm: 'Tout supprimer', cancel: 'Annuler' },
      confirmProps: { color: 'red' },
      onConfirm: () =>
        removeDismissed.mutate(undefined, {
          onSuccess: ({ deleted }) =>
            notifications.show({
              color: 'gray',
              message:
                deleted > 1 ? `${deleted} repérages supprimés` : `${deleted} repérage supprimé`,
            }),
        }),
    })

  const label = (s: CaptureStatus) => {
    const n =
      s === 'inbox'
        ? counts?.inbox
        : s === 'pending'
          ? counts?.pending
          : s === 'starred'
            ? counts?.starred
            : undefined
    return n ? `${STATUS_LABELS[s]} (${n})` : STATUS_LABELS[s]
  }

  return (
    <Stack>
      <div>
        <Title order={2}>Repérages</Title>
        <Text c="dimmed">
          Missions repérées par l'extension dans ton fil LinkedIn et tes recherches de posts, avec
          leur synthèse. Crée la piste en un clic, ou écarte le post.
        </Text>
      </div>

      <Group justify="space-between">
        <SegmentedControl
          value={status}
          onChange={(v) => setStatus(v as CaptureStatus)}
          data={(Object.keys(STATUS_LABELS) as CaptureStatus[]).map((s) => ({
            value: s,
            label: label(s),
          }))}
        />
        {status === 'dismissed' && !!data?.length && (
          <Button
            variant="light"
            color="red"
            leftSection={<IconTrash size={16} />}
            loading={removeDismissed.isPending}
            onClick={confirmRemoveDismissed}
          >
            Tout supprimer
          </Button>
        )}
      </Group>

      <Group gap="xs">
        <SegmentedControl
          size="xs"
          value={freshness}
          onChange={(v) => setFreshness(v as FreshnessFilter)}
          data={FRESHNESS_FILTERS.map(({ value, label }) => ({ value, label }))}
        />
        <Select
          size="xs"
          w={160}
          aria-label="Trier par"
          allowDeselect={false}
          value={sort}
          onChange={(v) => setSort((v as Sort | null) ?? 'seen')}
          data={SORTS.map(({ value, label }) => ({ value, label }))}
        />
      </Group>

      {isPending ? (
        <Center p="xl">
          <Loader />
        </Center>
      ) : isError ? (
        <Alert color="red" title="Impossible de charger les repérages">
          {error.message}
        </Alert>
      ) : data.length === 0 ? (
        <Text c="dimmed">{EMPTY[status]}</Text>
      ) : shown.length === 0 ? (
        <Text c="dimmed">
          Aucun repérage reçu depuis{' '}
          {FRESHNESS_FILTERS.find((f) => f.value === freshness)?.label.toLowerCase()}.
        </Text>
      ) : (
        shown.map((c) => (
          <CaptureCard
            key={c.id}
            capture={c}
            ai={counts?.ai ?? false}
            onCreate={() => create(c)}
            creating={promote.isPending && promote.variables === c.id}
          />
        ))
      )}

      <OpportunityModal
        opened={creating !== null}
        onClose={() => setCreating(null)}
        prefill={creating ? prefillOf(creating) : undefined}
        onCreated={(o) => {
          if (creating) update.mutate({ id: creating.id, opportunityId: o.id })
        }}
      />
    </Stack>
  )
}
