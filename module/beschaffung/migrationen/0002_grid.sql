-- SPDX-License-Identifier: AGPL-3.0-or-later
-- Modul beschaffung, Migration 0002: die Position für das Grid (BESTELLANFORDERUNG.md Abschnitt 13, F225–F229)
--
-- Eine Anforderung braucht keinen Artikel (FG1): „fürs Lager“ darf beim Anfordern offen bleiben (FG11) und steht
-- spätestens mit dem Abhaken fest. Dazu je Position: aut idem (FG15, Vorgabe aus; bei einer Artikelgruppe immer an),
-- gewünscht bis (FG19) und die Angaben der Zwischenzeile – Hersteller, Herstellernummer, Link zum Shop (FG28, FG33).
-- Im Protokoll stehen weiter nur Zustände und Mengen: kein Hersteller, kein Link.

ALTER TABLE beschaffung.position
    DROP CONSTRAINT position_art_check,
    ADD CONSTRAINT position_art_check CHECK (art IN ('lager', 'frei', 'offen')),
    ADD COLUMN aut_idem          boolean NOT NULL DEFAULT false,
    ADD COLUMN termin            date,
    ADD COLUMN hersteller        text CHECK (hersteller IS NULL OR length(trim(hersteller)) BETWEEN 1 AND 200),
    ADD COLUMN hersteller_nummer text CHECK (hersteller_nummer IS NULL OR length(trim(hersteller_nummer)) BETWEEN 1 AND 100),
    ADD COLUMN link              text CHECK (link IS NULL OR (length(link) <= 500 AND link ~ '^https?://[^[:space:]]+$')),
    ADD CONSTRAINT position_offen_ohne_artikel CHECK (art <> 'offen' OR (artikel IS NULL AND meta IS NULL)),
    ADD CONSTRAINT position_bestellt_entschieden CHECK (art <> 'offen' OR bestellt_menge IS NULL),
    ADD CONSTRAINT position_gruppe_aut_idem CHECK (meta IS NULL OR aut_idem);
UPDATE beschaffung.position SET aut_idem = true WHERE meta IS NOT NULL;

CREATE OR REPLACE FUNCTION beschaffung._stand(p_id uuid) RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT jsonb_strip_nulls(jsonb_build_object('nummer', a.nummer, 'zustand', a.zustand, 'termin', a.termin::text, 'bei_subjekt', a.bei_subjekt, 'bei_rolle', a.bei_rolle,
               'positionen', coalesce((SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object('position', p.id::text, 'nr', p.nr, 'art', p.art, 'artikel', p.artikel::text, 'meta', p.meta::text,
                       'menge', beschaffung._menge(p.menge), 'aut_idem', nullif(p.aut_idem, false), 'termin', p.termin::text, 'zustand', p.zustand, 'bestellt', beschaffung._menge(p.bestellt_menge),
                       'erhalten', beschaffung._menge(nullif(p.erhalten_menge, 0)))) ORDER BY p.nr)
                     FROM beschaffung.position p WHERE p.anforderung = a.id), '[]'::jsonb)))
      FROM beschaffung.anforderung a WHERE a.id = p_id
$$;

-- p: {wofuer, termin?, positionen: [{art, artikel?, meta?, bezeichnung, einheit, menge, vermerk?, aut_idem?, termin?, hersteller?, hersteller_nummer?, link?}]}
CREATE OR REPLACE FUNCTION beschaffung.anforderung_setzen(p_subjekt text, p_id uuid, p jsonb, p_alle boolean DEFAULT false)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, beschaffung, pg_temp AS $$
DECLARE a beschaffung.anforderung; alt jsonb; z jsonb; n integer := 0; v_id uuid := p_id;
BEGIN
    IF jsonb_typeof(p->'positionen') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'positionen') > 200 THEN
        PERFORM beschaffung._fehler('Positionen: eine Liste mit höchstens 200 Einträgen erwartet');
    END IF;
    IF p_id IS NULL THEN
        INSERT INTO beschaffung.anforderung (wofuer, termin, angelegt_von) VALUES (trim(p->>'wofuer'), (p->>'termin')::date, p_subjekt) RETURNING id INTO v_id;
    ELSE
        a := beschaffung._holen(p_id);
        IF a.zustand NOT IN ('entwurf', 'angefordert') THEN
            PERFORM beschaffung._fehler('Die Anforderung ist ' || CASE a.zustand WHEN 'freigegeben' THEN 'freigegeben' WHEN 'abgelehnt' THEN 'abgelehnt' ELSE 'zurückgezogen' END || ' und lässt sich nicht mehr ändern', 'KM003');
        END IF;
        IF a.angelegt_von <> p_subjekt AND NOT p_alle THEN
            PERFORM beschaffung._fehler('Ändern kann die Anforderung, wer sie angelegt hat oder wer freigeben darf', 'KM003');
        END IF;
        alt := beschaffung._stand(p_id);
        UPDATE beschaffung.anforderung SET wofuer = trim(p->>'wofuer'), termin = (p->>'termin')::date WHERE id = p_id;
        DELETE FROM beschaffung.position WHERE anforderung = p_id;
    END IF;
    FOR z IN SELECT * FROM jsonb_array_elements(p->'positionen') LOOP
        n := n + 1;
        INSERT INTO beschaffung.position (anforderung, nr, art, artikel, meta, bezeichnung, einheit, menge, vermerk, aut_idem, termin, hersteller, hersteller_nummer, link)
        VALUES (v_id, n, z->>'art', (z->>'artikel')::uuid, (z->>'meta')::uuid, trim(z->>'bezeichnung'), trim(z->>'einheit'), (z->>'menge')::numeric, nullif(trim(coalesce(z->>'vermerk', '')), ''),
                (z->>'meta') IS NOT NULL OR coalesce((z->>'aut_idem')::boolean, false), (z->>'termin')::date,
                nullif(trim(coalesce(z->>'hersteller', '')), ''), nullif(trim(coalesce(z->>'hersteller_nummer', '')), ''), nullif(trim(coalesce(z->>'link', '')), ''));
    END LOOP;
    IF a.zustand = 'angefordert' AND n = 0 THEN
        PERFORM beschaffung._fehler('Eine angeforderte Anforderung braucht mindestens eine Position – sonst zurückziehen', 'KM003');
    END IF;
    PERFORM kern.modul_protokoll(p_subjekt, 'beschaffung', CASE WHEN p_id IS NULL THEN 'beschaffung.anforderung_angelegt' ELSE 'beschaffung.anforderung_geaendert' END,
        jsonb_build_object('anforderung', v_id::text), alt, beschaffung._stand(v_id));
    RETURN v_id;
END $$;

-- Abhaken (BA21, FG21). Neu: p.art entscheidet eine offene Position (lager | frei); Hersteller, Herstellernummer und Link
-- ändert der Einkauf dabei, wenn er sie mitgibt (FG32). Sonst wie bisher.
CREATE OR REPLACE FUNCTION beschaffung.bestellen(p_subjekt text, p_position uuid, p jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, beschaffung, pg_temp AS $$
DECLARE x beschaffung.position; a beschaffung.anforderung; alt jsonb; v_rest uuid; v_r numeric := (p->>'rest')::numeric; v_art uuid := (p->>'artikel')::uuid; v_wie text;
BEGIN
    x := beschaffung._position(p_position);
    a := beschaffung._holen(x.anforderung);
    IF a.zustand <> 'freigegeben' THEN
        PERFORM beschaffung._fehler('Bestellen lässt sich erst, was freigegeben ist', 'KM003');
    END IF;
    IF x.zustand <> 'offen' THEN
        PERFORM beschaffung._fehler(CASE x.zustand WHEN 'gestrichen' THEN 'Die Position ist gestrichen' ELSE 'Die Position ist schon bestellt' END, 'KM003');
    END IF;
    v_wie := CASE WHEN x.art = 'offen' THEN p->>'art' ELSE x.art END;
    IF v_wie IS NULL OR v_wie NOT IN ('lager', 'frei') THEN
        PERFORM beschaffung._fehler('Bei dieser Position ist noch offen, ob sie fürs Lager ist – das steht spätestens beim Abhaken fest', 'KM003');
    END IF;
    IF v_wie = 'lager' AND coalesce(v_art, x.artikel) IS NULL THEN
        PERFORM beschaffung._fehler('Zu dieser Position fehlt der Artikel – spätestens beim Bestellen wird er gewählt oder angelegt', 'KM003');
    END IF;
    IF v_wie = 'frei' AND v_art IS NOT NULL THEN
        PERFORM beschaffung._fehler('Eine Position „nicht fürs Lager“ hat keinen Artikel');
    END IF;
    alt := beschaffung._stand(a.id);
    UPDATE beschaffung.position SET zustand = 'bestellt', art = v_wie, bestellt_menge = (p->>'menge')::numeric, lieferant = trim(p->>'lieferant'),
           lieferant_nummer = nullif(trim(coalesce(p->>'lieferant_nummer', '')), ''), bestellnummer = nullif(trim(coalesce(p->>'bestellnummer', '')), ''),
           bestellt_am = (p->>'bestellt_am')::date, liefertermin = (p->>'liefertermin')::date, preis = (p->>'preis')::numeric,
           bestell_vermerk = nullif(trim(coalesce(p->>'vermerk', '')), ''), bestellt_von = p_subjekt,
           artikel = coalesce(v_art, artikel), meta = CASE WHEN v_art IS NULL THEN meta ELSE NULL END,
           bezeichnung = coalesce(nullif(trim(coalesce(p->>'bezeichnung', '')), ''), bezeichnung), einheit = coalesce(nullif(trim(coalesce(p->>'einheit', '')), ''), einheit),
           hersteller = CASE WHEN p ? 'hersteller' THEN nullif(trim(coalesce(p->>'hersteller', '')), '') ELSE hersteller END,
           hersteller_nummer = CASE WHEN p ? 'hersteller_nummer' THEN nullif(trim(coalesce(p->>'hersteller_nummer', '')), '') ELSE hersteller_nummer END,
           link = CASE WHEN p ? 'link' THEN nullif(trim(coalesce(p->>'link', '')), '') ELSE link END
     WHERE id = x.id;
    INSERT INTO beschaffung.verlauf (anforderung, position, subjekt, art, text)
    VALUES (a.id, x.id, p_subjekt, 'bestellt', CASE WHEN (p->>'menge')::numeric <> x.menge THEN format('%s statt %s %s', beschaffung._menge((p->>'menge')::numeric), beschaffung._menge(x.menge), x.einheit) END);
    IF v_r IS NOT NULL THEN
        IF v_r <= 0 THEN
            PERFORM beschaffung._fehler('Rest: Menge größer als null erwartet');
        END IF;
        INSERT INTO beschaffung.position (anforderung, nr, art, artikel, meta, bezeichnung, einheit, menge, vermerk, aut_idem, termin, hersteller, hersteller_nummer, link, geteilt_aus)
        VALUES (a.id, (SELECT max(nr) + 1 FROM beschaffung.position WHERE anforderung = a.id), x.art, x.artikel, x.meta, x.bezeichnung, x.einheit, v_r, x.vermerk, x.aut_idem, x.termin,
                x.hersteller, x.hersteller_nummer, x.link, x.id)
        RETURNING id INTO v_rest;
        INSERT INTO beschaffung.verlauf (anforderung, position, subjekt, art, text) VALUES (a.id, v_rest, p_subjekt, 'geteilt', format('Rest %s %s bleibt offen', beschaffung._menge(v_r), x.einheit));
    END IF;
    PERFORM kern.modul_protokoll(p_subjekt, 'beschaffung', 'beschaffung.bestellt', jsonb_build_object('anforderung', a.id::text, 'position', x.id::text), alt, beschaffung._stand(a.id));
    RETURN v_rest;
END $$;
