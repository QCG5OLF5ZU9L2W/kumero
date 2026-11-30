// SPDX-License-Identifier: AGPL-3.0-or-later
// Die beiden Grids der Bestellanforderung (BESTELLANFORDERUNG.md Abschnitt 13, F225–F231):
//   anforderungDialog – das Grid der Positionen zum Ausfüllen. Eine Anforderung braucht keinen Artikel (FG1): Man schreibt
//     Zeile für Zeile; am Ende steht immer eine leere (FG5). Beim Tippen in „Bezeichnung“ schlägt kumero Artikelgruppen und
//     Artikel vor (FG9, Gruppen zuerst, FG18); wer einen Vorschlag annimmt, bekommt die Menge bis zum Sollbestand, sonst die
//     der vorherigen Anforderung (FG17, FG25). Vor jeder Zeile klappt das Dreieck die Zwischenzeile auf: Hersteller,
//     Herstellernummer, Link zum Shop (FG29, FG33).
//   beschaffungDialog – dieselben Zeilen für die tatsächliche Beschaffung (FG21, FG26): links fest, was angefordert ist,
//     rechts füllt der Einkauf aus und hakt ab – mehrere Zeilen in einem Zug (FG22).
// Beide: Sortierung, Filter und Freitext am Spaltenkopf (F91, F198); ein Treffer in der Zwischenzeile klappt sie auf und ist
// hervorgehoben, solange der Filter gilt (FG39). Tab von Zelle zu Zelle, Enter und Pfeiltasten von Zeile zu Zeile (FG6).
// Nichts verschiebt sich von selbst (F106): feste Höhe, Fehler in einer festen Zeile, gesperrte Knöpfe nennen den Grund.
import { h, knopf, sperren, datumText, datumLesen, datumFeld } from '/kern/ui/bausteine.js';
import { tabellenfilter } from '/kern/ui/tabellenfilter.js';
import { mengeText, mengeLesen, preisText, preisLesen, dialog, rfeld, rwahl } from './gemeinsam.js';

const ARTEN = [['verbrauch', 'Verbrauch'], ['medizinprodukt', 'Medizinprodukt'], ['arzneimittel', 'Arzneimittel'], ['sonstiges', 'sonstiges']];
const LINK = /^https?:\/\/\S+$/;
const LAGERWAHL = [['offen', 'offen'], ['lager', 'ja'], ['frei', 'nein']];
// Der Warenkorb des Einkäufers (BA23): bleibt stehen, bis er ihn ändert oder die Seite neu lädt
const korb = { lieferant: '', bestellnummer: '', bestellt_am: '', liefertermin: '' };
let laufend = 0;

/** Von Zeile zu Zeile: Enter und Pfeil hoch/runter bleiben in der Spalte; `frei(ev)` sagt, ob die Pfeile gerade etwas anderes tun. */
function tastatur(tbody, frei) {
  tbody.addEventListener('keydown', (ev) => {
    const el = ev.target;
    const sp = el.dataset?.spalte;
    if (!sp || !['Enter', 'ArrowDown', 'ArrowUp'].includes(ev.key) || ev.ctrlKey || ev.altKey || ev.metaKey) return;
    if (el.tagName === 'SELECT' && ev.key !== 'Enter') return;
    if (frei && !frei(ev)) return;
    const zeilen = [...tbody.querySelectorAll('tr.bs-zeile')];
    const i = zeilen.indexOf(el.closest('tr.bs-zeile'));
    if (i < 0) return;   // Zwischenzeile: dort gilt Tab
    const ziel = zeilen[i + (ev.key === 'ArrowUp' ? -1 : 1)]?.querySelector(`[data-spalte="${sp}"]:not(:disabled)`);
    ev.preventDefault();
    if (ziel) { ziel.focus(); if (ziel.select) ziel.select(); }
  });
}

const marke = (text, art = '') => h('span', { class: ['bs-marke', art] }, text);
const dreieck = (auf, hat, was) => h('button', { type: 'button', class: ['bs-dreieck', hat ? 'bs-hat' : ''], 'aria-expanded': String(auf), 'aria-label': auf ? `${was} verbergen` : `${was} zeigen`,
  title: hat ? `${was}: etwas eingetragen` : was }, auf ? '▾' : '▸', hat ? h('span', { class: 'bs-punkt', 'aria-hidden': 'true' }, '•') : null);

/**
 * Anforderung anlegen oder ändern. c: {d, k, basis, laden(id), nachVorschlag()} von der Seite; x: die Anforderung oder
 * null; vorgabe: Positionen aus dem Vorschlag (nur bei neu).
 */
export function anforderungDialog(c, x, vorgabe) {
  const { d, k, basis } = c;
  const mitLager = d.lager;
  const neueZeile = (w = {}) => ({ key: ++laufend, art: 'offen', artikel: null, meta: null, bezeichnung: '', einheit: 'Stück', menge: '', vermerk: '', aut_idem: false, termin: '', hersteller: '', hersteller_nummer: '', link: '',
    auf: false, woher: '', ...w });
  let zeilen = (x ? x.positionen : (vorgabe || [])).map((p) => neueZeile({ art: p.art, artikel: p.artikel || null, meta: p.meta || null, bezeichnung: p.bezeichnung, einheit: p.einheit, menge: mengeText(p.menge), vermerk: p.vermerk || '',
    aut_idem: Boolean(p.aut_idem) || Boolean(p.meta), termin: p.termin ? datumText(p.termin) : '', hersteller: p.hersteller || '', hersteller_nummer: p.hersteller_nummer || '', link: p.link || '', woher: p.woher || '' }));
  const leer = (z) => !z.artikel && !z.meta && z.bezeichnung.trim() === '';
  const zaehlt = (z) => !leer(z);
  const hatZwischen = (z) => Boolean(z.hersteller.trim() || z.hersteller_nummer.trim() || z.link.trim());
  const artikelVon = (id) => d.artikel.find((a) => a.id === id) || null;
  const gruppeVon = (id) => d.gruppen.find((g) => g.id === id) || null;
  const zugeordnet = (z) => Boolean(z.artikel || z.meta);

  const wofuer = h('input', { id: 'bs-f-wofuer', maxlength: '200', value: x?.wofuer || '', autocomplete: 'off' });
  const termin = datumFeld({ id: 'bs-f-termin', value: x?.termin || '' });
  const fehler = h('div', { class: 'bs-grund bs-gridfehler', id: 'bs-g-fehler', role: 'status' });
  const rahmen = h('div', { class: 'bs-grid-rahmen', id: 'bs-g-rahmen' });
  const liste = h('div', { class: 'bs-vorschlaege', id: 'bs-g-vorschlaege', role: 'listbox', hidden: true });
  const mitAnfordern = !x || (x.zustand === 'entwurf' && x.eigene);

  const spalten = [
    { id: 'auf', titel: '', klasse: 'bs-haken', fest: true },
    { id: 'nr', titel: 'Nr.', klasse: 'zahl', wert: (z) => String(zeilen.indexOf(z) + 1), sortwert: (z) => zeilen.indexOf(z) },
    { id: 'bezeichnung', titel: 'Bezeichnung', wert: (z) => z.bezeichnung, suchtext: (z) => [z.bezeichnung, z.hersteller, z.hersteller_nummer, z.link].join(' · ') },
    { id: 'menge', titel: 'Menge', klasse: 'zahl', wert: (z) => z.menge, sortwert: (z) => Number(mengeLesen(z.menge) || 0) },
    { id: 'einheit', titel: 'Einheit', wert: (z) => z.einheit },
    { id: 'autidem', titel: 'aut idem', hinweis: '„oder ein gleichwertiges“: Der Einkauf darf ein anderes, gleichwertiges Produkt bestellen', wert: (z) => (z.aut_idem ? 'ja' : 'nein') },
    { id: 'termin', titel: 'Gewünscht bis', wert: (z) => z.termin, sortwert: (z) => datumLesen(z.termin) || '' },
    { id: 'vermerk', titel: 'Vermerk', wert: (z) => z.vermerk },
    ...(mitLager ? [{ id: 'artikel', titel: 'Artikel', wert: (z) => (z.meta ? 'Artikelgruppe' : (z.artikel ? 'Artikel' : 'ohne')) },
      { id: 'lager', titel: 'Fürs Lager', hinweis: 'Darf offen bleiben – spätestens der Einkauf legt es beim Abhaken fest', wert: (z) => LAGERWAHL.find(([w]) => w === z.art)[1] }] : []),
    { id: 'weg', titel: '', fest: true },
  ];
  const filter = tabellenfilter(spalten, () => zeichnen(), { id: 'beschaffung.anforderung' });
  const tbody = h('tbody', {});

  /** Am Ende steht immer eine leere Zeile (FG5). */
  function ende() { if (zeilen.length === 0 || !leer(zeilen[zeilen.length - 1])) { zeilen.push(neueZeile()); return true; } return false; }

  /** Was in der Zeile nicht stimmt – null, wenn alles stimmt. */
  function mangel(z) {
    if (leer(z)) return z.vermerk.trim() || hatZwischen(z) || z.menge.trim() ? 'Bezeichnung fehlt' : null;
    if (z.menge.trim() === '') return 'Menge fehlt';
    const m = mengeLesen(z.menge);
    if (m === null) return 'Menge größer als null erwartet';
    if (z.artikel && artikelVon(z.artikel)?.in_stuecken && !Number.isInteger(Number(m))) return 'der Artikel wird in Stücken gezählt: ganze Zahl erwartet';
    if (z.einheit.trim() === '') return 'Einheit fehlt';
    if (datumLesen(z.termin) === null) return 'Gewünscht bis: kein gültiges Datum';
    if (z.link.trim() !== '' && (!LINK.test(z.link.trim()) || z.link.trim().length > 500)) return 'Link zum Shop: Adresse erwartet, die mit https:// beginnt';
    return null;
  }
  function pruefen() {
    const erste = zeilen.map((z, n) => [n, mangel(z)]).find(([, m]) => m);
    const kopf = wofuer.value.trim() === '' ? 'Wofür fehlt' : (termin.wert() === null ? 'Gewünscht bis: kein gültiges Datum' : null);
    const grund = erste ? `Zeile ${erste[0] + 1}: ${erste[1]}` : null;
    // was falsch ist, steht in der festen Zeile unter dem Grid – was nur noch fehlt, nennt der gesperrte Knopf
    fehler.textContent = grund || ' ';
    fehler.classList.toggle('an', Boolean(grund));
    for (const tr of tbody.querySelectorAll('tr.bs-zeile')) tr.classList.toggle('bs-falsch', Boolean(erste) && tr.dataset.key === String(zeilen[erste[0]].key));
    sperren(t.ja, kopf || grund);
    if (anfordernKn) sperren(anfordernKn, kopf || grund || (zeilen.some(zaehlt) ? null : 'Die Anforderung hat noch keine Position'));
  }

  /** Vorschläge zu dem, was in „Bezeichnung“ getippt ist: Artikelgruppen zuerst (FG18), dann Artikel; höchstens acht. */
  function treffer(text) {
    const worte = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!mitLager || worte.length === 0 || text.trim().length < 2) return [];
    const passt = (...felder) => { const w = felder.filter(Boolean).join(' ').toLowerCase(); return worte.every((q) => w.includes(q)); };
    const art = d.artikel.filter((a) => passt(a.bezeichnung, a.nummer, a.gtin));
    const gruppen = d.gruppen.filter((g) => passt(g.bezeichnung, g.aufgabe) || art.some((a) => a.meta_artikel === g.id));
    const genau = text.trim().toLowerCase();
    return [...gruppen.map((g) => ({ art: 'm', id: g.id, text: g.bezeichnung, einheit: g.einheit, genau: false })),
      ...art.map((a) => ({ art: 'a', id: a.id, text: a.bezeichnung + (a.nummer ? ` (${a.nummer})` : ''), einheit: a.einheit, gruppe: a.meta_artikel ? gruppeVon(a.meta_artikel)?.bezeichnung : null,
        genau: a.gtin === genau || (a.nummer || '').toLowerCase() === genau }))].slice(0, 8);
  }
  const woherText = (v) => (!v ? '' : (v.woher === 'soll' ? `bis Soll ${mengeText(v.ziel)}` : `wie am ${datumText(v.am)}`));
  let offenFuer = null;   // {z, ein, treffer, gewaehlt}
  function vorschlaegeZu() { liste.hidden = true; liste.replaceChildren(); offenFuer = null; }
  function vorschlaegeZeigen(z, ein) {
    const tr = zugeordnet(z) ? [] : treffer(ein.value);
    if (tr.length === 0) { vorschlaegeZu(); return; }
    const gewaehlt = tr.findIndex((v) => v.genau);   // ein gescannter Code trifft genau: der ist vorgewählt – sonst wählt der Mensch (SA6)
    offenFuer = { z, ein, treffer: tr, gewaehlt };
    const r = ein.getBoundingClientRect();
    const dr = t.dlg.getBoundingClientRect();
    liste.style.left = `${Math.round(r.left - dr.left)}px`;
    liste.style.top = `${Math.round(r.bottom - dr.top + t.dlg.scrollTop)}px`;
    liste.style.minWidth = `${Math.round(r.width)}px`;
    liste.hidden = false;
    vorschlaegeMalen();
  }
  function vorschlaegeMalen() {
    liste.replaceChildren(...offenFuer.treffer.map((v, n) => {
      const vg = d.vorgaben[`${v.art}:${v.id}`];
      return h('div', { class: ['bs-vorschlag', n === offenFuer.gewaehlt ? 'gewaehlt' : ''], role: 'option', 'aria-selected': String(n === offenFuer.gewaehlt), 'data-nr': String(n),
        onmousedown: (ev) => { ev.preventDefault(); annehmen(offenFuer.z, v); } },
      h('span', {}, v.text), marke(v.art === 'm' ? 'Artikelgruppe' : (v.gruppe ? `Artikel · Gruppe ${v.gruppe}` : 'Artikel')), vg ? h('span', { class: 'hinweis' }, `${mengeText(vg.menge)} ${v.einheit} – ${woherText(vg)}`) : null);
    }));
  }
  /** Einen Vorschlag annehmen (FG9, FG16): Bezeichnung und Einheit kommen vom Lager, die Menge aus der Vorgabe; der Cursor steht in der Menge. */
  function annehmen(z, v) {
    const ziel = v.art === 'm' ? gruppeVon(v.id) : artikelVon(v.id);
    const vg = d.vorgaben[`${v.art}:${v.id}`];
    Object.assign(z, { art: 'lager', artikel: v.art === 'a' ? v.id : null, meta: v.art === 'm' ? v.id : null, bezeichnung: ziel.bezeichnung, einheit: ziel.einheit, aut_idem: v.art === 'm' ? true : z.aut_idem });
    if (vg) {
      // aus der vorherigen Anforderung kommt nur mit, was die Zeile noch nicht trägt (FG37)
      Object.assign(z, { menge: mengeText(v.art === 'a' && ziel.in_stuecken ? Math.ceil(Number(vg.menge)) : vg.menge), woher: woherText(vg), vermerk: z.vermerk || vg.vermerk || '', hersteller: z.hersteller || vg.hersteller || '',
        hersteller_nummer: z.hersteller_nummer || vg.hersteller_nummer || '', link: z.link || vg.link || '' });
    }
    vorschlaegeZu();
    ende(); zeichnen(); pruefen();
    const m = tbody.querySelector(`tr.bs-zeile[data-key="${z.key}"] [data-spalte="menge"]`);
    m?.focus(); m?.select();
  }

  /** Mehrere Zeilen aus der Zwischenablage (FG6): je Zeile eine Position, mit Tab getrennt Bezeichnung, Menge, Einheit, Vermerk. */
  function einfuegen(z, text) {
    const neu = text.split(/\r?\n/).map((l) => l.split('\t').map((s) => s.trim())).filter((l) => l[0]).map(([b, m, e, v]) => neueZeile({ bezeichnung: b.slice(0, 200), menge: m || '', einheit: (e || 'Stück').slice(0, 20), vermerk: (v || '').slice(0, 200) }));
    if (neu.length === 0) return;
    const i = zeilen.indexOf(z);
    zeilen.splice(i, leer(z) ? 1 : 0, ...neu);
    ende(); zeichnen(); pruefen();
    tbody.querySelector(`tr.bs-zeile[data-key="${neu[neu.length - 1].key}"] [data-spalte="menge"]`)?.focus();
  }

  /** Eine Position als zwei Tabellenzeilen: die Zeile selbst und ihre Zwischenzeile (FG29). */
  function zeileBauen(z, sp) {
    const fest = zugeordnet(z);
    const offen = () => z.auf || filter.fundstelle(z.hersteller) || filter.fundstelle(z.hersteller_nummer) || filter.fundstelle(z.link);
    const ein = (id, attr = {}) => h('input', { 'data-spalte': id, autocomplete: 'off', value: z[id] ?? '', ...attr });
    const bez = ein('bezeichnung', { maxlength: '200', disabled: fest, class: 'bs-g-bezeichnung', 'aria-label': 'Bezeichnung', role: 'combobox', 'aria-autocomplete': 'list', 'aria-controls': 'bs-g-vorschlaege' });
    const menge = ein('menge', { inputmode: 'decimal', class: 'bs-kurz bs-g-menge', 'aria-label': 'Menge', title: z.woher || null });
    const einheit = ein('einheit', { maxlength: '20', disabled: fest, class: 'bs-kurz', 'aria-label': 'Einheit' });
    const aut = h('input', { type: 'checkbox', 'data-spalte': 'autidem', checked: z.aut_idem, disabled: Boolean(z.meta), 'aria-label': 'aut idem',
      title: z.meta ? 'Bei einer Artikelgruppe immer: einer davon' : 'oder ein gleichwertiges Produkt' });
    const term = ein('termin', { class: 'datum bs-g-termin', inputmode: 'numeric', placeholder: 'TT.MM.JJJJ', 'aria-label': 'Gewünscht bis' });
    const vermerk = ein('vermerk', { maxlength: '200', 'aria-label': 'Vermerk' });
    const lager = mitLager ? h('select', { 'data-spalte': 'lager', disabled: fest, 'aria-label': 'Fürs Lager', title: fest ? 'Mit Artikel oder Artikelgruppe: fürs Lager' : null }, LAGERWAHL.map(([w, tx]) => h('option', { value: w, selected: w === z.art }, tx))) : null;
    const knDreieck = dreieck(offen(), hatZwischen(z), 'Hersteller, Herstellernummer, Link');
    const zellen = {
      auf: knDreieck, nr: String(zeilen.indexOf(z) + 1), bezeichnung: bez, menge: [menge, z.woher ? h('span', { class: 'hinweis bs-woher' }, z.woher) : null], einheit, autidem: aut, termin: term, vermerk,
      artikel: fest ? [marke(z.meta ? 'Artikelgruppe' : 'Artikel'), knopf('lösen', () => { Object.assign(z, { artikel: null, meta: null, art: 'offen', woher: '' }); zeichnen(); pruefen(); }, '', { class: 'knopf bs-klein bs-g-loesen', title: 'Die Zuordnung zum Lager lösen – die Zeile wird wieder frei' })] : '–',
      lager,
      weg: leer(z) ? null : knopf('Entfernen', () => entfernen(z), '', { class: 'knopf bs-klein bs-g-weg', title: 'Die Position aus der Anforderung nehmen (Strg+Entf)' }),
    };
    const tr = h('tr', { class: ['bs-zeile', leer(z) ? 'bs-leerzeile' : ''], 'data-key': String(z.key) }, sp.map((s) => h('td', { class: s.klasse || '' }, zellen[s.id])));
    const zw = { hersteller: h('input', { maxlength: '200', autocomplete: 'off', value: z.hersteller, class: 'bs-z-hersteller' }), nummer: h('input', { maxlength: '100', autocomplete: 'off', value: z.hersteller_nummer, class: 'bs-z-nummer' }),
      link: h('input', { maxlength: '500', autocomplete: 'off', inputmode: 'url', value: z.link, placeholder: 'https://…', class: 'bs-z-link' }) };
    const tr2 = h('tr', { class: 'bs-zwischen', 'data-key': String(z.key), hidden: !offen() }, h('td', {}), h('td', { colspan: String(sp.length - 1) },
      h('div', { class: 'bs-zwischenfelder' }, h('label', {}, 'Hersteller', zw.hersteller), h('label', {}, 'Herstellernummer', zw.nummer), h('label', { class: 'bs-breit-feld' }, 'Link zum Shop', zw.link))));
    const setze = (feld, el) => el.addEventListener('input', () => { z[feld] = el.value; if (ende()) anhaengen(); const neu = dreieck(!tr2.hidden, hatZwischen(z), 'Hersteller, Herstellernummer, Link'); neu.onclick = klappen; tr.querySelector('.bs-dreieck').replaceWith(neu); pruefen(); });
    function klappen() { z.auf = tr2.hidden; tr2.hidden = !z.auf; const neu = dreieck(z.auf, hatZwischen(z), 'Hersteller, Herstellernummer, Link'); neu.onclick = klappen; tr.querySelector('.bs-dreieck').replaceWith(neu); neu.focus(); }
    knDreieck.onclick = klappen;
    setze('hersteller', zw.hersteller); setze('hersteller_nummer', zw.nummer); setze('link', zw.link);
    const tippen = (feld, el) => el.addEventListener('input', () => {
      const war = leer(z);
      z[feld] = el.value;
      if (feld === 'menge') z.woher = '';
      if (war !== leer(z)) { tr.classList.toggle('bs-leerzeile', leer(z)); if (!leer(z) && !tr.querySelector('.bs-g-weg')) tr.lastElementChild.replaceChildren(knopf('Entfernen', () => entfernen(z), '', { class: 'knopf bs-klein bs-g-weg', title: 'Die Position aus der Anforderung nehmen (Strg+Entf)' })); }
      if (ende()) anhaengen();
      if (feld === 'bezeichnung') vorschlaegeZeigen(z, el);
      pruefen();
    });
    tippen('bezeichnung', bez); tippen('menge', menge); tippen('einheit', einheit); tippen('vermerk', vermerk); tippen('termin', term);
    term.addEventListener('change', () => { const w = datumLesen(term.value); if (w) { term.value = datumText(w); z.termin = term.value; } pruefen(); });
    aut.addEventListener('change', () => { z.aut_idem = aut.checked; });
    if (lager) lager.addEventListener('change', () => { z.art = lager.value; });
    bez.addEventListener('blur', () => { if (offenFuer?.ein === bez) vorschlaegeZu(); });
    bez.addEventListener('paste', (ev) => { const text = ev.clipboardData?.getData('text') || ''; if (/[\n\t]/.test(text.trim())) { ev.preventDefault(); einfuegen(z, text); } });
    return [tr, tr2];
  }
  function entfernen(z) { zeilen = zeilen.filter((y) => y !== z); ende(); zeichnen(); pruefen(); tbody.querySelector('tr.bs-zeile:last-of-type [data-spalte="bezeichnung"]')?.focus(); }
  /** Die neue leere Zeile ans Ende hängen, ohne neu zu zeichnen – wer tippt, behält den Fokus. */
  function anhaengen() { tbody.append(...zeileBauen(zeilen[zeilen.length - 1], filter.spalten())); }

  function zeichnen() {
    ende();
    const sp = filter.spalten();
    const fuellend = zeilen.filter(zaehlt);
    filter.setzeZeilen(fuellend);
    // der Filter blendet nur aus – gespeichert werden alle Zeilen (FG7); die leere Zeile am Ende bleibt immer stehen
    tbody.replaceChildren(...[...filter.anwenden(fuellend), ...zeilen.filter(leer)].flatMap((z) => zeileBauen(z, sp)));
    filter.hervorheben(tbody);
    if (!rahmen.firstChild) rahmen.append(h('table', { class: 'liste bs-tabelle bs-grid', id: 'bs-g-tabelle' }, h('thead', {}, filter.kopf), tbody));
    anzahl.textContent = `${fuellend.length} ${fuellend.length === 1 ? 'Position' : 'Positionen'}${filter.aktiv() ? ` · ${tbody.querySelectorAll('tr.bs-zeile:not(.bs-leerzeile)').length} zu sehen (gefiltert – gespeichert werden alle)` : ''}`;
  }
  const anzahl = h('span', { class: 'hinweis', id: 'bs-g-anzahl' });

  const daten = () => ({ wofuer: wofuer.value.trim(), termin: termin.wert() || null, positionen: zeilen.filter(zaehlt).map((z) => ({
    art: z.artikel || z.meta ? 'lager' : z.art, menge: mengeLesen(z.menge), aut_idem: z.aut_idem, ...(datumLesen(z.termin) ? { termin: datumLesen(z.termin) } : {}),
    ...(z.vermerk.trim() ? { vermerk: z.vermerk.trim() } : {}), ...(z.hersteller.trim() ? { hersteller: z.hersteller.trim() } : {}), ...(z.hersteller_nummer.trim() ? { hersteller_nummer: z.hersteller_nummer.trim() } : {}),
    ...(z.link.trim() ? { link: z.link.trim() } : {}), ...(z.artikel ? { artikel: z.artikel } : (z.meta ? { meta: z.meta } : { bezeichnung: z.bezeichnung.trim(), einheit: z.einheit.trim() })) })) });
  async function speichern(anfordern) {
    const r = x ? await k.api('PUT', `${basis}/anforderungen/${x.id}`, { json: daten() }) : await k.api('POST', `${basis}/anforderungen`, { json: daten() });
    let text = x ? 'Anforderung gespeichert' : 'Entwurf gespeichert';
    if (anfordern) {
      try { text = `Angefordert als ${(await k.api('POST', `${basis}/anforderungen/${r.id}/anfordern`, { json: {} })).nummer}`; } catch (e) { await c.laden(r.id); throw e; }
    }
    if (vorgabe) c.nachVorschlag();
    filter.entfernen();
    await c.laden(r.id);
    k.melden(text);
  }
  const anfordernKn = mitAnfordern ? knopf('Speichern und anfordern', () => t.laufen(() => speichern(true)), '', { id: 'bs-f-anfordern', title: 'Speichern und gleich abgeben – die Anforderung bekommt ihre Nummer' }) : null;
  const t = dialog({ id: 'bs-dialog-anforderung', breit: true, titel: x ? `Anforderung bearbeiten: ${x.nummer || 'Entwurf'}` : 'Anforderung neu',
    text: mitLager ? 'Schreib einfach in die Zeilen. Beim Tippen schlägt kumero Artikelgruppen und Artikel vor – annehmen mit Pfeil runter und Enter; sonst bleibt es dein Text. Wofür nennt den Zweck, nie eine Person.'
      : 'Schreib einfach in die Zeilen. Wofür nennt den Zweck, nie eine Person.',
    ja: mitAnfordern ? 'Als Entwurf speichern' : 'Speichern', zusatz: anfordernKn ? [anfordernKn] : [], pruefen,
    felder: [h('div', { class: 'bs-raster' }, rfeld('Wofür', wofuer, 'z. B. „Auffüllen Behandlungsraum 2“', 4), rfeld('Gewünscht bis', termin.el, 'gilt für alle Zeilen ohne eigenes Datum', 2)),
      rahmen, h('div', { class: 'bs-gridfuss' }, anzahl), fehler, liste],
    senden: () => speichern(false) });
  t.dlg.classList.add('bs-voll');
  t.dlg.addEventListener('close', () => filter.entfernen());
  for (const el of [wofuer, termin.ein]) { el.addEventListener('input', pruefen); el.addEventListener('change', pruefen); }
  // Enter in einer Zelle speichert nicht, es geht in die nächste Zeile
  tbody.addEventListener('keydown', (ev) => {
    const el = ev.target;
    if (offenFuer && el === offenFuer.ein) {
      if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { ev.preventDefault(); ev.stopPropagation(); const n = offenFuer.treffer.length; offenFuer.gewaehlt = ev.key === 'ArrowDown' ? Math.min(offenFuer.gewaehlt + 1, n - 1) : Math.max(offenFuer.gewaehlt - 1, -1); vorschlaegeMalen(); return; }
      if (ev.key === 'Enter' && offenFuer.gewaehlt >= 0) { ev.preventDefault(); ev.stopPropagation(); annehmen(offenFuer.z, offenFuer.treffer[offenFuer.gewaehlt]); return; }
      if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); vorschlaegeZu(); return; }
    }
    if (ev.key === 'Enter' && el.tagName === 'INPUT') ev.preventDefault();
    if (ev.key === 'Delete' && ev.ctrlKey) { const z = zeilen.find((y) => String(y.key) === el.closest('tr')?.dataset.key); if (z && !leer(z)) { ev.preventDefault(); entfernen(z); } }
  }, true);
  tastatur(tbody, null);
  zeichnen(); pruefen();
  (x || vorgabe ? tbody.querySelector('tr.bs-leerzeile [data-spalte="bezeichnung"]') : wofuer).focus();
}

/**
 * Die tatsächliche Beschaffung zu einer freigegebenen Anforderung (FG21–FG27): dieselben Zeilen – links fest, was
 * angefordert ist, rechts füllt der Einkauf aus und hakt ab. Über die Menge entscheidet er (BA27); der Lieferant ist frei
 * gewählt (BA29). Gespeichert werden die neu abgehakten Zeilen in einem Zug.
 */
export function beschaffungDialog(c, x, zuerst) {
  const { d, k, basis } = c;
  const artikelVon = (id) => d.artikel.find((a) => a.id === id) || null;
  const zeilen = x.positionen.map((p) => ({ p, key: p.id, offen: p.zustand === 'offen', haken: false, menge: mengeText(p.menge), rest: '', artikel: p.artikel && artikelVon(p.artikel) ? p.artikel : '', neu: null,
    art: p.art, lieferant: '', lieferant_nummer: '', bestellnummer: '', bestellt_am: '', liefertermin: '', preis: '', vermerk: '', hersteller: p.hersteller || '', hersteller_nummer: p.hersteller_nummer || '',
    link: p.link || '', gtin: '', auf: false }));
  const hatZwischen = (z) => Boolean(z.hersteller.trim() || z.hersteller_nummer.trim() || z.link.trim());
  const fuersLager = (z) => z.art === 'lager';
  const gewaehlt = (z) => (z.artikel && z.artikel !== 'neu' ? artikelVon(z.artikel) : null);
  const einheitVon = (z) => (z.neu ? z.neu.einheit : (gewaehlt(z)?.einheit || z.p.einheit));
  const inStuecken = (z) => (z.neu ? z.neu.in_stuecken : Boolean(gewaehlt(z)?.in_stuecken));

  const kLieferant = h('input', { id: 'bs-k-lieferant', maxlength: '200', autocomplete: 'off', list: 'bs-k-lieferanten', value: korb.lieferant });
  const kNummer = h('input', { id: 'bs-k-bestellnummer', maxlength: '100', autocomplete: 'off', value: korb.bestellnummer });
  const kAm = datumFeld({ id: 'bs-k-am', value: korb.bestellt_am || d.heute });
  const kTermin = datumFeld({ id: 'bs-k-termin', value: korb.liefertermin || '' });
  const lieferanten = h('datalist', { id: 'bs-k-lieferanten' }, d.lieferanten.map((l) => h('option', { value: l })));
  const fehler = h('div', { class: 'bs-grund bs-gridfehler', id: 'bs-b-fehler', role: 'status' });
  const rahmen = h('div', { class: 'bs-grid-rahmen', id: 'bs-b-rahmen' });
  const anzahl = h('span', { class: 'hinweis', id: 'bs-b-anzahl' });

  const zustand = (z) => (z.offen ? (z.haken ? 'wird bestellt' : 'offen') : { bestellt: 'bestellt', erhalten: 'erhalten', gestrichen: 'gestrichen' }[z.p.zustand]);
  const wert = (z, feld) => (z.offen ? z[feld] : ({ menge: z.p.bestellt_menge === null ? '' : mengeText(z.p.bestellt_menge), lieferant: z.p.lieferant || '', lieferant_nummer: z.p.lieferant_nummer || '', bestellnummer: z.p.bestellnummer || '',
    bestellt_am: z.p.bestellt_am ? datumText(z.p.bestellt_am) : '', liefertermin: z.p.liefertermin ? datumText(z.p.liefertermin) : '', preis: preisText(z.p.preis), vermerk: z.p.bestell_vermerk || '' }[feld] ?? ''));
  const spalten = [
    { id: 'auf', titel: '', klasse: 'bs-haken', fest: true },
    { id: 'nr', titel: 'Nr.', klasse: 'zahl', wert: (z) => String(z.p.nr), sortwert: (z) => z.p.nr },
    { id: 'position', titel: 'Angefordert', wert: (z) => z.p.bezeichnung, suchtext: (z) => [z.p.bezeichnung, z.p.vermerk, z.hersteller, z.hersteller_nummer, z.link].join(' · ') },
    { id: 'angefordert', titel: 'Menge', klasse: 'zahl', wert: (z) => `${mengeText(z.p.menge)} ${z.p.einheit}`, sortwert: (z) => Number(z.p.menge) },
    { id: 'autidem', titel: 'aut idem', wert: (z) => (z.p.aut_idem ? 'ja' : 'nein') },
    { id: 'termin', titel: 'Gewünscht bis', wert: (z) => (z.p.termin || x.termin ? datumText(z.p.termin || x.termin) : ''), sortwert: (z) => z.p.termin || x.termin || '' },
    { id: 'stand', titel: 'Stand', wert: (z) => zustand(z) },
    { id: 'haken', titel: 'bestellt', klasse: 'bs-haken', fest: true },
    { id: 'menge', titel: 'Menge bestellt', klasse: 'zahl', wert: (z) => wert(z, 'menge') },
    { id: 'rest', titel: 'Rest offen', klasse: 'zahl', hinweis: 'Diese Menge bleibt als neue offene Position stehen; leer: Die Position ist mit dem Haken erledigt', wert: (z) => z.rest },
    ...(d.lager ? [{ id: 'artikel', titel: 'Artikel', wert: (z) => (z.neu ? `neu: ${z.neu.bezeichnung}` : (gewaehlt(z)?.bezeichnung || (z.offen ? '' : z.p.bezeichnung))) },
      { id: 'lager', titel: 'Fürs Lager', wert: (z) => LAGERWAHL.find(([w]) => w === z.art)[1] }] : []),
    { id: 'lieferant', titel: 'Lieferant', wert: (z) => wert(z, 'lieferant') },
    { id: 'lieferant_nummer', titel: 'Art.-Nr. dort', wert: (z) => wert(z, 'lieferant_nummer') },
    { id: 'bestellnummer', titel: 'Bestellnummer', wert: (z) => wert(z, 'bestellnummer') },
    { id: 'bestellt_am', titel: 'Bestellt am', wert: (z) => wert(z, 'bestellt_am'), sortwert: (z) => (z.offen ? datumLesen(z.bestellt_am) || '' : z.p.bestellt_am || '') },
    { id: 'liefertermin', titel: 'Liefertermin', wert: (z) => wert(z, 'liefertermin'), sortwert: (z) => (z.offen ? datumLesen(z.liefertermin) || '' : z.p.liefertermin || '') },
    { id: 'preis', titel: 'Preis je Einheit', klasse: 'zahl', wert: (z) => wert(z, 'preis') },
    { id: 'vermerk', titel: 'Vermerk', wert: (z) => wert(z, 'vermerk') },
  ];
  const filter = tabellenfilter(spalten, () => zeichnen(), { id: 'beschaffung.beschaffung' });
  const tbody = h('tbody', {});

  /** Was an einer abgehakten Zeile noch nicht stimmt – null, wenn sie so bestellt werden kann. */
  function mangel(z) {
    if (!z.offen || !z.haken) return null;
    if (z.art === 'offen') return 'offen, ob fürs Lager – wähle ja oder nein';
    if (fuersLager(z) && !d.lager) return 'fürs Lager, das Modul Lager ist in diesem Buch aber nicht aktiv';
    if (fuersLager(z) && !z.neu && !gewaehlt(z)) return z.p.meta ? 'wähle den Artikel der Gruppe, der bestellt wird' : 'wähle den Artikel oder lege ihn an';
    const m = mengeLesen(z.menge);
    if (m === null) return 'Menge bestellt: Menge größer als null erwartet';
    if (fuersLager(z) && inStuecken(z) && !Number.isInteger(Number(m))) return 'der Artikel wird in Stücken gezählt: ganze Zahl erwartet';
    const r = z.rest.trim() === '' ? '' : mengeLesen(z.rest);
    if (r === null) return 'Rest: Menge größer als null erwartet – oder leer lassen';
    if (fuersLager(z) && inStuecken(z) && r && !Number.isInteger(Number(r))) return 'Rest: ganze Zahl erwartet';
    if (z.lieferant.trim() === '') return 'Lieferant fehlt';
    const am = datumLesen(z.bestellt_am);
    if (!am) return 'Bestellt am: Datum fehlt oder ist ungültig';
    if (am > d.heute) return 'das Bestelldatum liegt nicht in der Zukunft';
    if (datumLesen(z.liefertermin) === null) return 'Liefertermin: kein gültiges Datum';
    if (preisLesen(z.preis) === null) return 'Preis: Betrag mit höchstens vier Nachkommastellen erwartet';
    if (z.link.trim() !== '' && !LINK.test(z.link.trim())) return 'Link zum Shop: Adresse erwartet, die mit https:// beginnt';
    if (z.gtin.trim() !== '' && !/^\d{8,14}$/.test(z.gtin.trim())) return `GTIN: 8 bis 14 Ziffern erwartet – ${/^\d*$/.test(z.gtin.trim()) ? `es sind ${z.gtin.trim().length}` : 'nur Ziffern'}`;
    return null;
  }
  function pruefen() {
    const erste = zeilen.map((z) => [z, mangel(z)]).find(([, m]) => m);
    const n = zeilen.filter((z) => z.offen && z.haken).length;
    const grund = erste ? `Zeile ${erste[0].p.nr}: ${erste[1]}` : null;
    fehler.textContent = grund || ' ';
    fehler.classList.toggle('an', Boolean(grund));
    for (const tr of tbody.querySelectorAll('tr.bs-zeile')) tr.classList.toggle('bs-falsch', Boolean(erste) && tr.dataset.key === erste[0].key);
    anzahl.textContent = `${n} von ${zeilen.filter((z) => z.offen).length} offenen Positionen abgehakt`;
    sperren(t.ja, grund || (n ? null : (zeilen.some((z) => z.offen) ? 'Noch keine Position abgehakt' : 'Keine Position ist mehr offen')));
  }

  /** Neuen Artikel für eine Zeile erfassen (BA12, BU3): er entsteht mit dem Speichern der Beschaffung. */
  function artikelNeu(z, danach) {
    const v = z.neu || { bezeichnung: z.p.artikel || z.p.meta ? '' : z.p.bezeichnung, nummer: '', art: 'verbrauch', einheit: z.p.einheit, hat_charge: false, hat_serie: false, in_stuecken: true, verfall_pflicht: false, gtin: '' };
    const f = { bez: h('input', { id: 'bs-n-bezeichnung', maxlength: '200', autocomplete: 'off', value: v.bezeichnung }), nummer: h('input', { id: 'bs-n-nummer', maxlength: '40', autocomplete: 'off', value: v.nummer || '' }),
      art: h('select', { id: 'bs-n-art' }, ARTEN.map(([w, tx]) => h('option', { value: w, selected: w === v.art }, tx))), einheit: h('input', { id: 'bs-n-einheit', maxlength: '20', autocomplete: 'off', value: v.einheit }),
      gtin: h('input', { id: 'bs-n-gtin', inputmode: 'numeric', maxlength: '14', autocomplete: 'off', value: v.gtin || '' }),
      charge: h('input', { type: 'checkbox', id: 'bs-n-charge', checked: v.hat_charge }), serie: h('input', { type: 'checkbox', id: 'bs-n-serie', checked: v.hat_serie }),
      stuecke: h('input', { type: 'checkbox', id: 'bs-n-stuecke', checked: v.in_stuecken }), verfall: h('input', { type: 'checkbox', id: 'bs-n-verfall', checked: v.verfall_pflicht }) };
    const pr = () => {
      if (f.serie.checked) f.stuecke.checked = true;
      f.stuecke.disabled = f.serie.checked;
      const g = f.gtin.value.trim();
      const grund = (f.bez.value.trim() === '' ? 'Bezeichnung fehlt' : null) || (f.einheit.value.trim() === '' ? 'Lagereinheit fehlt' : null)
        || (f.verfall.checked && !f.charge.checked && !f.serie.checked ? 'Ein Verfallsdatum gehört zu einer Charge oder einem Stück' : null)
        || (g !== '' && !/^\d{8,14}$/.test(g) ? `GTIN: 8 bis 14 Ziffern erwartet – ${/^\d*$/.test(g) ? `es sind ${g.length}` : 'nur Ziffern'}` : null);
      n.fehler.textContent = grund && !/fehlt$/.test(grund) ? grund : ' ';
      sperren(n.ja, grund);
    };
    let uebernommen = false;
    const n = dialog({ id: 'bs-dialog-artikel', breit: true, titel: `Neuer Artikel für Zeile ${z.p.nr}`, ja: 'Übernehmen', pruefen: pr,
      text: 'Der Artikel wird im Lager angelegt, sobald du die Beschaffung speicherst. Mindestbestand, Lagerort, Stückliste und Artikelgruppe trägt das Lager im Bestand nach.',
      felder: [h('div', { class: 'bs-raster' }, rfeld('Bezeichnung', f.bez, '', 3), rfeld('Artikelnummer', f.nummer, 'freiwillig', 1), rfeld('Art', f.art, '', 1), rfeld('Lagereinheit', f.einheit, '', 1),
        rfeld('GTIN', f.gtin, 'unter dem Strichcode; freiwillig', 2),
        rwahl(4, h('label', { class: 'feld-wahl' }, f.charge, 'hat Charge'), h('label', { class: 'feld-wahl' }, f.serie, 'hat Seriennummer'), h('label', { class: 'feld-wahl' }, f.stuecke, 'wird in Stücken gezählt'),
          h('label', { class: 'feld-wahl' }, f.verfall, 'Verfallsdatum ist Pflicht')))],
      senden: async () => { z.neu = { bezeichnung: f.bez.value.trim(), nummer: f.nummer.value.trim() || null, art: f.art.value, einheit: f.einheit.value.trim(), hat_charge: f.charge.checked, hat_serie: f.serie.checked,
        in_stuecken: f.stuecke.checked, verfall_pflicht: f.verfall.checked, gtin: f.gtin.value.trim() || null }; z.artikel = 'neu'; uebernommen = true; } });
    for (const el of Object.values(f)) { el.addEventListener('input', pr); el.addEventListener('change', pr); }
    n.dlg.addEventListener('close', () => danach(uebernommen));
    pr(); f.bez.focus();
  }

  function zeileBauen(z, sp) {
    const offen = () => z.auf || filter.fundstelle(z.hersteller) || filter.fundstelle(z.hersteller_nummer) || filter.fundstelle(z.link);
    const p = z.p;
    const ein = (id, attr = {}) => (z.offen ? h('input', { 'data-spalte': id, autocomplete: 'off', value: z[id], 'aria-label': spalten.find((s) => s.id === id).titel, ...attr }) : wert(z, id));
    const haken = h('input', { type: 'checkbox', 'data-spalte': 'haken', class: 'bs-b-haken', checked: z.offen ? z.haken : p.zustand !== 'gestrichen', disabled: !z.offen, 'aria-label': `bestellt: ${p.bezeichnung}`,
      title: z.offen ? 'Abhaken: Diese Position ist bestellt' : `Die Position ist ${zustand(z)}` });
    const kandidaten = p.meta ? d.artikel.filter((a) => a.meta_artikel === p.meta) : d.artikel;
    const artikel = !d.lager ? null : (!z.offen ? (p.artikel ? p.bezeichnung : '–') : h('select', { 'data-spalte': 'artikel', class: 'bs-b-artikel', disabled: z.art === 'frei', 'aria-label': 'Artikel' },
      h('option', { value: '' }, z.art === 'frei' ? '–' : '– wählen –'), p.meta ? null : h('option', { value: 'neu', selected: z.artikel === 'neu' }, z.neu ? `neu: ${z.neu.bezeichnung}` : 'Neuen Artikel anlegen …'),
      kandidaten.map((a) => h('option', { value: a.id, selected: a.id === z.artikel }, a.bezeichnung + (a.nummer ? ` (${a.nummer})` : '')))));
    const lager = !d.lager ? null : (z.offen && p.art === 'offen' ? h('select', { 'data-spalte': 'lager', class: 'bs-b-lager', 'aria-label': 'Fürs Lager' }, LAGERWAHL.map(([w, tx]) => h('option', { value: w, selected: w === z.art }, tx)))
      : LAGERWAHL.find(([w]) => w === z.art)[1]);
    const knDreieck = dreieck(offen(), hatZwischen(z), 'Hersteller, Herstellernummer, Link');
    const zellen = {
      auf: knDreieck, nr: String(p.nr),
      position: [p.bezeichnung, p.art === 'frei' ? marke('nicht fürs Lager') : (p.meta ? marke('Artikelgruppe: einer davon') : (p.artikel || p.art === 'offen' ? null : marke('noch kein Artikel', 'warnung'))), p.vermerk ? marke(p.vermerk) : null],
      angefordert: `${mengeText(p.menge)} ${p.einheit}`, autidem: p.aut_idem ? 'ja' : 'nein', termin: p.termin || x.termin ? datumText(p.termin || x.termin) : '',
      stand: [h('span', { class: 'bs-b-stand' }, zustand(z)), p.grund ? marke(p.grund) : null], haken,
      menge: ein('menge', { inputmode: 'decimal', class: 'bs-kurz bs-b-menge' }), rest: z.offen ? ein('rest', { inputmode: 'decimal', class: 'bs-kurz bs-b-rest' }) : '',
      artikel, lager,
      lieferant: ein('lieferant', { maxlength: '200', list: 'bs-k-lieferanten', class: 'bs-b-lieferant' }), lieferant_nummer: ein('lieferant_nummer', { maxlength: '200', class: 'bs-b-nummer-dort' }),
      bestellnummer: ein('bestellnummer', { maxlength: '100', class: 'bs-b-bestellnummer' }), bestellt_am: ein('bestellt_am', { class: 'datum bs-b-am', inputmode: 'numeric', placeholder: 'TT.MM.JJJJ' }),
      liefertermin: ein('liefertermin', { class: 'datum bs-b-termin', inputmode: 'numeric', placeholder: 'TT.MM.JJJJ' }), preis: ein('preis', { inputmode: 'decimal', class: 'bs-kurz bs-b-preis' }),
      vermerk: z.offen ? ein('vermerk', { maxlength: '200', placeholder: 'z. B. 2 Packungen zu 50', class: 'bs-b-vermerk' }) : wert(z, 'vermerk'),
    };
    const tr = h('tr', { class: ['bs-zeile', z.offen ? '' : 'bs-leise'], 'data-key': z.key }, sp.map((s) => h('td', { class: s.klasse || '' }, zellen[s.id])));
    // Zwischenzeile: Hersteller, Herstellernummer, Link (anklickbar, FG31) – und die GTIN, wo sie am Artikel fehlt (BA12)
    const a0 = gewaehlt(z);
    const bz = a0 && d.bezug[a0.id];
    const zw = z.offen ? { hersteller: h('input', { maxlength: '200', autocomplete: 'off', value: z.hersteller, class: 'bs-z-hersteller' }), nummer: h('input', { maxlength: '100', autocomplete: 'off', value: z.hersteller_nummer, class: 'bs-z-nummer' }),
      link: h('input', { maxlength: '500', autocomplete: 'off', inputmode: 'url', value: z.link, placeholder: 'https://…', class: 'bs-z-link' }),
      gtin: h('input', { maxlength: '14', autocomplete: 'off', inputmode: 'numeric', value: a0?.gtin || z.gtin, disabled: !a0 || Boolean(a0.gtin), class: 'bs-z-gtin', title: a0?.gtin ? 'steht am Artikel' : (a0 ? 'am Artikel fehlt die GTIN – hier ergänzen' : 'erst den Artikel wählen') }) } : null;
    const oeffnen = LINK.test(z.link.trim()) ? h('a', { href: z.link.trim(), target: '_blank', rel: 'noopener noreferrer', class: 'bs-z-oeffnen' }, 'Angebot öffnen') : null;
    const tr2 = h('tr', { class: 'bs-zwischen', 'data-key': z.key, hidden: !offen() }, h('td', {}), h('td', { colspan: String(sp.length - 1) },
      zw ? h('div', { class: 'bs-zwischenfelder' }, h('label', {}, 'Hersteller', zw.hersteller), h('label', {}, 'Herstellernummer', zw.nummer), h('label', { class: 'bs-breit-feld' }, 'Link zum Shop', zw.link), oeffnen,
        d.lager && fuersLager(z) ? h('label', {}, 'GTIN', zw.gtin) : null)
        : h('div', { class: 'bs-zwischenfelder' }, h('span', {}, `Hersteller: ${z.hersteller || '–'}`), h('span', {}, `Herstellernummer: ${z.hersteller_nummer || '–'}`), oeffnen || h('span', {}, 'kein Link')),
      bz ? h('p', { class: 'hinweis bs-b-bezug' }, `Zuletzt bestellt am ${datumText(bz.am)} bei ${bz.lieferant}${bz.lieferant_nummer ? `, Art.-Nr. dort ${bz.lieferant_nummer}` : ''}${bz.preis ? ` – ${preisText(bz.preis)} je ${a0.einheit}` : ''}. Nur ein Hinweis.`) : null));
    const neuBauen = (fokus) => { const [n1, n2] = zeileBauen(z, filter.spalten()); tr.replaceWith(n1); tr2.replaceWith(n2); filter.hervorheben(n1); filter.hervorheben(n2); if (fokus) n1.querySelector(fokus)?.focus(); pruefen(); };
    knDreieck.onclick = () => { z.auf = tr2.hidden; neuBauen('.bs-dreieck'); };
    if (!z.offen) return [tr, tr2];
    for (const feld of ['menge', 'rest', 'lieferant', 'lieferant_nummer', 'bestellnummer', 'bestellt_am', 'liefertermin', 'preis', 'vermerk']) {
      const el = tr.querySelector(`[data-spalte="${feld}"]`);
      el.addEventListener('input', () => { z[feld] = el.value; pruefen(); });
      if (feld === 'bestellt_am' || feld === 'liefertermin') el.addEventListener('change', () => { const w = datumLesen(el.value); if (w) { el.value = datumText(w); z[feld] = el.value; } pruefen(); });
    }
    // Abhaken füllt die leeren Zellen der Zeile aus dem Warenkorb (BA23) – was schon dasteht, bleibt (SA6)
    haken.addEventListener('change', () => {
      z.haken = haken.checked;
      if (z.haken) {
        const aus = { lieferant: kLieferant.value.trim(), bestellnummer: kNummer.value.trim(), bestellt_am: kAm.wert() ? datumText(kAm.wert()) : '', liefertermin: kTermin.wert() ? datumText(kTermin.wert()) : '' };
        for (const [feld, w] of Object.entries(aus)) if (z[feld].trim() === '' && w) z[feld] = w;
      }
      neuBauen('.bs-b-haken');
    });
    const sel = tr.querySelector('select[data-spalte="artikel"]');
    if (sel) sel.addEventListener('change', () => {
      if (sel.value === 'neu') { const vorher = z.artikel; artikelNeu(z, (ok) => { if (!ok) z.artikel = vorher; neuBauen('.bs-b-artikel'); }); return; }
      z.artikel = sel.value; z.neu = null; z.gtin = '';
      neuBauen('.bs-b-artikel');
    });
    const lg = tr.querySelector('select[data-spalte="lager"]');
    if (lg) lg.addEventListener('change', () => { z.art = lg.value; if (z.art === 'frei') { z.artikel = ''; z.neu = null; } neuBauen('.bs-b-lager'); });
    zw.hersteller.addEventListener('input', () => { z.hersteller = zw.hersteller.value; });
    zw.nummer.addEventListener('input', () => { z.hersteller_nummer = zw.nummer.value; });
    zw.link.addEventListener('input', () => { z.link = zw.link.value; pruefen(); });
    zw.link.addEventListener('change', () => neuBauen(null));
    zw.gtin.addEventListener('input', () => { z.gtin = zw.gtin.value; pruefen(); });
    return [tr, tr2];
  }

  function zeichnen() {
    const sp = filter.spalten();
    filter.setzeZeilen(zeilen);
    const sicht = filter.anwenden(zeilen);
    tbody.replaceChildren(...sicht.flatMap((z) => zeileBauen(z, sp)));
    filter.hervorheben(tbody);
    if (!rahmen.firstChild) rahmen.append(h('table', { class: 'liste bs-tabelle bs-grid', id: 'bs-b-tabelle' }, h('thead', {}, filter.kopf), tbody));
  }

  const t = dialog({ id: 'bs-dialog-beschaffung', breit: true, titel: `Beschaffung: ${x.nummer} – ${x.wofuer}`, ja: 'Bestellt speichern', pruefen,
    text: 'Links steht, was angefordert ist; rechts erfasst du, was bestellt wurde, und hakst ab. Der Warenkorb füllt beim Abhaken die leeren Zellen der Zeile. Über Menge und Lieferant entscheidest du.',
    felder: [lieferanten, h('fieldset', { class: 'bs-block', id: 'bs-k-block' }, h('legend', {}, 'Warenkorb – gilt für die Zeilen, die du jetzt abhakst'),
      h('div', { class: 'bs-raster' }, rfeld('Lieferant', kLieferant, 'Shop oder Händler', 2), rfeld('Bestellnummer', kNummer, 'des Shops; freiwillig', 2), rfeld('Bestellt am', kAm.el, '', 1), rfeld('Liefertermin', kTermin.el, 'zugesagt; freiwillig', 1))),
    rahmen, h('div', { class: 'bs-gridfuss' }, anzahl), fehler],
    senden: async () => {
      const neu = zeilen.filter((z) => z.offen && z.haken);
      const positionen = neu.map((z) => {
        const a = gewaehlt(z);
        return { id: z.p.id, menge: mengeLesen(z.menge), lieferant: z.lieferant.trim(), bestellt_am: datumLesen(z.bestellt_am),
          ...(z.lieferant_nummer.trim() ? { lieferant_nummer: z.lieferant_nummer.trim() } : {}), ...(z.bestellnummer.trim() ? { bestellnummer: z.bestellnummer.trim() } : {}),
          ...(z.vermerk.trim() ? { vermerk: z.vermerk.trim() } : {}), ...(datumLesen(z.liefertermin) ? { liefertermin: datumLesen(z.liefertermin) } : {}), ...(preisLesen(z.preis) ? { preis: preisLesen(z.preis) } : {}),
          ...(z.rest.trim() ? { rest: mengeLesen(z.rest) } : {}), ...(z.p.art === 'offen' ? { art: z.art } : {}),
          hersteller: z.hersteller.trim() || null, hersteller_nummer: z.hersteller_nummer.trim() || null, link: z.link.trim() || null,
          ...(fuersLager(z) && z.neu ? { neuer_artikel: z.neu } : {}), ...(fuersLager(z) && a && a.id !== z.p.artikel ? { artikel: a.id } : {}), ...(fuersLager(z) && a && !a.gtin && z.gtin.trim() ? { gtin: z.gtin.trim() } : {}) };
      });
      await k.api('POST', `${basis}/anforderungen/${x.id}/beschaffung`, { json: { positionen } });
      Object.assign(korb, { lieferant: kLieferant.value.trim(), bestellnummer: kNummer.value.trim(), bestellt_am: kAm.wert() === d.heute ? '' : (kAm.wert() || ''), liefertermin: kTermin.wert() || '' });
      const angelegt = neu.filter((z) => fuersLager(z) && z.neu).length;
      filter.entfernen();
      await c.laden(x.id);
      k.melden(`${neu.length === 1 ? `„${neu[0].neu?.bezeichnung || gewaehlt(neu[0])?.bezeichnung || neu[0].p.bezeichnung}“ ist bestellt` : `${neu.length} Positionen sind bestellt`}${angelegt ? ` – ${angelegt === 1 ? 'der Artikel ist' : `${angelegt} Artikel sind`} im Lager angelegt` : ''}`);
    } });
  t.dlg.classList.add('bs-voll');
  t.dlg.addEventListener('close', () => filter.entfernen());
  tbody.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && ev.target.tagName === 'INPUT' && ev.target.type !== 'checkbox') ev.preventDefault(); }, true);
  tastatur(tbody, null);
  zeichnen(); pruefen();
  const start = zuerst && tbody.querySelector(`tr.bs-zeile[data-key="${zuerst}"] .bs-b-haken:not(:disabled)`);
  (start || tbody.querySelector('.bs-b-haken:not(:disabled)') || kLieferant).focus();
}
