import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  parseAlertEmail,
  parseFreeWorkAlert,
  parseLinkedInJobs,
  parseMigbirdsJobs,
  parseTeamtailorJobs,
} from './email-alerts.js';

/** Texte brut d'une vraie alerte Free-Work (prénom et liens signés retirés). */
const alert = readFileSync(
  join(import.meta.dirname, 'fixtures', 'free-work-alert.txt'),
  'utf8',
);

describe('parseFreeWorkAlert', () => {
  it("lit l'offre d'une alerte, une seule fois pour deux alertes", () => {
    expect(parseFreeWorkAlert(alert)).toEqual([
      {
        source: 'Free-Work',
        externalId:
          '/fr/tech-it/job-mission/developpeur-front-end-javascript-node-react-angular-vue/developpeur-se-full-stack-typescript-angular-nestjs-ia-agentique',
        url: 'https://www.free-work.com/fr/tech-it/job-mission/developpeur-front-end-javascript-node-react-angular-vue/developpeur-se-full-stack-typescript-angular-nestjs-ia-agentique',
        text: 'Développeur(se) full-stack TypeScript / Angular / NestJS – IA agentique - Freelance\n6 mois - 610 € - Paris, France',
        keywords: ['Angular', 'NestJS'],
        extraction: {
          title:
            'Développeur(se) full-stack TypeScript / Angular / NestJS – IA agentique',
          contractType: 'Freelance',
          duration: '6 mois',
          tjmMin: 610,
          tjmMax: 610,
          location: 'Paris',
        },
      },
    ]);
  });

  it('lit une fourchette de TJM, un CDI et un ordre différent', () => {
    const offer = (heading: string, details: string, slug: string) =>
      `votre alerte **Java**- [ **${heading}** \n   ${details} ](https://www.free-work.com/fr/tech-it/job-mission/x/${slug}?mtm_campaign=a)`;
    const offers = parseFreeWorkAlert(
      [
        offer(
          'Tech Lead Java - Freelance',
          'Lyon, France - 1 an - 550-650 €',
          'a',
        ),
        offer(
          'Développeur Java - CDI',
          '45 000-55 000 € - Nantes, France',
          'b',
        ),
        offer('Architecte - Portage salarial', 'Télétravail', 'c'),
      ].join('\n'),
    );
    expect(offers.map((o) => o.extraction)).toEqual([
      {
        title: 'Tech Lead Java',
        contractType: 'Freelance',
        location: 'Lyon',
        duration: '1 an',
        tjmMin: 550,
        tjmMax: 650,
      },
      {
        title: 'Développeur Java',
        contractType: 'CDI',
        location: 'Nantes',
        salaryMin: 45000,
        salaryMax: 55000,
      },
      {
        title: 'Architecte',
        contractType: 'Portage salarial',
        location: 'Télétravail',
      },
    ]);
  });

  it('ignore les liens qui ne sont pas des offres', () => {
    expect(
      parseFreeWorkAlert(
        'Éditer vos alertes [**ici**](https://www.free-work.com/alerts?mtm_campaign=x)',
      ),
    ).toEqual([]);
  });
});

describe('parseAlertEmail', () => {
  it("choisit le lecteur d'après l'expéditeur", () => {
    const from = 'Free-Work <jobs@free-work.com>';
    expect(parseAlertEmail({ from, subject: '', body: alert })).toHaveLength(1);
    expect(
      parseAlertEmail({
        from: 'LinkedIn <jobs@linkedin.com>',
        subject: '',
        body: '',
      }),
    ).toBeNull();
  });
});

describe('parseLinkedInJobs', () => {
  // Vrai mail « offres similaires » (jetons de suivi retirés ; HTML allégé comme
  // le fait le script Gmail).
  const text = readFileSync(
    join(import.meta.dirname, 'fixtures', 'linkedin-jobs.txt'),
    'utf8',
  );
  const html = readFileSync(
    join(import.meta.dirname, 'fixtures', 'linkedin-jobs.html'),
    'utf8',
  );

  it('lit les dix offres, sans l’offre consultée en tête du mail', () => {
    const offers = parseLinkedInJobs(text, html);
    expect(offers).toHaveLength(10);
    expect(offers.map((o) => o.externalId)).not.toContain('job:4496772820');
    expect(offers[0]).toEqual({
      source: 'LinkedIn',
      externalId: 'job:4491573374',
      url: 'https://www.linkedin.com/jobs/view/4491573374/',
      text: 'Lead Developer Fullstack – Dominante Front-end - F/H/X\nCACD2 - Crédit Agricole Conseil & Développement Digital · Paris (Hybride)',
      keywords: [],
      extraction: {
        title: 'Lead Developer Fullstack – Dominante Front-end',
        client: 'CACD2 - Crédit Agricole Conseil & Développement Digital',
        location: 'Paris',
        remote: 'Hybride',
        remoteDays: null,
      },
    });
  });

  it('lit le mode de travail et nettoie intitulés et lieux', () => {
    const byId = new Map(
      parseLinkedInJobs(text, html).map((o) => [o.externalId, o.extraction]),
    );
    expect(byId.get('job:4486367070')).toMatchObject({
      title: 'Lead Engineer Front-End',
      client: 'Quadient',
      remoteDays: 0,
    });
    expect(byId.get('job:4492035669')).toMatchObject({
      title: 'Tech Lead Java/Angular',
      location: 'Paris',
    });
    expect(byId.get('job:4428860471')).toMatchObject({
      title: 'Lead Developer',
      location: 'Le Plessis-Robinson',
    });
    // MBDA : pas de mode de travail affiché.
    expect(byId.get('job:4428860471')?.remote).toBeUndefined();
    expect(byId.get('job:4479464023')?.title).toBe(
      'Tech Lead développement Angular - Toulouse, France',
    );
  });

  it('fonctionne sans HTML (sans mode de travail)', () => {
    const offers = parseLinkedInJobs(text);
    expect(offers).toHaveLength(10);
    expect(offers[0].extraction.remote).toBeUndefined();
  });

  it('ignore les badges ajoutés sous une offre (« recrute activement »…)', () => {
    const mail = [
      'Votre alerte : Tech Lead Angular',
      '',
      'Tech Lead Angular H/F',
      'Acme',
      'Paris',
      'Cette entreprise recrute activement',
      'Candidature simplifiée',
      'Voir l’offre d’emploi : https://www.linkedin.com/comm/jobs/view/4500000001/?trk=x',
      '',
      '---------------------------------------------------------',
      '',
      'Lead Developer',
      'Globex',
      'Lyon',
      'Voir l’offre d’emploi : https://www.linkedin.com/comm/jobs/view/4500000002/?trk=x',
    ].join('\n');
    const html =
      '<table data-test-id="job-card"><a href="https://www.linkedin.com/comm/jobs/view/4500000001/"> Tech Lead Angular H/F </a>' +
      '<p> Cette entreprise recrute activement </p><p> Acme · Paris (Hybride) </p></table>';
    const offers = parseLinkedInJobs(mail, html);
    expect(offers.map((o) => o.extraction)).toEqual([
      {
        title: 'Tech Lead Angular',
        client: 'Acme',
        location: 'Paris',
        remote: 'Hybride',
        remoteDays: null,
      },
      { title: 'Lead Developer', client: 'Globex', location: 'Lyon' },
    ]);
    // Badges gardés dans le texte du repérage, une seule fois chacun.
    expect(offers[0].text).toBe(
      'Tech Lead Angular H/F\nAcme · Paris (Hybride)\nCette entreprise recrute activement\nCandidature simplifiée',
    );
  });

  it('retrouve l’intitulé quand le badge précède la société (texte brut seul)', () => {
    const offerLines = [
      'Cette entreprise recrute activement',
      'QuantumBlack, AI by McKinsey',
      'Paris',
      'Voir l’offre d’emploi : https://www.linkedin.com/comm/jobs/view/4500000004/?trk=x',
    ];
    const expected = {
      title: 'Senior Software Engineer',
      client: 'QuantumBlack, AI by McKinsey',
      location: 'Paris',
    };
    // Intitulé séparé du bloc par une ligne vide…
    const blank = ['Senior Software Engineer', '', ...offerLines].join('\n');
    expect(parseLinkedInJobs(blank)[0].extraction).toEqual(expected);
    // … ou suivi de son lien.
    const linked = [
      'Senior Software Engineer https://www.linkedin.com/comm/jobs/view/4500000004/?trk=x',
      ...offerLines,
    ].join('\n');
    const [offer] = parseLinkedInJobs(linked);
    expect(offer.extraction).toEqual(expected);
    expect(offer.text).toBe(
      'Senior Software Engineer\nQuantumBlack, AI by McKinsey · Paris\nCette entreprise recrute activement',
    );
  });

  it('garde le nombre de candidats affiché sur la carte', () => {
    const html =
      '<td data-test-id="job-card"><a href="https://www.linkedin.com/comm/jobs/view/4500000005/">Senior Software Engineer</a>' +
      '<p>Cette entreprise recrute activement</p><p>QuantumBlack, AI by McKinsey · Paris</p>' +
      '<span>Plus de 100 candidats</span></td>';
    const mail = [
      'Cette entreprise recrute activement',
      'QuantumBlack, AI by McKinsey',
      'Paris',
      'Voir l’offre d’emploi : https://www.linkedin.com/comm/jobs/view/4500000005/',
    ].join('\n');
    const [offer] = parseLinkedInJobs(mail, html);
    expect(offer.extraction.title).toBe('Senior Software Engineer');
    expect(offer.text).toContain('Plus de 100 candidats');
  });

  it('complète une offre incomplète dans le texte brut avec la carte HTML', () => {
    const mail =
      'Tech Lead Angular\nVoir l’offre d’emploi : https://www.linkedin.com/comm/jobs/view/4500000003/';
    const html =
      '<td data-test-id="job-card"><a href="https://www.linkedin.com/comm/jobs/view/4500000003/">Tech Lead Angular</a>' +
      '<p>Initech &amp; Co · Nantes (Sur site)</p></td>';
    expect(parseLinkedInJobs(mail, html)[0].extraction).toEqual({
      title: 'Tech Lead Angular',
      client: 'Initech & Co',
      location: 'Nantes',
      remote: 'Sur site',
      remoteDays: 0,
    });
  });

  it("est choisi pour les mails d'offres LinkedIn", () => {
    const from = 'LinkedIn <jobs-noreply@linkedin.com>';
    expect(
      parseAlertEmail({ from, subject: '', body: text, html }),
    ).toHaveLength(10);
  });
});

describe('parseMigbirdsJobs', () => {
  // Vrai résumé hebdomadaire Migbirds (texte brut, lien de désabonnement retiré).
  const text = readFileSync(
    join(import.meta.dirname, 'fixtures', 'migbirds-jobs.txt'),
    'utf8',
  );

  it('lit les offres, leur lien et leur affinité', () => {
    const offers = parseMigbirdsJobs(text);
    expect(offers).toHaveLength(3);
    expect(offers[0]).toEqual({
      source: 'Migbirds',
      externalId: '7bde4783-d2b7-4903-986e-fe9543e97e1b',
      url: 'https://app.migbirds.com/jobs/7bde4783-d2b7-4903-986e-fe9543e97e1b',
      text: 'Développeur Fullstack Java / ReactJS Senior – Spring Boot, API\nUne entreprise cliente de Migbirds\nAffinité avec le profil : 92 %',
      keywords: [],
      extraction: {
        title: 'Développeur Fullstack Java / ReactJS Senior – Spring Boot, API',
      },
    });
    expect(offers.map((o) => o.extraction.title)).toEqual([
      'Développeur Fullstack Java / ReactJS Senior – Spring Boot, API',
      'DevOps Kubernetes – Docker, Helm, CI/CD, GitOps, Terraform (Freelance, Full Remote)',
      'DevOps / Développeur CI/CD – GitHub Actions, Jenkins, Terraform, Ansible, Kubernetes, GCP',
    ]);
    expect(offers[2].text).toContain('77 %');
  });

  it('garde la société quand elle est nommée', () => {
    const share = (title: string, id: string) =>
      `?subject=${encodeURIComponent(`Une mission pour toi ? ${title}`)}&body=${encodeURIComponent(`Bonjour\nhttps://app.migbirds.com/jobs/${id}?utm_source=x`)}`;
    const [offer] = parseMigbirdsJobs(
      `Tech Lead Angular Acme Partager à un ami › ${share('Tech Lead Angular', '00000000-0000-0000-0000-000000000001')} 85%`,
    );
    expect(offer.extraction).toEqual({
      title: 'Tech Lead Angular',
      client: 'Acme',
    });
  });

  it('est choisi pour les mails de Migbirds', () => {
    expect(
      parseAlertEmail({
        from: 'Migbirds <noreply@updates.migbirds.com>',
        subject: '',
        body: text,
      }),
    ).toHaveLength(3);
  });
});

describe('parseTeamtailorJobs', () => {
  // Vrai mail d'un site carrière Teamtailor (prénom et lien de désabonnement retirés ;
  // HTML allégé comme le fait le script Gmail).
  const text = readFileSync(
    join(import.meta.dirname, 'fixtures', 'teamtailor-jobs.txt'),
    'utf8',
  );
  const html = readFileSync(
    join(import.meta.dirname, 'fixtures', 'teamtailor-jobs.html'),
    'utf8',
  );
  const from = 'Tiime <no-reply@tiime.teamtailor-mail.com>';

  it('lit les offres, avec la société, le lieu et le télétravail', () => {
    const offers = parseTeamtailorJobs(from, text, html);
    expect(offers).toEqual([
      {
        source: 'Teamtailor',
        externalId: 'recrutement.tiime.fr/jobs/8919310',
        url: 'https://recrutement.tiime.fr/jobs/8919310-responsable-crm-sales-h-f',
        text: 'Responsable CRM sales (H/F)\nTiime\nFonctions transverses · Paris · Hybride',
        keywords: [],
        extraction: {
          title: 'Responsable CRM sales',
          client: 'Tiime',
          location: 'Paris',
          remote: 'Hybride',
          remoteDays: null,
        },
      },
      expect.objectContaining({
        externalId: 'recrutement.tiime.fr/jobs/8817946',
        extraction: expect.objectContaining({
          title: 'CRM lead & Customer Growth',
        }),
      }),
    ]);
  });

  it('se contente du texte brut sans HTML', () => {
    expect(parseTeamtailorJobs(from, text).map((o) => o.extraction)).toEqual([
      { title: 'Responsable CRM sales', client: 'Tiime' },
      { title: 'CRM lead & Customer Growth', client: 'Tiime' },
    ]);
  });

  it('est choisi pour les mails Teamtailor', () => {
    expect(
      parseAlertEmail({ from, subject: '', body: text, html }),
    ).toHaveLength(2);
  });
});
