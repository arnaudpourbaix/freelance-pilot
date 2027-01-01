import {
  ActionIcon,
  Alert,
  Anchor,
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
import { Fragment, useState } from "react";
import { useNavigate } from "react-router";
import {
  useCategoryList,
  useCategoryMutations,
  useRenameCategory,
  useSetExceptional,
  useSetParent,
  type CategoryUse,
} from "../../finance.ts";
import { SAVINGS, SAVINGS_GROUP, byFamily } from "./categories.ts";
import type { BudgetState } from "./BudgetPage.tsx";
import type { OperationsState } from "./OperationsPage.tsx";
import { useYear } from "./useYear.ts";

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
 * Usages d'une catégorie, chacun un lien : ses opérations (toutes années), ses règles, ses
 * lignes du budget (l'année affichée si elle en a, sinon la dernière qui en a).
 */
function UseLinks({ c, subcategories }: { c: CategoryUse; /** Nombre de ses sous-catégories. */ subcategories: number }) {
  const navigate = useNavigate();
  const [year, setYear] = useYear();
  const operations = (view: "category" | "rules") =>
    void navigate("/finances/operations", {
      state: { account: "PERSO", view, category: c.name } satisfies OperationsState,
    });
  const budget = () => {
    if (c.lineYears.length && !c.lineYears.includes(year))
      setYear(c.lineYears[c.lineYears.length - 1]);
    void navigate("/finances/budget", {
      state: { category: c.name } satisfies BudgetState,
    });
  };
  const links = [
    c.transactions
      ? { label: plural(c.transactions, "opération", "opérations"), go: () => operations("category") }
      : null,
    c.rules ? { label: plural(c.rules, "règle", "règles"), go: () => operations("rules") } : null,
    c.lines
      ? { label: plural(c.lines, "ligne du budget", "lignes du budget"), go: budget }
      : null,
  ].filter((l) => l !== null);
  // Un parent sans usage propre sert à ses sous-catégories : il n'est pas « inutilisé ».
  const subs = subcategories ? plural(subcategories, "sous-catégorie", "sous-catégories") : "";
  if (!links.length) return <>{subs || "inutilisée"}</>;
  return (
    <>
      {links.map((l, i) => (
        <Fragment key={l.label}>
          {i > 0 && " · "}
          <Anchor component="button" type="button" inherit onClick={l.go}>
            {l.label}
          </Anchor>
        </Fragment>
      ))}
    </>
  );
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
  // Rangées par famille : chaque catégorie suivie de ses sous-catégories ; les épargnes sous
  // leur regroupement, qui n'est pas une catégorie (une ligne de titre).
  const parents: Record<string, string> = {
    ...Object.fromEntries(SAVINGS.map((s) => [s, SAVINGS_GROUP])),
    ...Object.fromEntries(
      (data?.categories ?? [])
        .filter((c) => c.parent)
        .map((c) => [c.name, c.parent!]),
    ),
  };
  const grouped = (c: CategoryUse) => parents[c.name] === SAVINGS_GROUP;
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
            {rows.map((c, i) => (
              <Fragment key={c.name}>
              {grouped(c) && !(i > 0 && grouped(rows[i - 1])) && (
                <Table.Tr>
                  <Table.Td colSpan={6}>
                    <Text size="sm">
                      {SAVINGS_GROUP}{" "}
                      <Text span size="xs" c="dimmed">
                        · regroupe les épargnes, qui ne sont pas des dépenses
                      </Text>
                    </Text>
                  </Table.Td>
                </Table.Tr>
              )}
              <Table.Tr>
                <Table.Td pl={c.parent || grouped(c) ? "lg" : undefined}>
                  <Text size="sm">
                    {(c.parent || grouped(c)) && (
                      <Text span c="dimmed" size="xs">
                        ↳{" "}
                      </Text>
                    )}
                    {c.name}
                  </Text>
                </Table.Td>
                <Table.Td>
                  <Text size="xs" c="dimmed">
                    <UseLinks
                      c={c}
                      subcategories={(data?.categories ?? []).filter((x) => x.parent === c.name).length}
                    />
                    {c.fixed && " · traitée à part, ne se renomme pas"}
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
                      aria-label={`Modifier ${c.name}`}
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
              </Fragment>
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
        title="Modifier la catégorie"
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
            parents={data.categories
              .filter((c) => !c.fixed && !c.parent)
              .map((c) => c.name)}
            hasChildren={hasChildren(renaming.name)}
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
  // Figée à l'ouverture : la liste rechargée après la création contient la nouvelle
  // catégorie, qui ne doit pas apparaître comme un doublon avant la fermeture.
  const [known] = useState(existing);
  const [name, setName] = useState("");
  const [exceptional, setExceptional] = useState(false);
  const [parent, setParent] = useState<string | null>(null);
  const value = name.trim().replace(/\s+/g, " ");
  const taken = known.some(
    (c) => c.localeCompare(value, "fr", { sensitivity: "base" }) === 0,
  );
  const reserved = ["Hors budget", "Inconnu", "À classer", SAVINGS_GROUP, ...SAVINGS].includes(value);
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
                ? value === SAVINGS_GROUP
                  ? `« ${value} » regroupe les trois épargnes : choisis un autre nom`
                  : `« ${value} » est traitée à part : choisis un autre nom`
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

/** Modification d'une catégorie : son nom (renommage ou fusion) et son parent. */
function RenameForm({
  category,
  others: othersNow,
  exceptional: exceptionalNow,
  fixed,
  parents: parentsNow,
  hasChildren,
  onClose,
}: {
  category: CategoryUse;
  others: string[];
  exceptional: string[];
  fixed: string[];
  /** Catégories de premier niveau, parents possibles. */
  parents: string[];
  hasChildren: boolean;
  onClose: () => void;
}) {
  const rename = useRenameCategory();
  const setParentOf = useSetParent();
  // Figées à l'ouverture : la liste rechargée après le renommage contient le nouveau nom,
  // qui ne doit pas apparaître comme une fusion avant la fermeture.
  const [{ others, exceptional, parents }] = useState({
    others: othersNow,
    exceptional: exceptionalNow,
    parents: parentsNow,
  });
  const [name, setName] = useState(category.name);
  const [parent, setParent] = useState<string | null>(category.parent);
  const to = name.trim().replace(/\s+/g, " ");
  const merge = others.find((o) => o === to);
  const forbidden = fixed.includes(to) || to === SAVINGS_GROUP;
  const renamed = to !== category.name;
  // Fusionnée, elle prend la place de l'autre, qui garde son propre parent.
  const reparented = !merge && parent !== category.parent;
  const valid = to !== "" && !forbidden && (renamed || reparented);
  const pending = rename.isPending || setParentOf.isPending;
  const submit = async () => {
    const done: string[] = [];
    try {
      if (renamed) {
        const r = await rename.mutateAsync({ from: category.name, to });
        done.push(
          `« ${category.name} » ${merge ? "fusionnée dans" : "renommée en"} « ${to} » : ${uses(r)}.`,
        );
      }
      if (reparented) {
        await setParentOf.mutateAsync({ category: to, parent });
        done.push(
          parent
            ? `« ${to} » rattachée à « ${parent} ».`
            : `« ${to} » redevient une catégorie de premier niveau.`,
        );
      }
      notifications.show({ message: done.join(" ") });
      onClose();
    } catch (err) {
      notifications.show({
        color: "red",
        message: done.length
          ? `${done.join(" ")} Mais : ${(err as Error).message}`
          : (err as Error).message,
      });
      // Renommée mais pas rattachée : fermer plutôt que garder l'ancien nom à l'écran.
      if (done.length) onClose();
    }
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (valid && !pending) void submit();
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
              ? to === SAVINGS_GROUP
                ? `« ${to} » regroupe les trois épargnes : choisis un autre nom`
                : `« ${to} » est traitée à part : choisis un autre nom`
              : undefined
          }
        />
        <Select
          label="Sous-catégorie de"
          placeholder="Aucune (catégorie de premier niveau)"
          description={
            hasChildren
              ? "Elle a des sous-catégories : elle reste de premier niveau."
              : merge
                ? `Fusionnée, elle prend le parent de « ${to} ».`
                : undefined
          }
          data={parents.filter((p) => p !== category.name && p !== to)}
          value={merge ? null : parent}
          onChange={setParent}
          disabled={hasChildren || !!merge}
          clearable
          searchable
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
          <Button type="submit" disabled={!valid} loading={pending}>
            {merge ? "Fusionner" : "Enregistrer"}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
