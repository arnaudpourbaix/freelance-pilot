import {
  Button,
  Card,
  Group,
  NumberInput,
  Switch,
  TagsInput,
  Text,
  TextInput,
  Title,
} from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { IconCheck } from '@tabler/icons-react'
import { useState } from 'react'
import { useUnsavedChanges } from '../unsaved.ts'
import { useCaptureCounts } from '../captures.ts'
import { useMe } from '../auth.ts'
import { useUpdateItinerary } from '../maps.ts'
import { Note, Notes } from './Notes.tsx'

/**
 * Adresse de départ des itinéraires vers le lieu des pistes, et tri d'office des
 * repérages : temps de trajet maximum, âge maximum, offres sans télétravail, mots exclus.
 */
export function HomeAddressCard() {
  const me = useMe().data
  const currentAddress = me?.homeAddress ?? ''
  const currentLabel = me?.homeLabel ?? ''
  const currentMax = me?.maxTransitMinutes ?? null
  const currentAge = me?.maxCaptureAgeDays ?? null
  const transit = useCaptureCounts().data?.transit
  const update = useUpdateItinerary()
  const [address, setAddress] = useState(currentAddress)
  const [label, setLabel] = useState(currentLabel)
  const [max, setMax] = useState<string | number>(currentMax ?? '')
  const [age, setAge] = useState<string | number>(currentAge ?? '')
  const nextAddress = address.trim().replace(/\s+/g, ' ')
  const nextLabel = label.trim().replace(/\s+/g, ' ')
  const nextMax = typeof max === 'number' ? max : null
  const nextAge = typeof age === 'number' ? age : null
  const changed =
    nextAddress !== currentAddress ||
    nextLabel !== currentLabel ||
    nextMax !== currentMax ||
    nextAge !== currentAge
  const save = () =>
    update
      .mutateAsync({
        ...(nextAddress !== currentAddress && { homeAddress: nextAddress || null }),
        homeLabel: nextLabel || null,
        ...(nextMax !== currentMax && { maxTransitMinutes: nextMax }),
        ...(nextAge !== currentAge && { maxCaptureAgeDays: nextAge }),
      })
      // L'erreur éventuelle est affichée par la notification commune des enregistrements.
      .then(() => notifications.show({ color: 'green', message: 'Itinéraires enregistrés' }))
  useUnsavedChanges(changed, save)

  return (
    <Card withBorder>
      <Title order={4}>Itinéraires et tri des repérages</Title>
      <Notes size="sm" mb="sm">
        <Note>
          Point de départ des itinéraires en transports en commun (train, métro, bus) proposés à côté du lieu d'une
          piste.
        </Note>
        <Note term="Vide">Google Maps part de ta position.</Note>
      </Notes>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void save().catch(() => {})
        }}
      >
        <Group align="flex-end" gap="xs">
          <TextInput
            label="Nom"
            description="Affiché à la place de l'adresse"
            placeholder="Domicile"
            maxLength={40}
            w={160}
            value={label}
            onChange={(e) => setLabel(e.currentTarget.value)}
          />
          <TextInput
            label="Adresse de départ"
            placeholder="ex. 1 place du Capitole, Toulouse"
            maxLength={300}
            style={{ flex: '1 1 280px' }}
            value={address}
            onChange={(e) => setAddress(e.currentTarget.value)}
          />
          <NumberInput
            label="Trajet maximum (minutes)"
            placeholder="Aucun"
            min={10}
            max={600}
            step={5}
            allowDecimal={false}
            allowNegative={false}
            w={200}
            value={max}
            onChange={setMax}
          />
          <NumberInput
            label="Âge maximum (jours)"
            placeholder="Aucun"
            min={1}
            max={365}
            allowDecimal={false}
            allowNegative={false}
            w={200}
            value={age}
            onChange={setAge}
          />
          <Button
            type="submit"
            leftSection={<IconCheck size={16} />}
            disabled={!changed}
            loading={update.isPending}
          >
            Enregistrer
          </Button>
        </Group>
      </form>
      <Notes mt="xs">
        <Note term="Trajet maximum">
          un repérage dont le lieu est plus loin de l'adresse de départ, en transports en commun un matin de
          semaine, est écarté d'office (sauf full remote ou ajouté avec le bouton de l'extension).
        </Note>
        <Note term="Âge maximum">
          un repérage à trier reçu il y a plus de jours que ce nombre est écarté d'office (sauf ajouté avec le
          bouton de l'extension).
        </Note>
        <Note term="Vide">aucun tri.</Note>
      </Notes>
      <Switch
        mt="md"
        label="Écarter les offres sans télétravail"
        description={
          <Notes inline>
            <Note>
              Une offre qui exclut le télétravail (100 % sur site, « pas de télétravail ») est écartée d'office, sauf
              ajoutée avec le bouton de l'extension.
            </Note>
            <Note term="Télétravail non précisé">gardée.</Note>
          </Notes>
        }
        checked={me?.requireRemote ?? false}
        disabled={update.isPending}
        onChange={(e) =>
          update.mutate(
            { requireRemote: e.currentTarget.checked },
            { onError: (error) => notifications.show({ color: 'red', message: error.message }) },
          )
        }
      />
      <TagsInput
        mt="md"
        label="Mots exclus"
        description={
          <Notes inline>
            <Note>Une offre qui exige l'un de ces mots ou expressions (dans l'intitulé, la société ou le texte) est écartée d'office, sauf ajoutée avec le bouton de l'extension.</Note>
            <Note term="Mention optionnelle">ne compte pas (« c'est un plus », « nice to have », « e.g. »).</Note>
            <Note term="Comparaison">casse et accents ignorés, mots entiers.</Note>
          </Notes>
        }
        placeholder="ex. React, PHP, alternance"
        clearable
        splitChars={[',', ';']}
        maxTags={200}
        value={me?.excludedKeywords ?? []}
        disabled={update.isPending}
        onChange={(excludedKeywords) =>
          update.mutate(
            { excludedKeywords },
            { onError: (error) => notifications.show({ color: 'red', message: error.message }) },
          )
        }
      />
      <TagsInput
        mt="xs"
        label="Sauf"
        description="Expressions qui ne comptent pas comme mention d'un mot exclu : « Chef de projet technique » garde l'offre malgré « Chef de projet »."
        placeholder="ex. Chef de projet technique"
        clearable
        splitChars={[',', ';']}
        maxTags={200}
        value={me?.keptKeywords ?? []}
        disabled={update.isPending}
        onChange={(keptKeywords) =>
          update.mutate(
            { keptKeywords },
            { onError: (error) => notifications.show({ color: 'red', message: error.message }) },
          )
        }
      />
      <TagsInput
        mt="md"
        label="Exclus si seule exigence"
        description={
          <Notes inline>
            <Note>
              Une offre dont la seule techno exigée est l'une de celles-ci est écartée d'office, sauf ajoutée avec le
              bouton de l'extension.
            </Note>
            <Note term="Avec une autre techno exigée">gardée (« Java » seul écarté, « Java, Angular » gardé).</Note>
          </Notes>
        }
        placeholder="ex. Java"
        clearable
        splitChars={[',', ';']}
        maxTags={200}
        value={me?.soloExcludedTechs ?? []}
        disabled={update.isPending}
        onChange={(soloExcludedTechs) =>
          update.mutate(
            { soloExcludedTechs },
            { onError: (error) => notifications.show({ color: 'red', message: error.message }) },
          )
        }
      />
      {transit === false && (
        <Text size="xs" c="orange" mt={4}>
          Temps de trajet indisponible : la clé GOOGLE_MAPS_API_KEY n'est pas renseignée côté API.
        </Text>
      )}
    </Card>
  )
}
