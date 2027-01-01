import { Alert, Anchor, Badge, Button, Card, Group, Loader, SimpleGrid, Stack, Text, Title } from '@mantine/core'
import { Link } from 'react-router'
import { Note, Notes } from '../../components/Notes.tsx'
import {
  euros,
  percent,
  useFinanceMutations,
  useSocialRate,
  type ParameterInfo,
  type SocialRate,
} from '../../finance.ts'

const REASONS: Record<Extract<SocialRate, { available: false }>['reason'], string> = {
  UNSUPPORTED: 'L’estimation ne vaut que pour une EURL à l’IS : le taux se saisit à la main.',
  NO_CHARGES: 'Saisis d’abord les charges de l’année : sans elles, la rémunération prévue est inconnue.',
  NO_PAY: 'Pas assez de rémunération prévue cette année pour estimer un taux : remplis le calendrier.',
  MODEL: 'Le modèle de l’URSSAF n’a pas pu faire le calcul. Ton taux saisi reste utilisé.',
}

const toParameters = (
  <Anchor component={Link} to="/finances/parametres?onglet=entreprise" size="sm">
    Paramètres
  </Anchor>
)

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <Text size="xs" c="dimmed">
        {label}
      </Text>
      <Text fw={600}>{value}</Text>
    </div>
  )
}

function Estimate({
  r,
  info,
}: {
  r: Extract<SocialRate, { available: true }>
  info: ParameterInfo<'SOCIAL'>
}) {
  const { setParameter } = useFinanceMutations()
  const own = info.years.find((y) => y.year === r.year)?.value
  const same = r.entered !== null && Math.abs(r.entered - r.rate) < 0.00005
  return (
    <Stack gap="xs">
      <Group justify="space-between" align="flex-end">
        <SimpleGrid cols={{ base: 2, sm: 4 }} spacing="xl">
          <Figure label="Taux estimé" value={percent(r.rate, 1)} />
          <Figure label="Taux saisi" value={r.entered === null ? 'non saisi' : percent(r.entered, 1)} />
          <Figure label="Rémunération prévue" value={euros(r.pay)} />
          <Figure label="Cotisations estimées" value={euros(r.contributions)} />
        </SimpleGrid>
        <Button
          disabled={same}
          loading={setParameter.isPending}
          onClick={() =>
            // Les prélèvements URSSAF et la création de la société déjà saisis sont gardés.
            setParameter.mutate({ key: 'SOCIAL', year: r.year, value: { ...own, rate: r.rate } })
          }
        >
          {same ? 'Taux appliqué' : `Appliquer ${percent(r.rate, 1)}`}
        </Button>
      </Group>
      {r.off && r.difference !== null && (
        <Text size="sm" c="orange.8">
          Avec le taux estimé : {euros(Math.abs(r.difference))} de cotisations en{' '}
          {r.difference < 0 ? 'moins' : 'plus'} sur l’année.
        </Text>
      )}
      <Notes size="sm">
        <Note>
          Calculé par le modèle du simulateur de l’URSSAF, sans rien lui envoyer. L’URSSAF fixe le montant définitif
          avec la régularisation, l’année suivante.
        </Note>
        <Note term="Rémunération prévue">PER payé par l’EURL compris, d’après le calendrier et les charges.</Note>
        <Note term="Création de la société">
          {r.created
            ? `${r.created.split('-').reverse().join('/')}, ${r.acre ? 'avec' : 'sans'} ACRE`
            : 'non saisie : l’année est comptée en entier'}{' '}
          ({toParameters}).
        </Note>
      </Notes>
    </Stack>
  )
}

/** Taux de cotisations estimé par le modèle de l'URSSAF, à comparer au taux saisi et à appliquer. */
export function SocialRateCard({ info, year }: { info: ParameterInfo<'SOCIAL'>; year: number }) {
  const { data, isPending, isError, error } = useSocialRate(year)
  return (
    <Card withBorder>
      <Group gap="xs" mb="xs">
        <Title order={4}>Taux de cotisations</Title>
        {data?.available && (
          <Badge variant="light" color={data.scaleYear < year ? 'orange' : 'gray'}>
            Barèmes {data.scaleYear}
          </Badge>
        )}
      </Group>
      {isPending ? (
        <Loader size="sm" />
      ) : isError ? (
        <Alert color="red">{error.message}</Alert>
      ) : data.available ? (
        <Estimate r={data} info={info} />
      ) : (
        <Text size="sm" c="dimmed">
          {REASONS[data.reason]}
        </Text>
      )}
    </Card>
  )
}
