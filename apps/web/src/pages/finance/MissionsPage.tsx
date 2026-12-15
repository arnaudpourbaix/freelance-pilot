import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  Card,
  Center,
  Group,
  Loader,
  Modal,
  NumberInput,
  SimpleGrid,
  Stack,
  Text,
  Textarea,
  TextInput,
  Title,
  Tooltip,
} from '@mantine/core'
import { DateInput } from '@mantine/dates'
import { useForm } from '@mantine/form'
import { useMediaQuery } from '@mantine/hooks'
import { modals } from '@mantine/modals'
import { IconFileText, IconPencil, IconPlus, IconTrash } from '@tabler/icons-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { CompanySelect } from '../../components/CompanySelect.tsx'
import { formatDay, today } from '../../format.ts'
import { euros, useFinanceMutations, useMissions, type Mission } from '../../finance.ts'
import { useYear } from './useYear.ts'
import { Note, Notes } from '../../components/Notes.tsx'

function MissionModal({
  mission,
  year,
  onClose,
}: {
  mission?: Mission
  year: number
  onClose: () => void
}) {
  const mobile = useMediaQuery('(max-width: 48em)')
  const { createMission, updateMission } = useFinanceMutations()
  const form = useForm({
    initialValues: {
      companyId: mission?.company.id ?? null,
      tjm: mission?.tjm ?? ('' as number | ''),
      paymentDays: mission?.paymentDays ?? (30 as number | ''),
      // Nouvelle mission : aujourd'hui pour l'année en cours, sinon le 1er janvier de l'année choisie.
      startDate: mission?.startDate ?? (today().startsWith(String(year)) ? today() : `${year}-01-01`),
      endDate: mission?.endDate ?? null,
      role: mission?.role ?? '',
      clientSigner: mission?.clientSigner ?? '',
      notes: mission?.notes ?? '',
    },
    validate: {
      companyId: (v) => (v ? null : 'Client obligatoire'),
      tjm: (v) => (typeof v === 'number' && v > 0 ? null : 'TJM obligatoire'),
      paymentDays: (v) =>
        typeof v === 'number' && v >= 0 && v <= 120 ? null : 'Entre 0 et 120 jours',
      startDate: (v) => (v ? null : 'Date de début obligatoire'),
      endDate: (v, all) =>
        v && all.startDate && v < all.startDate ? 'La fin doit suivre le début' : null,
    },
  })

  const submit = form.onSubmit((v) => {
    const input = {
      companyId: v.companyId!,
      tjm: v.tjm as number,
      paymentDays: v.paymentDays as number,
      startDate: v.startDate,
      endDate: v.endDate || null,
      role: v.role.trim() || null,
      clientSigner: v.clientSigner.trim() || null,
      notes: v.notes.trim() || null,
    }
    if (mission) updateMission.mutate({ id: mission.id, ...input }, { onSuccess: onClose })
    else createMission.mutate(input, { onSuccess: onClose })
  })

  return (
    <Modal
      opened
      onClose={onClose}
      title={mission ? `Mission chez ${mission.company.name}` : 'Nouvelle mission'}
      fullScreen={mobile}
    >
      <form onSubmit={submit}>
        <Stack>
          <CompanySelect
            label="Client"
            value={form.values.companyId}
            onChange={(c) => form.setFieldValue('companyId', c?.id ?? null)}
            error={form.errors.companyId}
          />
          <SimpleGrid cols={2}>
            <NumberInput
              label="TJM (€ HT)"
              min={1}
              allowDecimal={false}
              allowNegative={false}
              thousandSeparator=" "
              {...form.getInputProps('tjm')}
            />
            <NumberInput
              label="Délai de paiement"
              description="Après la facture du 1er du mois suivant : à 30 jours, janvier est encaissé en mars"
              min={0}
              max={120}
              allowDecimal={false}
              allowNegative={false}
              suffix=" jours"
              {...form.getInputProps('paymentDays')}
            />
          </SimpleGrid>
          <SimpleGrid cols={2}>
            <DateInput
              label="Début"
              valueFormat="DD/MM/YYYY"
              locale="fr"
              {...form.getInputProps('startDate')}
            />
            <DateInput
              label="Fin"
              placeholder="Sans date de fin"
              valueFormat="DD/MM/YYYY"
              locale="fr"
              clearable
              {...form.getInputProps('endDate')}
            />
          </SimpleGrid>
          <SimpleGrid cols={2}>
            <TextInput label="Poste" placeholder="Tech Lead" maxLength={100} {...form.getInputProps('role')} />
            <TextInput
              label="Signataire client"
              description="Sur le CRA"
              maxLength={100}
              {...form.getInputProps('clientSigner')}
            />
          </SimpleGrid>
          <Textarea label="Notes" autosize minRows={2} maxLength={2000} {...form.getInputProps('notes')} />
          <Group justify="flex-end">
            <Button variant="default" onClick={onClose}>
              Annuler
            </Button>
            <Button type="submit" loading={createMission.isPending || updateMission.isPending}>
              Enregistrer
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  )
}

export function MissionsPage() {
  const { data: missions, isPending, isError, error } = useMissions()
  const { removeMission } = useFinanceMutations()
  const [editing, setEditing] = useState<Mission | 'new' | null>(null)
  const [year] = useYear()
  const day = today()
  const month = day.slice(0, 7)
  // Missions qui couvrent au moins un jour de l'année choisie.
  const shown = (missions ?? []).filter(
    (m) => m.startDate <= `${year}-12-31` && (!m.endDate || m.endDate >= `${year}-01-01`),
  )

  const confirmRemove = (m: Mission) =>
    modals.openConfirmModal({
      title: 'Supprimer la mission ?',
      children: (
        <Text size="sm">
          Ses jours ne compteront plus dans le chiffre d’affaires. Les congés saisis restent dans le
          calendrier.
        </Text>
      ),
      labels: { confirm: 'Supprimer', cancel: 'Annuler' },
      confirmProps: { color: 'red' },
      onConfirm: () => removeMission.mutate(m.id),
    })

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={2}>Missions {year}</Title>
        <Button leftSection={<IconPlus size={16} />} onClick={() => setEditing('new')}>
          Nouvelle mission
        </Button>
      </Group>
      {isPending ? (
        <Center p="xl">
          <Loader />
        </Center>
      ) : isError ? (
        <Alert color="red">{error.message}</Alert>
      ) : !shown.length ? (
        <Notes size="md">
          <Note>
            Aucune mission en {year}
            {missions.length > 0 && ' (les autres années se choisissent dans le menu)'}.
          </Note>
          <Note>Une mission donne le TJM des jours travaillés et l’en-tête du compte rendu d’activité.</Note>
        </Notes>
      ) : (
        <Stack gap="sm">
          {shown.map((m) => {
            const current = m.startDate <= day && (!m.endDate || m.endDate >= day)
            // CRA du mois en cours pendant la mission, sinon de son dernier mois.
            const craMonth = current ? month : (m.endDate ?? m.startDate).slice(0, 7)
            return (
              <Card key={m.id} withBorder>
                <Group justify="space-between" wrap="nowrap" align="flex-start">
                  <div>
                    <Group gap="xs">
                      <Text fw={600}>{m.company.name}</Text>
                      {current && (
                        <Badge size="sm" color="teal" variant="light">
                          En cours
                        </Badge>
                      )}
                    </Group>
                    <Text size="sm">
                      {euros(m.tjm)} / jour · du {formatDay(m.startDate)}
                      {m.endDate ? ` au ${formatDay(m.endDate)}` : ', sans date de fin'} · payée à{' '}
                      {m.paymentDays} jours
                    </Text>
                    {(m.role || m.clientSigner) && (
                      <Text size="sm" c="dimmed">
                        {[m.role, m.clientSigner && `signataire : ${m.clientSigner}`]
                          .filter(Boolean)
                          .join(' · ')}
                      </Text>
                    )}
                    {m.notes && (
                      <Text size="sm" c="dimmed" style={{ whiteSpace: 'pre-wrap' }}>
                        {m.notes}
                      </Text>
                    )}
                  </div>
                  <Group gap={4} wrap="nowrap">
                    <Tooltip label="Compte rendu d’activité">
                      <ActionIcon
                        component={Link}
                        to={`/finances/cra/${m.id}?mois=${craMonth}`}
                        variant="subtle"
                        aria-label="Compte rendu d’activité"
                      >
                        <IconFileText size={18} />
                      </ActionIcon>
                    </Tooltip>
                    <Tooltip label="Modifier">
                      <ActionIcon variant="subtle" aria-label="Modifier" onClick={() => setEditing(m)}>
                        <IconPencil size={18} />
                      </ActionIcon>
                    </Tooltip>
                    <Tooltip label="Supprimer">
                      <ActionIcon
                        variant="subtle"
                        color="red"
                        aria-label="Supprimer"
                        onClick={() => confirmRemove(m)}
                      >
                        <IconTrash size={18} />
                      </ActionIcon>
                    </Tooltip>
                  </Group>
                </Group>
              </Card>
            )
          })}
        </Stack>
      )}
      {editing && (
        <MissionModal
          mission={editing === 'new' ? undefined : editing}
          year={year}
          onClose={() => setEditing(null)}
        />
      )}
    </Stack>
  )
}
