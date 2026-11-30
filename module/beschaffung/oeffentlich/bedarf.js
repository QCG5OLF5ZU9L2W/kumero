// SPDX-License-Identifier: AGPL-3.0-or-later
// „Bedarf und Bestellung“ (BESTELLANFORDERUNG.md Stufe 1, F222): die Bestellanforderung. Drei Ansichten an festem Platz:
// „Bei mir“ (was auf mich wartet), „Alle Anforderungen“, „Vorschlag“ (was im Lager unter Mindestbestand liegt, abzüglich
// dessen, was schon angefordert oder bestellt ist). Oben die Liste, unten die gewählte Anforderung mit Positionen und
// Verlauf (F137). Der Einkauf hakt die Positionen in der Anforderung ab (BA21); eine Liste je Lieferant gibt es nicht.
// Knöpfe an festem Platz, gesperrt mit Grund (F106). Sortierung und Filter am Spaltenkopf (F91), Spalten verschiebbar (F146).
// Doppelklick und Enter öffnen, was zu entscheiden ist (F150): den Entwurf zum Bearbeiten, die freigegebene Anforderung und
// die offene Position zur Beschaffung, die bestellte Position zum Melden des Eingangs.
// Anforderung und Beschaffung sind Grids zum Ausfüllen (anforderung.js, Abschnitt 13).
import { h, seitenkopf, knopf, sperren, datumText, datumFeld, reiterleiste, zeit } from '/kern/ui/bausteine.js';
import { tabellenfilter } from '/kern/ui/tabellenfilter.js';
import { teiler } from '/kern/ui/teiler.js';
import { mengeText, mengeLesen, preisText, dialog, rfeld, rwahl, stil } from './gemeinsam.js';
import { anforderungDialog as anforderungGrid, beschaffungDialog as beschaffungGrid } from './anforderung.js';

const STAND = { entwurf: 'Entwurf', angefordert: 'angefordert', freigegeben: 'freigegeben', abgelehnt: 'abgelehnt', zurueckgezogen: 'zurückgezogen', teilweise_bestellt: 'teilweise bestellt',
  bestellt: 'bestellt', teilweise_erhalten: 'teilweise erhalten', erledigt: 'erledigt' };
const POSITION = { offen: 'offen', bestellt: 'bestellt', erhalten: 'erhalten', gestrichen: 'gestrichen' };
const WOZU = { freigabe: 'zur Freigabe', rueckfrage: 'zur Rückfrage', bestellen: 'zum Bestellen' };
const VERLAUF = { angefordert: 'hat angefordert', weitergeleitet: 'hat weitergeleitet', uebernommen: 'hat übernommen', freigegeben: 'hat freigegeben', abgelehnt: 'hat abgelehnt',
  zurueckgezogen: 'hat zurückgezogen', bestellt: 'hat als bestellt abgehakt', zurueckgenommen: 'hat den Haken zurückgenommen', gestrichen: 'hat gestrichen', geteilt: 'hat geteilt', erhalten: 'hat den Eingang gemeldet' };
export async function zeigen(b, k) {
  stil();
  b.classList.add('listenseite', 'beschaffung');
  let d = { anforderungen: [], darf: {}, vorschlag: [], artikel: [], gruppen: [], personen: [], rollen: [], lieferanten: [], bezug: {}, vorgaben: {}, lager: false, heute: '' };
  let ansicht = 'beimir';
  let anfId = null;
  let posId = null;
  const gehakt = new Set();   // im Vorschlag markierte Zeilen
  const basis = `${k.apiBasis}/beschaffung`;

  const kn = {
    neu: knopf('Anforderung neu …', () => anforderungDialog(null, []), 'primaer', { id: 'bs-neu', title: 'Bedarf melden: Positionen fürs Lager und alles, was nie ins Lager geht' }),
    aendern: knopf('Bearbeiten …', () => anforderungDialog(anf(), null), '', { id: 'bs-aendern', title: 'Kopf und Positionen der gewählten Anforderung ändern' }),
    anfordern: knopf('Anfordern', () => tun('anfordern', null, (r) => `Angefordert als ${r.nummer}`), '', { id: 'bs-anfordern', title: 'Den Entwurf abgeben – er bekommt seine Nummer und wartet auf die Freigabe' }),
    zurueck: knopf('Zurückziehen', zurueckziehen, '', { id: 'bs-zurueck', title: 'Einen Entwurf löschen oder eine angeforderte Anforderung zurückziehen' }),
    weiter: knopf('Weiterleiten …', weiterleitenDialog, '', { id: 'bs-weiter', title: 'An eine Person oder eine Rolle geben – zur Freigabe, zur Rückfrage oder zum Bestellen' }),
    nehmen: knopf('Übernehmen', () => tun('uebernehmen', null, () => 'Übernommen – die Anforderung liegt jetzt bei dir'), '', { id: 'bs-nehmen', title: 'Eine an deine Rolle weitergeleitete Anforderung zu dir nehmen' }),
    frei: knopf('Freigeben', () => tun('freigeben', null, () => 'Freigegeben'), '', { id: 'bs-freigeben', title: 'Die Anforderung freigeben – danach kann bestellt werden' }),
    ab: knopf('Ablehnen …', ablehnenDialog, '', { id: 'bs-ablehnen', title: 'Die Anforderung mit Grund ablehnen' }),
    uebernahme: knopf('In Anforderung übernehmen …', vorschlagUebernehmen, '', { id: 'bs-uebernahme', title: 'Die markierten Zeilen des Vorschlags als Positionen einer neuen Anforderung' }),
    // an der Position
    haken: knopf('Beschaffung …', () => beschaffungDialog(anf(), posId), 'primaer', { id: 'bs-haken', title: 'Erfassen, was bestellt wurde, und abhaken – alle Positionen der Anforderung in einem Grid' }),
    hakenWeg: knopf('Haken zurücknehmen', hakenZurueck, '', { id: 'bs-haken-weg', title: 'Einen falsch gesetzten Haken zurücknehmen – die Position ist wieder offen' }),
    streichen: knopf('Streichen …', streichenDialog, '', { id: 'bs-streichen', title: 'Die Position wird nicht bestellt – mit Grund' }),
    erhalten: knopf('Eingang melden …', () => erhaltenDialog(pos()), '', { id: 'bs-erhalten', title: 'Melden, was angekommen ist – ganz oder in Teilmengen' }),
  };
  const reiter = h('div', { class: 'bs-ansicht nicht-drucken', id: 'bs-ansicht' });
  const stand = h('div', { class: 'bs-grund', id: 'bs-stand', role: 'status' });
  const liste = h('div', { class: 'liste-rahmen bs-liste', id: 'bs-liste' });
  const unten = h('div', { class: 'bs-unten', id: 'bs-unten' });
  b.append(seitenkopf(`Bedarf und Bestellung – ${k.buchName || k.mandantName || k.mandant}`),
    // zwei feste Zeilen mit fester Bedeutung (F106): oben die eigene Anforderung, darunter der Weg durch die Hände
    h('div', { class: 'bs-leiste nicht-drucken' }, kn.neu, kn.aendern, kn.anfordern, kn.zurueck, h('span', { class: 'bs-luecke' }), kn.uebernahme),
    h('div', { class: 'bs-leiste nicht-drucken' }, kn.weiter, kn.nehmen, kn.frei, kn.ab),
    reiter, stand, teiler(liste, unten, { id: 'bs-teilung', hoehe: 320 }));

  const kontext = () => ({ d, k, basis, laden, nachVorschlag: () => gehakt.clear() });
  const anforderungDialog = (x, vorgabe) => anforderungGrid(kontext(), x, vorgabe);
  const beschaffungDialog = (x, zuerst) => beschaffungGrid(kontext(), x, zuerst);
  const anf = () => d.anforderungen.find((x) => x.id === anfId) || null;
  const pos = () => anf()?.positionen.find((p) => p.id === posId) || null;
  const artikelVon = (id) => d.artikel.find((a) => a.id === id) || null;
  const offenePos = (x) => x.positionen.filter((p) => p.zustand === 'offen').length;

  const spalten = [
    { id: 'nummer', titel: 'Nummer', klasse: 'eng', wert: (x) => x.nummer || 'Entwurf' },
    { id: 'wofuer', titel: 'Wofür', wert: (x) => x.wofuer },
    { id: 'stand', titel: 'Stand', wert: (x) => STAND[x.stand] + (x.ueberfaellig ? ' · überfällig' : '') },
    { id: 'bei', titel: 'Liegt bei', wert: (x) => (x.bei ? `${x.bei}${x.bei_rolle ? ' (Rolle)' : ''} – ${WOZU[x.bei_wozu]}` : '') },
    { id: 'von', titel: 'Von', wert: (x) => x.von },
    { id: 'am', titel: 'Angefordert am', klasse: 'eng', wert: (x) => (x.angefordert_am ? datumText(x.angefordert_am) : ''), sortwert: (x) => x.angefordert_am || '' },
    { id: 'termin', titel: 'Gewünscht bis', klasse: 'eng', wert: (x) => (x.termin ? datumText(x.termin) : ''), sortwert: (x) => x.termin || '' },
    { id: 'positionen', titel: 'Positionen', klasse: 'zahl', wert: (x) => `${x.positionen.length}${offenePos(x) && x.zustand === 'freigegeben' ? ` (${offenePos(x)} offen)` : ''}`, sortwert: (x) => x.positionen.length,
      suchtext: (x) => x.positionen.map((p) => [p.bezeichnung, p.lieferant, p.bestellnummer, p.hersteller, p.hersteller_nummer, p.vermerk].filter(Boolean).join(' ')).join(' · ') },
  ];
  const filter = tabellenfilter(spalten, () => zeichnen(), { id: 'beschaffung.anforderungen' });
  const vSpalten = [
    { id: 'haken', titel: '', klasse: 'bs-haken', wert: (v) => '', sortwert: (v) => (gehakt.has(vId(v)) ? 0 : 1) },
    { id: 'artikel', titel: 'Artikel', wert: (v) => v.bezeichnung + (v.gruppe ? ' (Artikelgruppe)' : '') },
    { id: 'nummer', titel: 'Nummer', klasse: 'eng', wert: (v) => v.nummer || '' },
    { id: 'verfuegbar', titel: 'Verfügbar', klasse: 'zahl', wert: (v) => `${mengeText(v.verfuegbar)} ${v.einheit}`, sortwert: (v) => Number(v.verfuegbar) },
    { id: 'mindest', titel: 'Mindest', klasse: 'zahl', wert: (v) => mengeText(v.mindest), sortwert: (v) => Number(v.mindest) },
    { id: 'soll', titel: 'Soll', klasse: 'zahl', wert: (v) => (v.soll === null ? '' : mengeText(v.soll)), sortwert: (v) => (v.soll === null ? -1 : Number(v.soll)) },
    { id: 'fehlt', titel: 'Fehlt', klasse: 'zahl', wert: (v) => mengeText(v.fehlt), sortwert: (v) => Number(v.fehlt) },
    { id: 'unterwegs', titel: 'Angefordert oder bestellt', klasse: 'zahl', hinweis: 'Was in Anforderungen steht oder bestellt und noch nicht als erhalten gemeldet ist', wert: (v) => (Number(v.unterwegs) > 0 ? mengeText(v.unterwegs) : ''), sortwert: (v) => Number(v.unterwegs) },
    { id: 'vorschlag', titel: 'Vorschlag', klasse: 'zahl', wert: (v) => (Number(v.vorschlag) > 0 ? `${mengeText(v.vorschlag)} ${v.einheit}` : '–'), sortwert: (v) => Number(v.vorschlag) },
  ];
  const vId = (v) => (v.gruppe ? `m:${v.meta}` : `a:${v.artikel}`);
  const vFilter = tabellenfilter(vSpalten, () => zeichnen(), { id: 'beschaffung.vorschlag' });

  /** Warum ein Knopf an der Anforderung nicht geht – null, wenn er geht. */
  function gruende(x) {
    const g = {};
    const keine = ansicht === 'vorschlag' ? 'Wechsle zu den Anforderungen' : 'Wähle zuerst eine Anforderung';
    const darf = d.darf;
    g.neu = darf.anfordern ? null : 'Dir fehlt das Recht, Bedarf anzufordern';
    if (!x || ansicht === 'vorschlag') return { ...g, aendern: keine, anfordern: keine, zurueck: keine, weiter: keine, nehmen: keine, frei: keine, ab: keine };
    const vorFreigabe = ['entwurf', 'angefordert'].includes(x.zustand);
    const meins = x.eigene && darf.anfordern;
    const fertig = `Die Anforderung ist ${STAND[x.zustand]}`;
    g.aendern = !vorFreigabe ? `${fertig} – ändern lässt sie sich nicht mehr` : (meins || darf.freigeben ? null : 'Ändern kann, wer die Anforderung angelegt hat oder wer freigeben darf');
    g.anfordern = x.zustand !== 'entwurf' ? 'Die Anforderung ist schon angefordert' : (!meins ? 'Anfordern kann den Entwurf nur, wer ihn angelegt hat' : (x.positionen.length ? null : 'Der Entwurf hat noch keine Position'));
    g.zurueck = !vorFreigabe ? `${fertig} – zurückziehen lässt sie sich nicht mehr` : (meins || darf.freigeben ? null : 'Zurückziehen kann, wer die Anforderung angelegt hat oder wer freigeben darf');
    g.weiter = !(darf.anfordern || darf.freigeben || darf.bestellen) ? 'Dir fehlt das Recht dazu' : (x.zustand === 'entwurf' ? 'Ein Entwurf lässt sich nicht weiterleiten – erst anfordern'
      : (!['angefordert', 'freigegeben'].includes(x.zustand) || x.stand === 'erledigt' ? `Die Anforderung ist ${STAND[x.stand]}` : null));
    g.nehmen = !x.bei_rolle ? 'Die Anforderung liegt bei keiner Rolle' : (x.uebernehmbar ? null : `Übernehmen kann, wer die Rolle „${x.bei}“ hat`);
    const entscheiden = !darf.freigeben ? 'Dir fehlt das Recht freizugeben' : (x.zustand === 'entwurf' ? 'Noch ein Entwurf – erst anfordern' : (x.zustand !== 'angefordert' ? 'Über die Anforderung ist schon entschieden' : null));
    g.frei = entscheiden;
    g.ab = entscheiden;
    return g;
  }
  /** Warum sich die Beschaffung zu einer Anforderung nicht öffnen lässt – null, wenn es geht. */
  function beschaffenGrund(x) {
    return (d.darf.bestellen ? null : 'Dir fehlt das Recht zu bestellen')
      || (x.zustand !== 'freigegeben' ? (x.zustand === 'entwurf' || x.zustand === 'angefordert' ? 'Bestellen lässt sich erst, was freigegeben ist' : `Die Anforderung ist ${STAND[x.zustand]}`) : null)
      || (x.positionen.some((p) => p.zustand === 'offen') ? null : 'Keine Position ist mehr offen');
  }
  /** Warum ein Knopf an der Position nicht geht. */
  function posGruende(x, p) {
    const darf = d.darf;
    const keine = 'Wähle zuerst eine Position';
    if (!x || !p) return { haken: x ? beschaffenGrund(x) : keine, hakenWeg: keine, streichen: keine, erhalten: keine };
    const einkauf = darf.bestellen ? null : 'Dir fehlt das Recht zu bestellen';
    const nichtFrei = x.zustand !== 'freigegeben' ? (x.zustand === 'entwurf' || x.zustand === 'angefordert' ? 'Bestellen lässt sich erst, was freigegeben ist' : `Die Anforderung ist ${STAND[x.zustand]}`) : null;
    const offen = p.zustand === 'offen' ? null : `Die Position ist ${POSITION[p.zustand]}`;
    return {
      haken: beschaffenGrund(x),
      streichen: einkauf || nichtFrei || offen,
      hakenWeg: einkauf || (p.zustand !== 'bestellt' ? (p.zustand === 'offen' ? 'Die Position ist nicht bestellt' : `Die Position ist ${POSITION[p.zustand]}`) : (Number(p.erhalten_menge) > 0 ? 'Zu der Position ist schon etwas als erhalten gemeldet' : null)),
      erhalten: (darf.bestellen || (darf.anfordern && x.eigene) ? null : 'Den Eingang meldet, wer bestellen darf – oder wer die Anforderung angelegt hat')
        || (p.zustand !== 'bestellt' ? (p.zustand === 'erhalten' ? 'Die Position ist schon ganz erhalten' : 'Erhalten lässt sich nur melden, was bestellt ist') : null),
    };
  }

  function zeichnen() {
    const beiMir = d.anforderungen.filter((x) => x.bei_mir);
    reiter.replaceChildren(reiterleiste([{ id: 'beimir', text: 'Bei mir', anzahl: beiMir.length }, { id: 'alle', text: d.darf.alle ? 'Alle Anforderungen' : 'Meine Anforderungen', anzahl: d.anforderungen.length },
      { id: 'vorschlag', text: 'Vorschlag aus dem Bestand', anzahl: d.vorschlag.filter((v) => Number(v.vorschlag) > 0).length }], ansicht, (id) => { ansicht = id; zeichnen(); }));
    reiter.querySelectorAll('button').forEach((el, n) => { el.id = `bs-reiter-${['beimir', 'alle', 'vorschlag'][n]}`; });
    if (ansicht === 'vorschlag') zeichneVorschlag(); else zeichneAnforderungen(ansicht === 'beimir' ? beiMir : d.anforderungen);
    const g = gruende(anf());
    sperren(kn.neu, g.neu); sperren(kn.aendern, g.aendern); sperren(kn.anfordern, g.anfordern); sperren(kn.zurueck, g.zurueck);
    sperren(kn.weiter, g.weiter); sperren(kn.nehmen, g.nehmen); sperren(kn.frei, g.frei); sperren(kn.ab, g.ab);
    sperren(kn.uebernahme, ansicht !== 'vorschlag' ? 'Wechsle zum Vorschlag aus dem Bestand' : (!d.darf.anfordern ? 'Dir fehlt das Recht, Bedarf anzufordern' : (gehakt.size ? null : 'Markiere zuerst Zeilen des Vorschlags')));
  }

  function zeichneAnforderungen(alle) {
    filter.setzeZeilen(alle);
    const zeilen = filter.anwenden(alle);
    if (!zeilen.some((x) => x.id === anfId)) { anfId = zeilen[0]?.id || null; posId = null; }
    stand.textContent = ansicht === 'beimir'
      ? (alle.length ? `${alle.length} ${alle.length === 1 ? 'Anforderung wartet' : 'Anforderungen warten'} auf dich` : 'Nichts wartet auf dich.')
      : `${alle.length} ${alle.length === 1 ? 'Anforderung' : 'Anforderungen'}`;
    if (alle.length === 0) {
      liste.replaceChildren(h('p', { class: 'hinweis', id: 'bs-leer' }, ansicht === 'beimir'
        ? 'Hier steht, was auf dich wartet: deine Entwürfe, was an dich oder deine Rolle weitergeleitet ist, was du freigeben oder bestellen kannst.'
        : 'Noch keine Anforderung. Mit „Anforderung neu …“ meldest du Bedarf – oder du übernimmst Zeilen aus dem Vorschlag.'));
    } else {
      const sp = filter.spalten();
      liste.replaceChildren(h('div', { class: 'liste-scroll' }, h('table', { class: 'liste bs-tabelle', id: 'bs-tabelle' }, h('thead', {}, filter.kopf),
        h('tbody', {}, zeilen.length ? zeilen.map((x) => {
          const tr = h('tr', { tabindex: '0', class: [x.id === anfId ? 'gewaehlt' : '', ['abgelehnt', 'zurueckgezogen', 'erledigt'].includes(x.stand) ? 'bs-leise' : ''], 'aria-selected': x.id === anfId ? 'true' : 'false', 'data-id': x.id },
            sp.map((s) => h('td', { class: s.klasse || '' }, s.wert(x))));
          const waehlen = () => { if (anfId !== x.id) { anfId = x.id; posId = null; zeichnen(); liste.querySelector(`tr[data-id="${x.id}"]`)?.focus(); } };
          const oeffnen = () => { waehlen(); if (!gruende(x).aendern) anforderungDialog(x, null); else if (!beschaffenGrund(x)) beschaffungDialog(x, null); };
          tr.addEventListener('click', waehlen);
          tr.addEventListener('dblclick', oeffnen);
          tr.addEventListener('keydown', (ev) => { if (ev.target !== tr) return; if (ev.key === 'Enter') { ev.preventDefault(); oeffnen(); } else if (ev.key === ' ') { ev.preventDefault(); waehlen(); } });
          return tr;
        }) : h('tr', { class: 'leer' }, h('td', { colspan: sp.length, id: 'bs-kein-treffer' }, 'Keine Anforderung passt zum Filter.'))))),
      h('div', { class: 'liste-fuss' }, h('span', { id: 'bs-anzahl' }, filter.aktiv() ? `${zeilen.length} von ${alle.length} · gefiltert` : '')));
    }
    zeichneUnten();
  }

  function zeichneUnten() {
    const x = anf();
    if (!x) { unten.replaceChildren(h('p', { class: 'hinweis' }, 'Wähle oben eine Anforderung: Hier stehen ihre Positionen und ihr Verlauf.')); return; }
    if (!x.positionen.some((p) => p.id === posId)) posId = (x.positionen.find((p) => p.zustand === 'offen') || x.positionen[0])?.id || null;
    const p0 = pos();
    const g = posGruende(x, p0);
    sperren(kn.haken, g.haken); sperren(kn.hakenWeg, g.hakenWeg); sperren(kn.streichen, g.streichen); sperren(kn.erhalten, g.erhalten);
    const marke = (text, art = '') => h('span', { class: ['bs-marke', art] }, text);
    const kopf = ['Nr.', 'Position', 'Angefordert', 'Bestellt', 'Erhalten', 'Stand', 'Lieferant', 'Bestellnummer', 'Bestellt am', 'Liefertermin', ...(d.darf.preise ? ['Preis je Einheit'] : [])];
    const zahlSp = new Set([0, 2, 3, 4, 10]);
    const zeile = (p) => {
      const zellen = [String(p.nr),
        [p.bezeichnung, p.art === 'frei' ? marke('nicht fürs Lager') : (p.meta ? marke('Artikelgruppe: einer davon') : (p.artikel ? null : marke(p.art === 'offen' ? 'fürs Lager: offen' : 'noch kein Artikel', p.art === 'offen' ? '' : 'warnung'))),
          p.aut_idem && !p.meta ? marke('aut idem') : null, p.termin ? marke(`bis ${datumText(p.termin)}`) : null, p.vermerk ? marke(p.vermerk) : null, p.bestell_vermerk ? marke(p.bestell_vermerk) : null,
          p.hersteller || p.hersteller_nummer ? marke([p.hersteller, p.hersteller_nummer].filter(Boolean).join(' · ')) : null,
          p.link ? h('a', { href: p.link, target: '_blank', rel: 'noopener noreferrer', class: 'bs-marke bs-link', title: p.link }, 'Shop') : null],
        `${mengeText(p.menge)} ${p.einheit}`, p.bestellt_menge === null ? '' : mengeText(p.bestellt_menge), Number(p.erhalten_menge) > 0 ? mengeText(p.erhalten_menge) : '',
        [POSITION[p.zustand], p.ueberfaellig ? marke('überfällig', 'warnung') : null, p.grund ? marke(p.grund) : null],
        p.lieferant || '', p.bestellnummer || '', p.bestellt_am ? datumText(p.bestellt_am) : '', p.liefertermin ? datumText(p.liefertermin) : '', ...(d.darf.preise ? [preisText(p.preis)] : [])];
      const tr = h('tr', { tabindex: '0', class: [p.id === posId ? 'gewaehlt' : '', p.zustand === 'gestrichen' ? 'bs-leise' : ''], 'aria-selected': p.id === posId ? 'true' : 'false', 'data-id': p.id },
        zellen.map((z, n) => h('td', { class: zahlSp.has(n) ? 'zahl' : '' }, z)));
      const waehlen = () => { if (posId !== p.id) { posId = p.id; zeichneUnten(); unten.querySelector(`tr[data-id="${p.id}"]`)?.focus(); } };
      const oeffnen = () => { waehlen(); const gg = posGruende(x, p); if (p.zustand === 'offen' && !gg.haken) beschaffungDialog(x, p.id); else if (!gg.erhalten) erhaltenDialog(p); };
      tr.addEventListener('click', waehlen);
      tr.addEventListener('dblclick', oeffnen);
      tr.addEventListener('keydown', (ev) => { if (ev.target !== tr) return; if (ev.key === 'Enter') { ev.preventDefault(); oeffnen(); } else if (ev.key === ' ') { ev.preventDefault(); waehlen(); } });
      return tr;
    };
    const verlaufText = (v) => [v.wer, ' ', VERLAUF[v.art] || v.art, v.position ? ` (Position ${v.position})` : '', v.an ? ` an ${v.an}${v.an_rolle && v.art === 'weitergeleitet' ? ' (Rolle)' : ''}` : '',
      v.wozu ? ` ${WOZU[v.wozu]}` : '', v.text ? ` – ${v.art === 'weitergeleitet' ? `„${v.text}“` : v.text}` : ''].join('');
    unten.replaceChildren(
      h('div', { class: 'bs-kopf', id: 'bs-kopf' }, h('strong', {}, x.nummer || 'Entwurf'), h('span', {}, x.wofuer), h('span', { id: 'bs-kopf-stand' }, `Stand: ${STAND[x.stand]}`),
        x.termin ? h('span', {}, `gewünscht bis ${datumText(x.termin)}`) : null, h('span', {}, `von ${x.von}`),
        x.bei ? h('span', { id: 'bs-kopf-bei' }, `liegt bei ${x.bei}${x.bei_rolle ? ' (Rolle)' : ''} ${WOZU[x.bei_wozu]}`) : null,
        x.grund ? h('span', { id: 'bs-kopf-grund' }, `Grund: ${x.grund}`) : null),
      h('div', { class: 'bs-leiste nicht-drucken' }, kn.haken, kn.hakenWeg, kn.streichen, kn.erhalten),
      x.positionen.length ? h('table', { class: 'liste bs-tabelle', id: 'bs-positionen' }, h('thead', {}, h('tr', {}, kopf.map((t, n) => h('th', { class: zahlSp.has(n) ? 'zahl' : '' }, t)))), h('tbody', {}, x.positionen.map(zeile)))
        : h('p', { class: 'hinweis', id: 'bs-ohne-position' }, 'Noch keine Position. Mit „Bearbeiten …“ trägst du ein, was gebraucht wird.'),
      h('h3', {}, 'Verlauf'),
      x.verlauf.length ? h('ul', { class: 'bs-verlauf', id: 'bs-verlauf' }, x.verlauf.map((v) => h('li', {}, h('time', {}, zeit(v.zeit)), verlaufText(v))))
        : h('p', { class: 'hinweis' }, `Angelegt am ${datumText(x.angelegt_am)} von ${x.von}; noch nicht angefordert.`));
  }

  function zeichneVorschlag() {
    const alle = d.vorschlag;
    stand.textContent = !d.lager ? '' : (alle.length ? `${alle.length} Artikel unter Mindestbestand · Stand ${datumText(d.heute)} · Vorschlag = Sollbestand (sonst Mindestbestand) − verfügbar − schon angefordert oder bestellt` : '');
    if (!d.lager || alle.length === 0) {
      liste.replaceChildren(h('p', { class: 'hinweis', id: 'bs-vorschlag-leer' }, !d.lager ? 'Das Modul Lager ist in diesem Buch nicht aktiv – einen Vorschlag aus dem Bestand gibt es deshalb nicht. Anforderungen legst du von Hand an.'
        : (d.darf.anfordern ? 'Kein Artikel liegt unter seinem Mindestbestand.' : 'Den Vorschlag sieht, wer Bedarf anfordern darf.')));
    } else {
      vFilter.setzeZeilen(alle);
      const zeilen = vFilter.anwenden(alle);
      const sp = vFilter.spalten();
      liste.replaceChildren(h('div', { class: 'liste-scroll' }, h('table', { class: 'liste bs-tabelle', id: 'bs-vorschlag' }, h('thead', {}, vFilter.kopf),
        h('tbody', {}, zeilen.length ? zeilen.map((v) => {
          const id = vId(v);
          const nichts = Number(v.vorschlag) <= 0;
          const box = h('input', { type: 'checkbox', checked: gehakt.has(id), disabled: nichts, title: nichts ? 'Was fehlt, ist schon angefordert oder bestellt' : 'Für die Anforderung markieren', 'aria-label': `markieren: ${v.bezeichnung}`,
            onchange: () => { if (box.checked) gehakt.add(id); else gehakt.delete(id); zeichnen(); } });
          return h('tr', { 'data-id': id, class: nichts ? 'bs-leise' : '' }, sp.map((s) => h('td', { class: s.klasse || '' }, s.id === 'haken' ? box : s.wert(v))));
        }) : h('tr', { class: 'leer' }, h('td', { colspan: sp.length }, 'Kein Artikel passt zum Filter.'))))),
      h('div', { class: 'liste-fuss' }, h('span', { id: 'bs-v-anzahl' }, `${gehakt.size} markiert`)));
    }
    unten.replaceChildren(h('p', { class: 'hinweis' }, 'Markiere, was angefordert werden soll, und wähle „In Anforderung übernehmen …“. Die Mengen lassen sich in der Anforderung ändern. Was schon angefordert oder bestellt ist, zieht der Vorschlag ab – so wird nichts doppelt bestellt.'));
  }

  async function laden(waehle) {
    try { d = await k.api('GET', basis); } catch (x) { k.fehler(x); }
    for (const id of [...gehakt]) if (!d.vorschlag.some((v) => vId(v) === id && Number(v.vorschlag) > 0)) gehakt.delete(id);
    if (waehle) { anfId = waehle; if (ansicht === 'vorschlag' || (ansicht === 'beimir' && !d.anforderungen.some((x) => x.id === waehle && x.bei_mir))) ansicht = 'alle'; }
    zeichnen();
  }
  /** Eine Handlung an der gewählten Anforderung ohne Dialog. */
  async function tun(was, daten, meldung) {
    const x = anf();
    try { const r = await k.api('POST', `${basis}/anforderungen/${x.id}/${was}`, { json: daten || {} }); await laden(x.id); k.melden(meldung(r || {})); } catch (e) { k.fehler(e); }
  }
  async function zurueckziehen() {
    const x = anf();
    try {
      const r = await k.api('POST', `${basis}/anforderungen/${x.id}/zurueckziehen`, { json: {} });
      await laden(r.ergebnis === 'geloescht' ? null : x.id);
      k.melden(r.ergebnis === 'geloescht' ? 'Entwurf gelöscht' : `${x.nummer} zurückgezogen`);
    } catch (e) { k.fehler(e); }
  }
  async function hakenZurueck() {
    const p = pos();
    try { await k.api('POST', `${basis}/positionen/${p.id}/zuruecknehmen`, { json: {} }); await laden(anfId); k.melden(`Haken zurückgenommen – „${p.bezeichnung}“ ist wieder offen`); } catch (e) { k.fehler(e); }
  }

  function vorschlagUebernehmen() {
    const zeilen = d.vorschlag.filter((v) => gehakt.has(vId(v)) && Number(v.vorschlag) > 0).map((v) => ({ art: 'lager', artikel: v.gruppe ? null : v.artikel, meta: v.gruppe ? v.meta : null,
      bezeichnung: v.bezeichnung, einheit: v.einheit, menge: String(v.gruppe || !artikelVon(v.artikel)?.in_stuecken ? v.vorschlag : Math.ceil(Number(v.vorschlag))), vermerk: '', aut_idem: v.gruppe,
      woher: `bis Soll ${mengeText(v.soll ?? v.mindest)}` }));
    anforderungDialog(null, zeilen);
  }

  function weiterleitenDialog() {
    const x = anf();
    const moeglich = { freigabe: x.zustand === 'angefordert' ? null : 'schon freigegeben', bestellen: x.zustand === 'freigegeben' ? null : 'erst nach der Freigabe', rueckfrage: null };
    const wozu = h('select', { id: 'bs-w-wozu' }, Object.entries(WOZU).map(([id, t]) => h('option', { value: id, disabled: Boolean(moeglich[id]) }, t + (moeglich[id] ? ` – ${moeglich[id]}` : ''))));
    wozu.value = x.zustand === 'angefordert' ? 'freigabe' : 'bestellen';
    const an = h('select', { id: 'bs-w-an' }, h('option', { value: '' }, '– wählen –'),
      h('optgroup', { label: 'Rollen – wer die Anforderung übernimmt, hat sie' }, d.rollen.map((r) => h('option', { value: `r:${r.name}` }, r.name))),
      h('optgroup', { label: 'Personen' }, d.personen.map((p) => h('option', { value: `p:${p.id}` }, p.name))));
    const text = h('input', { id: 'bs-w-text', maxlength: '300', autocomplete: 'off' });
    const anHinweis = h('span', { id: 'bs-w-hinweis' }, ' ');
    const kann = { freigabe: 'darf nicht freigeben', bestellen: 'darf nicht bestellen', rueckfrage: 'arbeitet nicht mit Anforderungen' };
    // Die Auswahl bleibt, wie sie ist (SA6): Passt sie nicht zum Wozu, sperrt das den Knopf und nennt den Grund
    function pruefen() {
      const ziel = an.value.startsWith('r:') ? d.rollen.find((r) => r.name === an.value.slice(2)) : d.personen.find((p) => p.id === an.value.slice(2));
      const grund = an.value === '' ? 'Wähle, an wen' : (!ziel.wozu.includes(wozu.value) ? `${ziel.name} ${kann[wozu.value]}` : null);
      anHinweis.textContent = an.value !== '' && grund ? grund : ' ';
      sperren(t.ja, grund);
    }
    const t = dialog({ id: 'bs-dialog-weiter', titel: `Weiterleiten: ${x.nummer}`, text: 'Die Anforderung steht dann bei der Person oder bei allen mit der Rolle unter „Bei mir“. Der Verlauf merkt sich, wer an wen und wozu.', ja: 'Weiterleiten', pruefen,
      felder: [h('div', { class: 'bs-raster' }, rfeld('Wozu', wozu, '', 2), rfeld('An', an, anHinweis, 4), rfeld('Ein Satz dazu', text, 'freiwillig', 6))],
      senden: async () => {
        await k.api('POST', `${basis}/anforderungen/${x.id}/weiterleiten`, { json: { wozu: wozu.value, ...(an.value.startsWith('r:') ? { rolle: an.value.slice(2) } : { person: an.value.slice(2) }), ...(text.value.trim() ? { text: text.value.trim() } : {}) } });
        await laden(x.id);
        k.melden(`Weitergeleitet an ${an.selectedOptions[0].textContent} ${WOZU[wozu.value]}`);
      } });
    wozu.addEventListener('change', pruefen); an.addEventListener('change', pruefen);
    pruefen();
  }

  /** Dialog mit einem Grund: Ablehnen, Streichen. */
  function grundDialog(o) {
    const grund = h('input', { id: `${o.id}-grund`, maxlength: String(o.max), autocomplete: 'off' });
    const pruefen = () => sperren(t.ja, grund.value.trim() === '' ? 'Grund fehlt' : null);
    const t = dialog({ id: o.id, titel: o.titel, text: o.text, ja: o.ja, pruefen, felder: [h('div', { class: 'bs-raster' }, rfeld('Grund', grund, '', 6))], senden: () => o.senden(grund.value.trim()) });
    grund.addEventListener('input', pruefen);
    pruefen(); grund.focus();
  }
  function ablehnenDialog() {
    const x = anf();
    grundDialog({ id: 'bs-dialog-ablehnen', max: 300, titel: `Ablehnen: ${x.nummer}`, text: 'Die Anforderung bleibt mit dem Grund stehen; wer sie angelegt hat, sieht ihn.', ja: 'Ablehnen',
      senden: async (grund) => { await k.api('POST', `${basis}/anforderungen/${x.id}/ablehnen`, { json: { grund } }); await laden(x.id); k.melden(`${x.nummer} abgelehnt`); } });
  }
  function streichenDialog() {
    const p = pos();
    grundDialog({ id: 'bs-dialog-streichen', max: 200, titel: `Streichen: ${p.bezeichnung}`, text: 'Die Position wird nicht bestellt. Sie bleibt mit dem Grund in der Anforderung stehen.', ja: 'Streichen',
      senden: async (grund) => { await k.api('POST', `${basis}/positionen/${p.id}/streichen`, { json: { grund } }); await laden(anfId); k.melden(`„${p.bezeichnung}“ gestrichen`); } });
  }

  /** Den Eingang von Hand melden (BA16): ganz oder in Teilmengen; „es kommt nichts mehr“ schließt mit weniger ab. */
  function erhaltenDialog(p) {
    const rest = Math.max(0, Number(p.bestellt_menge) - Number(p.erhalten_menge));
    const menge = h('input', { id: 'bs-e-menge', inputmode: 'decimal', autocomplete: 'off', value: mengeText(rest) });
    const am = datumFeld({ id: 'bs-e-am', value: d.heute });
    const fertig = h('input', { type: 'checkbox', id: 'bs-e-fertig' });
    const hinweis = h('span', { id: 'bs-e-hinweis' }, ' ');
    function pruefen() {
      const leer = menge.value.trim() === '';
      const m = leer ? null : mengeLesen(menge.value);
      const grund = (leer && !fertig.checked ? 'Menge fehlt' : null) || (!leer && m === null ? 'Menge größer als null erwartet' : null)
        || (!am.wert() ? 'Datum fehlt oder ist ungültig' : (am.wert() > d.heute ? 'Das Datum des Eingangs liegt nicht in der Zukunft' : null));
      const summe = Number(p.erhalten_menge) + (m === null ? 0 : Number(m));
      hinweis.textContent = m !== null && summe > Number(p.bestellt_menge) ? `mehr als bestellt (${mengeText(p.bestellt_menge)})` : (summe < Number(p.bestellt_menge) ? (fertig.checked ? `abgeschlossen mit ${mengeText(summe)} von ${mengeText(p.bestellt_menge)}` : `danach noch offen: ${mengeText(Number(p.bestellt_menge) - summe)}`) : 'damit ganz erhalten');
      sperren(t.ja, grund);
    }
    const t = dialog({ id: 'bs-dialog-erhalten', titel: `Eingang melden: ${p.bezeichnung}`, ja: 'Erhalten', pruefen,
      text: `Bestellt: ${mengeText(p.bestellt_menge)} ${p.einheit} bei ${p.lieferant}${Number(p.erhalten_menge) > 0 ? `; schon erhalten: ${mengeText(p.erhalten_menge)}` : ''}.`
        + (p.art === 'lager' ? ' Das bucht nichts ins Lager – den Zugang buchst du im Wareneingang oder im Bestand.' : ''),
      felder: [h('div', { class: 'bs-raster' }, rfeld('Menge erhalten', menge, hinweis, 3), rfeld('Am', am.el, '', 3),
        rwahl(6, h('label', { class: 'feld-wahl', title: 'Die Position ist erledigt, auch wenn weniger ankam als bestellt' }, fertig, 'Es kommt nichts mehr – Position abschließen')))],
      senden: async () => {
        const r = await k.api('POST', `${basis}/positionen/${p.id}/erhalten`, { json: { ...(menge.value.trim() ? { menge: mengeLesen(menge.value) } : {}), am: am.wert(), fertig: fertig.checked } });
        await laden(anfId);
        k.melden(r.zustand === 'erhalten' ? `„${p.bezeichnung}“ ist erhalten` : `Teilmenge von „${p.bezeichnung}“ gemeldet`);
      } });
    for (const el of [menge, am.ein, fertig]) { el.addEventListener('input', pruefen); el.addEventListener('change', pruefen); }
    pruefen(); menge.focus(); menge.select();
  }

  await laden(null);
  if (ansicht === 'beimir' && !d.anforderungen.some((x) => x.bei_mir) && d.anforderungen.length) { ansicht = 'alle'; zeichnen(); }
}
