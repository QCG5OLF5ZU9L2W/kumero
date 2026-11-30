// SPDX-License-Identifier: AGPL-3.0-or-later
// Browsertest der Seite „Bedarf und Bestellung“ (BESTELLANFORDERUNG.md Stufe 1, F222): Vorschlag aus dem Bestand,
// Anforderung als Grid zum Ausfüllen (Vorschläge, Zwischenzeile, Einfügen, Filter mit Treffer in der Zwischenzeile),
// Weiterleiten, Freigeben, Beschaffung im selben Grid mit Warenkorb, Artikelanlage und Rest, Streichen, Haken
// zurücknehmen, Eingang melden, Ablehnen, Entwurf löschen; Treffer in einer Artikelgruppe im Bestand (F231).
// Alle Artikel, Lieferanten, Nummern und Preise sind erfunden.
//
//   KUMERO_TEST_PGHOST=/tmp/pgtest KUMERO_TEST_PGUSER=postgres \
//   PLAYWRIGHT=/opt/npm-tools/node_modules/playwright CHROME=/usr/bin/google-chrome node tests/browser/beschaffung.mjs [Bildverzeichnis]
import { spawn, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const wurzel = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PORT = 8103;
const ADRESSE = `http://localhost:${PORT}`;
const bilder = process.argv[2] || null;
if (bilder) mkdirSync(bilder, { recursive: true });

let pruefungen = 0;
function ist(b, was) { if (!b) throw new Error(`fehlgeschlagen: ${was}`); pruefungen++; }

const umgebung = JSON.parse(execFileSync('php', [path.join(wurzel, 'tests/browser/aufbau.php'), ADRESSE, '--lager', '--beschaffung'], { encoding: 'utf8' }).trim().split('\n').pop());
const server = spawn('php', ['-S', `localhost:${PORT}`, path.join(wurzel, 'werkzeuge/entwicklungsserver.php')], {
  cwd: wurzel, env: { ...process.env, KUMERO_KONFIG: umgebung.konfig, KUMERO_ENTWICKLUNG: '1' }, stdio: ['ignore', 'ignore', 'pipe'],
});
let serverLog = '';
server.stderr.on('data', (d) => { serverLog += d; });
await new Promise((r) => setTimeout(r, 700));

const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, headless: true });
const fehler = [];
try {
  const context = await browser.newContext({ viewport: { width: 1400, height: 1000 }, locale: 'de-DE', acceptDownloads: true });
  const page = await context.newPage();
  page.on('console', (m) => { if (m.type() === 'error') fehler.push(`console: ${m.text()}`); });
  page.on('pageerror', (e) => fehler.push(`pageerror: ${e.message}`));
  page.on('response', (r) => { if (r.status() >= 400 && r.status() !== 401) fehler.push(`HTTP ${r.status()} ${r.url()}`); });
  const cdp = await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', { options: {
    protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true,
  } });
  const bild = async (name) => { if (bilder) await page.screenshot({ path: path.join(bilder, `${name}.png`), fullPage: true }); };
  const meldung = (text) => page.locator('.meldung').filter({ hasText: text }).first().waitFor();
  const gesperrt = async (id, grund) => await page.locator(`#${id}`).isDisabled() && (await page.locator(`#${id}`).getAttribute('title')).includes(grund);
  const zeilen = (id) => page.locator(`#${id} tbody tr`).evaluateAll((trs) => trs.map((tr) => [...tr.children].map((td) => td.textContent)));

  await page.goto(umgebung.link);
  await page.getByText('Passkey registrieren', { exact: true }).first().waitFor();
  await page.locator('#registrierung-bezeichnung').fill('Virtueller Passkey');
  await page.getByRole('button', { name: 'Passkey registrieren' }).click();
  await page.getByText('Passkey registriert. Jetzt anmelden.').waitFor();
  await page.locator('#anmelden').click();
  await page.getByRole('navigation').getByText('Konten', { exact: true }).waitFor();

  const api = (m, p, j) => page.evaluate(async ([m2, p2, j2]) => {
    const r = await fetch(`/m/browserpraxis/b/haupt/api/v1${p2}`, { method: m2, credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'Idempotency-Key': crypto.randomUUID(), 'If-Match': '*' }, body: j2 === undefined ? undefined : JSON.stringify(j2) });
    return [r.status, r.status === 204 ? null : await r.json()];
  }, [m, p, j]);
  const ok = async (m, p, j) => { const [s, r] = await api(m, p, j); if (s >= 300) throw new Error(`${m} ${p}: ${s} ${JSON.stringify(r)}`); return r; };
  const tag = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const de = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
  const kurz = (iso) => `${iso.slice(2, 4)}${iso.slice(5, 7)}${iso.slice(8, 10)}`;

  // Lager über die Schnittstelle (die Seite „Bestand“ prüft lager.mjs): ein Artikel unter Mindestbestand, eine Artikelgruppe mit einem Artikel
  await ok('POST', '/lager/artikel', { bezeichnung: 'Musterhandschuh [TESTDATEN]', art: 'verbrauch', einheit: 'Stück', hat_charge: false, hat_serie: false, in_stuecken: true, mindest: '10', soll: '20' });
  const gruppe = (await ok('POST', '/lager/meta', { bezeichnung: 'Mustertupfer [TESTDATEN]', aufgabe: 'Tupfen im Test', einheit: 'Stück' })).id;
  const tupfer = (await ok('POST', '/lager/artikel', { bezeichnung: 'Mustertupfer klein [TESTDATEN]', art: 'verbrauch', einheit: 'Stück', fuehrung: 'ohne' })).id;
  await ok('POST', `/lager/artikel/${tupfer}/meta`, { meta: gruppe });

  // Hilfen für das Grid: Zeile n (ab 0), Zelle nach Spalte
  const g = (nr, spalte) => page.locator('#bs-g-tabelle tbody tr.bs-zeile').nth(nr).locator(`[data-spalte="${spalte}"]`);
  const gZeilen = () => page.locator('#bs-g-tabelle tbody tr.bs-zeile').count();
  const gFehler = () => page.locator('#bs-g-fehler').textContent();
  const bz = (nr) => page.locator('#bs-b-tabelle tbody tr.bs-zeile').nth(nr);
  const bFehler = () => page.locator('#bs-b-fehler').textContent();
  const tippfilter = async (tabelle, spalte, text) => {
    await page.locator(`#${tabelle} details[data-spalte="${spalte}"] summary`).click();
    await page.waitForFunction(() => document.activeElement?.classList.contains('sp-tippen'));
    await page.keyboard.press('Control+A');
    if (text) await page.keyboard.type(text); else await page.keyboard.press('Delete');
    await page.keyboard.press('Enter');
  };

  await page.getByRole('navigation').getByText('Bedarf', { exact: true }).click();
  await page.locator('#bs-leer').waitFor();
  ist(await gesperrt('bs-aendern', 'Wähle zuerst eine Anforderung') && await gesperrt('bs-freigeben', 'Wähle zuerst eine Anforderung') && await gesperrt('bs-uebernahme', 'Wechsle zum Vorschlag'), 'leer: Knöpfe gesperrt mit Grund');

  // --- Vorschlag aus dem Bestand → das Grid der Anforderung ---
  await page.locator('#bs-reiter-vorschlag').click();
  await page.locator('#bs-vorschlag').waitFor();
  ist(JSON.stringify((await zeilen('bs-vorschlag'))[0].slice(1)) === JSON.stringify(['Musterhandschuh [TESTDATEN]', '', '0 Stück', '10', '20', '20', '', '20 Stück']), `Vorschlag: ${JSON.stringify(await zeilen('bs-vorschlag'))}`);
  await page.locator('#bs-vorschlag tbody input[type=checkbox]').check();
  await page.locator('#bs-uebernahme').click();
  await page.locator('#bs-dialog-anforderung').waitFor();
  ist(await gZeilen() === 2 && await g(0, 'bezeichnung').inputValue() === 'Musterhandschuh [TESTDATEN]' && await g(0, 'bezeichnung').isDisabled() && await g(0, 'menge').inputValue() === '20', 'aus dem Vorschlag: Zeile mit Artikel und Menge, darunter die leere Zeile');
  ist((await page.locator('#bs-g-tabelle tbody tr.bs-zeile').first().locator('.bs-woher').textContent()) === 'bis Soll 20', 'die Zeile nennt, woher die Menge stammt');
  ist(await gesperrt('bs-dialog-anforderung-senden', 'Wofür fehlt') && await gesperrt('bs-f-anfordern', 'Wofür fehlt'), 'ohne „Wofür“ gesperrt');
  await page.locator('#bs-f-wofuer').fill('Auffüllen Behandlungsraum [TESTDATEN]');
  await g(0, 'menge').fill('12');

  // einfach ausfüllen: Wer in die leere Zeile schreibt, hat eine Position – und darunter steht die nächste leere (FG5)
  await g(1, 'bezeichnung').fill('Wartung Mustergerät [TESTDATEN]');
  ist(await gZeilen() === 3 && (await gFehler()) === 'Zeile 2: Menge fehlt' && await gesperrt('bs-dialog-anforderung-senden', 'Zeile 2: Menge fehlt'), 'neue Zeile; was fehlt, steht in der festen Zeile und am Knopf');
  await g(1, 'bezeichnung').press('Tab');
  await page.keyboard.type('1');
  ist(await g(1, 'menge').inputValue() === '1' && (await gFehler()).trim() === '', 'Tab führt in die Menge');
  // Enter geht in dieselbe Spalte der nächsten Zeile (FG6)
  await g(1, 'bezeichnung').focus();
  await page.keyboard.press('Enter');
  ist(await page.evaluate(() => document.activeElement?.dataset.spalte === 'bezeichnung' && document.activeElement.closest('tr').classList.contains('bs-leerzeile')), 'Enter: nächste Zeile, gleiche Spalte');

  // Vorschläge beim Tippen: Artikelgruppe zuerst (FG18); annehmen mit Pfeil runter und Enter – sonst bleibt der Text (SA6)
  await page.keyboard.type('tupfer');
  await page.locator('#bs-g-vorschlaege .bs-vorschlag').first().waitFor();
  const vor = await page.locator('#bs-g-vorschlaege .bs-vorschlag').allTextContents();
  ist(vor.length === 2 && vor[0].startsWith('Mustertupfer [TESTDATEN]Artikelgruppe') && vor[1].startsWith('Mustertupfer klein [TESTDATEN]Artikel · Gruppe'), `Vorschläge, Gruppe zuerst: ${JSON.stringify(vor)}`);
  ist(await page.locator('#bs-g-vorschlaege .bs-vorschlag.gewaehlt').count() === 0, 'kein Vorschlag ist vorgewählt');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  ist(await g(2, 'bezeichnung').inputValue() === 'Mustertupfer [TESTDATEN]' && await g(2, 'bezeichnung').isDisabled() && await g(2, 'autidem').isChecked() && await g(2, 'autidem').isDisabled(), 'Gruppe angenommen: Bezeichnung fest, aut idem immer an');
  ist(await page.evaluate(() => document.activeElement?.dataset.spalte === 'menge') && await page.locator('#bs-g-vorschlaege').isHidden(), 'der Cursor steht in der Menge');
  await page.keyboard.type('100');
  ist(await g(2, 'lager').inputValue() === 'lager' && await g(2, 'lager').isDisabled() && await g(1, 'lager').inputValue() === 'offen', 'mit Artikelgruppe: fürs Lager; die freie Zeile: offen');

  // freie Zeile mit Zwischenzeile: Hersteller, Herstellernummer, Link (FG29, FG33)
  await g(3, 'bezeichnung').fill('Neues Musterteil [TESTDATEN]');
  await g(3, 'menge').fill('5');
  await g(3, 'autidem').check();
  await g(3, 'termin').fill('3112');
  await g(3, 'termin').press('Tab');
  ist((await g(3, 'termin').inputValue()).startsWith('31.12.'), 'Datum verkürzt eingegeben');
  const z4 = page.locator('#bs-g-tabelle tbody tr.bs-zeile').nth(3);
  const zw4 = page.locator('#bs-g-tabelle tbody tr.bs-zwischen').nth(3);
  ist(await zw4.isHidden() && !(await z4.locator('.bs-dreieck').getAttribute('class')).includes('bs-hat'), 'Zwischenzeile zu, nichts eingetragen');
  await z4.locator('.bs-dreieck').click();
  await zw4.locator('.bs-z-hersteller').fill('Musterwerk [TESTDATEN]');
  await zw4.locator('.bs-z-nummer').fill('MW-77');
  await zw4.locator('.bs-z-link').fill('shop.example/teil');
  ist((await gFehler()).startsWith('Zeile 4: Link zum Shop') && await gesperrt('bs-f-anfordern', 'Zeile 4: Link zum Shop'), 'Link ohne https: Grund in der festen Zeile');
  await zw4.locator('.bs-z-link').fill('https://shop.example/teil');
  ist((await gFehler()).trim() === '' && (await z4.locator('.bs-dreieck').getAttribute('class')).includes('bs-hat'), 'die Zeile zeigt, dass in der Zwischenzeile etwas steht (FG35)');
  await z4.locator('.bs-dreieck').click();
  ist(await zw4.isHidden(), 'zugeklappt');

  // mehrere Zeilen aus der Zwischenablage (FG6)
  await page.evaluate(() => {
    const el = document.querySelector('#bs-g-tabelle tbody tr.bs-leerzeile [data-spalte="bezeichnung"]');
    const dt = new DataTransfer(); dt.setData('text', 'Musterpapier [TESTDATEN]\t2\tPackung\nMusterstift [TESTDATEN]\t3');
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  ist(await gZeilen() === 7 && await g(4, 'bezeichnung').inputValue() === 'Musterpapier [TESTDATEN]' && await g(4, 'einheit').inputValue() === 'Packung' && await g(5, 'menge').inputValue() === '3', 'eingefügt: zwei Zeilen mit Menge und Einheit');
  await page.locator('#bs-g-tabelle tbody tr.bs-zeile').nth(5).locator('.bs-g-weg').click();
  await g(4, 'bezeichnung').focus();
  await page.keyboard.press('Control+Delete');
  ist(await gZeilen() === 5, 'Entfernen am Zeilenende und mit Strg+Entf');
  await bild('3-grid');

  // Filter am Spaltenkopf: Ein Treffer in der Zwischenzeile klappt sie auf und ist hervorgehoben (FG39) – danach ist sie wieder zu (FG40)
  await tippfilter('bs-g-tabelle', 'bezeichnung', 'musterwerk');
  ist(await page.locator('#bs-g-tabelle tbody tr.bs-zeile:not(.bs-leerzeile)').count() === 1 && await page.locator('#bs-g-tabelle tbody tr.bs-zwischen').first().isVisible()
    && (await page.locator('#bs-g-tabelle .bs-z-hersteller').first().getAttribute('class')).includes('sp-treffer') && (await page.locator('#bs-g-anzahl').textContent()).includes('gespeichert werden alle'), 'Treffer in der Zwischenzeile: aufgeklappt und hervorgehoben');
  await bild('3a-filter-zwischenzeile');
  await tippfilter('bs-g-tabelle', 'bezeichnung', '');
  ist(await page.locator('#bs-g-tabelle tbody tr.bs-zeile:not(.bs-leerzeile)').count() === 4 && await page.locator('#bs-g-tabelle tbody tr.bs-zwischen').nth(3).isHidden(), 'ohne Filter: alle Zeilen, die Zwischenzeile wieder zu');

  await page.locator('#bs-f-anfordern').click();
  const jahr = new Date().getFullYear();
  await meldung(`Angefordert als BA-${jahr}-0001`);
  ist(JSON.stringify((await zeilen('bs-tabelle'))[0].slice(0, 3)) === JSON.stringify([`BA-${jahr}-0001`, 'Auffüllen Behandlungsraum [TESTDATEN]', 'angefordert']), `Liste: ${JSON.stringify(await zeilen('bs-tabelle'))}`);
  const unten = await page.locator('#bs-positionen').textContent();
  ist((await zeilen('bs-positionen')).length === 4 && unten.includes('fürs Lager: offen') && unten.includes('Artikelgruppe: einer davon') && unten.includes('aut idem') && unten.includes('Musterwerk [TESTDATEN] · MW-77')
    && await page.locator('#bs-positionen a.bs-link').getAttribute('href') === 'https://shop.example/teil', 'unten die Positionen mit Marken, Hersteller und Link');
  ist(await gesperrt('bs-haken', 'erst, was freigegeben ist') && await gesperrt('bs-anfordern', 'schon angefordert'), 'vor der Freigabe keine Beschaffung');
  await page.locator('#bs-reiter-vorschlag').click();
  ist(JSON.stringify((await zeilen('bs-vorschlag'))[0].slice(6)) === JSON.stringify(['20', '12', '8 Stück']), 'Vorschlag zieht das Angeforderte ab');
  await page.locator('#bs-reiter-beimir').click();
  ist((await page.locator('#bs-stand').textContent()).includes('1 Anforderung wartet auf dich'), 'bei mir: wartet auf die Freigabe');

  // --- Weiterleiten: die Auswahl bleibt, der Knopf nennt den Grund (SA6) ---
  await page.locator('#bs-weiter').click();
  await page.locator('#bs-dialog-weiter').waitFor();
  ist(await gesperrt('bs-dialog-weiter-senden', 'Wähle, an wen') && await page.locator('#bs-w-wozu option[value=bestellen]').evaluate((o) => o.disabled), 'ohne Empfänger gesperrt; „zum Bestellen“ erst nach der Freigabe');
  await page.locator('#bs-w-an').selectOption('r:Lager');
  ist(await gesperrt('bs-dialog-weiter-senden', 'Lager darf nicht freigeben') && await page.locator('#bs-w-an').inputValue() === 'r:Lager', 'Rolle Lager gibt nicht frei – die Auswahl bleibt stehen');
  await page.locator('#bs-w-an').selectOption('r:Einkauf');
  await page.locator('#bs-w-text').fill('Bitte bis Freitag');
  await page.locator('#bs-dialog-weiter-senden').click();
  await meldung('Weitergeleitet an Einkauf zur Freigabe');
  ist((await page.locator('#bs-kopf-bei').textContent()) === 'liegt bei Einkauf (Rolle) zur Freigabe' && await gesperrt('bs-nehmen', 'wer die Rolle „Einkauf“ hat'), 'Kopf nennt, bei wem; Übernehmen nur mit der Rolle');
  ist((await page.locator('#bs-verlauf').textContent()).includes('hat weitergeleitet an Einkauf (Rolle) zur Freigabe – „Bitte bis Freitag“'), 'Verlauf');

  // --- Freigeben; die Beschaffung im selben Grid (FG21, FG26) ---
  await page.locator('#bs-freigeben').click();
  await meldung('Freigegeben');
  ist(await gesperrt('bs-aendern', 'ändern lässt sie sich nicht mehr') && (await page.locator('#bs-kopf-stand').textContent()) === 'Stand: freigegeben', 'freigegeben');
  await page.locator('#bs-tabelle tbody tr').first().dblclick();
  await page.locator('#bs-dialog-beschaffung').waitFor();
  ist(await page.locator('#bs-b-tabelle tbody tr.bs-zeile').count() === 4 && await gesperrt('bs-dialog-beschaffung-senden', 'Noch keine Position abgehakt') && (await page.locator('#bs-b-anzahl').textContent()) === '0 von 4 offenen Positionen abgehakt', 'Doppelklick auf die freigegebene Anforderung öffnet die Beschaffung');
  await page.locator('#bs-k-lieferant').fill('Mustershop [TESTDATEN]');
  await page.locator('#bs-k-bestellnummer').fill('B-1');
  // Zeile 1: Abhaken füllt die leeren Zellen aus dem Warenkorb (BA23)
  await bz(0).locator('.bs-b-haken').check();
  ist(await bz(0).locator('.bs-b-lieferant').inputValue() === 'Mustershop [TESTDATEN]' && await bz(0).locator('.bs-b-bestellnummer').inputValue() === 'B-1' && (await bz(0).locator('.bs-b-am').inputValue()).length === 10
    && await bz(0).locator('.bs-b-menge').inputValue() === '12' && (await bFehler()).trim() === '', 'Warenkorb übernommen; Menge wie angefordert');
  await bz(0).locator('.bs-b-menge').fill('15');
  await bz(0).locator('.bs-b-nummer-dort').fill('MS-1');
  await bz(0).locator('.bs-b-preis').fill('1,2345');
  await bz(0).locator('.bs-b-vermerk').fill('3 Packungen zu 5');
  await bz(0).locator('.bs-dreieck').click();
  const bzw = (nr) => page.locator('#bs-b-tabelle tbody tr.bs-zwischen').nth(nr);
  await bzw(0).locator('.bs-z-gtin').fill('0401234');
  ist((await bFehler()) === 'Zeile 1: GTIN: 8 bis 14 Ziffern erwartet – es sind 7' && await gesperrt('bs-dialog-beschaffung-senden', 'es sind 7'), 'falsche GTIN: Zeile und Grund');
  await bzw(0).locator('.bs-z-gtin').fill('04012345678901');
  // Zeile 3: Artikelgruppe – der Artikel der Gruppe wird gewählt
  await bz(2).locator('.bs-b-haken').check();
  ist((await bFehler()) === 'Zeile 3: wähle den Artikel der Gruppe, der bestellt wird', 'Gruppe: Artikel fehlt');
  await bz(2).locator('.bs-b-artikel').selectOption(tupfer);
  // Zeile 4: „fürs Lager“ war offen (FG11) – jetzt steht es fest; der Artikel wird angelegt (BA12)
  await bz(3).locator('.bs-b-haken').check();
  ist((await bFehler()) === 'Zeile 4: offen, ob fürs Lager – wähle ja oder nein', 'offen: der Einkauf entscheidet');
  await bz(3).locator('.bs-b-lager').selectOption('lager');
  ist((await bFehler()) === 'Zeile 4: wähle den Artikel oder lege ihn an', 'fürs Lager: Artikel fehlt');
  await bz(3).locator('.bs-b-artikel').selectOption('neu');
  await page.locator('#bs-dialog-artikel').waitFor();
  ist(await page.locator('#bs-n-bezeichnung').inputValue() === 'Neues Musterteil [TESTDATEN]', 'neuer Artikel, vorbelegt aus der Position');
  await page.locator('#bs-n-bezeichnung').fill('Musterteil A [TESTDATEN]');
  await page.locator('#bs-n-serie').check();
  ist(await page.locator('#bs-n-stuecke').isDisabled() && await page.locator('#bs-n-stuecke').isChecked(), 'mit Seriennummer: in Stücken');
  await page.locator('#bs-dialog-artikel-senden').click();
  await page.locator('#bs-dialog-artikel').waitFor({ state: 'detached' });
  ist((await bz(3).locator('.bs-b-artikel option:checked').textContent()) === 'neu: Musterteil A [TESTDATEN]', 'die Zeile nennt den neuen Artikel');
  await bz(3).locator('.bs-b-menge').fill('4');
  await bz(3).locator('.bs-b-rest').fill('1');
  await bz(3).locator('.bs-dreieck').click();
  ist(await bzw(3).locator('a.bs-z-oeffnen').getAttribute('href') === 'https://shop.example/teil' && await bzw(3).locator('a.bs-z-oeffnen').getAttribute('target') === '_blank'
    && await bzw(3).locator('.bs-z-hersteller').inputValue() === 'Musterwerk [TESTDATEN]', 'Zwischenzeile: Hersteller steht da, der Link ist anklickbar (FG31)');
  ist((await bFehler()).trim() === '' && (await page.locator('#bs-b-anzahl').textContent()) === '3 von 4 offenen Positionen abgehakt', 'drei Zeilen abgehakt, nichts fehlt');
  await bild('5-beschaffung');
  await page.locator('#bs-dialog-beschaffung-senden').click();
  await meldung('3 Positionen sind bestellt – der Artikel ist im Lager angelegt');
  let pos = await zeilen('bs-positionen');
  ist(pos.length === 5 && JSON.stringify(pos[0].slice(2, 8)) === JSON.stringify(['12 Stück', '15', '', 'bestellt', 'Mustershop [TESTDATEN]', 'B-1']) && pos[0][10] === '1,2345 €' && pos[2][1].startsWith('Mustertupfer klein [TESTDATEN]')
    && pos[3][1].startsWith('Musterteil A [TESTDATEN]') && pos[4][5] === 'offen' && pos[4][2] === '1 Stück', `in einem Zug bestellt, Rest als neue Position: ${JSON.stringify(pos)}`);
  ist((await page.locator('#bs-kopf-stand').textContent()) === 'Stand: teilweise bestellt', 'teilweise bestellt');
  const lager = await ok('GET', '/lager');
  ist(lager.artikel.some((a) => a.bezeichnung === 'Musterteil A [TESTDATEN]' && a.hat_serie) && lager.artikel.find((a) => a.bezeichnung === 'Musterhandschuh [TESTDATEN]').gtin === '04012345678901', 'im Lager: neuer Artikel, GTIN ergänzt');

  // nicht fürs Lager: anderer Warenkorb; ein falscher Haken lässt sich zurücknehmen; der Rest wird gestrichen
  await page.locator('#bs-haken').click();
  await page.locator('#bs-dialog-beschaffung').waitFor();
  ist(await page.locator('#bs-k-lieferant').inputValue() === 'Mustershop [TESTDATEN]' && await bz(0).locator('.bs-b-haken').isDisabled() && (await bz(0).locator('.bs-b-stand').textContent()) === 'bestellt', 'der Warenkorb bleibt stehen; Bestelltes ist fest');
  await page.locator('#bs-k-lieferant').fill('Falscher Shop [TESTDATEN]');
  await page.locator('#bs-k-bestellnummer').fill('');
  await bz(1).locator('.bs-b-haken').check();
  await bz(1).locator('.bs-b-lager').selectOption('frei');
  ist(await bz(1).locator('.bs-b-artikel').isDisabled() && await bz(1).locator('.bs-b-lieferant').inputValue() === 'Falscher Shop [TESTDATEN]' && await bz(1).locator('.bs-b-bestellnummer').inputValue() === '', 'nicht fürs Lager: kein Artikel; neuer Warenkorb');
  await page.locator('#bs-dialog-beschaffung-senden').click();
  await meldung('„Wartung Mustergerät [TESTDATEN]“ ist bestellt');
  await page.locator('#bs-positionen tbody tr').nth(1).click();
  await page.locator('#bs-haken-weg').click();
  await meldung('Haken zurückgenommen');
  ist((await zeilen('bs-positionen'))[1][5] === 'offen', 'wieder offen');
  await page.locator('#bs-positionen tbody tr').nth(1).dblclick();
  await page.locator('#bs-dialog-beschaffung').waitFor();
  await page.locator('#bs-k-lieferant').fill('Musterdienst [TESTDATEN]');
  await bz(1).locator('.bs-b-haken').check();
  await page.locator('#bs-dialog-beschaffung-senden').click();
  await meldung('ist bestellt');
  await page.locator('#bs-positionen tbody tr').nth(4).click();
  await page.locator('#bs-streichen').click();
  ist(await gesperrt('bs-dialog-streichen-senden', 'Grund fehlt'), 'Streichen braucht einen Grund');
  await page.locator('#bs-dialog-streichen-grund').fill('reicht so');
  await page.locator('#bs-dialog-streichen-senden').click();
  await meldung('gestrichen');
  ist((await page.locator('#bs-kopf-stand').textContent()) === 'Stand: bestellt' && await gesperrt('bs-haken', 'Keine Position ist mehr offen'), 'alles bestellt');

  // --- Eingang melden: Teilmenge, Rest, Abschließen mit weniger ---
  await page.locator('#bs-positionen tbody tr').first().dblclick();
  await page.locator('#bs-dialog-erhalten').waitFor();
  ist(await page.locator('#bs-e-menge').inputValue() === '15' && (await page.locator('#bs-dialog-erhalten').textContent()).includes('bucht nichts ins Lager'), 'Doppelklick auf Bestelltes: Eingang melden, mit dem Hinweis zum Lager');
  await page.locator('#bs-e-menge').fill('10');
  ist((await page.locator('#bs-e-hinweis').textContent()) === 'danach noch offen: 5', 'Hinweis zur Teilmenge');
  await page.locator('#bs-dialog-erhalten-senden').click();
  await meldung('Teilmenge');
  ist((await zeilen('bs-positionen'))[0][4] === '10' && (await page.locator('#bs-kopf-stand').textContent()) === 'Stand: teilweise erhalten' && await gesperrt('bs-haken-weg', 'schon etwas als erhalten gemeldet'), 'teilweise erhalten; Haken nicht mehr zurückzunehmen');
  for (const [nr, menge, fertig] of [[0, '5', false], [1, '1', false], [2, '100', false], [3, '3', true]]) {
    await page.locator('#bs-positionen tbody tr').nth(nr).click();
    await page.locator('#bs-erhalten').click();
    await page.locator('#bs-e-menge').fill(menge);
    if (fertig) { await page.locator('#bs-e-fertig').check(); ist((await page.locator('#bs-e-hinweis').textContent()) === 'abgeschlossen mit 3 von 4', 'Abschließen mit weniger'); }
    await page.locator('#bs-dialog-erhalten-senden').click();
    await page.locator('#bs-dialog-erhalten').waitFor({ state: 'detached' });
    await page.waitForFunction((n2) => document.querySelectorAll('#bs-positionen tbody tr')[n2]?.children[5].textContent.startsWith('erhalten'), nr);
  }
  ist((await page.locator('#bs-kopf-stand').textContent()) === 'Stand: erledigt', 'erledigt');
  await bild('7-erledigt');
  await page.locator('#bs-reiter-beimir').click();
  ist((await page.locator('#bs-stand').textContent()) === 'Nichts wartet auf dich.', 'bei mir ist nichts mehr');

  // --- zweite Anforderung: Der angenommene Artikel bringt Menge und Zwischenzeile der vorherigen Anforderung mit (FG17, FG25, FG37) ---
  await page.locator('#bs-neu').click();
  await page.locator('#bs-f-wofuer').fill('Nachschub [TESTDATEN]');
  ist(await gesperrt('bs-f-anfordern', 'noch keine Position') && !(await page.locator('#bs-dialog-anforderung-senden').isDisabled()), 'ohne Position als Entwurf speicherbar, aber nicht anzufordern');
  await g(0, 'bezeichnung').focus();
  await page.keyboard.type('Musterteil A');
  await page.locator('#bs-g-vorschlaege .bs-vorschlag').first().waitFor();
  ist((await page.locator('#bs-g-vorschlaege .bs-vorschlag').first().textContent()).includes('5 Stück – wie am '), 'der Vorschlag nennt die Menge der vorherigen Anforderung');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  ist(await g(0, 'menge').inputValue() === '5' && (await page.locator('#bs-g-tabelle tbody tr.bs-zeile').first().locator('.bs-woher').textContent()).startsWith('wie am ')
    && (await page.locator('#bs-g-tabelle tbody tr.bs-zeile').first().locator('.bs-dreieck').getAttribute('class')).includes('bs-hat'), 'Menge wie zuvor angefordert; die Zwischenzeile ist gefüllt');
  await page.locator('#bs-g-tabelle tbody tr.bs-zeile').first().locator('.bs-g-loesen').click();
  ist(!(await g(0, 'bezeichnung').isDisabled()) && await g(0, 'lager').inputValue() === 'offen', '„lösen“ macht die Zeile wieder frei');
  await page.locator('#bs-dialog-anforderung-senden').click();
  await meldung('Entwurf gespeichert');
  ist((await zeilen('bs-tabelle'))[0][0] === 'Entwurf' && await gesperrt('bs-weiter', 'erst anfordern'), 'Entwurf in der Liste');
  await page.locator('#bs-tabelle tbody tr').first().dblclick();
  await page.locator('#bs-dialog-anforderung').waitFor();
  ist(await g(0, 'bezeichnung').inputValue() === 'Musterteil A [TESTDATEN]' && await gZeilen() === 2, 'Doppelklick öffnet den Entwurf im Grid');
  await page.locator('#bs-f-anfordern').click();
  await meldung(`Angefordert als BA-${jahr}-0002`);
  await page.locator('#bs-ablehnen').click();
  await page.locator('#bs-dialog-ablehnen-grund').fill('Gibt es schon');
  await page.locator('#bs-dialog-ablehnen-senden').click();
  await meldung('abgelehnt');
  ist((await page.locator('#bs-kopf-grund').textContent()) === 'Grund: Gibt es schon' && await gesperrt('bs-freigeben', 'schon entschieden'), 'abgelehnt mit Grund');
  await page.locator('#bs-neu').click();
  await page.locator('#bs-f-wofuer').fill('Versehen [TESTDATEN]');
  await page.locator('#bs-dialog-anforderung-senden').click();
  await meldung('Entwurf gespeichert');
  await page.locator('#bs-zurueck').click();
  await meldung('Entwurf gelöscht');
  ist((await zeilen('bs-tabelle')).length === 2, 'der Entwurf ist weg, zwei Anforderungen bleiben');

  // Freitext am Spaltenkopf durchsucht auch die Positionen (F198)
  await tippfilter('bs-tabelle', 'positionen', 'tupfer klein');
  ist((await zeilen('bs-tabelle')).length === 1 && (await zeilen('bs-tabelle'))[0][0] === `BA-${jahr}-0001`, 'Filter findet die Anforderung über eine ihrer Positionen');

  // --- Bestand: Ein Treffer in einem Artikel der Gruppe klappt sie auf und ist hervorgehoben, solange der Filter gilt (F231, FG43) ---
  await page.getByRole('navigation').getByText('Bestand', { exact: true }).click();
  await page.locator('#lg-tabelle').waitFor();
  const sichtbar = () => page.locator('#lg-tabelle tbody tr').evaluateAll((trs) => trs.map((tr) => tr.children[1].textContent));
  ist(!(await sichtbar()).some((t) => t.includes('Mustertupfer klein')), 'Bestand: die Gruppe ist zu');
  await tippfilter('lg-tabelle', 'artikel', 'klein');
  ist((await sichtbar()).some((t) => t.includes('Mustertupfer klein')) && (await page.locator('#lg-tabelle tbody mark.sp-treffer').allTextContents()).join('|') === 'klein'
    && await page.locator('#lg-tabelle tbody tr.lg-gruppe .lg-dreieck').getAttribute('aria-expanded') === 'true', 'Treffer im Artikel der Gruppe: aufgeklappt, „klein“ hervorgehoben');
  await bild('8-bestand-treffer');
  await tippfilter('lg-tabelle', 'artikel', '');
  ist(!(await sichtbar()).some((t) => t.includes('Mustertupfer klein')) && await page.locator('#lg-tabelle tbody mark.sp-treffer').count() === 0, 'ohne Filter ist die Gruppe wieder zu');
} finally {
  await browser.close();
  server.kill();
  execFileSync('php', [path.join(wurzel, 'tests/browser/aufbau.php'), '--abbau']);
}
// die erste Anfrage ohne Anmeldung (401) gehört zum Ablauf
const echteFehler = fehler.filter((f) => !/status of 401/.test(f));
if (echteFehler.length) {
  console.error(echteFehler.join('\n'));
  console.error(serverLog.split('\n').filter((z) => /error|warn|kumero\[/i.test(z)).slice(-20).join('\n'));
  process.exit(1);
}
console.log(`${pruefungen} Prüfungen im Browser, alle grün`);
