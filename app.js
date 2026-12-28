/* Archives familiales — Decaudaveine & Cortyl
 * Moteur unifié : Mode Complet (recherche) & Mode Famille (Grand-Parents).
 * Conserve le camembert 360° et l'éventail 244°, avec le design éditorial épuré.
 */
(function () {
  'use strict';

  const DATA = window.GENEALOGY_DATA || {};
  const personsObj = DATA.persons || {};
  const familiesObj = DATA.families || {};
  const sourcesObj = DATA.sources || {};
  const theoriesList = Array.isArray(DATA.theories) ? DATA.theories : [];
  const placesObj = DATA.places || {};
  const manuscriptsList = Array.isArray(DATA.manuscript_index) ? DATA.manuscript_index : [];
  const eventsList = Array.isArray(DATA.historical_events) ? DATA.historical_events : [];
  const mediaList = Array.isArray(DATA.media) ? DATA.media : [];
  const stats = DATA.stats || {};

  // --- État global (tout déclaré en tête pour éviter toute erreur d'initialisation) ---
  let simpleMode = document.documentElement.getAttribute('data-mode') === 'famille';
  let view = 'eventail';
  let fanShape = 'camembert'; // 'camembert' (360°) ou 'arc' (244°)
  let fanLevels = (window.innerWidth && window.innerWidth <= 640) ? 4 : 6;
  let arcLevels = (window.innerWidth && window.innerWidth <= 640) ? 2 : 3;
  let fanZoom = 1;
  let fanColorMode = 'branch'; // 'branch' ou 'tier'
  let focusSosa = 1;
  let selectedPid = 'I1';
  let selectedPlace = '';
  let mapBranch = 'all';
  let mapShowArcs = false;
  let mapArcsLayer = null;
  let mapMarkersByPlace = new Map();
  let storyFilter = 'Tous';
  let albumFilter = 'Tous';
  let proofTab = 'theories';  // 'theories', 'acts', 'sources'
  let proofQuery = '';
  let leafletMap = null;
  let lbMediaList = [];
  let lbIndex = 0;

  // --- Références DOM ---
  const mainEl = document.getElementById('main');
  const navEl = document.getElementById('mainNav');
  const modalEl = document.getElementById('modal');
  const modalTypeEl = document.getElementById('dtype');
  const modalBodyEl = document.getElementById('modalbody');
  const modeToggleBtn = document.getElementById('modeToggle');

  // --- Accès localStorage sécurisé (compatible file://) ---
  function readStore(key, fallback) {
    try {
      const v = localStorage.getItem(key);
      return v !== null ? v : fallback;
    } catch (_) {
      return fallback;
    }
  }
  function writeStore(key, val) {
    try { localStorage.setItem(key, val); } catch (_) {}
  }

  // --- Indexation ---
  const allPersons = Array.isArray(personsObj) ? personsObj : Object.values(personsObj);
  const allFamilies = Array.isArray(familiesObj) ? familiesObj : Object.values(familiesObj);
  const personsById = new Map(allPersons.map((p) => [p.id, p]));
  const sosaToPerson = new Map();
  const sosaToId = new Map();

  for (const p of allPersons) {
    const sArr = Array.isArray(p.sosa) ? p.sosa : (p.sosa ? [p.sosa] : []);
    for (const s of sArr) {
      if (s && !sosaToPerson.has(s)) {
        sosaToPerson.set(s, p);
        sosaToId.set(s, p.id);
      }
    }
  }

  const parentsOf = new Map();
  const childrenOf = new Map();
  const marriageOf = new Map();
  for (const f of allFamilies) {
    if (f.husb && f.wife) {
      marriageOf.set(f.husb, f);
      marriageOf.set(f.wife, f);
    }
    for (const cid of f.children || []) {
      parentsOf.set(cid, { father: f.husb || null, mother: f.wife || null, fam: f });
      if (f.husb) {
        if (!childrenOf.has(f.husb)) childrenOf.set(f.husb, []);
        if (!childrenOf.get(f.husb).includes(cid)) childrenOf.get(f.husb).push(cid);
      }
      if (f.wife) {
        if (!childrenOf.has(f.wife)) childrenOf.set(f.wife, []);
        if (!childrenOf.get(f.wife).includes(cid)) childrenOf.get(f.wife).push(cid);
      }
    }
  }

  const mediaByPerson = new Map();
  for (const m of mediaList) {
    for (const pid of m.person_ids || []) {
      if (!mediaByPerson.has(pid)) mediaByPerson.set(pid, []);
      mediaByPerson.get(pid).push(m);
    }
  }

  const PLACE_FILE_RE = /ville|mairie|cathedrale|beffroi|chateau|eglise|port_nieux|trinite|eu_seine|fresnes|denain|flixecourt|cassel|thann|carvin|morteaux|plouha|rostrenen|vidouze|moncaup|calais|hazebrouck|dunkerque_19e|vitre|valenciennes|quimper_finistere|amiens|nantes|rennes|la_roche|la_gaubretiere|letoile|mount_vernon|pont_a_mousson|cimetiere|phare_eckmuhl|stade_moulonguet/i;
  const HERALDRY_FILE_RE = /blason|signature|dalle|orant|gisant|medaillon/i;

  function mediaCategory(m) {
    const p = (m && (m.local_path || m.url)) || '';
    if (HERALDRY_FILE_RE.test(p)) return 'Blasons & Signatures';
    if (PLACE_FILE_RE.test(p)) return 'Villes & Lieux';
    return 'Portraits & Sculptures';
  }

  function mediaSrc(rawPath) {
    if (!rawPath) return '';
    if (window.EMBEDDED_MEDIA && window.EMBEDDED_MEDIA[rawPath]) {
      return window.EMBEDDED_MEDIA[rawPath];
    }
    const prefix = document.documentElement.getAttribute('data-media-prefix');
    if (prefix !== null && rawPath.startsWith('../media/')) {
      return prefix + rawPath.slice('../media/'.length);
    }
    return rawPath;
  }

  // --- Couleurs des 4 quartiers de grands-parents ---
  const QUARTERS = [
    { key: 'decaudaveine', label: 'Decaudaveine', fill: '#dceae3', edge: '#8aa99c', dot: '#20463e' },
    { key: 'pelce',        label: 'Pelcé',        fill: '#e1ebef', edge: '#98b4bf', dot: '#2b5e73' },
    { key: 'cortyl',       label: 'Cortyl',       fill: '#f5e6d6', edge: '#ccaa88', dot: '#985432' },
    { key: 'acher',        label: 'Acher-Dubois', fill: '#ece6f0', edge: '#b6a2c3', dot: '#5c3d7a' },
  ];

  const TIER_STYLES = {
    PROVED:       { label: 'Prouvé',    fill: '#d8ece1', edge: '#6fa48a', cls: 'status-PROVED' },
    CORROBORATED: { label: 'Corroboré', fill: '#dfebf2', edge: '#7fa8be', cls: 'status-CORROBORATED' },
    HYPOTHESIS:   { label: 'Hypothèse', fill: '#f6ebd0', edge: '#cca55b', cls: 'status-HYPOTHESIS' },
    REFUTED:      { label: 'Réfuté',    fill: '#f2ddda', edge: '#c3837b', cls: 'status-REFUTED' },
  };

  // --- Helpers ---
  function esc(str) {
    return String(str == null ? '' : str).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }

  function norm(str) {
    return String(str || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/mo(?:u|n)?l+onguet/g, 'molonguet')
      .replace(/pe(?:ls(?:et|ez)|lce|rsel)/g, 'pelce')
      .replace(/caudavein(e)?/g, 'caudavein');
  }

  function personSosas(p) {
    if (!p || !p.sosa) return [];
    return Array.isArray(p.sosa) ? p.sosa.filter(Boolean) : [p.sosa];
  }

  function primarySosa(p) {
    const arr = personSosas(p);
    return arr.length ? Math.min(...arr) : null;
  }

  function genOf(sosa) {
    return sosa && sosa >= 1 ? Math.floor(Math.log2(sosa)) : 0;
  }

  function quarterIndexFromSosa(sosa) {
    if (!sosa || sosa < 2) return -1;
    let n = sosa;
    while (n >= 8) n = Math.floor(n / 2);
    if (n === 2) return 0;
    if (n === 3) return 2;
    return n - 4; // 4->0, 5->1, 6->2, 7->3
  }

  function quarterIndexOf(p) {
    const s = primarySosa(p);
    if (s && s >= 2) return quarterIndexFromSosa(s);
    const b = String((p && p.branch) || '').toLowerCase();
    if (b.includes('decaudaveine') || b.includes('moulonguet')) return 0;
    if (b.includes('pelce') || b.includes('carlier') || b.includes('dupont')) return 1;
    if (b.includes('cortyl') || b.includes('darras')) return 2;
    if (b.includes('acher') || b.includes('perrin') || b.includes('houdon')) return 3;
    return -1;
  }

  function colorForPerson(p, sosaOverride) {
    if (p && !simpleMode && fanColorMode === 'tier') {
      const ts = TIER_STYLES[p.evidence_tier] || TIER_STYLES.CORROBORATED;
      return { fill: ts.fill, edge: ts.edge, dot: ts.edge };
    }
    const qi = sosaOverride >= 2 ? quarterIndexFromSosa(sosaOverride) : quarterIndexOf(p);
    if (qi < 0) return { fill: '#dbe6dd', edge: '#8aa99c', dot: '#20463e' };
    return QUARTERS[qi];
  }

  function fullName(p) {
    if (!p) return 'Inconnu';
    return `${p.given || ''} ${p.surname || ''}`.trim() || p.name || 'Inconnu';
  }

  function shortFirst(p) {
    if (!p) return '';
    return String(p.given || '').trim().split(/\s+/)[0] || '';
  }

  function shortSurname(p) {
    if (!p) return '';
    return String(p.surname || '')
      .replace(' dit des Granges', '')
      .replace(' de La Villeneuve', '')
      .replace(' de Blocqueville', '')
      .replace(' de La Flèche', '')
      .replace(' de Langottière', '')
      .replace(' de La Brosse', '')
      .trim();
  }

  const MONTHS_FR = {
    JAN: 'janvier', FEB: 'février', MAR: 'mars', APR: 'avril',
    MAY: 'mai', JUN: 'juin', JUL: 'juillet', AUG: 'août',
    SEP: 'septembre', OCT: 'octobre', NOV: 'novembre', DEC: 'décembre',
  };

  function formatDateFR(raw) {
    if (!raw) return '';
    let s = String(raw).trim();
    const isApprox = /^(ABT|CA\.?|VERS)\s+/i.test(s);
    const isBef = /^BEF\s+/i.test(s);
    const isAft = /^AFT\s+/i.test(s);
    s = s.replace(/^(ABT|CA\.?|VERS|BEF|AFT)\s+/i, '').trim();
    const mFull = s.match(/^(\d{1,2})\s+([A-Z]{3})\s+(\d{4})$/i);
    if (mFull) {
      const d = parseInt(mFull[1], 10);
      const ds = d === 1 ? '1er' : String(d);
      const mon = MONTHS_FR[mFull[2].toUpperCase()] || mFull[2].toLowerCase();
      return (isApprox ? 'vers le ' : isBef ? 'avant le ' : isAft ? 'après le ' : '') + `${ds} ${mon} ${mFull[3]}`;
    }
    const mMon = s.match(/^([A-Z]{3})\s+(\d{4})$/i);
    if (mMon) {
      const mon = MONTHS_FR[mMon[1].toUpperCase()] || mMon[1].toLowerCase();
      return (isApprox ? 'vers ' : isBef ? 'avant ' : isAft ? 'après ' : '') + `${mon} ${mMon[2]}`;
    }
    const mYr = s.match(/^(\d{4})$/);
    if (mYr) {
      return (isApprox ? 'vers ' : isBef ? 'avant ' : isAft ? 'après ' : '') + mYr[1];
    }
    return isApprox ? `vers ${s}` : s;
  }

  function extractYear(raw) {
    if (!raw) return null;
    const m = String(raw).match(/\b(1[0-9]{3}|20[0-2][0-9])\b/);
    return m ? parseInt(m[1], 10) : null;
  }

  function shortYears(p) {
    if (!p) return '';
    const b = extractYear(p.birth && p.birth.date);
    const d = extractYear(p.death && p.death.date);
    if (b && d) return `${b} – ${d}`;
    if (b) return `né(e) en ${b}`;
    if (d) return `† ${d}`;
    return '';
  }

  function cleanTextForGrandparents(raw) {
    if (!raw) return '';
    let s = String(raw);
    s = s.replace(/\b(PROVED|CORROBORATED|HYPOTHESIS|REFUTED|UNPROVED|CONFIRMED)\b/gi, '');
    s = s.replace(/\b(GEDCOM|Sosa|implex[es]*|Vague\s*\d+|Wave\s*\d+|G\d+)\s*[:#]?\s*[\d,\s\[\]\/→-]*/gi, '');
    s = s.replace(/\bW\d+-[A-Z]\b/g, '');
    s = s.replace(/\b(?:AD|AM|AN|BNF|SHD)\s*\d*\s*[A-Za-z0-9/_-]{2,}\b/gi, '');
    s = s.replace(/\b(?:I\d+[A-Z_0-9]*|F\d+[A-Z_0-9]*|S_[A-Z0-9_]+|M_[A-Z0-9_]+)\b/g, '');
    s = s.replace(/\b(matchID|INSEE|NMD|BMS|MC\/ET\/[A-Z0-9\/]+)\b/gi, '');
    s = s.replace(/Correction\s*:/gi, 'Note :');
    s = s.replace(/\(\s*[;,·\s—–-]*\)/g, '');
    s = s.replace(/\[\s*\]/g, '');
    s = s.replace(/\s{2,}/g, ' ').trim();
    s = s.replace(/^[\s.,;:—–-]+|[\s,;—–-]+$/g, '');
    return s;
  }

  function kinLabel(p, sosaOverride) {
    const s = sosaOverride || primarySosa(p);
    if (!s) return 'Parenté proche';
    const g = genOf(s);
    const fem = p && p.sex === 'F';
    if (g === 0) return 'Point de départ';
    if (g === 1) return fem ? 'Mère' : 'Père';
    if (g === 2) {
      const side = s < 6 ? (fem ? ' paternelle' : ' paternel') : (fem ? ' maternelle' : ' maternel');
      return (fem ? 'Grand-mère' : 'Grand-père') + side;
    }
    if (g === 3) return fem ? 'Arrière-grand-mère' : 'Arrière-grand-père';
    return `${g} générations avant Foucault`;
  }

  function bestPortrait(p) {
    if (!p) return null;
    const list = mediaByPerson.get(p.id) || [];
    if (!list.length) return null;
    return list.find((m) => mediaCategory(m) === 'Portraits & Sculptures') || list[0];
  }

  // --- Index des lieux géocodés ---
  const placeIndex = new Map();
  for (const p of allPersons) {
    for (const rawPlace of [p.birth && p.birth.place, p.death && p.death.place]) {
      if (!rawPlace) continue;
      const coords = placesObj[rawPlace];
      if (!coords || typeof coords.lat !== 'number') continue;
      if (!placeIndex.has(rawPlace)) {
        placeIndex.set(rawPlace, {
          name: rawPlace,
          label: coords.label || rawPlace,
          lat: coords.lat,
          lon: coords.lon,
          people: [],
          quarters: new Set(),
        });
      }
      const entry = placeIndex.get(rawPlace);
      if (!entry.people.some((x) => x.id === p.id)) {
        entry.people.push(p);
        const qi = quarterIndexOf(p);
        if (qi >= 0) entry.quarters.add(qi);
      }
    }
  }
  const sortedPlaces = [...placeIndex.values()].sort((a, b) => b.people.length - a.people.length);
  if (sortedPlaces.length) selectedPlace = sortedPlaces[0].name;

  function placePhoto(placeName) {
    const cityNorm = norm(placeName.split(',')[0]);
    if (!cityNorm || cityNorm.length < 3) return null;
    return mediaList.find((m) => mediaCategory(m) === 'Villes & Lieux' && norm(m.title + ' ' + m.local_path).includes(cityNorm)) || null;
  }

  // --- 14 récits vérifiés (Vagues 1–7) ---
  const STORIES = [
    {
      cat: 'Arts & Lumières',
      where: 'Versailles · Paris · Mount Vernon · 1741–1828',
      title: 'Jean-Antoine Houdon, le sculpteur des Lumières',
      img: '../media/houdon_portrait.jpg',
      pids: ['I486', 'I243'],
      excerpt: 'En 1785, notre ancêtre sculpteur traverse l’Atlantique avec Benjamin Franklin pour réaliser la statue de George Washington.',
      body: 'Né à Versailles en 1741 et baptisé à Étréchy dans sa lignée paternelle, Jean-Antoine Houdon est l’un des plus grands sculpteurs de son temps. Il modèle les visages de Voltaire, Rousseau, Diderot et Lafayette.\nEn juillet 1785, il embarque pour Philadelphie sur le London Packet aux côtés de Benjamin Franklin. En octobre, il séjourne à Mount Vernon auprès de George Washington pour prendre son empreinte sur le vif.',
    },
    {
      cat: 'Arts & Lumières',
      where: 'Paris · 1830',
      title: 'Trois portraits dessinés par Ingres',
      img: '../media/ingres_claudine.jpg',
      pids: ['I243', 'I242', 'I121'],
      excerpt: 'Claudine Houdon, son mari Désiré Raoul-Rochette et leur fille Angéline ont tous les trois posé devant le crayon d’Ingres.',
      body: 'Fille du sculpteur Houdon, Claudine épouse l’archéologue et secrétaire perpétuel de l’Académie des beaux-arts Désiré Raoul-Rochette.\nVers 1830, Jean-Auguste-Dominique Ingres dessine le couple et leur fille Angéline, future Mme Paul Perrin. Ces trois portraits réunissent l’histoire de l’art et notre arbre familial.',
    },
    {
      cat: 'Bretagne & Mer',
      where: 'Rostrenen · Quimper · 1761–1832',
      title: 'Olivier Perrin, peintre de la Bretagne',
      img: '../media/olivier_perrin.jpg',
      pids: ['I240', 'I120'],
      excerpt: 'Auteur de la célèbre Galerie bretonne, il devient le beau-père de la petite-fille de Houdon.',
      body: 'Né à Rostrenen en 1761 et mort à Quimper en 1832, Olivier-Stanislas Perrin a croqué avec tendresse la vie quotidienne, les fêtes et les costumes de Cornouaille.\nSon fils Paul Perrin épouse Angéline Raoul-Rochette, unissant deux grandes lignées d’artistes dont descend le mathématicien Raoul Perrin-Houdon.',
    },
    {
      cat: 'Histoire de France',
      where: 'Carvin · 1686',
      title: 'Une alliance avec la famille de Robespierre',
      img: '../media/robespierre_portrait.jpg',
      pids: ['I1489', 'I2978'],
      excerpt: 'Marie-Françoise de Robespierre, épouse de Joseph Duquesne à Carvin, était la grande-tante de Maximilien.',
      body: 'Contrairement à une simple homonymie, la filiation artésienne est solide : fille de Robert de Robespierre et sœur de Martin, Marie-Françoise (1662–1702) appartient bien à la lignée de Maximilien de Robespierre, attestée dès le XVIe siècle à Lens et Carvin.',
    },
    {
      cat: 'Bretagne & Mer',
      where: 'Quimper · Pacifique · 1748–1793',
      title: 'Un grand-oncle explorateur du Pacifique',
      img: '../media/huon_kermadec.jpg',
      pids: ['I221', 'I_C_KERMADEC_NAV'],
      excerpt: 'Caroline Agathe Huon de Kermadec était la nièce du navigateur qui a donné son nom aux îles Kermadec.',
      body: 'Capitaine de L’Espérance lors de l’expédition d’Entrecasteaux partie à la recherche de La Pérouse, Jean-Michel Huon de Kermadec explore la Tasmanie et les archipels du Pacifique Sud avant de mourir à Balade en Nouvelle-Calédonie le 6 mai 1793.',
    },
    {
      cat: 'Nord & Flandre',
      where: 'Paris · Sens · Oxelaëre · 1520–1830',
      title: 'Quatre branches qui se rejoignent',
      img: '../media/paul_louis_courier.jpg',
      pids: ['I420_IMP', 'I_W7_VDW_1610', 'I1536', 'I376_IMP'],
      excerpt: 'Pigalle, van de Walle, Cortyl et Févez : quatre fois dans l’histoire, deux branches de la famille se sont retrouvées.',
      body: 'Chez les Pigalle, deux cousines germaines unissent les lignées d’Arras et de Courson jusqu’au contrat parisien de 1660 ; la famille est apparentée à la peintre Madeleine-Élisabeth Pigalle et à l’écrivain Paul-Louis Courier.\nEn Flandre, les van de Walle d’Oxelaëre se croisent via Jean van de Walle (1610–1684), tout comme les Cortyl de Cassel et les Févez-Charvet.',
    },
    {
      cat: 'Bretagne & Mer',
      where: 'Plouha · 1441–1860',
      title: 'Dix-neuf générations jusqu’en 1441',
      img: '../media/plouha_courson.jpg',
      pids: ['I53', 'I212', 'I424'],
      excerpt: 'La lignée des de Courson de La Villeneuve remonte sans interruption jusqu’à Richard de Courson au XVe siècle.',
      body: 'Enracinés à Plouha dans les Côtes-d’Armor, les de Courson offrent la plus longue chaîne continue de notre arbre. Les partages bretons et les réformations de noblesse permettent de suivre chaque génération depuis le XIXe siècle jusqu’en 1441.',
    },
    {
      cat: 'Histoire de France',
      where: 'Aubigny · Falaise · 1520–1673',
      title: 'Les orants sculptés d’Aubigny',
      img: '../media/orant_morell_aubigny_pop.jpg',
      pids: ['I6608', 'I52864', 'I51'],
      excerpt: 'Dans le chœur de l’église d’Aubigny, la pierre conserve les visages priants des Morell d’Aubigny.',
      body: 'Antoine-Achille de Morell d’Aubigny († 1673) y est figuré en orant sculpté, monument protégé au titre des Monuments Historiques. À proximité repose également la dalle funéraire de Raven Ier de Morell, tombé lors du siège de Rouen en 1592.',
    },
    {
      cat: 'Histoire de France',
      where: 'Troyes · Paris · Blois · 1811–1870',
      title: 'Étienne-Félix Lebon et le Recueil Lebon',
      img: '../media/maurice_lebon.jpg',
      pids: ['I122', 'I61'],
      excerpt: 'Co-éditeur du célèbre recueil des décisions du Conseil d’État, il est le grand-père paternel de Blanche Lebon.',
      body: 'Né à Troyes en 1811 et mort à Blois en 1870, Étienne-Félix Lebon fut avocat au Conseil d’État et à la Cour de cassation. Il contribua durablement au célèbre Recueil Lebon, toujours cité par les juristes français.',
    },
    {
      cat: 'Somme & Béarn',
      where: 'Moncaup · Amiens · 1859–1940',
      title: 'Le chirurgien qui donna son nom au stade d’Amiens',
      img: '../media/stade_moulonguet.jpg',
      pids: ['I18', 'I36'],
      excerpt: 'Né en Béarn, le Dr Albert Moulonguet dirigea l’école de médecine et présida le grand club sportif d’Amiens.',
      body: 'Issu d’une vieille lignée béarnaise attestée à Vidouze dès 1654, Albert Moulonguet s’installe à Amiens où il devient chirurgien en chef et figure majeure de la ville. Le stade Moulonguet perpétue aujourd’hui son souvenir.',
    },
    {
      cat: 'Nord & Flandre',
      where: 'Valenciennes · Fresnes-sur-Escaut · 1720–1872',
      title: 'Louis Dupont et les pionniers du Nord',
      img: '../media/louis_dupont_banquier.jpg',
      pids: ['I92', 'I1416', 'I178'],
      excerpt: 'Entre la découverte du charbon en 1720 et la fondation de la banque Louis Dupont, un siècle d’énergie industrielle.',
      body: 'Ancien soldat de la Grande Armée, Louis Dupont (1795–1872) fonde à Valenciennes une banque qui rayonnera sur tout le Nord. Dans la même branche figurent Jacques Mathieu, pionnier du charbon à Fresnes-sur-Escaut en février 1720, et Louis Henri Joseph Bracq, maire de Valenciennes.',
    },
    {
      cat: 'Bretagne & Mer',
      where: 'Penmarc’h · Normandie · XIXe siècle',
      title: 'La marquise de Blocqueville et le phare d’Eckmühl',
      img: '../media/phare_eckmuhl.jpg',
      pids: ['I51', 'I204'],
      excerpt: 'Tante par alliance de la branche de Coulibœuf, la fille du maréchal Davout finança ce grand phare breton.',
      body: 'En mémoire de son père le maréchal Louis-Nicolas Davout, prince d’Eckmühl, Adélaïde-Louise de Blocqueville légua une fortune pour édifier à la pointe de Penmarc’h un phare de granit capable de sauver des marins sur l’une des côtes les plus dangereuses de Bretagne.',
    },
    {
      cat: 'Bretagne & Mer',
      where: 'Quimper · Cochinchine · XIXe siècle',
      title: 'Un évêque de Quimper et un amiral allié',
      img: '../media/mgr_nouvel_fleche.jpg',
      pids: ['I220', 'I221', 'I34'],
      excerpt: 'Deux grandes figures publiques du XIXe siècle croisent les deux côtés de l’arbre familial.',
      body: 'Fils de Caroline Agathe Huon de Kermadec, Mgr Anselme Nouvel de La Flèche devint évêque de Quimper (son gisant repose dans la cathédrale). Du côté de la Somme, le vice-amiral Louis Adolphe Bonard, premier gouverneur de Cochinchine, épousa Léonie Carette, belle-sœur de Louis Decaudaveine.',
    },
    {
      cat: 'Somme & Béarn',
      where: 'Denain · Flixecourt · Vidouze · 1654–XXe siècle',
      title: 'Des moulins de la Somme aux coteaux du Béarn',
      img: '../media/flixecourt.jpg',
      pids: ['I10', 'I144', 'I1152'],
      excerpt: 'L’aventure industrielle des Pelcé chez Saint-Frères et les racines paysannes de Vidouze.',
      body: 'À L’Étoile et à Flixecourt, Daniel et Henri Pelcé dirigent les grands établissements textiles Saint-Frères, après une histoire familiale marquée par les mines et les communautés protestantes de Denain.\nÀ l’autre bout de la France, le petit village de Vidouze conserve la mémoire des Moulonguet dès le XVIIe siècle.',
    },
  ];

  // --- Taille de texte ---
  function applyFontSize(sz) {
    document.documentElement.classList.remove('font-small', 'font-normal', 'font-large');
    document.documentElement.classList.add(`font-${sz}`);
    document.querySelectorAll('.size-btn').forEach((b) => {
      b.classList.toggle('on', b.dataset.fontsize === sz);
    });
    writeStore('archives_font_size', sz);
    if (leafletMap) setTimeout(() => leafletMap.invalidateSize(), 120);
  }
  applyFontSize(readStore('archives_font_size', 'normal'));

  // --- Navigation dynamique selon le mode ---
  function navItems() {
    if (simpleMode) {
      return [
        ['eventail', 'Camembert & Éventail'],
        ['arbre', 'Arbre'],
        ['recits', 'Histoires'],
        ['atlas', 'Carte'],
        ['album', 'Photographies'],
      ];
    }
    return [
      ['eventail', 'Camembert & Éventail'],
      ['arbre', 'Arbre'],
      ['recits', 'Histoires'],
      ['atlas', 'Carte'],
      ['album', 'Photographies'],
      ['preuves', 'Preuves & Enquêtes'],
      ['journal', 'Journal'],
    ];
  }

  function renderNav() {
    navEl.innerHTML = navItems()
      .map(([id, label]) => `<a href="#${id}" class="${view === id ? 'active' : ''}" ${view === id ? 'aria-current="page"' : ''}>${label}</a>`)
      .join('');
    if (modeToggleBtn) {
      modeToggleBtn.textContent = simpleMode ? 'Version complète' : 'Mode Famille';
    }
    document.documentElement.setAttribute('data-mode', simpleMode ? 'famille' : 'complet');
  }

  // --- Modale native <dialog> ---
  function openModal(label, html) {
    modalTypeEl.textContent = label;
    modalBodyEl.innerHTML = html;
    if (modalEl && typeof modalEl.showModal === 'function') {
      if (!modalEl.open) modalEl.showModal();
      modalEl.scrollTop = 0;
    } else if (modalEl) {
      modalEl.setAttribute('open', 'open');
    }
  }
  function closeModal() {
    if (!modalEl) return;
    if (typeof modalEl.close === 'function' && modalEl.open) modalEl.close();
    else modalEl.removeAttribute('open');
  }

  function intro(titleHtml, subtitle, withFinder) {
    const finderBtn = withFinder
      ? `<button type="button" class="finder" data-act="find"><svg aria-hidden="true" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" viewBox="0 0 20 20"><circle cx="8" cy="8" r="6.3"/><path d="M13 13l5 5"/></svg>Rechercher un nom</button>`
      : '';
    return `<div class="intro"><div><h1>${titleHtml}</h1><p>${subtitle}</p></div>${finderBtn}</div>`;
  }

  function personChoiceBtn(p) {
    const s = primarySosa(p);
    const meta = simpleMode
      ? kinLabel(p)
      : `${s ? 'Sosa ' + s + ' · ' : 'Collatéral · '}${kinLabel(p)}`;
    return `<button type="button" class="choice" data-go="${esc(p.id)}"><b>${esc(fullName(p))}</b> ${esc(shortYears(p))}<span class="micro">${esc(meta)}</span></button>`;
  }

  function personPathHtml(pid) {
    const p = personsById.get(pid);
    const s = primarySosa(p);
    if (!s || s <= 1) return '';
    const crumbs = [];
    for (let k = s; k >= 1; k = Math.floor(k / 2)) {
      const anc = sosaToPerson.get(k);
      if (anc) crumbs.unshift(`<button type="button" data-go="${esc(anc.id)}">${esc(shortFirst(anc) || shortSurname(anc))}</button>`);
    }
    return crumbs.length > 1 ? `<div class="path">${crumbs.join('<span>›</span>')}</div>` : '';
  }

  // --- Fiche latérale permanente (.sheet) ---
  function renderPersonSheet(pid) {
    const p = personsById.get(pid) || sosaToPerson.get(focusSosa) || personsById.get('I1');
    if (!p) return '<aside class="sheet" id="detail"><div class="body"><p>Aucune fiche sélectionnée.</p></div></aside>';

    const photo = bestPortrait(p);
    const s = primarySosa(p);
    const sAll = personSosas(p);
    const par = parentsOf.get(p.id) || {};
    const kids = (childrenOf.get(p.id) || []).map((cid) => personsById.get(cid)).filter(Boolean);
    const marr = marriageOf.get(p.id);
    const occs = Array.isArray(p.occupations) ? p.occupations.filter(Boolean) : [];
    const bioRaw = [p.bio || '', p.notes || ''].filter(Boolean).join(' ');
    const bioText = simpleMode ? cleanTextForGrandparents(bioRaw) : bioRaw;
    const isCentered = s && s === focusSosa;
    const hasParents = !!(par.father || par.mother || (s && (sosaToPerson.has(s * 2) || sosaToPerson.has(s * 2 + 1))));

    const eyebrow = simpleMode
      ? kinLabel(p)
      : `${kinLabel(p)}${s ? ' · Sosa ' + sAll.join(', ') : ' · Collatéral'}`;

    const ts = TIER_STYLES[p.evidence_tier] || TIER_STYLES.CORROBORATED;
    const statusRow = simpleMode
      ? ''
      : `<div><b>Statut</b> <span class="status-pill ${ts.cls}">${ts.label}</span>${sAll.length > 1 ? '<span class="implex-pill">Implexe</span>' : ''}</div>`;

    const birthStr = [formatDateFR(p.birth && p.birth.date), (p.birth && p.birth.place) || ''].filter(Boolean).join(' · ');
    const deathStr = [formatDateFR(p.death && p.death.date), (p.death && p.death.place) || ''].filter(Boolean).join(' · ');
    const marrStr = marr && marr.marriage ? [formatDateFR(marr.marriage.date), marr.marriage.place || ''].filter(Boolean).join(' · ') : '';

    const parentItems = [];
    const dad = (par.father && personsById.get(par.father)) || (s ? sosaToPerson.get(s * 2) : null);
    const mom = (par.mother && personsById.get(par.mother)) || (s ? sosaToPerson.get(s * 2 + 1) : null);
    if (dad) parentItems.push(personChoiceBtn(dad));
    else parentItems.push('<p class="micro">Père à établir</p>');
    if (mom) parentItems.push(personChoiceBtn(mom));
    else parentItems.push('<p class="micro">Mère à établir</p>');

    const childBack = s && s > 1 ? sosaToPerson.get(Math.floor(s / 2)) : kids[0] || null;
    const cites = (!simpleMode && Array.isArray(p.sources) && p.sources.length)
      ? `<div class="cite">${p.sources.slice(0, 6).map((sid) => `<button type="button" data-ref="${esc(sid)}">${esc(sid.replace(/^S_/, ''))}</button>`).join('')}</div>`
      : '';

    return `
      <aside class="sheet" id="detail">
        ${photo ? `<button type="button" class="heroimg" data-photo="${esc(photo.id)}"><img src="${esc(mediaSrc(photo.local_path || photo.url))}" alt="${esc(photo.title)}" /><span>Voir la photo</span></button>` : ''}
        <div class="body">
          <button type="button" class="light mobile-back-graph" data-act="scrolltop">↑ Revenir au graphique</button>
          <div class="eyebrow">${esc(eyebrow)}</div>
          <h2>${esc(fullName(p))}</h2>
          ${occs.length ? `<p class="muted">${esc(simpleMode ? cleanTextForGrandparents(occs.join(' · ')) : occs.join(' · '))}</p>` : ''}
          <div class="facts">
            ${birthStr ? `<div><b>Naissance</b> ${esc(birthStr)}</div>` : ''}
            ${deathStr ? `<div><b>Décès</b> ${esc(deathStr)}</div>` : ''}
            ${marrStr ? `<div><b>Mariage</b> ${esc(marrStr)}</div>` : ''}
            ${statusRow}
          </div>
          ${bioText ? `<p>${esc(bioText)}</p>` : ''}
          ${cites}
          ${s && s > 1 ? personPathHtml(p.id) + `<button type="button" class="light" data-trail="${esc(p.id)}">Lire toute la filiation</button>` : ''}
          ${s && !isCentered && hasParents ? `<button type="button" class="solid" data-center="${s}">Centrer sur ${esc(shortFirst(p) || shortSurname(p))}</button>` : ''}
          ${hasParents ? `<details ${isCentered ? 'open' : ''}><summary>Parents</summary>${parentItems.join('')}</details>` : '<div class="rule">La trace s’arrête ici pour les deux parents.</div>'}
          ${kids.length ? `<details><summary>Enfants (${kids.length})</summary>${kids.map(personChoiceBtn).join('')}</details>` : ''}
          ${childBack ? `<button type="button" class="light" data-go="${esc(childBack.id)}">Revenir à ${esc(shortFirst(childBack) || shortSurname(childBack))}</button>` : ''}
        </div>
      </aside>
    `;
  }

  // --- Vue Arbre (4 générations horizontales à accolades CSS) ---
  function renderTreeCard(sosa) {
    const p = sosaToPerson.get(sosa);
    if (!p) {
      return `<button type="button" class="person missing" disabled>${sosa % 2 ? 'Mère' : 'Père'}<small>À établir</small></button>`;
    }
    const c = colorForPerson(p, sosa);
    const isSel = selectedPid === p.id;
    return `<button type="button" class="person ${isSel ? 'sel' : ''}" style="--fill:${c.fill};--edge:${c.edge}" data-pick="${esc(p.id)}" data-pick-sosa="${sosa}" aria-pressed="${isSel}">
      <span>${esc(shortFirst(p))}</span>
      <b>${esc(shortSurname(p))}</b>
      ${shortYears(p) ? `<small>${esc(shortYears(p))}</small>` : ''}
    </button>`;
  }

  function renderTreeHtml() {
    return `<div class="tree">
      ${[0, 1, 2].map((g) => `<div class="rank ${g ? '' : 'root'}" style="--num:${1 << g}">
        ${Array.from({ length: 1 << g }, (_, j) => `<div class="box">${renderTreeCard((1 << g) * focusSosa + j)}</div>`).join('')}
      </div>`).join('')}
      <div class="rank end" style="--num:4">
        ${[0, 2, 4, 6].map((j) => `<div class="box">${renderTreeCard(focusSosa * 8 + j)}${renderTreeCard(focusSosa * 8 + j + 1)}</div>`).join('')}
      </div>
    </div>`;
  }

  // --- Vue Camembert 360° (conserve et sublime le camembert!) ---
  function polar(cx, cy, r, deg) {
    const rad = ((deg - 90) * Math.PI) / 180;
    return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
  }
  function wedgeD(cx, cy, rIn, rOut, a0, a1) {
    const [x1, y1] = polar(cx, cy, rOut, a0);
    const [x2, y2] = polar(cx, cy, rOut, a1);
    const [x3, y3] = polar(cx, cy, rIn, a1);
    const [x4, y4] = polar(cx, cy, rIn, a0);
    const large = a1 - a0 > 180 ? 1 : 0;
    return `M${x1.toFixed(1)} ${y1.toFixed(1)} A${rOut.toFixed(1)} ${rOut.toFixed(1)} 0 ${large} 1 ${x2.toFixed(1)} ${y2.toFixed(1)} L${x3.toFixed(1)} ${y3.toFixed(1)} A${rIn.toFixed(1)} ${rIn.toFixed(1)} 0 ${large} 0 ${x4.toFixed(1)} ${y4.toFixed(1)}Z`;
  }

  function renderCamembert360() {
    const cx = 500, cy = 500, centerR = 54, totalR = 482;
    const gens = fanLevels;
    const ringW = (totalR - centerR) / Math.max(gens - 1, 1);
    const rootP = sosaToPerson.get(focusSosa) || personsById.get('I1');
    let out = '';

    for (let g = 2; g <= gens; g++) {
      const count = 1 << (g - 1);
      const rIn = centerR + (g - 2) * ringW;
      const rOut = rIn + ringW;
      const span = 360 / count;

      if (g >= 8) {
        // Anneaux externes 60fps : guide fin + seuls les ancêtres trouvés sont dessinés
        out += `<circle cx="${cx}" cy="${cy}" r="${((rIn + rOut) / 2).toFixed(1)}" fill="none" stroke="#eceee6" stroke-width="${(ringW - 1.5).toFixed(1)}" pointer-events="none"/>`;
        const startS = focusSosa * count;
        const endS = startS + count;
        for (const [s, p] of sosaToPerson.entries()) {
          if (s >= startS && s < endS) {
            const idx = s - startS;
            const a0 = idx * span;
            const a1 = Math.max(a0 + 1.4, (idx + 1) * span);
            const c = colorForPerson(p, s);
            const isSel = selectedPid === p.id;
            const tip = simpleMode
              ? `${fullName(p)} ${shortYears(p)}`
              : `Sosa ${s} · ${fullName(p)} ${shortYears(p)}`;
            out += `<g class="sector ${isSel ? 'sel' : ''}" data-pick="${esc(p.id)}" data-pick-sosa="${s}" tabindex="0" role="button" aria-label="${esc(tip)}"><title>${esc(tip)}</title><path d="${wedgeD(cx, cy, rIn, rOut, a0, a1)}" fill="${c.fill}" stroke="#fffefa" stroke-width="0.9"/></g>`;
          }
        }
        continue;
      }

      for (let i = 0; i < count; i++) {
        const s = focusSosa * count + i;
        const p = sosaToPerson.get(s);
        const a0 = i * span;
        const a1 = (i + 1) * span;
        const isSel = p && selectedPid === p.id;
        const fill = p ? colorForPerson(p, s).fill : 'url(#hatch)';
        const tip = p
          ? (simpleMode ? `${fullName(p)} ${shortYears(p)}` : `Sosa ${s} · ${fullName(p)} ${shortYears(p)}`)
          : 'À établir';
        const strokeW = g <= 4 ? 2.4 : g <= 6 ? 1.5 : 1;

        out += `<g class="${p ? 'sector' : ''} ${isSel ? 'sel' : ''}" ${p ? `data-pick="${esc(p.id)}" data-pick-sosa="${s}" tabindex="0" role="button" aria-label="${esc(tip)}"` : ''}><title>${esc(tip)}</title><path d="${wedgeD(cx, cy, rIn, rOut, a0, a1)}" fill="${fill}" stroke="#fffefa" stroke-width="${strokeW}"/>`;

        if (p && g <= 6 && gens <= 8) {
          const midA = (a0 + a1) / 2;
          const midR = (rIn + rOut) / 2;
          const [tx, ty] = polar(cx, cy, midR, midA);
          const rot = midA > 90 && midA < 270 ? midA + 180 : midA;
          const label = g <= 4 ? shortSurname(p).slice(0, 14) : shortSurname(p).slice(0, 10);
          const fs = g === 2 ? 13 : g === 3 ? 11.5 : g === 4 ? 10 : g === 5 ? 8.4 : 6.6;
          out += `<text x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" text-anchor="middle" dominant-baseline="middle" transform="rotate(${rot.toFixed(1)} ${tx.toFixed(1)} ${ty.toFixed(1)})" font-family="Georgia,serif" font-size="${fs}">${esc(label)}</text>`;
        }
        out += `</g>`;
      }
    }

    const rootTip = rootP ? fullName(rootP) : 'Foucault';
    const zoomStyle = fanZoom !== 1 ? `style="transform:scale(${fanZoom.toFixed(2)});width:${Math.round(fanZoom * 100)}%;"` : '';
    return `<div class="fan"><div class="fan-scroll">
      <svg role="group" viewBox="0 0 1000 1000" ${zoomStyle} aria-label="Arbre en camembert de ${esc(rootTip)}">
        <defs>
          <pattern id="hatch" width="8" height="8" patternUnits="userSpaceOnUse">
            <rect width="8" height="8" fill="#f3f4ee"/>
            <path d="M0 8L8 0" stroke="#dfe3da" stroke-width="1"/>
          </pattern>
        </defs>
        ${out}
        <g class="sector ${rootP && selectedPid === rootP.id ? 'sel' : ''}" data-pick="${esc(rootP ? rootP.id : 'I1')}" data-pick-sosa="${focusSosa}" tabindex="0" role="button" aria-label="${esc(rootTip)}">
          <circle cx="${cx}" cy="${cy}" r="${centerR - 2}" fill="#20463e"/>
          <text x="${cx}" y="${cy - 4}" text-anchor="middle" font-family="Georgia,serif" font-size="17" style="fill:#fff">${esc(shortFirst(rootP) || 'Foucault')}</text>
          <text x="${cx}" y="${cy + 14}" text-anchor="middle" font-size="10.5" style="fill:#d9e8e0">${esc(shortSurname(rootP).slice(0, 14))}</text>
        </g>
      </svg>
    </div></div>`;
  }

  // --- Vue Éventail 244° (ultra-lisible façon référence) ---
  function renderArcFan244() {
    const rads = arcLevels === 4 ? [68, 162, 256, 355, 469] : arcLevels === 3 ? [73, 191, 313, 468] : [75, 245, 459];
    const cx = 492, cy = 471, wide = 122;
    const toRad = (x) => (x * Math.PI) / 180;
    const pt = (r, d) => [cx + r * Math.sin(toRad(d)), cy - r * Math.cos(toRad(d))];
    const fmt = (r, x) => pt(r, x).map((t) => t.toFixed(1)).join(' ');
    const rootP = sosaToPerson.get(focusSosa) || personsById.get('I1');
    let result = '';

    for (let g = 1; g <= arcLevels; g++) {
      const count = 1 << g;
      const step = (wide * 2) / count;
      for (let i = 0; i < count; i++) {
        const s = focusSosa * count + i;
        const p = sosaToPerson.get(s);
        const l = -wide + i * step;
        const r = l + step;
        const mid = (l + r) / 2;
        const ri = rads[g - 1], ro = rads[g];
        const d = `M${fmt(ri, l)} L${fmt(ro, l)} A${ro} ${ro} 0 0 1 ${fmt(ro, r)} L${fmt(ri, r)} A${ri} ${ri} 0 0 0 ${fmt(ri, l)}Z`;
        const rot = mid + (mid < 0 ? 90 : -90);
        const [x, y] = pt((ri + ro) / 2, mid);
        const fs = arcLevels === 4 ? 14 : arcLevels === 3 ? 18 : 23;
        const maxLen = ro - ri - 16;
        const fn = p ? shortFirst(p) : '';
        const sn = p ? shortSurname(p) : '';
        const fit = (t) => (t.length * fs * 0.52 > maxLen ? `textLength="${maxLen}" lengthAdjust="spacingAndGlyphs"` : '');
        const tip = p ? `${fullName(p)} ${shortYears(p)}` : 'À établir';
        const isSel = p && selectedPid === p.id;
        result += `<g class="${p ? 'sector' : ''} ${isSel ? 'sel' : ''}" ${p ? `data-pick="${esc(p.id)}" data-pick-sosa="${s}" tabindex="0" role="button" aria-label="${esc(tip)}"` : ''}><title>${esc(tip)}</title><path fill="${p ? colorForPerson(p, s).fill : 'url(#hatch)'}" d="${d}" stroke="#fffefa" stroke-width="2.8"/>${p ? `<text transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${rot.toFixed(1)})" text-anchor="middle" font-family="Georgia,serif" font-size="${fs}"><tspan x="0" y="-3" ${fit(fn)}>${esc(fn)}</tspan><tspan x="0" y="${fs}" ${fit(sn)}>${esc(sn)}</tspan></text>` : ''}</g>`;
      }
    }

    return `<div class="fan">
      <svg role="group" viewBox="0 -6 984 710" aria-label="Éventail de ${esc(fullName(rootP))}">
        <defs>
          <pattern id="hatch" width="9" height="9" patternUnits="userSpaceOnUse">
            <rect width="9" height="9" fill="#f3f4ee"/>
            <path d="M0 9L9 0" stroke="#dfe3da"/>
          </pattern>
        </defs>
        ${result}
        <g class="sector ${rootP && selectedPid === rootP.id ? 'sel' : ''}" data-pick="${esc(rootP ? rootP.id : 'I1')}" data-pick-sosa="${focusSosa}" tabindex="0" role="button" aria-label="${esc(fullName(rootP))}">
          <circle cx="${cx}" cy="${cy}" r="${rads[0] - 1}" fill="#20463e"/>
          <text x="${cx}" y="${cy + 6}" text-anchor="middle" font-size="19" font-family="Georgia,serif" style="fill:#fff">${esc(shortFirst(rootP) || 'Foucault')}</text>
        </g>
        <text x="${cx}" y="618" text-anchor="middle" fill="#1d433b" font-size="25" font-family="Georgia,serif">${esc(shortSurname(rootP))}</text>
      </svg>
    </div>`;
  }

  function renderGraphView() {
    const isFan = view === 'eventail';
    const rootP = sosaToPerson.get(focusSosa) || personsById.get('I1');
    const maxG = stats.max_generation || 19;
    const sub = simpleMode
      ? `${allPersons.length} personnes retrouvées · jusqu’à 1441 · ${mediaList.length} photos et souvenirs`
      : `${allPersons.length} individus · ${allFamilies.length} familles · ${Object.keys(sourcesObj).length} sources · max G${maxG} (1441)`;

    const quickBtns = [
      ['I424', 'Plouha · 1441'],
      ['I486', 'Houdon · 1741'],
      ['I1489', 'Robespierre · 1686'],
      ['I6720_IMP', 'Pigalle · 1660'],
      ['I_C_VDW_1520', 'van de Walle · 1520'],
      ['I6608', 'de Morell · Aubigny'],
      ['I1152', 'Vidouze · 1654'],
      ['I92', 'Louis Dupont · 1795'],
    ].filter(([id]) => personsById.has(id));

    const fanControls = isFan ? `
      <div class="fan-subtools">
        <div class="smallrow">
          <button type="button" class="filter ${fanShape === 'camembert' ? 'on' : ''}" data-shape="camembert">Camembert 360°</button>
          <button type="button" class="filter ${fanShape === 'arc' ? 'on' : ''}" data-shape="arc">Éventail 244°</button>
        </div>
        <div class="smallrow">
          ${fanShape === 'camembert'
            ? [4, 5, 6, 7, 8, 12, 19].map((l) => `<button type="button" class="filter ${fanLevels === l ? 'on' : ''}" data-fanlevel="${l}">${l} gén.</button>`).join('')
            : [2, 3, 4].map((l) => `<button type="button" class="filter ${arcLevels === l ? 'on' : ''}" data-arclevel="${l}">${l} rangs</button>`).join('')
          }
        </div>
        <div class="smallrow">
          <button type="button" class="filter" data-fanzoom="-0.25" title="Dézoomer">−</button>
          <button type="button" class="filter" data-fanzoom="0" title="Taille normale">${Math.round(fanZoom * 100)}%</button>
          <button type="button" class="filter" data-fanzoom="0.25" title="Zoomer">+</button>
        </div>
        ${!simpleMode ? `<div class="smallrow">
          <button type="button" class="filter ${fanColorMode === 'branch' ? 'on' : ''}" data-colormode="branch">Par famille</button>
          <button type="button" class="filter ${fanColorMode === 'tier' ? 'on' : ''}" data-colormode="tier">Par preuve</button>
        </div>` : ''}
      </div>
    ` : '';

    const legendItems = (!simpleMode && isFan && fanColorMode === 'tier')
      ? Object.values(TIER_STYLES).map((t) => `<span><i class="swatch" style="--fill:${t.fill};--edge:${t.edge}"></i>${t.label}</span>`).join('')
      : QUARTERS.map((q) => `<span><i class="swatch" style="--fill:${q.fill};--edge:${q.edge}"></i>${q.label}</span>`).join('');

    mainEl.innerHTML =
      intro('Decaudaveine <i>&amp;</i> Cortyl', sub, true) +
      `<div class="grid">
        <div>
          <div class="panel">
            <div class="tools">
              <span class="serif">${focusSosa === 1 ? 'Ascendance de Foucault' : esc(fullName(rootP))}</span>
              <div class="row">
                ${focusSosa !== 1 ? '<button type="button" class="quiet" data-center="1">Revenir à Foucault</button>' : ''}
                ${isFan
                  ? '<button type="button" class="quiet" data-nav="arbre">Voir en arbre</button>'
                  : '<button type="button" class="quiet" data-nav="eventail">Voir en camembert</button>'}
              </div>
            </div>
            ${fanControls}
            ${isFan ? (fanShape === 'camembert' ? renderCamembert360() : renderArcFan244()) : renderTreeHtml()}
            <div class="legend">${legendItems}<span><i class="swatch" style="--fill:#f3f4ee;--edge:#d0d5c9"></i>À établir</span></div>
          </div>

          <div class="after">
            <button type="button" data-act="ends">
              <span class="eyebrow">${simpleMode ? 'Nos quatre foyers' : 'Points d’arrêt'}</span>
              <b>${simpleMode ? 'Découvrir les grandes branches' : 'Où s’arrêtent les branches ?'}</b>
            </button>
            <button type="button" data-nav="${simpleMode ? 'recits' : 'journal'}">
              <span class="eyebrow">${simpleMode ? 'À lire' : 'Méthode & audits'}</span>
              <b>${simpleMode ? 'Lire nos histoires de famille' : 'Lire les niveaux de preuve'}</b>
            </button>
          </div>

          <div class="block">
            <h3>Génération par génération</h3>
            <div class="strip">
              ${quickBtns.map(([id, lbl]) => `<button type="button" class="filter" data-trail="${id}">${lbl}</button>`).join('')}
            </div>
          </div>
          <div class="rule">Cliquez sur un nom ou une part du camembert pour ouvrir sa fiche détaillée à droite. Les couleurs distinguent les quatre familles des grands-parents.</div>
        </div>
        ${renderPersonSheet(selectedPid)}
      </div>`;
  }

  // --- Vue Histoires (Grille Magazine) ---
  function renderStoriesView() {
    const cats = ['Tous', ...new Set(STORIES.map((s) => s.cat))];
    const visible = STORIES.filter((s) => storyFilter === 'Tous' || s.cat === storyFilter);
    mainEl.innerHTML =
      intro('Histoires <i>de famille</i>', 'Les portraits, les découvertes et les grandes traversées historiques de nos ancêtres.', true) +
      `<div class="strip">${cats.map((c) => `<button type="button" class="filter ${storyFilter === c ? 'on' : ''}" data-storycat="${esc(c)}">${esc(c)}</button>`).join('')}</div>` +
      `<div class="cards">${visible.map((s, idx) => {
        const origIdx = STORIES.indexOf(s);
        const feat = idx === 0 && storyFilter === 'Tous';
        return `<button type="button" class="tile ${feat ? 'feature' : ''}" data-story="${origIdx}">
          <img loading="lazy" src="${esc(mediaSrc(s.img))}" alt="${esc(s.title)}" />
          <span class="content">
            <span class="eyebrow">${esc(s.where)}</span>
            <h2>${esc(s.title)}</h2>
            <span class="muted">${esc(s.excerpt)}</span>
            <span class="quiet">Lire le récit</span>
          </span>
        </button>`;
      }).join('')}</div>`;
  }

  // --- Vue Photographies (59 médias locaux) ---
  function renderAlbumView() {
    const cats = ['Tous', 'Portraits & Sculptures', 'Villes & Lieux', 'Blasons & Signatures'];
    lbMediaList = mediaList.filter((m) => albumFilter === 'Tous' || mediaCategory(m) === albumFilter);
    mainEl.innerHTML =
      intro('L’album <i>familial</i>', `${mediaList.length} portraits, sculptures, villages et documents d’archives réunis et légendés.`, true) +
      `<div class="strip">${cats.map((c) => `<button type="button" class="filter ${albumFilter === c ? 'on' : ''}" data-albumcat="${esc(c)}">${esc(c)}</button>`).join('')}</div>` +
      `<div class="cards">${lbMediaList.map((m) => {
        const natural = mediaCategory(m) === 'Blasons & Signatures';
        return `<button type="button" class="tile" data-photo="${esc(m.id)}">
          <img loading="lazy" class="${natural ? 'natural' : ''}" src="${esc(mediaSrc(m.local_path || m.url))}" alt="${esc(m.title)}" />
          <span class="content">
            <span class="eyebrow">${esc(mediaCategory(m))}</span>
            <h2 style="font-size:1.22rem;">${esc(m.title)}</h2>
            <span class="quiet">Agrandir</span>
          </span>
        </button>`;
      }).join('')}</div>`;
  }

  // --- Vue Carte & Lieux (Leaflet Esri/IGN + Fallback SVG propre) ---
  function renderPlaceSheet(placeName) {
    const entry = placeIndex.get(placeName) || sortedPlaces[0];
    if (!entry) return '<aside class="sheet" id="detail"><div class="body"><p>Aucun lieu sélectionné.</p></div></aside>';
    const pic = placePhoto(entry.name);
    const list = entry.people.slice().sort((a, b) => (primarySosa(a) || 999999) - (primarySosa(b) || 999999));
    return `<aside class="sheet" id="detail">
      ${pic ? `<button type="button" class="heroimg" data-photo="${esc(pic.id)}"><img src="${esc(mediaSrc(pic.local_path || pic.url))}" alt="${esc(entry.label)}" /><span>Voir la légende</span></button>` : ''}
      <div class="body">
        <div class="eyebrow">${entry.people.length} membre${entry.people.length > 1 ? 's' : ''} de la famille</div>
        <h2>${esc(entry.label)}</h2>
        <p class="muted">${esc(entry.name)}</p>
        <div class="section">
          <h3>Personnes associées</h3>
          ${list.slice(0, 30).map(personChoiceBtn).join('')}
        </div>
      </div>
    </aside>`;
  }

  function filteredPlaces() {
    if (mapBranch === 'all') return sortedPlaces;
    const qi = parseInt(mapBranch, 10);
    return sortedPlaces.filter((pl) => pl.quarters.has(qi));
  }

  function buildSvgFallbackMap(list) {
    const coast = [[-4.8,48.5],[-3.6,48.7],[-3.13,48.85],[-2.8,48.61],[-2.65,48.51],[-2.3,48.67],[-1.85,48.54],[-1.4,48.64],[-1.62,49.05],[-1.95,49.72],[-1.18,49.67],[-1.32,49.39],[-.23,49.29],[.1,49.35],[.06,49.68],[1.54,50.09],[1.63,50.3],[1.58,50.87],[2.55,51.09],[2.77,50.76],[3.14,50.79],[3.42,50.46],[4.12,50.28],[4.2,49.97],[4.83,50.17],[4.83,49.86],[5.75,49.52],[6.38,49.46],[6.78,49.16],[7.42,49.14],[8.22,48.98],[7.58,48.18],[7.58,47.6],[7,47.44],[6.95,47.1],[6.14,46.6],[5.98,46.19],[6.24,46.17],[6.84,46.41],[7.05,45.92],[6.86,45.63],[7.17,45.4],[6.62,45.12],[7.08,44.82],[6.88,44.4],[7.68,44.14],[7.52,43.77],[6.8,43.4],[6.15,43.06],[5.37,43.31],[4.59,43.38],[4.05,43.55],[3.05,42.96],[3.18,42.44],[2.5,42.33],[1.77,42.51],[1.43,42.61],[.64,42.7],[.02,42.68],[-.55,42.79],[-1.31,43.05],[-1.77,43.37],[-1.33,43.69],[-1.23,44.67],[-1.13,45.51],[-.66,45.02],[-1.05,45.76],[-1.16,46.2],[-1.8,46.49],[-2.1,47.02],[-2.02,47.28],[-2.56,47.27],[-2.84,47.54],[-3.12,47.49],[-3.63,47.79],[-4.37,47.8],[-4.72,48.04],[-4.2,48.12],[-4.55,48.35]];
    const xy = (lon, lat) => [266 + 42 * lon, 48 + (51.12 - lat) * 62];
    const outline = coast.map(([x, y]) => xy(x, y).map((v) => v.toFixed(1)).join(',')).join(' ');
    const dots = list.filter((p) => p.lat >= 41.5 && p.lat <= 52.5 && p.lon >= -5.8 && p.lon <= 9.2).map((pl) => {
      const [x, y] = xy(pl.lon, pl.lat);
      const isSel = pl.name === selectedPlace;
      const r = isSel ? 8.5 : Math.min(8, 3.8 + Math.sqrt(pl.people.length) * 0.9);
      return `<g role="button" class="place" data-loc="${esc(pl.name)}" tabindex="0" aria-label="${esc(pl.label)}"><title>${esc(pl.label)} (${pl.people.length})</title><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(1)}" fill="${isSel ? '#985432' : '#20463e'}" stroke="#fff" stroke-width="1.6"/>${isSel ? `<text x="${(x + 11).toFixed(1)}" y="${(y + 4).toFixed(1)}">${esc(pl.label.split(',')[0])}</text>` : ''}</g>`;
    }).join('');
    return `<div class="mapbox"><svg viewBox="0 0 655 619" role="group" aria-label="Carte schématique de France">${'<polygon points="' + outline + '" fill="#fbfaf2" stroke="#a8bfb4" stroke-width="1.5"/>'}${dots}</svg></div>`;
  }

  const MAP_REGIONS = [
    ['france', 'Toute la France', [47.8, 2.0], 6],
    ['bretagne', 'Bretagne', [48.1, -2.9], 8],
    ['normandie', 'Normandie & Somme', [49.75, 1.45], 8],
    ['nord', 'Nord & Flandre', [50.65, 3.05], 8],
    ['sudouest', 'Sud-Ouest', [43.5, -0.3], 8],
    ['usa', 'États-Unis 1785', [39.3, -76.3], 6],
  ];

  function renderAtlasArcs() {
    if (!leafletMap || !mapArcsLayer) return;
    mapArcsLayer.clearLayers();
    if (!mapShowArcs) return;
    const seen = new Set();
    for (const p of allPersons) {
      const qi = quarterIndexOf(p);
      if (mapBranch !== 'all' && qi !== parseInt(mapBranch, 10)) continue;
      const bp = p.birth && p.birth.place;
      const dp = p.death && p.death.place;
      if (!bp || !dp || bp === dp || !placesObj[bp] || !placesObj[dp]) continue;
      const key = `${bp}|${dp}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const color = qi >= 0 ? QUARTERS[qi].dot : '#20463e';
      L.polyline([[placesObj[bp].lat, placesObj[bp].lon], [placesObj[dp].lat, placesObj[dp].lon]], {
        color, weight: 1.8, opacity: 0.48, dashArray: '5 5',
      }).addTo(mapArcsLayer);
    }
  }

  function renderAtlasView() {
    if (leafletMap) {
      try { leafletMap.remove(); } catch (_) {}
      leafletMap = null;
      mapArcsLayer = null;
      mapMarkersByPlace.clear();
    }
    const list = filteredPlaces();
    if (!list.some((p) => p.name === selectedPlace) && list.length) selectedPlace = list[0].name;

    const mapInner = typeof window.L !== 'undefined'
      ? `<div id="atlasMap" class="atlas-map"></div>`
      : buildSvgFallbackMap(list);

    mainEl.innerHTML =
      intro('Les lieux <i>de la famille</i>', `${list.length} communes et localités situées. Cliquez sur un point pour découvrir qui y a vécu.`, true) +
      `<div class="grid">
        <div class="panel">
          <div class="fan-subtools">
            <div class="smallrow">
              <button type="button" class="filter ${mapBranch === 'all' ? 'on' : ''}" data-mapfilter="all">Toutes les familles</button>
              ${QUARTERS.map((q, i) => `<button type="button" class="filter ${mapBranch === String(i) ? 'on' : ''}" data-mapfilter="${i}">${q.label}</button>`).join('')}
            </div>
            <label class="atlas-toggle"><input type="checkbox" id="mapArcsToggle" ${mapShowArcs ? 'checked' : ''} /> Tracer les migrations</label>
          </div>
          <div class="region-bar">
            ${MAP_REGIONS.map(([id, lbl]) => `<button type="button" class="filter" data-region="${id}">${lbl}</button>`).join('')}
          </div>
          ${mapInner}
          <div class="places">
            ${list.slice(0, 32).map((pl) => `<button type="button" class="filter ${pl.name === selectedPlace ? 'on' : ''}" data-loc="${esc(pl.name)}">${esc(pl.label.split(',')[0])} (${pl.people.length})</button>`).join('')}
          </div>
        </div>
        ${renderPlaceSheet(selectedPlace)}
      </div>`;

    const arcsCb = document.getElementById('mapArcsToggle');
    if (arcsCb) {
      arcsCb.onchange = (ev) => {
        mapShowArcs = !!ev.target.checked;
        renderAtlasArcs();
      };
    }

    if (typeof window.L !== 'undefined') {
      const box = document.getElementById('atlasMap');
      if (box) {
        const carto = L.tileLayer(
          'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png',
          { attribution: '© OpenStreetMap & CARTO', maxZoom: 18 }
        );
        const ignPlan = L.tileLayer(
          'https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&FORMAT=image/png&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}',
          { attribution: '© IGN France', maxZoom: 18 }
        );
        const esriTopo = L.tileLayer(
          'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
          { attribution: '© Esri', maxZoom: 18 }
        );
        const esriSat = L.tileLayer(
          'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
          { attribution: '© Esri Imagery', maxZoom: 18 }
        );
        leafletMap = L.map(box, { center: [47.8, 2.0], zoom: 6, layers: [carto] });
        L.control.layers({
          'Carte claire (Voyager)': carto,
          'Plan IGN France': ignPlan,
          'Relief Esri': esriTopo,
          'Vue satellite': esriSat,
        }).addTo(leafletMap);

        mapArcsLayer = L.layerGroup().addTo(leafletMap);
        renderAtlasArcs();

        const bounds = [];
        for (const pl of list) {
          bounds.push([pl.lat, pl.lon]);
          const isSel = pl.name === selectedPlace;
          const r = isSel ? 12 : Math.min(15, 5.5 + Math.sqrt(pl.people.length) * 2.1);
          const color = isSel ? '#985432' : (mapBranch === 'all' ? '#20463e' : QUARTERS[parseInt(mapBranch, 10)].dot);
          const m = L.circleMarker([pl.lat, pl.lon], { radius: r, color: '#fffefa', weight: 2, fillColor: color, fillOpacity: 0.9 }).addTo(leafletMap);
          m.bindTooltip(`${pl.label} (${pl.people.length})`, { direction: 'top' });
          m.bindPopup(`<strong>${esc(pl.label)}</strong><br>${pl.people.length} membre${pl.people.length > 1 ? 's' : ''} de la famille`);
          m.on('click', () => {
            selectedPlace = pl.name;
            const d = document.getElementById('detail');
            if (d) d.outerHTML = renderPlaceSheet(selectedPlace);
          });
          mapMarkersByPlace.set(pl.name, { marker: m, pl });
        }
        if (bounds.length) leafletMap.fitBounds(bounds, { padding: [34, 34], maxZoom: 9 });
        setTimeout(() => { if (leafletMap) leafletMap.invalidateSize(); }, 90);
      }
    }
  }

  // --- Vue Preuves & Enquêtes (Mode Complet) ---
  function renderProofsEntriesHtml() {
    const q = norm(proofQuery);
    const match = (obj) => !q || norm(JSON.stringify(obj)).includes(q);
    if (proofTab === 'theories') {
      const items = theoriesList.filter(match);
      return `<div class="counts">${items.length} enquête(s)</div><div class="list">` +
        items.map((t) => {
          const ts = TIER_STYLES[t.status] || TIER_STYLES.CORROBORATED;
          return `<div class="result">
            <span class="eyebrow">${esc(t.category || 'ENQUÊTE')} · ${esc(t.branch || '')}</span>
            <h3>${esc(t.title)} <span class="status-pill ${ts.cls}">${esc(t.status || '')}</span></h3>
            <div class="theory-cols">
              <div class="theory-box theory-pro"><strong>Arguments pour</strong><ul>${(t.pro_arguments || []).map((a) => `<li>${esc(a)}</li>`).join('')}</ul></div>
              <div class="theory-box theory-con"><strong>Vérification &amp; limites</strong><ul>${(t.con_arguments || []).map((a) => `<li>${esc(a)}</li>`).join('')}</ul></div>
            </div>
            <p><strong>Verdict :</strong> ${esc(t.verdict || '')}</p>
          </div>`;
        }).join('') + `</div>`;
    }
    if (proofTab === 'acts') {
      const items = manuscriptsList.filter(match);
      return `<div class="counts">${items.length} acte(s) / manuscrit(s)</div><div class="list">` +
        items.map((m) => `<div class="result">
          <span class="eyebrow">${esc(m.date || '')} · ${esc(m.place || '')} · ${esc(m.type || '')}</span>
          <h3>${esc(m.persons || '')}</h3>
          <p class="micro">Graphie originale : <b>${esc(m.spelling_variant || '')}</b> · Référence : ${m.url ? `<a href="${esc(m.url)}" target="_blank" rel="noopener noreferrer">${esc(m.ref || m.url)}</a>` : esc(m.ref || '')}</p>
        </div>`).join('') + `</div>`;
    }
    const items = Object.values(sourcesObj).filter(match);
    return `<div class="counts">${items.length} source(s)</div><div class="list">` +
      items.map((s) => `<button type="button" class="source" data-ref="${esc(s.id)}">
        <span class="eyebrow">${esc(s.id)} · ${esc(s.type || '')}</span>
        <h3>${esc(s.title)}</h3>
        <span class="micro">${esc(s.notes || '')}</span>
      </button>`).join('') + `</div>`;
  }

  function renderProofsView() {
    mainEl.innerHTML =
      intro('Preuves <i>&amp; enquêtes</i>', `${theoriesList.length} enquêtes critiques, ${manuscriptsList.length} actes indexés et ${Object.keys(sourcesObj).length} sources documentées.`, true) +
      `<div class="strip">
        <button type="button" class="filter ${proofTab === 'theories' ? 'on' : ''}" data-prooftab="theories">Enquêtes &amp; Falsification (${theoriesList.length})</button>
        <button type="button" class="filter ${proofTab === 'acts' ? 'on' : ''}" data-prooftab="acts">Actes &amp; Manuscrits (${manuscriptsList.length})</button>
        <button type="button" class="filter ${proofTab === 'sources' ? 'on' : ''}" data-prooftab="sources">Sources (${Object.keys(sourcesObj).length})</button>
        <input type="search" class="searchbox" id="proofSearch" value="${esc(proofQuery)}" placeholder="Filtrer par nom, lieu, cote ou année..." />
      </div>
      <div id="proofEntries">${renderProofsEntriesHtml()}</div>`;
    const inp = document.getElementById('proofSearch');
    if (inp) {
      inp.oninput = (e) => {
        proofQuery = e.target.value;
        const box = document.getElementById('proofEntries');
        if (box) box.innerHTML = renderProofsEntriesHtml();
      };
    }
  }

  // --- Vue Journal & Méthode (Mode Complet) ---
  function renderJournalView() {
    const t = stats.tiers || {};
    mainEl.innerHTML =
      intro('Journal <i>de recherche</i>', 'Vagues 1 à 7 · 27 et 28 décembre 2026 · Heures de Paris', true) +
      `<div class="reading">
        <div class="block">
          <h3>Comment lire cet arbre</h3>
          <p>Le numéro Sosa 1 désigne Foucault. Le père porte le double du numéro et la mère le double plus un. Cet indexation permet de naviguer sans ambiguïté malgré les homonymies.</p>
          <p><b>Prouvé (${t.PROVED || 0})</b> · Filiation étayée par une archive primaire ou une notice officielle vérifiée.</p>
          <p><b>Corroboré (${t.CORROBORATED || 0})</b> · Lien recoupé par plusieurs sources généalogiques ou historiques convergentes.</p>
          <p><b>Hypothèse (${t.HYPOTHESIS || 0})</b> · Piste documentée mais non tranchée ; elle reste visible sans jamais être présentée comme certitude.</p>
          <div class="smallrow" style="margin-top:12px;">
            <button type="button" class="solid" data-act="ends">Limites par branche</button>
            <button type="button" class="light" data-act="exports">Exporter GEDCOM</button>
          </div>
        </div>
        <h2>Quatre implexes vérifiés</h2>
        <div class="letter"><b>Pigalle · van de Walle · Cortyl · Févez–Charvet</b>24 ancêtres portent deux numéros Sosa distincts dans notre arbre : Pigalle (prolongé jusqu’au contrat de mariage parisien de 1660), van de Walle (pont générationnel établi en 1610), Cortyl (Cassel, XVIIe s.) et Févez–Charvet (Nord, XVIIIe s.).</div>
        <h2>Repères historiques traversés</h2>
        ${eventsList.map((e) => `<div class="line"><b>${esc(e.year || '')}</b><span><strong>${esc(e.title || '')}</strong> — ${esc(e.description || '')}</span></div>`).join('')}
        <h2>Journal intégral des vagues</h2>
        <div class="rule" style="white-space:pre-wrap;font-family:ui-monospace,Consolas,monospace;font-size:.8rem;max-height:520px;overflow:auto;">${esc(DATA.research_log || '')}</div>
      </div>`;
  }

  // --- Modales ---
  function openSearchModal() {
    openModal('Rechercher dans la famille', `
      <div class="modaltext">
        <input class="searchbox" id="findInput" placeholder="Prénom, nom, village, métier..." />
        <div class="strip">
          <button type="button" class="filter on" data-sfilter="all">Tous</button>
          <button type="button" class="filter" data-sfilter="papa">Côté Papa</button>
          <button type="button" class="filter" data-sfilter="maman">Côté Maman</button>
          <button type="button" class="filter" data-sfilter="photo">Avec photo</button>
          ${!simpleMode ? '<button type="button" class="filter" data-sfilter="ends">Fins de branche</button>' : ''}
        </div>
        <div id="findResults"></div>
      </div>
    `);
    const inp = document.getElementById('findInput');
    const run = () => {
      const q = norm(inp ? inp.value : '');
      const activeBtn = modalBodyEl.querySelector('[data-sfilter].on');
      const modeF = activeBtn ? activeBtn.dataset.sfilter : 'all';
      const arr = allPersons.filter((p) => {
        const qi = quarterIndexOf(p);
        if (modeF === 'papa' && !(qi === 0 || qi === 1)) return false;
        if (modeF === 'maman' && !(qi === 2 || qi === 3)) return false;
        if (modeF === 'photo' && !(mediaByPerson.get(p.id) || []).length) return false;
        if (modeF === 'ends') {
          const par = parentsOf.get(p.id) || {};
          if (par.father && par.mother) return false;
        }
        if (!q) return true;
        const hay = [fullName(p), (p.birth && p.birth.place) || '', (p.death && p.death.place) || '', (p.occupations || []).join(' '), simpleMode ? cleanTextForGrandparents(p.bio || '') : (p.bio || '')].join(' ');
        return norm(hay).includes(q);
      }).sort((a, b) => (primarySosa(a) || 999999) - (primarySosa(b) || 999999));
      const box = document.getElementById('findResults');
      if (box) box.innerHTML = `<div class="counts">${arr.length} résultat${arr.length > 1 ? 's' : ''}</div>` + arr.slice(0, 80).map(personChoiceBtn).join('');
    };
    if (inp) { inp.oninput = run; inp.focus(); }
    run();
  }

  function openTrailModal(pid) {
    const p = personsById.get(pid);
    const s = primarySosa(p);
    if (!p || !s) return;
    const chain = [];
    for (let k = s; k >= 1; k = Math.floor(k / 2)) {
      const anc = sosaToPerson.get(k);
      if (anc) chain.unshift(anc);
    }
    openModal(`Filiation · ${chain.length} générations`, `
      <div class="modaltext">
        <p class="muted">De Foucault jusqu’à ${esc(fullName(p))}.</p>
        ${chain.map((anc) => `<div class="block" style="margin-top:10px;">${personChoiceBtn(anc)}${anc.bio ? `<p>${esc(simpleMode ? cleanTextForGrandparents(anc.bio) : anc.bio)}</p>` : ''}</div>`).join('')}
      </div>
    `);
  }

  function openEndsModal() {
    openModal(simpleMode ? 'Nos quatre grandes familles' : 'Limites de l’ascendance', `
      <div class="modaltext">
        <h2>${simpleMode ? 'Les quatre foyers de la famille' : 'Derniers maillons par branche'}</h2>
        ${QUARTERS.map((q, qi) => {
          const ends = allPersons.filter((p) => {
            if (quarterIndexOf(p) !== qi) return false;
            const s = primarySosa(p);
            if (!s) return false;
            return !sosaToPerson.has(s * 2) || !sosaToPerson.has(s * 2 + 1);
          }).sort((a, b) => (extractYear(a.birth && a.birth.date) || 9999) - (extractYear(b.birth && b.birth.date) || 9999)).slice(0, 8);
          return `<h3>${q.label}</h3>${ends.map(personChoiceBtn).join('')}`;
        }).join('')}
      </div>
    `);
  }

  function openStoryModal(idx) {
    const s = STORIES[idx];
    if (!s) return;
    const nextIdx = (idx + 1) % STORIES.length;
    const linked = (s.pids || []).map((id) => personsById.get(id)).filter(Boolean);
    openModal(`${s.cat} · ${s.where}`, `
      <img class="modalimg" src="${esc(mediaSrc(s.img))}" alt="${esc(s.title)}" />
      <div class="modaltext">
        <h2>${esc(s.title)}</h2>
        ${s.body.split('\n').map((para) => `<p>${esc(para)}</p>`).join('')}
        ${linked.length ? `<h3>Personnes associées</h3>${linked.map(personChoiceBtn).join('')}` : ''}
        <button type="button" class="light action" data-story="${nextIdx}">Récit suivant</button>
      </div>
    `);
  }

  function openPhotoModal(mid, fromList) {
    const list = (fromList && fromList.length) ? fromList : mediaList;
    const idx = Math.max(0, list.findIndex((x) => x.id === mid));
    lbMediaList = list;
    lbIndex = idx;
    const m = list[idx];
    if (!m) return;
    const linked = (m.person_ids || []).map((id) => personsById.get(id)).filter(Boolean);
    openModal(`${mediaCategory(m)} · ${idx + 1} / ${list.length}`, `
      <div class="lb-controls">
        <button type="button" class="filter" data-lb="-1">‹ Précédente</button>
        <button type="button" class="filter" data-lb="1">Suivante ›</button>
      </div>
      <img class="modalimg" src="${esc(mediaSrc(m.local_path || m.url))}" alt="${esc(m.title)}" />
      <div class="modaltext">
        <h2>${esc(m.title)}</h2>
        <p class="photoCredit">${esc(m.credit || '')}</p>
        ${linked.length ? `<h3>Personnes liées</h3>${linked.map(personChoiceBtn).join('')}` : ''}
      </div>
    `);
  }

  function openSourceModal(sid) {
    const s = sourcesObj[sid];
    if (!s) return;
    openModal(`${sid} · ${s.type || 'SOURCE'}`, `
      <div class="modaltext">
        <h2>${esc(s.title)}</h2>
        <p>${esc(s.notes || '')}</p>
        ${s.url ? `<a class="solid action" target="_blank" rel="noopener noreferrer" href="${esc(s.url)}">Consulter la source</a>` : ''}
      </div>
    `);
  }

  function openExportModal() {
    openModal('Archives privées', `
      <div class="modaltext">
        <h2>Télécharger l’arbre</h2>
        <p>Fichier standard GEDCOM 5.5.1 encodé en UTF-8 contenant ${allPersons.length} personnes, ${allFamilies.length} familles et ${Object.keys(sourcesObj).length} sources.</p>
        <button type="button" class="solid action" data-act="dlged">Télécharger le GEDCOM complet (.ged)</button>
      </div>
    `);
  }

  function downloadGedcom() {
    const text = DATA.gedcom || '';
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'Decaudaveine-Cortyl.ged';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  // --- Rendu principal ---
  function render() {
    const validViews = navItems().map(([id]) => id);
    if (!validViews.includes(view)) view = 'eventail';
    renderNav();
    if (view === 'eventail' || view === 'arbre') renderGraphView();
    else if (view === 'recits') renderStoriesView();
    else if (view === 'album') renderAlbumView();
    else if (view === 'atlas') renderAtlasView();
    else if (view === 'preuves') renderProofsView();
    else if (view === 'journal') renderJournalView();
  }

  function navigateTo(nextView) {
    view = nextView;
    closeModal();
    try { if (location.hash !== '#' + nextView) location.hash = nextView; } catch (_) {}
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function applyHash() {
    const h = (location.hash || '').slice(1);
    const valid = navItems().map(([id]) => id);
    if (valid.includes(h)) view = h;
    render();
  }

  // --- Délégation unique d'événements ---
  document.addEventListener('click', (e) => {
    const link = e.target.closest('nav a, a.brand');
    if (link) {
      e.preventDefault();
      navigateTo((link.getAttribute('href') || '#eventail').slice(1));
      return;
    }
    const b = e.target.closest('button, g[role="button"]');
    if (!b) return;
    const d = b.dataset || {};

    if (b.id === 'close') { closeModal(); return; }
    if (b.id === 'exports' || d.act === 'exports') { openExportModal(); return; }
    if (b.id === 'modeToggle') {
      simpleMode = !simpleMode;
      render();
      return;
    }
    if (d.fontsize) { applyFontSize(d.fontsize); return; }
    if (d.nav) { navigateTo(d.nav); return; }
    if (d.shape) { fanShape = d.shape; renderGraphView(); return; }
    if (d.fanlevel) { fanLevels = parseInt(d.fanlevel, 10); renderGraphView(); return; }
    if (d.fanzoom !== undefined) {
      const dz = parseFloat(d.fanzoom);
      fanZoom = dz === 0 ? 1 : Math.max(0.85, Math.min(2.4, fanZoom + dz));
      renderGraphView();
      return;
    }
    if (d.arclevel) { arcLevels = parseInt(d.arclevel, 10); renderGraphView(); return; }
    if (d.colormode) { fanColorMode = d.colormode; renderGraphView(); return; }
    if (d.center) {
      focusSosa = parseInt(d.center, 10) || 1;
      const fp = sosaToPerson.get(focusSosa);
      if (fp) selectedPid = fp.id;
      renderGraphView();
      return;
    }
    if (d.pick) {
      selectedPid = d.pick;
      renderGraphView();
      if (window.innerWidth <= 925) {
        const det = document.getElementById('detail');
        if (det) det.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      return;
    }
    if (d.go) {
      selectedPid = d.go;
      const p = personsById.get(d.go);
      const s = primarySosa(p);
      if (s && s >= 1) focusSosa = s;
      closeModal();
      if (view !== 'eventail' && view !== 'arbre') view = 'eventail';
      render();
      return;
    }
    if (d.trail) { openTrailModal(d.trail); return; }
    if (d.story !== undefined) { openStoryModal(parseInt(d.story, 10)); return; }
    if (d.storycat) { storyFilter = d.storycat; renderStoriesView(); return; }
    if (d.albumcat) { albumFilter = d.albumcat; renderAlbumView(); return; }
    if (d.photo) { openPhotoModal(d.photo, view === 'album' ? lbMediaList : mediaList); return; }
    if (d.lb) {
      const step = parseInt(d.lb, 10);
      const next = (lbIndex + step + lbMediaList.length) % lbMediaList.length;
      if (lbMediaList[next]) openPhotoModal(lbMediaList[next].id, lbMediaList);
      return;
    }
    if (d.mapfilter !== undefined) { mapBranch = d.mapfilter; renderAtlasView(); return; }
    if (d.region && leafletMap) {
      const reg = MAP_REGIONS.find(([id]) => id === d.region);
      if (reg) leafletMap.flyTo(reg[2], reg[3], { duration: 0.8 });
      return;
    }
    if (d.loc) {
      selectedPlace = d.loc;
      if (leafletMap && mapMarkersByPlace.has(d.loc)) {
        const entry = mapMarkersByPlace.get(d.loc);
        leafletMap.flyTo([entry.pl.lat, entry.pl.lon], Math.max(leafletMap.getZoom(), 9), { duration: 0.65 });
        entry.marker.openPopup();
        const dEl = document.getElementById('detail');
        if (dEl) dEl.outerHTML = renderPlaceSheet(selectedPlace);
        mainEl.querySelectorAll('.places .filter').forEach((btn) => btn.classList.toggle('on', btn.dataset.loc === selectedPlace));
      } else {
        renderAtlasView();
      }
      if (window.innerWidth <= 925) {
        const det = document.getElementById('detail');
        if (det) det.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      return;
    }
    if (d.act === 'scrolltop') { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    if (d.prooftab) { proofTab = d.prooftab; renderProofsView(); return; }
    if (d.ref) { openSourceModal(d.ref); return; }
    if (d.sfilter) {
      modalBodyEl.querySelectorAll('[data-sfilter]').forEach((x) => x.classList.toggle('on', x === b));
      const inp = document.getElementById('findInput');
      if (inp && typeof inp.oninput === 'function') inp.oninput();
      return;
    }
    if (d.act === 'find') { openSearchModal(); return; }
    if (d.act === 'ends') { openEndsModal(); return; }
    if (d.act === 'dlged') { downloadGedcom(); return; }
  });

  if (modalEl) {
    modalEl.addEventListener('click', (e) => {
      if (e.target === modalEl) {
        const r = modalEl.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) {
          closeModal();
        }
      }
    });
  }

  document.addEventListener('keydown', (e) => {
    if (e.target && e.target.matches && e.target.matches('g[role="button"]') && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      e.target.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    }
    if (modalEl && modalEl.open && lbMediaList.length && document.querySelector('.lb-controls')) {
      if (e.key === 'ArrowLeft') {
        const next = (lbIndex - 1 + lbMediaList.length) % lbMediaList.length;
        if (lbMediaList[next]) openPhotoModal(lbMediaList[next].id, lbMediaList);
      } else if (e.key === 'ArrowRight') {
        const next = (lbIndex + 1) % lbMediaList.length;
        if (lbMediaList[next]) openPhotoModal(lbMediaList[next].id, lbMediaList);
      }
    }
  });

  window.addEventListener('hashchange', applyHash);
  applyHash();
})();
