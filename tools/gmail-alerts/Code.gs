/**
 * Job Search – import des mails d'alerte (Free-Work, LinkedIn, Migbirds, Teamtailor) dans les Repérages.
 *
 * Script Google Apps Script, exécuté par Google dans ton compte Gmail : il lit les
 * nouvelles alertes et les envoie à l'API (POST /api/captures/emails) avec un jeton
 * d'accès. Installation : voir README.md dans ce dossier.
 *
 * Propriétés du script (Paramètres du projet → Propriétés du script) :
 *   API_URL  adresse du site, ex. https://jobs.arnaudpourbaix.fr
 *   TOKEN    jeton créé dans Job Search → Paramètres → Extension navigateur
 *   KEEP_MAILS  « true » pour garder les mails importés (par défaut : mis à la corbeille)
 *   IMPORT_EVERY  heures entre deux imports : 1, 2, 4, 6, 8, 12 ou 24 (par défaut : 24)
 *   IMPORT_AT     heure de l'import quotidien, de 0 à 23 (par défaut : 8)
 *   Après un changement de IMPORT_EVERY ou IMPORT_AT, relancer install.
 */

/**
 * Mails lus : expéditeurs pris en charge par l'API (Free-Work, offres d'emploi LinkedIn,
 * résumé Migbirds, sites carrière Teamtailor).
 */
const QUERY =
  'from:(jobs@free-work.com OR jobs-noreply@linkedin.com OR jobalerts-noreply@linkedin.com OR noreply@updates.migbirds.com OR teamtailor-mail.com) newer_than:7d';
/** Date du dernier mail importé (propriété utilisateur, gérée par le script). */
const LAST_KEY = 'LAST_IMPORTED_AT';

/** Importe les alertes reçues depuis le dernier passage. Lancé selon IMPORT_EVERY (install). */
function importAlerts() {
  const props = PropertiesService.getScriptProperties();
  const apiUrl = (props.getProperty('API_URL') || '').replace(/\/+$/, '');
  const token = props.getProperty('TOKEN');
  if (!apiUrl || !token) {
    throw new Error('Renseigner API_URL et TOKEN dans les propriétés du script.');
  }
  const keep = props.getProperty('KEEP_MAILS') === 'true';
  const state = PropertiesService.getUserProperties();
  const last = Number(state.getProperty(LAST_KEY) || 0);

  // Mails après le dernier importé, du plus ancien au plus récent.
  const messages = GmailApp.search(QUERY, 0, 50)
    .flatMap((thread) => thread.getMessages())
    .filter((m) => m.getDate().getTime() > last)
    .sort((a, b) => a.getDate().getTime() - b.getDate().getTime());

  let offers = 0;
  for (const message of messages) {
    const res = UrlFetchApp.fetch(`${apiUrl}/api/captures/emails`, {
      method: 'post',
      contentType: 'application/json',
      headers: { Authorization: `Bearer ${token}` },
      payload: JSON.stringify({
        from: message.getFrom(),
        subject: message.getSubject(),
        body: message.getPlainBody(),
        html: lighten(message.getBody()),
      }),
      muteHttpExceptions: true,
    });
    const code = res.getResponseCode();
    if (code === 422) {
      // Mail du même expéditeur mais sans offre lisible (newsletter…) : on passe.
      console.warn(`Ignoré : ${message.getSubject()} — ${res.getContentText()}`);
    } else if (code >= 300) {
      // Erreur (API arrêtée, jeton révoqué…) : on s'arrête, reprise au prochain passage.
      throw new Error(`Envoi refusé (${code}) : ${res.getContentText()}`);
    } else {
      offers += JSON.parse(res.getContentText()).offers;
      // Offres enregistrées : le mail ne sert plus (récupérable 30 jours dans la corbeille).
      if (!keep) message.moveToTrash();
    }
    state.setProperty(LAST_KEY, String(message.getDate().getTime()));
  }
  console.log(
    `${messages.length} mail(s), ${offers} offre(s) envoyée(s)${keep ? '' : ', mails importés mis à la corbeille'}.`,
  );
}

/**
 * HTML allégé : sans en-tête, styles ni paramètres de suivi des liens (un mail LinkedIn
 * passe de 64 à 13 Ko). L'API n'y lit que le texte et les liens des offres.
 */
function lighten(html) {
  return html
    .replace(/<(head|style)\b[\s\S]*?<\/\1>/gi, '')
    .replace(
      /\s(style|class|valign|border|cellspacing|cellpadding|width|height|role|align|target|rel)="[^"]*"/gi,
      '',
    )
    .replace(/(href="[^"?]*)\?[^"]*"/gi, '$1"')
    .replace(/\s+/g, ' ')
    .slice(0, 90000);
}

/**
 * Lit la page d'une offre LinkedIn en attente (intitulé, candidats, description) et
 * l'envoie à l'API ; l'API ne réserve qu'une page par minute au plus et répond « idle »
 * quand il n'y a rien à faire. Pas de déclencheur : LinkedIn refuse souvent les adresses
 * de Google (comme celles de Vercel), et chaque refus suspend toute lecture. Les pages
 * sont lues depuis un poste personnel (npm run pages:prod, voir docs/reperages.md).
 */
function readJobPages() {
  const props = PropertiesService.getScriptProperties();
  const apiUrl = (props.getProperty('API_URL') || '').replace(/\/+$/, '');
  const token = props.getProperty('TOKEN');
  if (!apiUrl || !token) return;
  const auth = { Authorization: `Bearer ${token}` };

  const claim = UrlFetchApp.fetch(`${apiUrl}/api/captures/pages/claim`, {
    method: 'post',
    headers: auth,
    muteHttpExceptions: true,
  });
  if (claim.getResponseCode() >= 300) {
    console.warn(`Réservation refusée (${claim.getResponseCode()}) : ${claim.getContentText()}`);
    return;
  }
  const next = JSON.parse(claim.getContentText());
  if (!next.captureId) return;

  const page = UrlFetchApp.fetch(
    `https://www.linkedin.com/jobs-guest/jobs/api/jobPosting/${next.jobId}`,
    {
      headers: { 'Accept-Language': 'fr-FR,fr;q=0.9' },
      followRedirects: false,
      muteHttpExceptions: true,
    },
  );
  const status = page.getResponseCode();
  const res = UrlFetchApp.fetch(`${apiUrl}/api/captures/pages/${next.captureId}`, {
    method: 'post',
    contentType: 'application/json',
    headers: auth,
    payload: JSON.stringify({
      status,
      html: status === 200 ? lightenPage(page.getContentText()) : undefined,
    }),
    muteHttpExceptions: true,
  });
  console.log(`Offre ${next.jobId} : LinkedIn ${status}, ${res.getContentText()}`);
}

/** Page d'offre allégée : sans scripts, styles, icônes ni attributs inutiles à l'API. */
function lightenPage(html) {
  return html
    .replace(/<(script|style|svg|code|head)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\s(data-[\w-]+|aria-[\w-]+|style|alt|src|srcset)="[^"]*"/gi, '')
    .replace(/\s+/g, ' ')
    .slice(0, 90000);
}

/** Intervalles acceptés par Google, en heures (24 : une fois par jour). */
const EVERY_HOURS = [1, 2, 4, 6, 8, 12, 24];

/**
 * À lancer une fois, et après un changement de IMPORT_EVERY ou IMPORT_AT : programme
 * l'import (une fois par jour à 8 h par défaut) et retire l'ancienne programmation.
 */
function install() {
  const props = PropertiesService.getScriptProperties();
  const every = Number(props.getProperty('IMPORT_EVERY') || 24);
  const at = Number(props.getProperty('IMPORT_AT') || 8);
  if (!EVERY_HOURS.includes(every)) {
    throw new Error(`IMPORT_EVERY doit valoir ${EVERY_HOURS.join(', ')} (reçu : ${every}).`);
  }
  if (!Number.isInteger(at) || at < 0 || at > 23) {
    throw new Error(`IMPORT_AT doit être une heure de 0 à 23 (reçu : ${at}).`);
  }

  const handlers = ['importAlerts', 'readJobPages'];
  ScriptApp.getProjectTriggers()
    .filter((t) => handlers.includes(t.getHandlerFunction()))
    .forEach((t) => ScriptApp.deleteTrigger(t));
  const trigger = ScriptApp.newTrigger('importAlerts').timeBased();
  if (every === 24) {
    // Google lance l'import dans l'heure qui suit (ex. entre 8 h et 9 h).
    trigger.everyDays(1).atHour(at).inTimezone('Europe/Paris').create();
    console.log(`Import programmé une fois par jour, vers ${at} h.`);
  } else {
    trigger.everyHours(every).create();
    console.log(`Import programmé toutes les ${every} heure(s).`);
  }
}

/** Pour tout réimporter (mails des 7 derniers jours encore dans la boîte) au prochain passage. */
function reset() {
  PropertiesService.getUserProperties().deleteProperty(LAST_KEY);
}
