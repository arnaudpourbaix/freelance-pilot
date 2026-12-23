/**
 * Lecture des mails d'alerte des plateformes (Free-Work…), envoyés par le script Gmail
 * (tools/gmail-alerts). Chaque offre du mail devient un repérage, avec les infos que le
 * mail donne déjà (contrat, durée, TJM, lieu) : pas besoin de les deviner.
 */
import type { ContractKind, Extraction } from './extraction.js';
import { fold } from './extraction.js';
import { withoutGender } from './linkedin-job-page.js';

/** Offre lue dans un mail, prête à être enregistrée comme repérage. */
export interface AlertOffer {
  source: string;
  externalId: string;
  url: string;
  text: string;
  /** Alertes qui ont trouvé l'offre (« Angular », « NestJS »). */
  keywords: string[];
  extraction: Partial<Extraction>;
}

export interface AlertEmail {
  from: string;
  subject: string;
  /** Texte brut du mail. */
  body: string;
  /** HTML du mail, allégé par le script Gmail (sans styles ni paramètres de suivi). */
  html?: string;
}

const CONTRACTS: Record<string, ContractKind> = {
  freelance: 'Freelance',
  'portage salarial': 'Portage salarial',
  portage: 'Portage salarial',
  cdi: 'CDI',
  cdd: 'CDD',
};

/** Montants d'un texte (« 610 € », « 400-550 € », « 1 000 € »). */
function amounts(text: string): number[] {
  return [...text.matchAll(/\d{1,3}(?:[\s  ]\d{3})+|\d+/g)].map((m) =>
    parseInt(m[0].replace(/\D/g, ''), 10),
  );
}

/** Lien sans paramètres de suivi (mtm_campaign…). */
function cleanUrl(href: string): string {
  const url = new URL(href);
  return url.origin + url.pathname;
}

/**
 * Alerte Free-Work (texte brut). Chaque offre y est écrite ainsi :
 *   1 nouvelle offre correspondant à votre alerte **Angular**- [ **Intitulé -  Freelance**
 *        6 mois - 610 € - Paris, France ](https://www.free-work.com/fr/…?mtm_campaign=…)
 * Une même offre peut apparaître sous plusieurs alertes : elle n'est gardée qu'une fois.
 */
export function parseFreeWorkAlert(body: string): AlertOffer[] {
  const offers = new Map<string, AlertOffer>();
  const pattern =
    /votre alerte\s*\*\*([^*]+)\*\*|\[\s*\*\*([^*[\]]+?)\*\*([^[\]]*?)\]\((https:\/\/www\.free-work\.com\/[^)\s]*\/job-mission\/[^)\s]+)\)/g;
  let alert: string | null = null;
  for (const m of body.matchAll(pattern)) {
    if (m[1]) {
      alert = m[1].trim();
      continue;
    }
    const [, , heading, details, href] = m;
    const url = cleanUrl(href);
    const known = offers.get(url);
    if (known) {
      if (alert && !known.keywords.includes(alert)) known.keywords.push(alert);
      continue;
    }

    // « Intitulé -  Freelance » : le contrat est le dernier segment s'il est connu.
    const parts = heading
      .replace(/\s+/g, ' ')
      .trim()
      .split(/\s+-\s+/);
    const contract = CONTRACTS[fold(parts.at(-1) ?? '')] ?? null;
    if (contract) parts.pop();
    const title = parts.join(' - ').trim();

    // « 6 mois - 610 € - Paris, France » : durée, montant, lieu, dans un ordre quelconque.
    const e: Partial<Extraction> = { title, contractType: contract };
    const location: string[] = [];
    for (const raw of details
      .replace(/\s+/g, ' ')
      .trim()
      .split(/\s+-\s+/)) {
      const part = raw.trim();
      if (!part) continue;
      if (/€|eur\b/i.test(part)) {
        const values = amounts(part);
        // Un montant de mission est un TJM ; pour un CDI ou un CDD, c'est un salaire annuel.
        if (values.length && (contract === 'CDI' || contract === 'CDD')) {
          e.salaryMin = Math.min(...values);
          e.salaryMax = Math.max(...values);
        } else if (values.length) {
          e.tjmMin = Math.min(...values);
          e.tjmMax = Math.max(...values);
        }
      } else if (/\d\s*(mois|ans?|années?|semaines?|jours?)\b/i.test(part)) {
        e.duration = part;
      } else {
        location.push(part);
      }
    }
    if (location.length) {
      // « Paris, France » → « Paris » ; « Télétravail » reste tel quel.
      e.location = location.join(' - ').replace(/,\s*France$/i, '');
    }

    offers.set(url, {
      source: 'Free-Work',
      // Chemin de l'offre : stable, unique, et identique à celui d'un ajout depuis le site.
      externalId: new URL(url).pathname,
      url,
      text: [heading, details]
        .map((s) => s.replace(/\s+/g, ' ').trim())
        .filter(Boolean)
        .join('\n'),
      keywords: alert ? [alert] : [],
      extraction: e,
    });
  }
  return [...offers.values()];
}

/** Mode de travail affiché par LinkedIn (« Paris (Hybride) ») → télétravail. */
function workplace(mode: string): Pick<Extraction, 'remote' | 'remoteDays'> {
  const m = fold(mode).replace(/\s+/g, ' ');
  if (/distance|remote|teletravail/.test(m))
    return { remote: mode, remoteDays: 5 };
  if (/sur site|on-site|presentiel/.test(m))
    return { remote: mode, remoteDays: 0 };
  return { remote: mode, remoteDays: null };
}

/**
 * Lignes que LinkedIn ajoute sous une offre (« Cette entreprise recrute activement »,
 * « Candidature simplifiée », « 3 anciens élèves travaillent ici »…) : ni intitulé,
 * ni société, ni lieu.
 */
const LINKEDIN_BADGES = [
  /recrute activement/i,
  /recrutement actif/i,
  /actively (hiring|recruiting)/i,
  /candidature simplifi/i,
  /easy apply/i,
  /^promu(e|\(e\))?$/i,
  /^promoted$/i,
  /^(nouveau|nouvelle|new)$/i,
  /\banciens? (élèves|collègues)\b/i,
  /\brelations?\b.*\b(travaill|ici)\b/i,
  /\bcandidats?\b/i,
  /\bapplicants?\b/i,
];
const isBadge = (line: string) => LINKEDIN_BADGES.some((re) => re.test(line));

/** Entités courantes d'un texte HTML (&amp;, &#39;…). */
const decodeEntities = (s: string) =>
  s
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([\da-f]+);/gi, (_, n: string) =>
      String.fromCodePoint(parseInt(n, 16)),
    )
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

interface LinkedInCard {
  title: string | null;
  company: string | null;
  location: string | null;
  mode: string | null;
  /** Badges affichés sur la carte (« Cette entreprise recrute activement »). */
  badges: string[];
}

/**
 * Cartes HTML des offres : intitulé (texte du lien) et « Société · Lieu (Hybride) »
 * (premier paragraphe qui contient « · »).
 */
function linkedInCards(html: string): Map<string, LinkedInCard> {
  const cards = new Map<string, LinkedInCard>();
  for (const card of html.split(/data-test-id="job-card"/).slice(1)) {
    const id = card.match(/jobs\/view\/(\d+)/)?.[1];
    if (!id || cards.has(id)) continue;
    const all = (re: RegExp) =>
      [...card.matchAll(re)]
        .map((m) => decodeEntities(m[1]).replace(/\s+/g, ' ').trim())
        .filter(Boolean);
    const texts = (re: RegExp) => all(re).filter((t) => !isBadge(t));
    const badges = [...new Set(all(/>([^<>]+)</g).filter((t) => isBadge(t)))];
    const title = texts(/<a\b[^>]*>([^<]+)<\/a>/g)[0] ?? null;
    const line =
      texts(/<p\b[^>]*>([^<]+)<\/p>/g).find((t) => t.includes(' · ')) ?? null;
    let company: string | null = null;
    let location: string | null = null;
    let mode: string | null = null;
    if (line) {
      const at = line.lastIndexOf(' · ');
      company = line.slice(0, at).trim() || null;
      const place = line.slice(at + 3).trim();
      mode = place.match(/\(([^()]+)\)\s*$/)?.[1]?.trim() ?? null;
      location = place.replace(/\s*\([^()]+\)\s*$/, '').trim() || null;
    }
    cards.set(id, { title, company, location, mode, badges });
  }
  return cards;
}

/** Ligne « Voir l'offre d'emploi : https://…/jobs/view/123… » qui clôt chaque offre. */
const LINKEDIN_LINK =
  /^Voir l[’']offre d[’']emploi\s*:\s*https:\/\/www\.linkedin\.com\/(?:comm\/)?jobs\/view\/(\d+)/;

/**
 * Lignes de l'offre dans le texte brut, en remontant depuis « Voir l'offre d'emploi » :
 * intitulé, société et lieu d'un côté, badges de LinkedIn de l'autre, où qu'ils soient.
 * Un intitulé suivi d'un lien (« Intitulé https://… ») ou séparé du reste par une
 * ligne vide est retrouvé ; la remontée s'arrête à l'offre précédente.
 */
function blockBefore(
  lines: string[],
  index: number,
): { info: string[]; badges: string[] } {
  const info: string[] = [];
  const badges: string[] = [];
  for (let i = index - 1; i >= 0 && info.length < 3; i--) {
    const line = lines[i].trim();
    if (/^-{3,}$/.test(line) || LINKEDIN_LINK.test(line)) break;
    if (!line) {
      // Avant toute ligne (espaces sous le bloc) ou quand il ne manque que l'intitulé.
      if (!info.length && !badges.length) continue;
      if (info.length === 2) continue;
      break;
    }
    const url = line.search(/https?:\/\//);
    const text = (url >= 0 ? line.slice(0, url) : line)
      .replace(/[\s:–-]+$/, '')
      .trim();
    if (text) (isBadge(text) ? badges : info).unshift(text);
    if (url >= 0) break;
  }
  return { info, badges };
}

/**
 * Offres d'emploi LinkedIn (alertes, « offres similaires »). Texte brut :
 *   Lead Developer Fullstack – Dominante Front-end - F/H/X
 *   CACD2 - Crédit Agricole Conseil & Développement Digital
 *   Paris
 *   Cette entreprise recrute activement      ← badge éventuel, gardé à part
 *   Voir l’offre d’emploi : https://www.linkedin.com/comm/jobs/view/4491573374/?…
 * La carte HTML, si le mail est fourni avec, prime : intitulé et « Société · Lieu
 * (Hybride) » y sont balisés. Le texte brut sert de repli. Les badges (« recrute
 * activement », nombre de candidats…) restent dans le texte du repérage.
 */
export function parseLinkedInJobs(body: string, html = ''): AlertOffer[] {
  const cards = linkedInCards(html);
  const offers = new Map<string, AlertOffer>();
  const lines = body.split(/\r?\n/);
  for (const [index, line] of lines.entries()) {
    const id = line.trim().match(LINKEDIN_LINK)?.[1];
    if (!id || offers.has(id)) continue;
    const card = cards.get(id);
    const block = blockBefore(lines, index);
    // Texte brut : société et lieu sont les deux dernières lignes, l'intitulé la
    // première s'il y en a trois. La carte HTML, complète, prime.
    const { info } = block;
    const fromText = {
      title: info.length === 3 ? info[0] : null,
      company: info.length >= 2 ? info.at(-2)! : null,
      location: info.at(-1) ?? null,
    };
    const fromCard = !!(card?.title && card.company && card.location);
    const rawTitle = fromCard ? card.title : (fromText.title ?? card?.title);
    const company = fromCard
      ? card.company
      : (fromText.company ?? card?.company);
    const location = fromCard
      ? card.location
      : (fromText.location ?? card?.location);
    if (!rawTitle || !company || !location) continue;
    const badges = [...new Set([...(card?.badges ?? []), ...block.badges])];
    const title = withoutGender(rawTitle);
    const mode = card?.mode;
    offers.set(id, {
      source: 'LinkedIn',
      externalId: `job:${id}`,
      url: `https://www.linkedin.com/jobs/view/${id}/`,
      text: [
        rawTitle,
        `${company} · ${location}${mode ? ` (${mode})` : ''}`,
        ...badges,
      ].join('\n'),
      keywords: [],
      extraction: {
        title,
        // Offre d'emploi : la société qui recrute, sans intermédiaire.
        client: company,
        location: location.replace(/^Ville de /i, ''),
        ...(mode ? workplace(mode) : {}),
      },
    });
  }
  return [...offers.values()];
}

/**
 * Résumé hebdomadaire Migbirds (texte brut). Chaque offre y est écrite ainsi, sur une
 * ligne pour toutes :
 *   Intitulé Une entreprise cliente de Migbirds Partager à un ami › ?subject=…&body=… 92%
 * Le lien de l'offre n'est que dans le mail « Partager à un ami » (encodé dans `body`),
 * l'intitulé exact dans son `subject`. Le HTML n'aide pas : le script Gmail retire la
 * partie après « ? » des liens, et le lien de partage avec.
 */
export function parseMigbirdsJobs(body: string): AlertOffer[] {
  const offers = new Map<string, AlertOffer>();
  const text = body.replace(/\s+/g, ' ');
  const pattern = /Partager à un ami ›\s*(\?\S+)\s+(\d{1,3})\s*%/g;
  let from = 0;
  for (const m of text.matchAll(pattern)) {
    const before = text.slice(from, m.index).trim();
    from = m.index + m[0].length;
    const params = new URLSearchParams(m[1].slice(1));
    const shared = params.get('body') ?? '';
    const id = shared.match(
      /https:\/\/app\.migbirds\.com\/jobs\/([\da-f-]{36})/i,
    )?.[1];
    // « Une mission pour toi ? Intitulé » : l'intitulé suit le « ? ».
    const title = (params.get('subject') ?? '')
      .replace(/^[^?]*\?\s*/, '')
      .trim();
    if (!id || !title || offers.has(id)) continue;
    // Entre l'intitulé et « Partager » : la société, souvent tue.
    const at = before.lastIndexOf(title);
    const company = at >= 0 ? before.slice(at + title.length).trim() : '';
    const client =
      company && !/cliente de Migbirds/i.test(company) ? company : null;
    offers.set(id, {
      source: 'Migbirds',
      externalId: id,
      url: `https://app.migbirds.com/jobs/${id}`,
      text: [title, company, `Affinité avec le profil : ${m[2]} %`]
        .filter(Boolean)
        .join('\n'),
      keywords: [],
      extraction: { title, ...(client ? { client } : {}) },
    });
  }
  return [...offers.values()];
}

/**
 * Offres d'un site carrière Teamtailor (« Tiime : 2 nouveaux postes correspondent à
 * votre profil »). La société est le nom de l'expéditeur. Texte brut :
 *   Responsable CRM sales (H/F) (https://recrutement.tiime.fr/jobs/8919310-responsable-…)
 * La carte HTML ajoute « Service · Lieu · Hybride » sous le lien de l'offre.
 */
export function parseTeamtailorJobs(
  from: string,
  body: string,
  html = '',
): AlertOffer[] {
  // « Tiime <no-reply@tiime.teamtailor-mail.com> » → « Tiime » ; adresse seule : inconnue.
  const name = from
    .replace(/<[^>]*>/, '')
    .replace(/^["\s]+|["\s]+$/g, '')
    .trim();
  const company = name && !name.includes('@') ? name : null;
  // Carte HTML : lien de l'offre, puis la ligne « Service · Lieu · Hybride » (texte
  // qui suit le lien, jusqu'au lien suivant).
  const details = new Map<string, string[]>();
  for (const part of html.split(/<a href="/).slice(1)) {
    const id = part.match(/^[^"]*\/jobs\/(\d+)-/)?.[1];
    if (!id || details.has(id)) continue;
    const after = decodeEntities(
      part
        .replace(/^[\s\S]*?<\/a>/, '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim(),
    );
    if (after.includes(' · ')) details.set(id, after.split(' · '));
  }

  const offers = new Map<string, AlertOffer>();
  for (const line of body.split(/\r?\n/)) {
    const m = line
      .trim()
      .match(/^(.+?)\s*\((https:\/\/[^\s()]+\/jobs\/(\d+)-[^\s()]*)\)$/);
    if (!m) continue;
    const [, rawTitle, href, id] = m;
    if (offers.has(id)) continue;
    const url = cleanUrl(href);
    // « Fonctions transverses · Paris · Hybride » : service, lieu, puis le mode de
    // travail s'il est affiché.
    const info = details.get(id) ?? [];
    const last = info.at(-1) ?? null;
    const mode =
      last &&
      /hybrid|remote|distance|t[ée]l[ée]travail|sur site|on-?site|pr[ée]sentiel/i.test(
        last,
      )
        ? last
        : null;
    const place = mode ? info.slice(0, -1) : info;
    const location = place.length >= 2 ? place.at(-1)! : null;
    offers.set(id, {
      source: 'Teamtailor',
      // Numéro de l'offre, stable même si l'intitulé (et le lien) change.
      externalId: `${new URL(url).host}/jobs/${id}`,
      url,
      text: [rawTitle, company, info.join(' · ')].filter(Boolean).join('\n'),
      keywords: [],
      extraction: {
        title: withoutGender(rawTitle),
        ...(company ? { client: company } : {}),
        ...(location ? { location } : {}),
        ...(mode ? workplace(mode) : {}),
      },
    });
  }
  return [...offers.values()];
}

/** Lecteurs de mails par expéditeur. */
const PARSERS: { from: RegExp; parse: (mail: AlertEmail) => AlertOffer[] }[] = [
  {
    from: /@free-work\.com\b/i,
    parse: (mail) => parseFreeWorkAlert(mail.body),
  },
  {
    from: /\b(jobs-noreply|jobalerts-noreply)@linkedin\.com\b/i,
    parse: (mail) => parseLinkedInJobs(mail.body, mail.html),
  },
  {
    from: /@updates\.migbirds\.com\b/i,
    parse: (mail) => parseMigbirdsJobs(mail.body),
  },
  {
    from: /@[\w.-]+\.teamtailor-mail\.com\b/i,
    parse: (mail) => parseTeamtailorJobs(mail.from, mail.body, mail.html),
  },
];

/** Offres du mail, ou null si l'expéditeur n'est pas pris en charge. */
export function parseAlertEmail(mail: AlertEmail): AlertOffer[] | null {
  const parser = PARSERS.find((p) => p.from.test(mail.from));
  return parser ? parser.parse(mail) : null;
}
