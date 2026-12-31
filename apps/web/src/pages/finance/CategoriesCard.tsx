import {
  ActionIcon,
  Alert,
  Autocomplete,
  Button,
  Card,
  Checkbox,
  Group,
  Loader,
  Modal,
  Select,
  Stack,
  Switch,
  Table,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconPencil, IconPlus, IconTrash } from "@tabler/icons-react";
import { useState } from "react";
import {
  useCategoryList,
  useCategoryMutations,
  useRenameCategory,
  useSetExceptional,
  useSetParent,
  type CategoryUse,
} from "../../finance.ts";
import { SAVINGS, byFamily } from "./categories.ts";

const plural = (n: number, one: string, many: string) =>
  `${n} ${n > 1 ? many : one}`;

/** « 12 opérations · 3 règles · 2 lignes du budget » : ce que le renommage changera. */
function uses(c: Pick<CategoryUse, "transactions" | "rules" | "lines">) {
  const parts = [
    c.transactions ? plural(c.transactions, "opération", "opérations") : "",
    c.rules ? plural(c.rules, "règle", "règles") : "",
    c.lines ? plural(c.lines, "ligne du budget", "lignes du budget") : "",
  ].filter(Boolean);
  return parts.join(" · ") || "inutilisée";
}

/**
 * Catégories du compte du foyer, toutes années : chacune se renomme partout à la fois
 * (opérations, règles, budget). Vers un nom existant, les deux catégories sont fusionnées.
 */
export function CategoriesCard() {
  const { data, isPending, isError, error } = useCategoryList();
  const [renaming, setRenaming] = useState<CategoryUse | null>(null);
  const setExceptional = useSetExceptional();
  const setParent = useSetParent();
  const { remove } = useCategoryMutations();
  const [creating, setCreating] = useState(false);
  const onError = (err: Error) =>
    notifications.show({ color: "red", message: err.message });
  // Rangées par famille : chaque catégorie suivie de ses sous-catégories.
  const parents = Object.fromEntries(
    (data?.categories ?? [])
      .filter((c) => c.parent)
      .map((c) => [c.name, c.parent!]),
  );
  const rows = data
    ? byFamily(
        data.categories.map((c) => c.name),
        parents,
      ).map((name) => data.categories.find((c) => c.name === name)!)
    : [];
  const hasChildren = (name: string) =>
    data?.categories.some((c) => c.parent === name) ?? false;
  // Parents possibles : catégories de premier niveau, ni traitées à part, ni elle-même.
  const parentChoices = (c: CategoryUse) =>
    (data?.categories ?? [])
      .filter((p) => !p.fixed && !p.parent && p.name !== c.name)
      .map((p) => p.name);
  return (
    <Card withBorder>
      <Group justify="space-between" align="flex-start">
        <Title order={4}>Catégories du budget</Title>
        <Button
          size="xs"
          variant="light"
          leftSection={<IconPlus size={14} />}
          onClick={() => setCreating(true)}
        >
          Nouvelle catégorie
        </Button>
      </Group>
      <Text size="sm" c="dimmed" mt={4}>
        Toutes années. Renommer change les opérations, les règles des commerces
        et les lignes du budget ; les prochains relevés classent d’office sous
        le nouveau nom.
      </Text>
      <Text size="sm" c="dimmed" mt={4}>
        <b>Hors train de vie</b> : vacances, gros achats… Ses dépenses sont
        payées par l’épargne : elles ne comptent pas face au revenu nécessaire
        pour vivre, mais elles font bien baisser le reste du mois. À ne
        pas confondre avec « Hors budget », qui n’est pas une dépense.
      </Text>
      <Text size="sm" c="dimmed" mt={4}>
        <b>Sous-catégorie de</b> : rattachée à une catégorie (Transport →
        Carburant, Navigo…), elle s’additionne sous elle dans les vues
        globales, et le détail montre le découpage. Chaque sous-catégorie a sa
        propre marque « hors train de vie » (Logement → Travaux, par exemple).
      </Text>
      {isPending ? (
        <Loader size="sm" mt="sm" />
      ) : isError ? (
        <Alert color="red" mt="sm">
          {error.message}
        </Alert>
      ) : data.categories.length === 0 ? (
        <Text size="sm" c="dimmed" mt="sm">
          Aucune catégorie : crée-en une, ou elles apparaîtront en classant des
          opérations ou en remplissant le budget.
        </Text>
      ) : (
        <Table mt="xs" verticalSpacing={4}>
          <Table.Thead>
            <Table.Tr>
              <Table.Th />
              <Table.Th />
              <Table.Th>
                <Text size="xs" fw={600}>
                  Sous-catégorie de
                </Text>
              </Table.Th>
              <Table.Th ta="center">
                <Text size="xs" fw={600}>
                  Hors train de vie
                </Text>
              </Table.Th>
              <Table.Th />
              <Table.Th />
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {rows.map((c) => (
              <Table.Tr key={c.name}>
                <Table.Td pl={c.parent ? "lg" : undefined}>
                  <Text size="sm">
                    {c.parent && (
                      <Text span c="dimmed" size="xs">
                        ↳{" "}
                      </Text>
                    )}
                    {c.name}
                  </Text>
                </Table.Td>
                <Table.Td>
                  <Text size="xs" c="dimmed">
                    {c.fixed
                      ? `${uses(c)} · traitée à part, ne se renomme pas`
                      : uses(c)}
                  </Text>
                </Table.Td>
                <Table.Td w={180}>
                  {!c.fixed && (
                    <Select
                      size="xs"
                      aria-label={`${c.name} : sous-catégorie de`}
                      placeholder={
                        hasChildren(c.name) ? "a des sous-catégories" : "—"
                      }
                      data={parentChoices(c)}
                      value={c.parent}
                      onChange={(parent) =>
                        setParent.mutate(
                          { category: c.name, parent },
                          { onError },
                        )
                      }
                      disabled={hasChildren(c.name) || setParent.isPending}
                      clearable
                      searchable
                    />
                  )}
                </Table.Td>
                <Table.Td w={110}>
                  {!c.fixed && (
                    <Group justify="center">
                      <Switch
                        size="sm"
                        aria-label={`${c.name} : hors train de vie, payée par l’épargne`}
                        checked={c.exceptional}
                        disabled={setExceptional.isPending}
                        onChange={(e) =>
                          setExceptional.mutate(
                            {
                              category: c.name,
                              exceptional: e.currentTarget.checked,
                            },
                            {
                              onError: (err) =>
                                notifications.show({
                                  color: "red",
                                  message: err.message,
                                }),
                            },
                          )
                        }
                      />
                    </Group>
                  )}
                </Table.Td>
                <Table.Td w={40}>
                  {!c.fixed && (
                    <ActionIcon
                      variant="subtle"
                      color="gray"
                      aria-label={`Renommer ${c.name}`}
                      onClick={() => setRenaming(c)}
                    >
                      <IconPencil size={16} />
                    </ActionIcon>
                  )}
                </Table.Td>
                <Table.Td w={40}>
                  {!c.fixed && !c.transactions && !c.rules && !c.lines && (
                    <ActionIcon
                      variant="subtle"
                      color="red"
                      aria-label={`Supprimer ${c.name}`}
                      loading={remove.isPending && remove.variables === c.name}
                      onClick={() =>
                        remove.mutate(c.name, {
                          onSuccess: () =>
                            notifications.show({
                              message: `« ${c.name} » supprimée.`,
                            }),
                          onError: (err) =>
                            notifications.show({
                              color: "red",
                              message: err.message,
                            }),
                        })
                      }
                    >
                      <IconTrash size={16} />
                    </ActionIcon>
                  )}
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      )}
      <Modal
        opened={creating}
        onClose={() => setCreating(false)}
        title="Nouvelle catégorie"
      >
        {creating && data && (
          <CreateForm
            existing={data.categories.map((c) => c.name)}
            parents={data.categories
              .filter((c) => !c.fixed && !c.parent)
              .map((c) => c.name)}
            onClose={() => setCreating(false)}
          />
        )}
      </Modal>
      <Modal
        opened={renaming !== null}
        onClose={() => setRenaming(null)}
        title="Renommer la catégorie"
      >
        {renaming && data && (
          <RenameForm
            key={renaming.name}
            category={renaming}
            others={data.categories
              .filter((c) => c.name !== renaming.name && !c.fixed)
              .map((c) => c.name)}
            exceptional={data.categories
              .filter((c) => c.exceptional)
              .map((c) => c.name)}
            fixed={data.categories.filter((c) => c.fixed).map((c) => c.name)}
            onClose={() => setRenaming(null)}
          />
        )}
      </Modal>
    </Card>
  );
}

/** Création d'une catégorie : proposée ensuite partout où l'on classe ou budgète. */
function CreateForm({
  existing,
  parents,
  onClose,
}: {
  existing: string[];
  /** Catégories de premier niveau, parents possibles. */
  parents: string[];
  onClose: () => void;
}) {
  const { create } = useCategoryMutations();
  const [name, setName] = useState("");
  const [exceptional, setExceptional] = useState(false);
  const [parent, setParent] = useState<string | null>(null);
  const value = name.trim().replace(/\s+/g, " ");
  const taken = existing.some(
    (c) => c.localeCompare(value, "fr", { sensitivity: "base" }) === 0,
  );
  const reserved = ["Hors budget", "Inconnu", "À classer", ...SAVINGS].includes(value);
  const valid = value !== "" && !taken && !reserved;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid) return;
        create.mutate(
          { name: value, exceptional, parent },
          {
            onSuccess: () => {
              notifications.show({
                message: parent
                  ? `« ${value} » créée dans « ${parent} ».`
                  : `« ${value} » créée.`,
              });
              onClose();
            },
            onError: (err) =>
              notifications.show({ color: "red", message: err.message }),
          },
        );
      }}
    >
      <Stack>
        <TextInput
          label="Nom"
          value={name}
          onChange={(e) => setName(e.currentTarget.value)}
          maxLength={40}
          data-autofocus
          required
          error={
            taken
              ? `« ${value} » existe déjà`
              : reserved
                ? `« ${value} » est traitée à part : choisis un autre nom`
                : undefined
          }
        />
        <Select
          label="Sous-catégorie de"
          description="Facultatif : elle s’additionne sous cette catégorie dans les vues globales."
          placeholder="Aucune (catégorie de premier niveau)"
          data={parents}
          value={parent}
          onChange={setParent}
          clearable
          searchable
        />
        <Checkbox
          label="Hors train de vie : vacances, gros achats, payés par l’épargne"
          checked={exceptional}
          onChange={(e) => setExceptional(e.currentTarget.checked)}
        />
        <Text size="xs" c="dimmed">
          Elle est ensuite proposée pour classer les opérations et dans le
          budget. Sans usage, elle peut être supprimée.
        </Text>
        <Group justify="flex-end" gap="xs">
          <Button variant="default" onClick={onClose}>
            Annuler
          </Button>
          <Button type="submit" disabled={!valid} loading={create.isPending}>
            Créer
          </Button>
        </Group>
      </Stack>
    </form>
  );
}

function RenameForm({
  category,
  others,
  exceptional,
  fixed,
  onClose,
}: {
  category: CategoryUse;
  others: string[];
  exceptional: string[];
  fixed: string[];
  onClose: () => void;
}) {
  const rename = useRenameCategory();
  const [name, setName] = useState(category.name);
  const to = name.trim().replace(/\s+/g, " ");
  const merge = others.find((o) => o === to);
  const forbidden = fixed.includes(to);
  const valid = to !== "" && to !== category.name && !forbidden;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid) return;
        rename.mutate(
          { from: category.name, to },
          {
            onSuccess: (r) => {
              notifications.show({
                message: `« ${category.name} » ${merge ? "fusionnée dans" : "renommée en"} « ${to} » : ${uses(r)}.`,
              });
              onClose();
            },
            onError: (err) =>
              notifications.show({ color: "red", message: err.message }),
          },
        );
      }}
    >
      <Stack>
        <Text size="sm">
          {category.name} : {uses(category)}
        </Text>
        <Autocomplete
          label="Nouveau nom"
          data={others}
          value={name}
          onChange={setName}
          maxLength={40}
          data-autofocus
          required
          error={
            forbidden
              ? `« ${to} » est traitée à part : choisis un autre nom`
              : undefined
          }
        />
        {merge && (
          <Alert color="orange" p="xs">
            <Text size="sm">
              « {to} » existe déjà : les deux catégories seront fusionnées. Les
              lignes du budget restent distinctes et s’additionnent dans la
              catégorie.
              {exceptional.includes(to) !== category.exceptional &&
                (exceptional.includes(to)
                  ? ` « ${to} » est hors train de vie : les dépenses de « ${category.name} » le deviendront.`
                  : ` « ${to} » compte dans le train de vie : les dépenses de « ${category.name} » aussi.`)}
            </Text>
          </Alert>
        )}
        <Group justify="flex-end" gap="xs">
          <Button variant="default" onClick={onClose}>
            Annuler
          </Button>
          <Button type="submit" disabled={!valid} loading={rename.isPending}>
            {merge ? "Fusionner" : "Renommer"}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
